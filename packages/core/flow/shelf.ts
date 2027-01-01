import {randomUUID} from 'node:crypto'
import {closeSync,constants,copyFileSync,existsSync,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,readSync,realpathSync,renameSync,writeFileSync} from 'node:fs'
import {join,relative,isAbsolute} from 'node:path'
import type {DatabaseSync} from 'node:sqlite'
import {z} from 'zod'
import type {BookSource,DraftFiles,DraftSelection} from '../../contracts/book-draft.ts'
import {provision} from './bundled.ts'
import type {IndexedBook} from '../../contracts/session.ts'
import type {Term} from '../../contracts/flow.ts'
import {maxPdfBytes} from '../../contracts/publication.ts'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {digest,regular} from '../files.ts'
import {fingerprint} from '../state.ts'
import {localName,type Bundle,type Uploaded} from './uploads.ts'

type Local=IndexedBook&{file:string,dir:string}
type Binding={name:string,sub:string}
export type Originals={text?:string|Uploaded,pdf?:{name:string,path:string},files?:Map<string,Uploaded>}
// Both the project shelf and history skip editions until review registration commits.
export const pendingVisual='.图文待登记'
export const visualEdition=(name:string)=>/^图文(?:修订|初筛稿)-/.test(name)
export const pendingEdition=(dir:string,name:string)=>visualEdition(name)&&
  !!lstatSync(join(dir,pendingVisual),{throwIfNoEntry:false})
const reserved=/^(con|prn|aux|nul|(?:com|lpt)[\d¹²³])(?:\.|$)/i
const clean=(title:string)=>{
  const name=title.replace(/[\x00-\x1f\\/:*?"<>|]/g,' ').replace(/\s+/g,' ').trim().slice(0,74).toWellFormed().replace(/[. ]+$/,'')
  return !name?'未命名':reserved.test(name)?'书籍 '+name:name
}
export function child(root:string,name:string,create=false){
  ensure(name!=='.'&&name!=='..'&&name&&!/[\\/:\0]/.test(name),'PATH','请检查项目目录名称。')
  const path=join(root,name)
  if(create&&!existsSync(path))mkdirSync(path)
  ensure(lstatSync(path,{throwIfNoEntry:false})?.isDirectory()&&relative(realpathSync.native(root),realpathSync.native(path))===name,
    'PATH','请检查项目目录。不能使用链接或重定向目录。')
  return path
}
function optional(root:string,name:string){
  if(!lstatSync(join(root,name),{throwIfNoEntry:false})?.isDirectory())return
  return child(root,name)
}
function upload(path:string,max=96*1024*1024):Uploaded{
  const {size}=lstatSync(path)
  ensure(size>0&&size<=max,'SIZE','文件为空或超过导入上限。')
  return {path,size,sha256:digest(path,size)}
}
function duplicate(src:string,dest:string){
  regular(src,lstatSync(src).size)
  copyFileSync(src,dest,constants.COPYFILE_EXCL|constants.COPYFILE_FICLONE)
}

// Chat agents may use their own cache format. A small coverage report can
// show the optional link, never authorize an edit or stand in for approval.
// The sidebar only stats host-selected files. No path in a report is opened.
const version=z.strictObject({bytes:z.int().positive(),mtime_ns:z.string().regex(/^\d+$/)})
const completion=z.strictObject({
  schema:z.literal('dsh.initial.v1'),scope:z.literal('book'),project:z.string(),edition:z.string(),input:z.string(),
  source:version,cache:version,total:z.int().positive(),translated:z.int().positive(),preserved:z.int().nonnegative(),pending:z.literal(0),
})
const wholeEdition=/^(?:初翻|续译)-\d{8}-\d{6}-[a-f0-9]{6}$/
function matchesVersion(path:string,expected:z.infer<typeof version>){
  const file=lstatSync(path,{bigint:true,throwIfNoEntry:false})
  return file?.isFile()&&file.nlink===1n&&file.size===BigInt(expected.bytes)&&String(file.mtimeNs)===expected.mtime_ns
}
function completed(dir:string,edition:string,project:string,root:string,input?:string){
  const path=join(dir,'.初翻完成.json'),stat=lstatSync(path,{throwIfNoEntry:false})
  if(!stat?.isFile()||stat.nlink!==1||!stat.size||stat.size>4096)return false
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0))
  try{
    const current=fstatSync(fd),buf=Buffer.alloc(stat.size)
    if(!current.isFile()||current.nlink!==1||current.dev!==stat.dev||current.ino!==stat.ino||current.size!==stat.size||
      readSync(fd,buf)!==stat.size)return false
    const r=completion.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf)))
    if(r.project!==project||r.edition!==edition||r.total!==r.translated+r.preserved)return false
    if(input){
      if(r.input!==relative(root,input).replaceAll('\\','/')||!matchesVersion(input,r.source))return false
    }else if(!r.input.startsWith(project+'/')||r.input.split('/').some(p=>!p||p==='.'||p==='..'||/[\\:]/.test(p)))return false
    return matchesVersion(join(dir,'cache.json'),r.cache)
  }finally{closeSync(fd)}
}

/** The registry holds only book-to-directory bindings. Never trust a root from
 * a browser, AI response or a document. Do not tidy or initialise on discovery. */
export class ProjectShelf{
  private readonly db:DatabaseSync
  private readonly root:string
  constructor(db:DatabaseSync,cwd:string){
    ensure(isAbsolute(cwd),'PATH','当前会话没有工作区。')
    this.root=realpathSync.native(cwd)
    this.db=db
    db.exec('CREATE TABLE IF NOT EXISTS workspace_books(kind TEXT,id TEXT,name TEXT,sub TEXT,PRIMARY KEY(kind,id));'+
      'CREATE TABLE IF NOT EXISTS workspace_outputs(id TEXT,part TEXT,sha TEXT,PRIMARY KEY(id,part))')
  }
  workspace(){
    ensure(realpathSync.native(this.root)===this.root&&lstatSync(this.root).isDirectory(),'PATH','会话目录已变化，请重新打开。')
    return this.root
  }
  private base(create=false){
    return child(this.workspace(),'翻译项目',create)
  }
  private binding(kind:string,id:string){
    return this.db.prepare('SELECT name,sub FROM workspace_books WHERE kind=? AND id=?').get(kind,id) as Binding|undefined
  }
  // Project names come only from the existing workspace registry or a fresh index.
  projectName(kind:'book'|'pdf'|'indexed',id:string){
    return kind==='indexed'?this.find(id).title:this.binding(kind,id)?.name
  }
  productRoot(name:string){
    return optional(child(this.base(),name),'成品')
  }
  private available(){
    if(!existsSync(join(this.root,'翻译项目')))return []
    const base=this.base()
    const known=new Set(this.db.prepare("SELECT name FROM workspace_books WHERE kind IN ('book','pdf')").all().map(r=>r.name))
    const results:Local[]=[]
    for(const item of readdirSync(base,{withFileTypes:true})){
      if(!item.isDirectory()||known.has(item.name)||item.name.startsWith('.'))continue
      try{
        const path=child(base,item.name)
        const work=optional(path,'工作文件')??path,source=optional(path,'源文件')??path
        const valid=(dir:string,file:string)=>{
          const stat=lstatSync(join(dir,file),{throwIfNoEntry:false})
          return stat?.isFile()&&stat.nlink===1?stat:undefined
        }
        // A moved project can contain its untouched import and one or more
        // later saves. Only inspect our own immediate work directories. Never
        // open a whole book just to refresh the sidebar.
        const materials:Local[]=[]
        const add=(dir:string,file:string)=>{
          const stat=valid(dir,file)
          if(!stat)return
          const kind=file==='cache.json'?'cache':file==='book.json'?'structure':/\.pdf$/i.test(file)?'pdf':'text'
          const variant=relative(path,dir).replaceAll('\\','/')||'.'
          const key=fingerprint([item.name,variant,kind,file,stat.size,stat.mtimeMs])
          materials.push({title:item.name,variant,kind,dir,file,key,updated:Math.round(stat.mtimeMs)})
        }
        const inspect=(dir:string)=>{
          const file=['cache.json','book.json'].find(name=>valid(dir,name))
          if(file)add(dir,file)
        }
        if(work!==path){
          for(const entry of readdirSync(work,{withFileTypes:true})){
            if(!entry.isDirectory()||!/^续作-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(entry.name))continue
            try{inspect(child(work,entry.name))}catch{/* Skip a redirected or unavailable save. */}
          }
          const chat=optional(work,'会话稿')
          if(chat)inspect(chat)
          inspect(work)
        }
        inspect(path)
        if(!materials.length&&source!==path)inspect(source)
        if(!materials.length){
          const file=readdirSync(source).find(n=>/\.(?:pdf|txt|md)$/i.test(n)&&valid(source,n))
          if(file)add(source,file)
        }
        // A transferred chat-only folder may contain just named editions. Keep
        // the source as the one home entry if present, and expose sibling
        // editions from history. Treat a standalone chat cache as external.
        if(!materials.length&&work!==path){
          const chat=optional(work,'会话稿')
          if(chat)for(const folder of readdirSync(chat,{withFileTypes:true})){
            if(!folder.isDirectory()||folder.name.startsWith('.')||folder.name.length>180)continue
            try{
              const dir=child(chat,folder.name)
              if(!pendingEdition(dir,folder.name))inspect(dir)
            }catch{/* Skip inaccessible editions. */}
          }
        }
        if(materials.length===1){
          const only=materials[0]
          if(!(only.variant==='源文件'||only.variant==='工作文件/会话稿'||only.variant?.startsWith('工作文件/会话稿/'))||
            only.kind==='pdf'||only.kind==='text')delete only.variant
        }
        results.push(...materials)
      }catch{ /* An unavailable directory must not hide other books. */ }
    }
    return results.sort((a,b)=>b.updated-a.updated)
  }
  private chatComplete(name:string,work:string|undefined,input:string){
    const chat=work&&optional(work,'会话稿')
    if(!chat)return false
    const editions=readdirSync(chat).filter(label=>wholeEdition.test(label)).sort((a,b)=>b.slice(3).localeCompare(a.slice(3)))
    for(const label of editions){
      try{
        if(completed(child(chat,label),label,'翻译项目/'+name,this.root,input))return true
      }catch{/* An invalid report cannot hide the project or a previous edition. */}
    }
    return false
  }
  hasInitial(id:string,pdfName?:string){
    try{
      const b=this.binding(pdfName?'pdf':'book',id)
      if(!b)return false
      const work=this.work(b)
      if(!pdfName)return this.chatComplete(b.name,work,join(work,'cache.json'))
      if(!/^[^\\/:*?"<>|\0]+\.pdf$/i.test(pdfName))return false
      const project=child(this.base(),b.name),source=child(project,'源文件')
      for(const dir of [source,project]){
        for(const file of new Set([clean(pdfName.replace(/\.pdf$/i,''))+'.pdf',pdfName])){
          const input=join(dir,file)
          if(existsSync(input)&&this.chatComplete(b.name,work,input))return true
        }
      }
    }catch{/* The home page needs no write or recovery access to this directory. */}
    return false
  }
  list():IndexedBook[]{
    return this.available().map(({file,dir,...item})=>{
      try{
        const edition=item.variant?.split('/')[2]
        if(item.variant?.startsWith('工作文件/会话稿/')&&edition){
          // A transferred, standalone result is its own card. A sibling
          // folder's status can never certify this exact cache.
          if(item.kind==='cache'&&wholeEdition.test(edition)&&completed(dir,edition,'翻译项目/'+item.title,this.root))
            item.initialComplete=true
        }else{
          const work=optional(child(this.base(),item.title),'工作文件')
          if(this.chatComplete(item.title,work,join(dir,file)))item.initialComplete=true
        }
      }catch{/* A missing or redirected directory is not completion evidence. */}
      return item
    })
  }
  private find(key:string){
    const item=this.available().find(row=>row.key===key)
    ensure(item,'STALE','项目目录已变化，请返回主页刷新。')
    return item
  }
  pdf(key:string){
    const item=this.find(key)
    ensure(item.kind==='pdf','SOURCE','请选择项目内的 PDF。')
    return {...item,...upload(join(item.dir,item.file),maxPdfBytes)}
  }
  manuscript(key:string){
    const item=this.find(key)
    ensure(item.kind!=='pdf','SOURCE','请从 PDF 导入页继续。')
    const read:Bundle['read']=name=>{
      ensure(localName(name),'PATH','稿件包含不支持的文件路径。')
      const parts=name.split('/'),file=parts.pop()!
      let dir=item.dir
      for(const part of parts)dir=child(dir,part)
      const path=join(dir,item.kind==='text'&&name==='source.txt'?item.file:file)
      if(existsSync(path))return upload(path)
    }
    const text=(name:string)=>{
      const entry=read(name)
      ensure(entry,'SOURCE','项目缺少 '+name+'。')
      try{return new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(entry.path))}
      catch{throw new WorkbenchError('SOURCE','请使用 UTF-8 编码。')}
    }
    const bundle:Bundle={read,text,json(name){
      try{return JSON.parse(text(name))}
      catch{throw new WorkbenchError('SOURCE','请检查 '+name+' 的结构和编码。')}
    }}
    return {item,bundle}
  }
  private allocate(kind:'pdf'|'book'|'upload',id:string,title:string,reuse?:string){
    const existing=this.binding(kind,id)
    if(existing)return existing
    const base=this.base(true)
    let name=reuse??clean(title)
    if(!reuse){
      for(let n=2;lstatSync(join(base,name),{throwIfNoEntry:false});n++)name=clean(title)+' ('+n+')'
      mkdirSync(join(base,name))
    }
    const dir=child(base,name)
    for(const part of ['源文件','工作文件','本项目术语表','成品'])child(dir,part,true)
    const work=child(dir,'工作文件')
    const sub=kind==='book'&&readdirSync(work).length?'续作-'+id:''
    if(sub)child(work,sub,true)
    this.db.prepare('INSERT INTO workspace_books VALUES(?,?,?,?)').run(kind,id,name,sub)
    return {name,sub}
  }
  resume(source:string,id:string){
    const prior=this.binding('pdf',source)
    if(prior)this.allocate('pdf',id,prior.name,prior.name)
  }
  reserve(id:string,file:string,from?:string){
    this.allocate('pdf',id,file.replace(/\.pdf$/i,''),from)
  }
  original(id:string,path:string,name:string){
    const binding=this.binding('pdf',id)
    if(!binding)return
    const source=child(child(this.base(),binding.name),'源文件')
    duplicate(path,join(source,clean(name.replace(/\.pdf$/i,''))+'.pdf'))
  }
  private sourceFolder(id:string){
    const binding=this.binding('pdf',id)
    ensure(binding,'SOURCE','找不到该论文的源文件目录。')
    return child(child(this.base(),binding.name),'源文件')
  }
  originalTex(id:string,name:string,bytes:Buffer){
    ensure(/^arXiv-[a-z0-9.-]+\.(?:tex|tar)(?:\.gz)?$/i.test(name),'SOURCE','TeX 文件名无效。')
    writeFileSync(join(this.sourceFolder(id),name),bytes,{flag:'wx'})
  }
  readableTex(id:string,texts:{name:string,data:Uint8Array}[]){
    const folder=child(this.sourceFolder(id),'TeX',true)
    for(const {name,data} of texts){
      const parts=name.split('/'),leaf=parts.pop()!
      let dir=folder
      for(const part of parts)dir=child(dir,part,true)
      ensure(!/[\\/:\0]/.test(leaf)&&/\.tex$/i.test(leaf),'SOURCE','TeX 文件名无效。')
      writeFileSync(join(dir,leaf),data,{flag:'wx'})
    }
  }
  bound(id:string){return !!this.binding('book',id)}
  bind(id:string,title:string,sourceId?:string,existing?:string,source:Originals={}){
    const pdf=sourceId&&this.binding('pdf',sourceId)
    const free=pdf&&!this.db.prepare("SELECT 1 FROM workspace_books WHERE kind='book' AND name=?").get(pdf.name)
    const binding=this.allocate('book',id,title,existing||(free&&pdf?pdf.name:undefined))
    const dir=child(this.base(),binding.name)
    if(existing)return
    const out=child(dir,'源文件')
    if(typeof source.text==='string')writeFileSync(join(out,clean(title)+'.txt'),source.text,{flag:'wx'})
    else if(source.text)duplicate(source.text.path,join(out,clean(title)+'.txt'))
    if(source.pdf&&(!pdf||pdf.name!==binding.name)){
      duplicate(source.pdf.path,join(out,clean(source.pdf.name.replace(/\.pdf$/i,''))+'.pdf'))
    }
    // Preserve the supplied snapshot and only the resources actually read.
    // Never copy arbitrary siblings or execute scripts from the bundle.
    for(const [name,file] of source.files??[]){
      const parts=name.split('/')
      ensure(localName(name)&&parts.every(p=>!reserved.test(p)),'PATH','请检查导入项目的资源名称。')
      const leaf=parts.pop()!
      let path=out
      for(const part of parts)path=child(path,part,true)
      duplicate(file.path,join(path,leaf))
    }
  }
  // Only identify an original import from this project's own saved sources.
  // The caller reads the hash-checked inbox copy, never arbitrary siblings.
  originalUpload(id:string,paired:boolean){
    const binding=this.binding('book',id)
    if(!binding||binding.sub)return
    const dir=child(child(this.base(),binding.name),'源文件')
    const sha=(name:string)=>{
      const path=join(dir,name)
      const stat=lstatSync(path)
      ensure(stat.isFile()&&stat.nlink===1,'SOURCE','原始导入文件已变化。')
      return upload(path).sha256
    }
    const book=sha('book.json')
    const row=paired?this.db.prepare("SELECT a.id FROM flow_import a JOIN flow_import b USING(id) "+
      "WHERE a.name='book.json' AND a.sha256=? AND b.name='cache.json' AND b.sha256=? LIMIT 1").get(book,sha('cache.json')):
      this.db.prepare("SELECT id FROM flow_import WHERE name='book.json' AND sha256=? LIMIT 1").get(book)
    if(row)return String(row.id)
  }
  private work(binding:Binding){
    const dir=child(child(this.base(),binding.name),'工作文件')
    return binding.sub?child(dir,binding.sub):dir
  }
  location(id:string){
    const binding=this.binding('book',id)
    return binding?this.work(binding):undefined
  }
  // Resolve from the owning session. Listing must not initialize a project or
  // copy a user upload. An externally indexed file keeps its project root.
  project(source:BookSource,create=false){
    const indexed=source.kind==='indexed'?this.find(source.id):undefined
    const binding=indexed?{name:indexed.title,sub:''}:this.binding(source.kind,source.id)
    if(!binding){
      if(!create&&(source.kind==='upload'||source.kind==='book'))return
      throw new WorkbenchError('SOURCE','未找到本书目录，请从主页重新打开。')
    }
    const dir=child(this.base(),binding.name)
    const work=create?child(dir,'工作文件',true):optional(dir,'工作文件')
    // Keep the identity stable when a read-only listing predates creation
    // of 工作文件. A resumed book may also use its own PDF's earlier files.
    const active=work&&binding.sub?child(work,binding.sub):work
    // Only the bound input itself may be reviewed outside the document catalog.
    const input=indexed?join(indexed.dir,indexed.file):
      source.kind==='book'&&active?join(active,'cache.json'):
      source.kind==='upload'?join(dir,'源文件',source.file):undefined
    return {root:this.root,dir,scope:binding.sub,common:binding.sub?work:undefined,work:active,input}
  }
  // Hand an outside JSON to the human's chat without converting it to a
  // trusted book, adopting its approvals, or resolving paths inside the file.
  externalDraft({source,domain,template,logos}:DraftSelection,upload?:Uploaded):DraftFiles{
    let base:string,input:string
    if(source.kind==='upload'){
      ensure(upload,'SOURCE','原件尚未上传完成。')
      const binding=this.allocate('upload',source.id,source.title)
      base=child(this.base(),binding.name)
      input=join(child(base,'源文件'),source.file)
      if(!lstatSync(input,{throwIfNoEntry:false}))duplicate(upload.path,input)
      ensure(digest(input,upload.size)===upload.sha256,'CHANGED','原件已改动，请从主页重新打开。')
    }else{
      ensure(source.kind==='indexed','SOURCE','请选择工作区中的文件。')
      const item=this.find(source.id)
      ensure(item.kind==='cache'||item.kind==='structure','SOURCE','请选择项目内的 JSON 文件。')
      base=child(this.base(),item.title)
      input=join(item.dir,item.file)
    }
    const work=child(base,'工作文件',true)
    if(lstatSync(join(work,'会话稿'),{throwIfNoEntry:false}))child(work,'会话稿')
    child(base,'本项目术语表',true)
    child(base,'成品',true)
    const local=(path:string)=>relative(this.root,path).replaceAll('\\','/')
    return {project:local(base),work:local(work),input:local(input),external:true,
      domain:domain&&provision(this.root,child,domain),template:template&&provision(this.root,child,template),
      logos:logos?provision(this.root,child,'aiLogos'):undefined}
  }
  // Only explicit draft requests materialise selected resources. Relative paths
  // are resolved from the bound registry, never from text in a book or a client.
  draft(selection:DraftSelection,pdf?:{name:string,size:number,sha256:string,paper?:import('../../contracts/paper.ts').PaperInfo},extractedPages?:string):DraftFiles{
    const {source:{kind,id},domain,template,logos}=selection
    const binding=this.binding(kind,id)
    ensure(binding,'SOURCE','这份旧记录尚未关联工作区，请从已有文件导入。')
    const base=child(this.base(),binding.name)
    const originals=child(base,'源文件')
    const work=this.work(binding)
    if(lstatSync(join(work,'会话稿'),{throwIfNoEntry:false}))child(work,'会话稿')
    const glossary=child(base,'本项目术语表')
    child(base,'成品')
    let input:string|undefined,terms:string|undefined
    if(kind==='book'){
      input=join(work,'cache.json')
      const present=lstatSync(input,{throwIfNoEntry:false})
      const last=this.db.prepare("SELECT sha FROM workspace_outputs WHERE id=? AND part='cache.json'").get(id)
      ensure(present?.isFile()&&present.nlink===1&&last&&present.size<=96*1024**2&&digest(input,present.size)===last.sha,
        'CHANGED','工作区缓存已在外部更改或移走，已保留现场。请用「导入已有文件」打开最新副本。')
      const separate=this.db.prepare("SELECT 1 FROM workspace_outputs WHERE id=? AND part='工作台术语表'").get(id)
      const termsPath=join(glossary,separate?'工作台术语表-'+id.slice(0,8)+'.json':binding.sub?binding.sub+'.json':'术语表.json')
      const file=lstatSync(termsPath,{throwIfNoEntry:false})
      if(file?.isFile()&&file.nlink===1)terms=termsPath
    }
    let originalPdf:string|undefined
    if(pdf&&/^[^\\/:*?"<>|\0]+\.pdf$/i.test(pdf.name)){
      // Indexed sources can live in the project root and keep the untrimmed
      // filename. Never choose a similar name from a different project.
      const names=new Set([clean(pdf.name.replace(/\.pdf$/i,''))+'.pdf',pdf.name])
      originalPdf=[originals,base].flatMap(dir=>Array.from(names,n=>join(dir,n))).find(path=>{
        const stat=lstatSync(path,{throwIfNoEntry:false})
        return stat?.isFile()&&stat.nlink===1&&stat.size===pdf.size&&digest(path,stat.size)===pdf.sha256
      })
    }
    let originalTex:string|undefined
    const paper=pdf?.paper
    if(originalPdf&&paper?.source&&paper.sourceSize&&paper.sourceHash&&/^arXiv-[a-z0-9.-]+\.(?:tex|tar)(?:\.gz)?$/i.test(paper.source)){
      const path=join(originals,paper.source)
      const stat=lstatSync(path,{throwIfNoEntry:false})
      if(stat?.isFile()&&stat.nlink===1&&stat.size===paper.sourceSize&&digest(path,stat.size)===paper.sourceHash)originalTex=path
    }
    if(kind==='pdf'){
      ensure(originalPdf,'SOURCE','工作区内没有匹配的 PDF 原件。请重新导入源文件。')
      input=originalPdf
    }
    ensure(input,'SOURCE','请选择本项目的书籍或 PDF。')
    const local=(path:string)=>relative(this.root,path).replaceAll('\\','/')
    return {project:local(base),work:local(work),input:local(input),glossary:terms&&local(terms),
      originalPdf:originalPdf&&originalPdf!==input?local(originalPdf):undefined,originalTex:originalTex&&local(originalTex),
      domain:domain&&provision(this.root,child,domain),template:template&&provision(this.root,child,template),
      logos:logos?provision(this.root,child,'aiLogos'):undefined,extractedPages}
  }
  private replace(id:string,part:string,dest:string,value:Buffer){
    const last=this.db.prepare('SELECT sha FROM workspace_outputs WHERE id=? AND part=?').get(id,part)
    const previous=lstatSync(dest,{throwIfNoEntry:false})
    if(previous)ensure(last&&previous.isFile()&&digest(dest,previous.size)===last.sha,'CHANGED',
      '项目中的 '+part+' 已被手动修改，原文件保留。请另存修改后重试。')
    const temp=dest+'.'+randomUUID()+'.tmp'
    writeFileSync(temp,value,{flag:'wx'})
    renameSync(temp,dest)
    this.db.prepare('INSERT OR REPLACE INTO workspace_outputs VALUES (?,?,?)').run(id,part,digest(dest,value.length))
  }
  sync(id:string,internal:string,terms:Term[]){
    const binding=this.binding('book',id)
    if(!binding)return
    const work=this.work(binding)
    const media=optional(internal,'media')
    if(media){
      const into=child(work,'media',true)
      for(const name of readdirSync(media))if(localName('media/'+name)&&!existsSync(join(into,name)))
        duplicate(join(media,name),join(into,name))
    }
    for(const name of readdirSync(internal))if(/^cover-[a-f0-9]{64}\.(jpg|png|webp)$/.test(name)&&!existsSync(join(work,name)))
      duplicate(join(internal,name),join(work,name))
    const glossary=child(child(this.base(),binding.name),'本项目术语表')
    const primary=binding.sub?binding.sub+'.json':'术语表.json'
    const parts=this.db.prepare('SELECT part FROM workspace_outputs WHERE id=?').all(id).map(r=>r.part)
    const separate=parts.includes('工作台术语表')||!parts.includes('术语表')&&existsSync(join(glossary,primary))
    const filename=separate?'工作台术语表-'+id.slice(0,8)+'.json':primary
    const data=terms.map(({kind,source,target,state})=>({kind,source,target,state}))
    this.replace(id,'cache.json',join(work,'cache.json'),readFileSync(join(internal,'cache.json')))
    this.replace(id,separate?'工作台术语表':'术语表',join(glossary,filename),Buffer.from(JSON.stringify(data,null,2)))
  }
  output(id:string,title:string,job:string,files:string[],from:string){
    const binding=this.binding('book',id)
    if(!binding)return
    const dir=child(child(this.base(),binding.name),'成品')
    for(const name of files){
      const ext=name==='source.zip'?'-LaTeX.zip':name.slice(4)
      duplicate(join(from,name),join(dir,clean(title)+'-'+job.slice(0,8)+ext))
    }
  }
}
