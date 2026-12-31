import {AsyncResource} from 'node:async_hooks'
import {layoutProcedure} from './flow/skill.ts'
import {layoutTask,type LayoutOptions} from './flow/layout.ts'
import {invoke,type Engine} from './flow/jobs.ts'
import type {LayoutReceipt} from '../contracts/studio.ts'
import type {ProjectShelf} from './flow/shelf.ts'
import type {Uploaded} from './flow/uploads.ts'
import type {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {constants,copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {ensure,WorkbenchError,id as jobId} from '../contracts/index.ts'
import {blockBytes,type Edition} from '../contracts/publication.ts'
import {studioRequest,studioEvent, type StudioRequest,type StudioJob,type StudioEvent,type StudioList,
  type FileKind,type ProfileEntry,type Picture,type Design,type Artifact} from '../contracts/studio.ts'
import {applyBook,fromText,excerpt,type Book} from './rules/book.ts'
import {regular,digest,readPart} from './files.ts'
import {fingerprint,hash} from './state.ts'
import {launchWorker,hasXeLaTeX} from './worker-process.ts'

const fileNames:Record<FileKind,string>={epub:'book.epub',pdf:'book.pdf',tex:'source.zip',report:'report.json',cover:'cover.jpg',reader:'reader.html',
  preview1:'preview1.jpg',preview2:'preview2.jpg',preview3:'preview3.jpg',
  preview4:'preview4.jpg',preview5:'preview5.jpg',preview6:'preview6.jpg'}
const write=(file:string,data:unknown)=>writeFileSync(file,JSON.stringify(data),{encoding:'utf8',flag:'wx'})
const folder=(dir:string)=>{
  ensure(lstatSync(dir).isDirectory(),'STORAGE','本地目录不可靠，请核对工作区。')
  return dir
}
function check(file:string,meta:Artifact){
  ensure(digest(file,meta.size)===meta.sha256,'CHANGED','文件与记录不一致，已停止读取。')
}
function part(file:string,meta:Artifact,offset:number) {
  ensure(offset<meta.size,'RANGE','超出文件长度。')
  if(!offset)check(file,meta)
  else regular(file,meta.size)
  return {offset,size:meta.size,data:readPart(file,offset,Math.min(blockBytes,meta.size-offset)).toString('base64')}
}
function pictureFormat(data:Buffer) {
  return data.subarray(0,3).toString('hex')==='ffd8ff'||
    data.subarray(0,8).toString('hex')==='89504e470d0a1a0a'||
    (data.subarray(0,4).toString()==='RIFF'&&data.subarray(8,12).toString()==='WEBP')
}

function resources(node:unknown,from:string,to:string){
  if(!node||typeof node!=='object')return
  if('asset' in node) {
    const image=node.asset as {path:string,sha256:string}
    ensure(/^media\/[A-Za-z0-9-]+\.(png|jpg|jpeg)$/.test(image.path),'RESOURCE','插图路径不符合提取记录。')
    const src=join(folder(join(from,'media')),image.path.slice(6))
    const dst=join(to,image.path)
    check(src,{size:lstatSync(src).size,sha256:image.sha256})
    mkdirSync(join(to,'media'),{recursive:true})
    if(existsSync(dst))check(dst,{size:lstatSync(src).size,sha256:image.sha256})
    else copyFileSync(src,dst,constants.COPYFILE_EXCL)
  }
  for(const value of Object.values(node))resources(value,from,to)
}

type Action<T extends StudioRequest['command']>=Extract<StudioRequest,{command:T}>
type Active={id:string,stop:()=>void,closed:Promise<void>}
export class StudioService {
  private readonly db:DatabaseSync
  private readonly root:string
  private readonly area:string
  private readonly worker:string
  private readonly edition:(id:string)=>Edition|undefined
  private readonly shelf?:ProjectShelf
  private active?:Active
  private readonly engine:Engine
  layoutOptions?:(id:string,revision:number,verifyOnly:boolean)=>LayoutOptions
  private queued:{job:StudioJob,begin:()=>void}[]=[]
  private available?:boolean

  constructor(db:DatabaseSync,root:string,worker:string,edition:(id:string)=>Edition|undefined,shelf?:ProjectShelf,engine:Engine={live:false}) {
    this.engine=engine
    this.shelf=shelf
    this.db=db
    this.root=root
    this.area=join(root,'studio')
    this.worker=worker
    this.edition=edition
    db.exec('CREATE TABLE IF NOT EXISTS design_jobs (id TEXT PRIMARY KEY,state TEXT,updated INTEGER,payload TEXT);'+
      'CREATE TABLE IF NOT EXISTS design_presets (id TEXT PRIMARY KEY,name TEXT,rev INTEGER,payload TEXT,UNIQUE(name,rev));'+
      'CREATE TABLE IF NOT EXISTS design_passes (signature TEXT,request TEXT,receipt TEXT,PRIMARY KEY(signature,request));'+
      'CREATE TABLE IF NOT EXISTS design_images (id TEXT PRIMARY KEY,size INTEGER,received INTEGER,sha256 TEXT);')
    for(const row of db.prepare("SELECT payload FROM design_jobs WHERE state='running'").all())
      this.put({...JSON.parse(String(row.payload)),state:'interrupted',error:JSON.parse(String(row.payload)).stage==='layout'?'AI 排版中断，请先核对模型记录，再决定是否重试。':'上次排版意外中断，设置已保留，请重新生成。'})
  }

  private store() {
    mkdirSync(this.area,{recursive:true})
    return folder(this.area)
  }
  private get(id:string) {
    const data=this.db.prepare('SELECT payload FROM design_jobs WHERE id=?').get(id)
    return data && JSON.parse(String(data.payload)) as StudioJob
  }
  private put(job:StudioJob) {
    job.updated=Date.now()
    this.db.prepare('INSERT OR REPLACE INTO design_jobs VALUES(?,?,?,?)').run(
      job.id,job.state,job.updated,JSON.stringify(job))
    return job
  }
  private list():StudioList {
    const presets=this.db.prepare('SELECT payload FROM design_presets ORDER BY rowid DESC LIMIT 60').all()
    const jobs=this.db.prepare("SELECT id,state,updated,json_extract(payload,'$.input.title') AS title "+
      "FROM design_jobs WHERE coalesce(json_extract(payload,'$.input.source.kind'),'')<>'flow' ORDER BY updated DESC,rowid DESC LIMIT 30").all()
    this.available??=hasXeLaTeX()
    return {presets:presets.map(row=>JSON.parse(String(row.payload))),xelatex:this.available,
      jobs:jobs.map(j=>({id:String(j.id),updated:Number(j.updated),state:j.state as StudioJob['state'],title:String(j.title)}))}
  }
  private save({id,name,settings}:Action<'save'>):ProfileEntry {
    const known=this.db.prepare('SELECT payload FROM design_presets WHERE id=?').get(id)
    if(known){
      const preset=JSON.parse(String(known.payload))
      ensure(preset.name===name&&fingerprint(preset.settings)===fingerprint(settings),'STALE','该预设编号已经使用。')
      return preset
    }
    const v=this.db.prepare('SELECT max(rev) AS last FROM design_presets WHERE name=?').get(name)
    const revision=Number(v?.last??0)+1
    const entry={id,name,revision,settings}
    this.db.prepare('INSERT INTO design_presets VALUES(?,?,?,?)').run(id,name,revision,JSON.stringify(entry))
    return entry
  }
  private image(id:string):Picture|undefined {
    const row=this.db.prepare('SELECT * FROM design_images WHERE id=?').get(id)
    if(row)return {id,size:Number(row.size),received:Number(row.received),sha256:String(row.sha256)}
  }
  private assetPath(id:string) {
    return join(this.store(),id+'.img')
  }
  private beginImage({id,size,sha256}:Action<'image'>) {
    const known=this.image(id)
    if(known){
      ensure(known.size===size&&known.sha256===sha256,'STALE','图片已更换，请重新选择。')
      return known
    }
    writeFileSync(this.assetPath(id),'',{flag:'wx'})
    this.db.prepare('INSERT INTO design_images VALUES(?,?,?,?)').run(id,size,0,sha256)
    return {id,size,sha256,received:0}
  }
  private append({id,data,offset}:Action<'upload'>) {
    const image=this.image(id),bytes=Buffer.from(data,'base64')
    ensure(image&&bytes.toString('base64')===data&&offset<=image.received&&offset+bytes.length<=image.size,
      'RANGE','封面图分块无效。')
    const file=this.assetPath(id)
    regular(file,image.received)
    if(offset<image.received) {
      ensure(offset+bytes.length<=image.received&&readPart(file,offset,bytes.length).equals(bytes),
        'CONFLICT','封面图发生变化。')
      return image
    }
    writeFileSync(file,bytes,{flag:'a'})
    image.received+=bytes.length
    if(image.size===image.received){
      check(file,image)
      ensure(pictureFormat(readPart(file,0,12)),'IMAGE','请使用 PNG、JPEG 或 WebP 图片。')
    }
    this.db.prepare('UPDATE design_images SET received=? WHERE id=?').run(image.received,id)
    return image
  }
  private picture(id:string) {
    const p=this.image(id)
    ensure(p&&p.size===p.received,'IMAGE','封面图未完整导入。')
    return p
  }
  reusePicture(file:Uploaded){
    ensure(file.size<=(16*1024*1024)&&file.size>=16&&pictureFormat(readPart(file.path,0,12)),
      'IMAGE','工作区中的封面图不可用。')
    const id=randomUUID()
    copyFileSync(file.path,this.assetPath(id),constants.COPYFILE_EXCL)
    check(this.assetPath(id),file)
    this.db.prepare('INSERT INTO design_images VALUES(?,?,?,?)').run(id,file.size,file.size,file.sha256)
    return {id,sha256:file.sha256}
  }
  copyCover(cover:Design['cover'],dir:string){
    if(!cover)return
    const p=this.picture(cover.id),file=this.assetPath(cover.id)
    ensure(p.sha256===cover.sha256,'CHANGED','封面图与确认的版本不一致。')
    check(file,p)
    const first=readPart(file,0,1)[0]
    const name='cover-'+p.sha256+(first===255?'.jpg':first===137?'.png':'.webp')
    const dest=join(dir,name)
    if(!existsSync(dest))copyFileSync(file,dest,constants.COPYFILE_EXCL)
    check(dest,p)
    return {name,sha256:p.sha256}
  }
  resolveFlow?:(input:Design)=>{book:Book,dir:string}
  // Old exports reported only a per-chapter offset. The layout pass may
  // have merged or split paragraphs, so consult the matching render copy.
  // Never transfer the log or manuscript text to the conversation draft.
  taggedLocation(id:string,snapshot:unknown,block:number){
    if(!jobId.safeParse(id).success||typeof snapshot!=='string'||!/^[a-f0-9]{64}$/.test(snapshot)||
        !Number.isSafeInteger(block)||block<1)return
    try{
      const file=join(folder(join(this.store(),id)),'book.json')
      const n=lstatSync(file).size
      if(n>96*1024**2)return
      regular(file,n)
      const book=JSON.parse(readFileSync(file,'utf8')) as Book
      if(book.structure_rules?.snapshot!==snapshot)return
      const matches=book.chapters.flatMap((chapter,i)=>{
        const b=chapter.blocks[block-1]
        if(!b||b.kind==='verse'||!b.inline?.some(p=>!p.styles?.includes('code')&&/\\tag\*?\s*\{/.test(p.text??'')))return []
        return [{chapter:i+1,page:!b.page_unknown&&Number.isSafeInteger(b.page)&&b.page>0?b.page:undefined}]
      })
      if(matches.length===1)return {...matches[0],possible:true}
    }catch{/* Missing or malformed historical evidence is not a barrier to repair. */}
  }
  extracted(id:string) {
    const job=this.edition(id)
    ensure(job?.state==='done'&&job.result&&job.bookHash,'SOURCE','需要在这个试用工作台中完成一次 PDF 转换。')
    const dir=folder(join(this.root,id))
    const work=folder(join(dir,'book.epub.work'))
    const file=join(work,'book.json')
    const size=lstatSync(file).size
    ensure(size<96*1024*1024,'LARGE','提取结果较大，请选择章节试排。')
    check(file,{size,sha256:job.bookHash})
    const book=JSON.parse(readFileSync(file,'utf8')) as Book
    ensure(book.source_sha256===job.sha256&&book.raw_sha256,'SOURCE','书稿摘要不一致。')
    check(join(dir,'input.pdf'),job)
    const raw=join(work,'raw.json')
    check(raw,{size:lstatSync(raw).size,sha256:book.raw_sha256!})
    return {book,work,dir,job}
  }
  proof(id:string,page:number,offset:number){
    const {book,work}=this.extracted(id)
    const items=(book as {page_proofs?:{page:number,asset:{sha256:string,path:string}}[]}).page_proofs??[]
    const cover=(book as {cover_reference?:{asset:{path:string,sha256:string}}}).cover_reference
    const proof=items.find(p=>p.page===page)?.asset??(page===1?cover?.asset:undefined)
    ensure(proof&&[ 'media/page-'+page+'.png','media/page-'+page+'.jpg'].includes(proof.path),
      'MISSING','该页未保存扫描原图。')
    const file=join(folder(join(work,'media')),proof.path.slice(6))
    const size=lstatSync(file).size
    return {...part(file,{size,sha256:proof.sha256},offset),sha256:proof.sha256,
      mime:proof.path.endsWith('.png')?'image/png':'image/jpeg'}
  }
  private source(input:Design,to:string,verified?:{book:Book,dir:string}){
    if(input.source.kind==='flow'){
      ensure(verified,'SETUP','工作稿服务未连接。')
      const {book,dir}=verified
      const src=join(to,'source.json')
      write(src,book)
      resources(book,dir,to)
      write(join(to,'raw.json'),book)
      write(join(to,'state.json'),{source_path:src,stage:'workflow'})
      return {...book,source_name:'source.json',page_proofs:[],omissions:[],reviewed:false,
        source_sha256:digest(src,lstatSync(src).size),raw_sha256:digest(src,lstatSync(src).size),
        labels:{contents:'目录',notes:'注释'},review_evidence:[],
        selected_pages:[...new Set(book.chapters.flatMap(c=>[c.first_page,...c.blocks.map(b=>b.page)]))].sort((a,b)=>a-b),
        extraction:{operation:input.source.purpose,schema:'flow/1'}}
    }
    if(input.source.kind==='text'){
      const src=join(to,'source.txt')
      const text=input.source.text
      writeFileSync(src,text,{flag:'wx'})
      const book=fromText(text,input.title,randomUUID)
      write(join(to,'raw.json'),book)
      book.source_sha256=hash(text)
      const raw=join(to,'raw.json')
      book.raw_sha256=digest(raw,lstatSync(raw).size)
      write(join(to,'state.json'),{source_path:src,stage:'text'})
      return {...book,source_name:'source.txt',page_proofs:[],notes:[],omissions:[],reviewed:false,
        labels:{contents:'目录',notes:'注释'},review_evidence:[],selected_pages:[1],extraction:{operation:'proof',schema:'text/1'}}
    }
    const {book,dir,work}=this.extracted(input.source.id)
    const src=join(dir,'input.pdf')
    const raw=join(work,'raw.json')
    copyFileSync(raw,join(to,'raw.json'),constants.COPYFILE_EXCL)
    resources(book,work,to)
    write(join(to,'state.json'),{source_path:src,stage:'reused'})
    return book
  }
  private start({id,input}:Action<'start'>) {
    const old=this.get(id)
    if(old){
      ensure(fingerprint(old.input)===fingerprint(input),'STALE','输入已经锁定，请另建试样。')
      return old
    }
    const automatic=input.source.kind==='flow'&&['initial','trial'].includes(input.source.purpose)
    ensure(!this.active||automatic,'BUSY','本机正在排版，请等当前任务完成或取消。')
    if(input.cover){
      const p=this.picture(input.cover.id)
      ensure(p.sha256===input.cover.sha256,'CHANGED','封面与已选图片不一致。')
      check(this.assetPath(p.id),p)
    }
    const verified=input.source.kind==='flow'?this.resolveFlow?.(input):undefined
    ensure(input.source.kind!=='flow'||verified,'SETUP','工作稿服务未连接。')
    const work=join(this.store(),id)
    mkdirSync(work)
    if(input.cover)copyFileSync(this.assetPath(input.cover.id),join(work,'image.bin'),constants.COPYFILE_EXCL)
    const raw=this.source(input,work,verified)
    ensure(raw.chapters.length,'EMPTY','没有可以试排的正文。')
    const {book,stats}=applyBook(raw,input.settings.rules)
    const snapshot=fingerprint({version:1,input,source:raw.source_sha256,structure:raw.raw_sha256})
    const source=input.source
    const label=source.kind!=='flow'?'':source.purpose==='reading'?'（阅读版）':
      source.purpose==='trial'?'（选页试译）':source.purpose==='sample'?'（试读 · '+book.chapters[0].title.slice(0,64).toWellFormed()+'）':
      source.purpose==='initial'?(raw.structure_rules?.copy==='current'?'（译稿）':'（初译）'):''
    book.metadata={title:input.title+label,creator:input.author,language:'zh-CN'}
    const verify=(only=true)=>source.kind==='flow'?this.layoutOptions?.(source.id,source.revision,only):undefined
    // Full-book requests use the owner's book mode, including reading editions.
    const whole=this.engine.live&&source.kind==='flow'&&source.purpose!=='sample'
    const options=whole?verify(false):undefined
    ensure(!whole||options,'SETUP','工作稿排版服务未连接。')
    const target=this.engine.target?.()??{provider:'deepseek-official',model:'deepseek-v4-flash'}
    const plan=options&&!options.professional?layoutTask(book,input,options,target):undefined
    const job:StudioJob={id,state:'running',input,snapshot,stats,updated:0,stage:plan?'layout':'prepare',layoutModel:plan?target.model:undefined}
    const prepare=(receipt?:LayoutReceipt)=>{
      if(plan){
        ensure(receipt,'LAYOUT','未收到排版结果。')
        verify()
        job.ai=receipt
        job.layoutModel=receipt.model
        job.snapshot=fingerprint({snapshot,receipt})
      }
      const style=plan&&receipt?plan.apply(receipt):input.settings
      book.structure_rules={...book.structure_rules,snapshot:job.snapshot}
      write(join(work,'book.json'),book)
      const {source:_source,...settings}=input
      write(join(work,'design.json'),{...settings,settings:style,snapshot:job.snapshot,stats})
      job.stage='prepare'
    }
    if(!plan)prepare()
    this.put(job)
    // Retain this exact model selection with the queued job. A trial chapter
    // can still be rendering when the translation of the last chapter ends.
    const begin=()=>{
      if(!plan){this.render(job);return}
      const controller=new AbortController()
      const current=()=>this.active?.id===id&&!controller.signal.aborted
      const closed=Promise.resolve().then(async()=>{
        if(!current())return
        verify()
        const previous=this.db.prepare("SELECT id,json_extract(payload,'$.ai') AS ai FROM design_jobs WHERE "+
          "json_extract(payload,'$.input.source.id')=? AND json_type(payload,'$.ai.signature')='text' "+
          "AND json_type(payload,'$.ai.reused') IS NULL ORDER BY updated DESC,rowid DESC").iterate(plan.project)
        let receipt:LayoutReceipt|undefined
        for(const row of previous){
          receipt=plan.reuse(JSON.parse(String(row.ai)),String(row.id))
          if(receipt)break
        }
        if(!receipt){
          ensure(this.engine.model,'MODEL','请先在 DSH 选择可用模型，再开始 AI 排版。')
          const parts:LayoutReceipt[]=[]
          for(let i=0;i<plan.count;i++){
            if(!current())return
            verify()
            const window=plan.window(i,parts[0]?.layout)
            const saved=plan.count>1?this.db.prepare('SELECT receipt FROM design_passes WHERE signature=? AND request=?')
              .get(plan.signature,window.requestHash):undefined
            if(saved){
              parts.push(JSON.parse(String(saved.receipt)))
              continue
            }
            if(plan.count>1){
              job.layoutProgress={done:i,total:plan.count}
              this.put(job)
            }
            const procedure=layoutProcedure(window.request,window.receive)
            const result=await invoke(this.engine,window.request,controller.signal,procedure)
            if(!current())return
            verify()
            const part=window.receive(result)
            if(procedure.trace)part.agent=procedure.trace
            if(plan.count>1)this.db.prepare('INSERT OR REPLACE INTO design_passes VALUES(?,?,?)')
              .run(plan.signature,window.requestHash,JSON.stringify(part))
            parts.push(part)
          }
          delete job.layoutProgress
          receipt=plan.combine(parts)
        }
        if(!current())return
        prepare(receipt)
        this.put(job)
        this.active=undefined
        this.render(job)
      }).catch(e=>{
        if(!current())return
        this.put({...job,state:'failed',error:e instanceof WorkbenchError?e.message:
          'AI 排版未完成。请检查 DSH 的模型记录和项目文件，已保存的译文不受影响。'})
        this.active=undefined
        this.next()
      })
      this.active={id,stop:()=>controller.abort(),closed}
    }
    if(this.active)this.queued.push({job,begin:AsyncResource.bind(begin)})
    else begin()
    return job
  }
  private next(){
    while(!this.active&&this.queued.length){
      const queued=this.queued.shift()!
      if(queued.job.state==='running')queued.begin()
    }
  }
  private render(job:StudioJob){
    const {id}=job,work=join(this.store(),id)
    const current=()=>this.active?.id===id && job.state==='running'
    try{
      const args=['-E','-P','-B','-X','utf8',this.worker,'--watch-host']
      const task=launchWorker<StudioEvent>(work,args,studioEvent,'done',event=>{
        if(current() && event.status==='progress'){job.stage=event.stage;this.put(job)}
      },message=>({status:'error',message}),600)
      const closed=task.completion.then(result=>{
        if(!current())return
        if(result.status!=='done'){
          this.put({...job,state:'failed',error:result.status==='error'?result.message:'未收到排版结果。'})
          return
        }
        ensure(result.files.report&&(result.files.epub||result.files.tex||result.files.pdf),'EMPTY','没有可供下载的试样。')
        for(const [key,meta] of Object.entries(result.files))check(join(work,fileNames[key as FileKind]),meta)
        const src=job.input.source
        if(src.kind==='flow'&&src.purpose!=='sample'&&src.purpose!=='trial'&&this.shelf){
          const files=(['epub','pdf','tex'] as const).filter(k=>result.files[k]).map(k=>fileNames[k])
          try{this.shelf.output(src.id,job.input.title,job.id,files,work)}
          catch{result.issues.push('成品已生成，未能另存到工作区。请从本页下载。')}
        }
        this.put({...job,state:'done',result})
      }).catch(()=>{
        if(current())this.put({...job,state:'failed',error:'排版产物校验失败，请检查磁盘空间。'})
      }).finally(()=>{if(this.active?.id===id){this.active=undefined;this.next()}})
      this.active={id,stop:task.stop,closed}
    }catch{
      this.put({...job,state:'failed',error:'本机排版服务未能启动。'})
    }
  }
  dispatch(data:unknown) {
    const parsed=studioRequest.safeParse(data)
    if(!parsed.success)throw new WorkbenchError('INVALID_INPUT','请检查标题、文字、规则和图片参数。')
    const req=parsed.data
    switch(req.command){
      case 'list':return this.list()
      case 'save':return this.save(req)
      case 'peek':{
        const {book}=this.extracted(req.id)
        return {title:book.metadata.title,author:book.metadata.creator,samples:excerpt(book),chapters:book.chapters.length}
      }
      case 'image':return this.beginImage(req)
      case 'upload':return this.append(req)
      case 'original':return part(this.assetPath(req.id),this.picture(req.id),req.offset)
      case 'start':return this.start(req)
    }
    const job=this.get(req.id)
    ensure(job,'MISSING','没有找到试排记录。')
    switch(req.command){
      case 'get':return job
      case 'cancel':{
        const index=this.queued.findIndex(j=>j.job.id===job.id)
        if(index>=0){
          this.queued.splice(index,1)
          return this.put({...job,state:'cancelled'})
        }
        if(job.state==='running'&&this.active?.id===job.id) {
          this.put({...job,state:'cancelled'})
          const active=this.active
          active.stop()
          this.active=undefined
          this.next()
          this.stopping.add(active.closed)
          void active.closed.finally(()=>this.stopping.delete(active.closed))
          return this.get(job.id)!
        }
        return job
      }
      case 'download':{
        const meta=job.result?.files[req.file]
        ensure(job.state==='done'&&meta,'MISSING','试样文件不可用。')
        return part(join(folder(join(this.store(),job.id)),fileNames[req.file]),meta,req.offset)
      }
    }
  }
  private readonly stopping=new Set<Promise<void>>()
  get busy(){return !!this.active||this.queued.length>0||this.stopping.size>0}
  async close(){
    for(const {job} of this.queued.splice(0))this.put({...job,state:'interrupted',error:'工作台已退出，请重新生成。'})
    if(this.active){
      const active=this.active
      this.active=undefined
      const job=this.get(active.id)
      if(job?.state==='running')this.put({...job,state:'interrupted',error:'工作台已退出，请重新生成。'})
      active.stop()
      await active.closed
    }
    await Promise.all(this.stopping)
  }
}
