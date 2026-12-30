import {createHash,randomUUID} from 'node:crypto'
import {closeSync,constants,copyFileSync,existsSync,fstatSync,lstatSync,openSync,readFileSync,readSync,
  readdirSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs'
import {dirname,join,relative,sep} from 'node:path'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import type {BookSource,DraftFiles,DraftSelection} from '../../contracts/book-draft.ts'
import {blockBytes} from '../../contracts/publication.ts'
import {fileLimit,textLimit,type Material,type MaterialAction,type MaterialGroup,type UploadKind} from '../../contracts/book-material.ts'
import {digest,readPart,regular} from '../files.ts'
import {fingerprint} from '../state.ts'
import {isTemplateLogo,referenceBytes} from './bundled.ts'
import {child,pendingEdition,visualEdition,type ProjectShelf} from './shelf.ts'
import {zoteroSnapshot} from '../../contracts/reader-sources.ts'

export type Home=NonNullable<ReturnType<ProjectShelf['project']>>
export type Local={item:Material,path:string}
type Incoming={path:string,source:string,received:number,meta:Extract<MaterialAction,{command:'begin'}>}
const image=/\.(png|jpe?g|webp)$/i
const feedback=/\.(pdf|json|md|txt)$/i
const weread=/\.(json|md|txt)$/i
const attachmentError='请选择批注 PDF、Zotero 批注或微信读书导出的 JSON、Markdown 或 TXT。'
const doc=/\.(pdf|epub|tex|zip|md|txt|json|docx|tsv|csv|html?)$/i
const glossary=/\.(json|jsonl|ndjson|csv|tsv|md|txt)$/i
// Only explicitly named glossaries are references outside the project's glossary folder.
const termName=/术语表|术语库|词汇表|词表|词典|glossary|terminology|(?:^|[_. -])(?:terms?|术语)(?=[_. -])/i
const segment=(s:string)=>s.length>0&&s.length<=180&&s[0]!=='.'&&!/[. ]$|[<>:"/\\|?*\x00-\x1f\u2028-\u202e\u2066-\u2069]/u.test(s)
const expired='这份文件已变化或不属于本书，请刷新后重新选择。'
const normalize=(s:string)=>s.split(sep).join('/')

export function describe(home:Home,path:string,group:MaterialGroup):Local{
  return inspect(home,path,group)
}

// Only the directory walker may supply a parent it just verified. Always
// resolve the *whole file* to catch a redirected or replaced directory.
function inspect(home:Home,path:string,group:MaterialGroup,walked?:string):Local{
  const rel=relative(home.dir,path),parts=rel.split(sep),name=parts.pop()!
  const boundInput=group==='work'&&path===home.input
  const linked=group==='proof'&&home.input?relative(dirname(home.input),path).split(sep):[]
  const boundPicture=linked.length>1&&linked.every(segment)&&/^(media|assets|images)$/i.test(linked[0])
  const ownWork=!home.scope&&(!home.input||dirname(home.input)===home.work)&&parts[0]==='工作文件'&&(
    group==='proof'&&/^(media|assets|images)$/i.test(parts[1])||
    group==='work'&&parts.length===1&&/^(book|cache)\.json$/i.test(name))
  ensure((parts.length||boundInput)&&parts.every(segment)&&segment(name),'PATH',expired)
  // A shared checklist keeps the same identity when a PDF becomes a book.
  // A key cached from a private save cannot authorize reads in a sibling.
  const shared=parts[0]!=='工作文件'||['会话稿','封面','审校反馈'].includes(parts[1])
  ensure(boundInput||boundPicture||ownWork||shared||!!home.scope&&parts[1]===home.scope,'STALE',expired)
  if(!walked){
    let dir=home.dir
    for(const part of parts){
      dir=join(dir,part)
      ensure(lstatSync(dir,{throwIfNoEntry:false})?.isDirectory(),'PATH',expired)
    }
  }else ensure(dirname(path)===walked,'PATH',expired)
  const file=lstatSync(path,{throwIfNoEntry:false})
  ensure(file&&file.isFile()&&file.nlink===1&&file.size>0&&relative(home.dir,realpathSync.native(path))===rel,'CHANGED',expired)
  const key=fingerprint([home.dir,rel,group,file.dev,file.ino,file.size,file.mtimeMs,file.ctimeMs])
  return {path,item:{key,path:normalize(relative(home.root,path)),name,group,size:file.size,updated:Math.round(file.mtimeMs)}}
}

// The active input and its sibling structure/cache may be selected for
// visual checks without advertising them as new chat editions.
export function visualInputs(home:Home){
  const work=home.work,files:Local[]=[]
  const paths=new Set([home.input,...work&&(!home.input||dirname(home.input)===work)?
    ['book.json','cache.json'].map(name=>join(work,name)):[]])
  for(const path of paths){
    if(!path||!/\.(md|json)$/i.test(path)||!existsSync(path))continue
    try{files.push(describe(home,path,'work'))}catch{/* Skip a link or unbound edition. */}
  }
  return files
}

export function scan(home:Home,{includeProofs=true}={}){
  const entries:Local[]=[]
  let truncated=false,visited=0
  function walk(start:string|undefined,label:string,group:MaterialGroup,depth:number){
    if(!start||!existsSync(join(start,label)))return
    try{
      const dir=child(start,label)
      if(pendingEdition(dir,label))return
      for(const entry of readdirSync(dir,{withFileTypes:true})){
        if(++visited>20000||entries.length>=5000){truncated=true;break}
        if(!segment(entry.name))continue
        if(entry.isDirectory()&&depth>0){
          if(group==='work'&&entry.name==='证据'){
            if(includeProofs)walk(dir,entry.name,'proof',0)
          }
          else if(entry.name==='源码'&&visualEdition(label))continue
          else if(!/^(?:media|assets|images|node_modules|__pycache__|fonts|ocr|原图|上一版|重绘|候选|图文(?:工单|初筛)-[a-f0-9]+)$/i.test(entry.name))
            walk(dir,entry.name,group,depth-1)
          continue
        }
        if(!entry.isFile())continue
        const name=entry.name
        let kind=group
        if(group==='cover'){
          if(!image.test(name)&&!/\.svg$/i.test(name))continue
        }else if(group==='proof'){
          if(!image.test(name))continue
        }else if(group==='feedback'){
          if(!feedback.test(name))continue
        }else if(group==='terms'){
          if(!glossary.test(name))continue
        }else if(group==='work'&&name==='审校建议.json')kind='review'
        else if(group==='work'&&/^(我的意见|AI答复|审校决定|图文决定|初筛记录)\.json$/.test(name))kind='record'
        else if(group==='work'&&glossary.test(name)&&termName.test(name)&&!/报告|校验|说明|日志|audit|report|summary|readme/i.test(name))kind='terms'
        else if(!doc.test(name))continue
        else if(group==='work'&&name==='核查清单.json')kind='issues'
        try{
          const local=inspect(home,join(dir,name),kind,dir)
          if(kind==='product'&&isTemplateLogo(local.path,name,local.item.size))continue
          entries.push(local)
        }catch{/* Skip links and files in transit. */}
      }
    }catch{/* A redirected or inaccessible folder cannot hide other collections. */}
  }
  walk(home.dir,'成品','product',4)
  walk(home.dir,'本项目术语表','terms',2)
  // Explicitly visit the current save and the project-wide PDF material.
  // Never recursively inspect sibling 续作-* folders.
  for(const dir of [home.work,home.common]){
    walk(dir,'审校反馈','feedback',1)
    walk(dir,'封面','cover',1)
    walk(dir,'会话稿','work',4)
  }
  entries.sort((a,b)=>b.item.updated-a.item.updated||a.item.path.localeCompare(b.item.path,'zh-CN'))
  return {entries,truncated}
}

function block(file:Local,offset:number){
  const bytes=readBytes(file,offset,blockBytes)
  return {data:bytes.toString('base64'),size:file.item.size}
}
function readBytes(file:Local,offset:number,limit:number){
  const {size}=file.item
  ensure(offset<size,'SIZE','已超出文件范围。')
  const fd=openSync(file.path,constants.O_RDONLY|(constants.O_NOFOLLOW??0))
  try{
    const stat=fstatSync(fd)
    const unchanged=()=>{
      const now=lstatSync(file.path)
      ensure(stat.isFile()&&stat.nlink===1&&stat.size===size&&now.isFile()&&now.nlink===1&&stat.dev===now.dev&&stat.ino===now.ino&&
        stat.mtimeMs===now.mtimeMs&&stat.ctimeMs===now.ctimeMs,'CHANGED',expired)
    }
    unchanged()
    const bytes=Buffer.alloc(Math.min(limit,size-offset))
    ensure(readSync(fd,bytes,0,bytes.length,offset)===bytes.length,'CHANGED',expired)
    unchanged()
    return bytes
  }finally{closeSync(fd)}
}

// Read the exact catalogued file, including on resume. Never trust a client path.
export function reviewSource(home:Home,key:string,library?:ProjectMaterials){
  const file=library?.catalogued(home,key)??scan(home,{includeProofs:false}).entries.find(r=>r.item.key===key)
  ensure(file&&(file.item.group==='terms'||file.item.group==='review'),'STALE',expired)
  return file
}
export function checkedText(home:Home,row:Local,limit=textLimit){
  const {item,path}=row
  ensure(item.size<=limit,'SIZE','对照文件太大，请按章拆分。')
  ensure(describe(home,path,item.group).item.key===item.key,'STALE',expired)
  const bytes=readBytes(row,0,limit)
  ensure(describe(home,path,item.group).item.key===item.key,'STALE',expired)
  try{
    return {bytes,text:new TextDecoder('utf-8',{fatal:true}).decode(bytes),sha:createHash('sha256').update(bytes).digest('hex')}
  }catch{throw new WorkbenchError('INPUT','请将对照文件另存为 UTF-8。')}
}

// A review may refer to a catalogued manuscript, or to the original input of
// this exact save. Compare untrusted names, never recurse from a supplied path.
export function reviewManuscripts(home:Home){
  const entries=scan(home,{includeProofs:false}).entries.filter(({item})=>
    (item.group==='work'||item.group==='product')&&/\.(?:md|txt|tex|json)$/i.test(item.name))
  const project=normalize(relative(home.root,home.dir))+'/'
  function read(file:Local){
    const {bytes,sha}=checkedText(home,file)
    return {...file,bytes,sha}
  }
  return {
    basis(path:string){
      const raw=path.trim().replace(/\\/g,'/')
      const rel=raw.startsWith(project)?raw:project+raw
      const bound=home.input&&normalize(relative(home.root,home.input))===rel&&/\.(md|txt|tex|json)$/i.test(raw)
      const file=bound?describe(home,home.input!,'work'):entries.find(r=>r.item.path===rel)
      ensure(file,'PATH','请从当前项目的会话稿、成品或本次输入中选择可核验的文本底稿。')
      return {...read(file),listed:entries.some(r=>r.item.key===file.item.key)}
    },
    candidate(key:string,basisPath:string){
      const file=entries.find(r=>r.item.key===key)
      ensure(file&&file.item.path!==basisPath,'STALE','请刷新后选择与原底稿分开的修订稿。')
      return read(file)
    },
  }
}

function validate(file:Incoming){
  const {size,sha256,kind}=file.meta
  ensure(file.received===size&&digest(file.path,size)===sha256,'CHANGED','上传不完整，请重新选择。')
  const start=readPart(file.path,0,Math.min(size,16))
  if(kind==='pdf')ensure(start.toString('ascii').startsWith('%PDF-')&&size>=8,'INVALID','请选择含批注的 PDF 文件。')
  else if(kind==='png')ensure(start.toString('hex').startsWith('89504e470d0a1a0a'),'INVALID','PNG 文件无效。')
  else if(kind==='jpg')ensure(start.toString('hex').startsWith('ffd8ff'),'INVALID','JPEG 文件无效。')
  else if(kind==='webp')ensure(start.toString('ascii',0,4)==='RIFF'&&start.toString('ascii',8,12)==='WEBP','INVALID','WebP 文件无效。')
  else{
    try{
      const text=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(file.path))
      if(!text.trim()||text.includes('\0'))throw Error()
      if(kind==='json')JSON.parse(text)
    }catch{throw new WorkbenchError('INVALID','请检查导出文件是否为有效的 UTF-8 文本或 JSON。')}
  }
}

function catalogOwner(home:Home){
  return fingerprint([home.root,home.dir,home.scope,home.work,home.common,home.input])
}

export class ProjectMaterials{
  private readonly base:string
  private readonly pending=new Map<string,Incoming>()
  // A read key is a short-lived snapshot, never a path supplied by the caller.
  private readonly recent=new Map<string,Local>()
  private readonly proofs=new Map<string,Local>()
  private readonly uploadProofs=new Map<string,Local>()
  private listing?:{owner:string,keys:Set<string>}
  constructor(base:string){this.base=base}

  // Retain only addresses from a successful listing for the exact active
  // save. Never reuse stat data, bytes, authorization or an audit result.
  catalogued(home:Home,key:string){
    if(!this.listing?.keys.has(key)||this.listing.owner!==catalogOwner(home))return
    const row=this.recent.get(key)
    if(!row)return
    const fresh=describe(home,row.path,row.item.group)
    ensure(fresh.item.key===key,'STALE',expired)
    let dir=home.dir
    for(const name of relative(home.dir,dirname(row.path)).split(sep)){
      dir=join(dir,name)
      ensure(!pendingEdition(dir,name),'STALE',expired)
    }
    return fresh
  }

  selected(home:Home,q:DraftSelection):Partial<DraftFiles>{
    if(!q.basis&&!q.lexicon&&!q.attachment&&!q.cover)return {}
    let entries:Local[]|undefined
    const get=(key:string|undefined,...groups:MaterialGroup[])=>{
      if(!key)return
      const row=this.catalogued(home,key)??(entries??=scan(home,{includeProofs:false}).entries).find(r=>r.item.key===key)??
        (groups.includes('work')?visualInputs(home).find(r=>r.item.key===key):undefined)
      ensure(row&&groups.includes(row.item.group),'STALE',expired)
      return row
    }
    const recent=q.attachment?this.recent.get(q.attachment):undefined
    ensure(!recent||recent.item.group!=='feedback'||feedback.test(recent.item.name),'INPUT',attachmentError)
    const file=get(q.attachment,'feedback','issues'),attachment=file?.item
    if(file&&attachment?.group==='feedback'&&zoteroSnapshot(attachment.name)){
      ensure(attachment.name==='Zotero批注-'+checkedText(home,file).sha+'.json','STALE','Zotero 批注已变化，请重新读取。')
    }
    let attachmentKind:DraftFiles['attachmentKind']
    if(attachment){
      if(attachment.group==='issues')attachmentKind='issues'
      else if(/\.pdf$/i.test(attachment.name))attachmentKind='pdf'
      else if(zoteroSnapshot(attachment.name))attachmentKind='zotero'
      else{
        ensure(weread.test(attachment.name),'INPUT',attachmentError)
        attachmentKind='weread'
      }
    }
    return {basis:get(q.basis,'work','product')?.item.path,lexicon:get(q.lexicon,'terms')?.item.path,
      cover:get(q.cover,'cover')?.item.path,attachment:attachment?.path,attachmentKind}
  }

  // The caller is the trusted inventory walker. Every actual read rechecks
  // scope, the whole path and file identity. A catalog refresh cannot evict it.
  registerProof(row:Local){
    ensure(row.item.group==='proof','STALE',expired)
    if(this.proofs.size>=100000)this.proofs.delete(this.proofs.keys().next().value!)
    this.proofs.set(row.item.key,row)
  }

  proof(home:Home,key:string){
    const row=this.uploadProofs.get(key)
    ensure(row?.item.group==='feedback'&&/\.(?:png|jpe?g)$/i.test(row.item.name),'STALE','请重新选择已上传的 PNG 或 JPEG 图片。')
    const fresh=describe(home,row.path,row.item.group)
    ensure(fresh.item.key===key,'STALE',expired)
    return {...fresh,sha:digest(fresh.path,fresh.item.size)}
  }

  run(shelf:ProjectShelf,source:BookSource,a:Exclude<MaterialAction,{command:'round'|'zotero'|'pdf_notes'|'visual'|'visual_sources'|'visual_progress'|'visual_signal'}>,
    isReviewed?:(home:Home,file:Local)=>boolean){
    if(a.command==='reference'){
      const file=referenceBytes(a.domain)
      ensure(a.offset<file.length,'SIZE','已超出词表范围。')
      return {size:file.length,data:file.subarray(a.offset,a.offset+blockBytes).toString('base64')}
    }
    const scope=fingerprint(source)
    if(a.command==='cancel'){
      if(this.pending.get(a.id)?.source===scope)this.discard(a.id)
      return {cancelled:true}
    }
    const home=shelf.project(source,a.command==='begin'||a.command==='finish')
    if(a.command==='list'){
      if(!home)return {items:[],truncated:false}
      // PDF extraction and reopening an external JSON change the source ID.
      // Use the verified project directory, not the file, title or work subfolder.
      const projectKey=fingerprint(normalize(relative(home.root,home.dir)))
      const {entries,truncated}=scan(home)
      if(this.recent.size+entries.length>15000)this.recent.clear()
      for(const row of entries)this.recent.set(row.item.key,row)
      this.listing={owner:catalogOwner(home),keys:new Set(entries.map(r=>r.item.key))}
      const items=entries.map(row=>{
        if(row.item.group==='terms'&&isReviewed?.(home,row))return {...row.item,reviewedGlossary:true as const}
        return row.item
      })
      const visualBases=visualInputs(home).map(f=>f.item).filter(m=>!items.some(i=>i.key===m.key))
      return {items,truncated,projectKey,...(visualBases.length?{visualBases}:{})}
    }
    ensure(home,'SOURCE','请先导入本书。')
    if(a.command==='read'){
      const row=this.recent.get(a.key)??this.proofs.get(a.key)??scan(home).entries.find(r=>r.item.key===a.key)
      ensure(row,'STALE',expired)
      const fresh=describe(home,row.path,row.item.group)
      ensure(fresh.item.key===a.key,'STALE',expired)
      const result=block(fresh,a.offset)
      ensure(describe(home,row.path,row.item.group).item.key===a.key,'STALE',expired)
      return result
    }
    if(a.command==='begin'){
      ensure(this.pending.size<12,'BUSY','请先完成正在上传的文件。')
      ensure(a.purpose!=='visual'||a.kind==='png'||a.kind==='jpg','INPUT','视觉候选只接受 PNG、JPEG 或转换后的静态 SVG。')
      ensure(a.size<=fileLimit(a.kind),'SIZE','附件过大，请拆分后上传。')
      const id=randomUUID(),path=join(child(this.base,'review-inbox',true),id+'.part')
      writeFileSync(path,'',{flag:'wx'})
      this.pending.set(id,{source:scope,received:0,path,meta:a})
      return {id}
    }
    const upload=this.pending.get(a.id)
    ensure(upload?.source===scope,'STALE','文件上传已中止，请重新选择。')
    child(this.base,'review-inbox')
    regular(upload.path,upload.received)
    if(a.command==='append'){
      const bytes=Buffer.from(a.data,'base64')
      const next=a.offset+bytes.length
      ensure(bytes.length>0&&bytes.toString('base64')===a.data&&a.offset<=upload.received&&next<=upload.meta.size,
        'CHUNK','附件传输中断，请重新选择。')
      if(a.offset<upload.received){
        ensure(next<=upload.received&&readPart(upload.path,a.offset,bytes.length).equals(bytes),'CHUNK','附件内容冲突。')
        return {received:upload.received}
      }
      writeFileSync(upload.path,bytes,{flag:'a'})
      upload.received=next
      return {received:next}
    }
    try{
      validate(upload)
      const {kind}=upload.meta
      const visual=upload.meta.purpose==='visual',cover=image.test('.'+kind)&&!visual
      const folder=child(home.work!,cover?'封面':'审校反馈',true)
      const title=visual?'替代图':cover?'自选封面':kind==='pdf'?'批注稿':'微信读书'
      const path=join(folder,title+'-'+stamp()+'-'+a.id.slice(0,8)+'.'+kind)
      copyFileSync(upload.path,path,constants.COPYFILE_EXCL)
      const row=describe(home,path,cover?'cover':'feedback')
      this.recent.set(row.item.key,row)
      if(visual){
        if(this.uploadProofs.size>=1000)this.uploadProofs.delete(this.uploadProofs.keys().next().value!)
        this.uploadProofs.set(row.item.key,row)
      }
      return row.item
    }finally{this.discard(a.id)}
  }

  private discard(id:string){
    const upload=this.pending.get(id)
    if(!upload)return
    this.pending.delete(id)
    try{
      const dir=child(this.base,'review-inbox')
      if(join(dir,id+'.part')===upload.path)unlinkSync(upload.path)
    }catch{/* Only remove this process's own incomplete attachment. */}
  }
  close(){for(const id of this.pending.keys())this.discard(id)}
}

export function stamp(){
  const now=new Date()
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-')
}
