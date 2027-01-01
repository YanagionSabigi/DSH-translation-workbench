import {materialRequest} from '../contracts/book-material.ts'
import {selectedResources,workshop} from './flow/workshop.ts'
import {Rounds} from './flow/rounds.ts'
import {VisualReviews} from './flow/visual-reviews.ts'
import {ProjectMaterials} from './flow/materials.ts'
import {readZotero} from './flow/zotero.ts'
import {pdfNotes} from './flow/pdf-notes.ts'
import {composeGuide} from './flow/guide.ts'
import {draftRequest,type DraftRequest} from '../contracts/book-draft.ts'
import {ProjectShelf} from './flow/shelf.ts'
import {randomUUID} from 'node:crypto'
import {isAbsolute,join,dirname} from 'node:path'
import {ensure,WorkbenchError} from '../contracts/index.ts'
import {publicationRequest,selectedPages,maxPages,type DownloadPart,type Edition,type EditionOptions,type RecentEdition} from '../contracts/publication.ts'
import {digest,readPart} from './files.ts'
import {BookService} from './flow/service.ts'
import type {Engine} from './flow/jobs.ts'
import type {Gateway} from './flow/weread.ts'
import {StudioService} from './studio.ts'
import {EditionStore} from './publication/store.ts'
import {Papers} from './publication/papers.ts'
import type {Getter} from './publication/paper-download.ts'
import {EditionTransfers} from './publication/transfers.ts'
import {tools} from './tool-environment.ts'
import {runPdfWorker} from './pdf-process.ts'

type Task=ReturnType<typeof runPdfWorker>
const active = new Set(['running','inspecting'])

/** One owner service per publication directory. Only this service publishes a
 * result. Workers keep immutable evidence in their own, non-reusable slot. */
export class PublicationService {
  private store:EditionStore
  private transfers:EditionTransfers
  private papers:Papers
  private worker:string
  private live?:{id:string,task:Task,closed:Promise<void>}
  private closing=false
  private readonly settings:StudioService

  readonly books:BookService
  private readonly rounds:Rounds
  private readonly visuals:VisualReviews
  private readonly library:ProjectMaterials
  private readonly shelf?:ProjectShelf
  index(){return this.books.projects.indexed()}

  constructor(root:string,worker:string,engine:Engine={live:false},gateway?:Gateway,workspace?:string,getPaper?:Getter) {
    ensure(isAbsolute(worker) && isAbsolute(root),'SETUP','请从本地启动器打开工作台。')
    this.worker=worker
    this.store=new EditionStore(root)
    try {
      this.library=new ProjectMaterials(root)
      this.rounds=new Rounds(this.store.db,this.library)
      this.visuals=new VisualReviews(this.store.db)
      this.shelf=workspace?new ProjectShelf(this.store.db,workspace):undefined
      this.transfers=new EditionTransfers(root,this.store,this.shelf)
      this.papers=new Papers(this.store,this.transfers,getPaper)
      this.settings=new StudioService(this.store.db,root,join(dirname(worker),'studio.py'),id=>this.store.read(id),this.shelf,engine)
      this.books=new BookService(this.store.db,root,this.settings,engine,gateway,this.shelf)
    } catch(error) {this.store.close();throw error}
  }

  materials(raw:unknown){
    const {source,action}=materialRequest.parse(raw)
    ensure(this.shelf&&!this.closing,'SESSION','请先打开当前工作区。')
    const shelf=this.shelf
    const initialize=()=>{
      if(source.kind==='upload'&&!shelf.project(source))
        shelf.externalDraft({source},this.books.draftUpload(source.id,source.file))
      if(source.kind==='book'&&!shelf.bound(source.id))this.books.draftSource(source.id,source.revision)
    }
    if(action.command==='begin')initialize()
    if(action.command==='zotero')return readZotero(action.operation,()=>{
      ensure(!this.closing,'SESSION','请重新打开当前工作区。')
      initialize()
      return shelf.project(source,true)!
    })
    if(action.command==='pdf_notes')return pdfNotes(this.worker,shelf.project(source),action.key)
    if(action.command==='visual_sources')return this.visuals.list(shelf.project(source),action.diagnose)
    if(action.command==='visual'||action.command==='visual_progress'||action.command==='visual_signal'){
      const home=shelf.project(source)
      ensure(home,'SOURCE','请先打开当前书稿。')
      if(action.command==='visual_signal')return this.visuals.signal(home,action.key,action.token,action.requestId)
      if(action.command==='visual_progress')return this.visuals.save(home,action.key,action.token,action.change)
      return this.visuals.run(home,action.key,action.operation,this.library)
    }
    if(action.command==='round'){
      const home=this.shelf.project(source,false)
      ensure(home,'SOURCE','请重新打开当前项目。')
      return this.rounds.run(home,action.key,action.operation)
    }
    return this.library.run(this.shelf,source,action,(home,row)=>{
      try{return !!this.rounds.approved(home,row)}
      catch(e){
        // A single file changing during the scan cannot vouch for itself or hide other files.
        if(e instanceof WorkbenchError)return false
        if(e instanceof Error&&'code' in e&&typeof e.code==='string'&&
          ['ENOENT','EBUSY','EACCES','EPERM','ESTALE','ENOTDIR','EISDIR','ELOOP','EIO'].includes(e.code))return false
        throw e
      }
    })
  }

  paper(raw:unknown,binding:string){
    ensure(!this.closing&&this.shelf,'SESSION','请先打开当前工作区。')
    this.shelf.workspace()
    return this.papers.dispatch(raw,binding)
  }

  workshop(raw:unknown){
    ensure(this.shelf&&!this.closing,'SESSION','请先打开当前工作区。')
    return workshop(this.shelf.workspace(),raw)
  }

  prepareDraft(raw:unknown){
    const selection=draftRequest.parse(raw)
    ensure(this.shelf&&!this.closing,'SESSION','请先打开当前工作区。')
    const picked=selectedResources(this.shelf.workspace(),selection)
    const files=this.draftFiles(selection,this.shelf)
    const context=this.shelf.project(selection.source,true)!
    const selected=this.library.selected(context,selection)
    if(selection.basis&&selected.basis){
      const manifest=this.visuals.verifyDraft(context,selection.basis,selected.basis)
      if(manifest){
        selected.reviewedVectors=true
        selected.reviewedVectorManifest=manifest
      }
    }
    if(selection.lexicon)selected.reviewedGlossary=this.rounds.approved(context,selection.lexicon)
    const guide=selection.stage?composeGuide(context,selection.stage,!!selection.pages):undefined
    return {...files,...selected,...guide,...picked}
  }

  private draftFiles(selection:DraftRequest,shelf:ProjectShelf){
    const {source,pages}=selection
    if(pages)ensure(source.kind==='book'||source.kind==='pdf','TRIAL','原文件缺少可验证的物理页码，请选择原 PDF。')
    if(source.kind==='upload')return shelf.externalDraft(selection,this.books.draftUpload(source.id,source.file))
    if(source.kind==='indexed')return shelf.externalDraft(selection)
    if(source.kind==='book'){
      const sourceId=this.books.draftSource(source.id,source.revision,pages)
      const pdf=sourceId?this.store.read(sourceId):undefined
      const extracted=pdf?.options?.pages
      if(pages&&extracted&&extracted!=='all'){
        const taken=new Set(selectedPages(extracted,pdf?.inspection?.pages??maxPages))
        for(let page=pages.first;page<=pages.last;page++)
          ensure(taken.has(page),'TRIAL','只提取了第 '+extracted+' 页。请在已提取的连续页内试译，或直接打开原 PDF。')
      }
      return shelf.draft(selection,pdf,extracted)
    }
    const job=this.store.read(source.id)
    ensure(job&&job.received===job.size&&!active.has(job.state),'SOURCE','请等 PDF 导入完成。')
    if(pages)ensure(job.inspection&&pages.last<=job.inspection.pages,'TRIAL','请核对原 PDF 的页数。')
    return shelf.draft(selection,job)
  }

  private fail(job:Edition,message:string) {
    return this.store.save({...job,state:'failed',error:message})
  }

  private present(job:Edition):Edition{
    return job.state==='ready'&&this.store.previouslyExtracted(job.sha256)?{...job,previouslyExtracted:true}:job
  }

  private launch(job:Edition,options?:EditionOptions,next?:Edition['next']) {
    if (options && job.options) {
      ensure(next===job.next&&JSON.stringify(job.options)===JSON.stringify(options),'CHANGED','该任务已锁定转换选项，请新建任务。')
      return job
    }
    if (!options && job.state!=='uploading') return this.present(job)
    ensure(options ? job.state==='ready' : job.received===job.size,'STATE','请先完成文件导入和检查。')
    ensure(!this.live,'BUSY','本机正在处理另一份 PDF，请稍后重试。')
    if (options) {
      if(job.rescan){
        ensure(!next||next===job.intent,'CHANGED','重新扫描须沿用本次选择的翻译或排版入口。')
        ensure(options.mode==='ocr'&&!!options.engine&&!options.reuseBatches,'FRESH_OCR','重新扫描须选择 OCR 工具，不得复用上次识别批次。')
        const info=job.inspection!
        const pages=selectedPages(options.pages==='all'?'':options.pages,info.pages)
        ensure(pages.some(p=>info.routes[p-1]!=='blank'),'PAGES','请指定包含非空页的有效物理页码。')
      }
      const provider=job.inspection?.engines.find(e=>e.id===options.engine)
      ensure(!options.engine || provider,'OCR_SETUP','请重新检查 PDF 并选择已配置的识别器。')
      if(provider?.profile)tools.checkProfile(provider.id,provider.profile)
      ensure(options.engine==='mineru-api'
        ? !!options.apiPort && provider?.apiPort===options.apiPort && options.mode!=='text'
        : options.apiPort===undefined,'OCR_SETUP','请在本机识别器中确认 MinerU API 端口。')
      ensure(!options.keepEmptyScans || (options.mode!=='text' &&
        (options.engine==='mineru' || options.engine==='mineru-api')),'OCR_SETUP','仅使用 MinerU 时可以保留未识别页。')
      ensure(!options.reuseBatches || !!job.parent,'STATE','需要从上一份转换记录继续。')
    }
    const prior=options?.reuseBatches && job.parent ? join(this.transfers.folder(job.parent),'book.epub.work') : undefined
    const dir=this.transfers.folder(job.id)
    const input=join(dir,'input.pdf')
    if (digest(input,job.size)!==job.sha256) return this.fail(job,'导入前后文件校验不一致，请重新选择。')
    if (!readPart(input,0,Math.min(job.size,1024)).includes('%PDF-')) return this.fail(job,'文件不是有效的 PDF。')
    job.state=options?'running':'inspecting'
    job.options=options
    job.next=next
    delete job.progress
    this.store.save(job)
    let task:Task
    try {
      task=runPdfWorker(this.worker,dir,options,progress=>{
        if (this.live?.task!==task) return
        const current=this.store.read(job.id)
        if (current && active.has(current.state)) this.store.save({...current,progress})
      },prior)
    } catch {
      return this.fail(job,'无法启动转换器，请检查本机的 Python。')
    }
    const closed=task.completion.then(async event=>{
      if (this.live?.task!==task) return
      const current=this.store.read(job.id)
      if (!current || !active.has(current.state)) return
      delete current.progress
      if (event.status==='error') this.fail(current,event.message)
      else if (event.status==='ready' && event.routes.length===event.pages) {
        this.store.save({...current,state:'ready',inspection:event})
      } else if (event.status==='done' && event.artifact==='book.json' && event.sourceHash===current.sha256 &&
          event.native+event.blank+event.ocr===event.pages &&
          digest(join(this.transfers.folder(job.id),'book.epub.work','book.json'),event.size)===event.sha256) {
        const done=this.store.save({...current,state:'done',result:event,bookHash:event.sha256})
        if(done.next&&!this.closing){
          // A session-bound import ends with a snapshot. The user alone sends
          // the next task in chat. Unbound local fixtures keep their old path.
          const project=randomUUID()
          try{
            await this.books.dispatch({type:'flow.v1',command:'create',id:project,mode:done.next,input:{kind:'edition',id:done.id}})
            done.project=project
            if(!this.closing&&!this.shelf)await this.books.dispatch({type:'flow.v1',command:'prepare',id:project,revision:1,op:randomUUID()})
          }catch(e){
            done.handoffError=e instanceof WorkbenchError?e.message:'原稿已保存。请从提取记录打开，继续整理。'
          }
          this.store.save(done)
        }
      } else this.fail(current,'提取记录校验失败，请重新选择 PDF。')
    }).catch(()=>{
      const current=this.store.read(job.id)
      if (current && active.has(current.state)) this.fail(current,'提取稿保存失败，请检查本机存储空间。')
    }).finally(()=>{if(this.live?.task===task) this.live=undefined})
    this.live={id:job.id,task,closed}
    return job
  }

  dispatch(raw:unknown):Edition|DownloadPart|RecentEdition[] {
    const parse=publicationRequest.safeParse(raw)
    if(!parse.success) throw new WorkbenchError('INVALID_INPUT','请检查 PDF 文件、书名、页码及文件大小。')
    const req=parse.data
    ensure(!this.closing,'CLOSED','转换服务正在关闭。')
    if(req.command==='list'){
      const rows=this.store.list()
      if(this.shelf)for(const row of rows){
        if(!row.project&&(row.next??row.intent)!=='reflow'&&row.size&&row.size===row.received&&
          this.shelf.hasInitial(row.id,row.name))row.initialComplete=true
      }
      return this.books.projects.mark('pdf',rows)
    }
    if (req.command==='begin') return this.transfers.begin(req)
    if (req.command==='indexed'){
      // Only reserve the project when inspection can start. Duplicate requests
      // still resolve to their original job.
      ensure(!this.live||this.store.read(req.id),'BUSY','本机正在处理另一份 PDF，请稍后重试。')
      return this.launch(this.transfers.indexed(req))
    }
    const job=this.store.read(req.id)
    ensure(job,'NOT_FOUND','找不到该转换记录。')
    switch(req.command) {
      case 'get':return this.present(job)
      case 'append':return this.transfers.append(job,req)
      case 'inspect':return this.launch(job)
      case 'refresh':{
        if(job.state==='inspecting')return job
        ensure(job.state==='ready' && !job.options,'STATE','只能在开始转换前刷新识别器。')
        return this.launch({...job,state:'uploading',inspection:undefined})
      }
      case 'start':return this.launch(job,req.options,req.next)
      case 'cancel':{
        if (!['uploading','ready','inspecting','running'].includes(job.state)) return job
        this.store.save({...job,state:'cancelled'})
        if (this.live?.id===job.id) this.live.task.stop()
        return this.store.read(job.id)!
      }
      case 'reopen':{
        const existing=this.store.read(req.newId)
        if (!existing) ensure(!this.live,'BUSY','本机还有任务正在结束，请稍后重试。')
        const copy=this.transfers.reopen(job,req.newId,req.intent,req.rescan)
        return this.launch(copy)
      }
      case 'download':throw new WorkbenchError('DRAFT','提取稿尚未整理，请核对书稿后从阅读或排版页导出。')
    }
  }

  studio(raw:unknown) {
    ensure(!this.closing,'CLOSED','排版服务正在关闭。')
    return this.settings.dispatch(raw)
  }

  get busy(){return !!this.live||this.papers.busy||this.books.busy||this.settings.busy}

  async close() {
    this.closing=true
    this.papers.close()
    this.library.close()
    await this.books.close()
    await this.settings.close()
    if (this.live) {
      const current=this.store.read(this.live.id)
      if(current && active.has(current.state)) this.store.save({...current,state:'interrupted',error:'宿主已退出，可用原件副本重新选页。'})
      this.live.task.stop()
      await this.live.closed
    }
    this.store.close()
  }
}
