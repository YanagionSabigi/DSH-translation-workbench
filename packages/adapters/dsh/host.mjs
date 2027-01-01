import {Remote, TypertRemoteService} from '@deepseek-ai/dsh-typert-protocol'
import {dshHomePath} from '@deepseek-ai/dsh-home-paths'
import {ZodError} from 'zod'
import {apiRequest,WorkbenchError} from '../../contracts/index.ts'
import {pluginName,serviceName} from './descriptor.mjs'
import {bookAgent} from './book-agent.mjs'
import {createModel,fixtureModel} from './model.ts'
import {reserveProjects} from './ownership.ts'
import {workspacePathKey} from './workspace.ts'
import {accessSync,constants,lstatSync,mkdirSync,readFileSync,realpathSync} from 'node:fs'
import {PluginUpdater} from './updates/updater.ts'
import {workbenchVersion} from '../../contracts/portable.ts'
import {createHash} from 'node:crypto'
import {AsyncLocalStorage} from 'node:async_hooks'
import {isAbsolute,basename,join,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tools} from '../../core/tool-environment.ts'
import {fingerprint} from '../../core/state.ts'
import {previewPage} from '../../core/flow/bundled.ts'
import {PublicationService} from '../../core/publication.ts'
import {ExecutionService} from './service.ts'
import {VisualTransfers} from './visual-transfer.ts'

export default class WorkbenchHost extends TypertRemoteService {
  static inject = ['llm','agents','sessions','workspaceRegistry','agentDefaultModel']

  constructor(ctx) {
    super(ctx, serviceName)
    // Normal plugin installs have no dev launcher. Keep their data outside
    // node_modules and the manuscript, and do not enable legacy model jobs.
    const mode = process.env.WORKBENCH_MODE ?? 'session'
    if (!['fixture','dsh-agent','session'].includes(mode)) throw Error('未知的工作台启动模式。')
    if(mode==='session'){
      const data=dshHomePath('data',pluginName)
      this.publicationRoot=join(data,'publication')
      tools.useDefaultFolder(data)
    }else{
      this.projectRoot=process.env.WORKBENCH_PROJECTS
      this.publicationRoot=process.env.WORKBENCH_PUBLICATION_DIR
    }
    this.mode = mode
    this.route=new AsyncLocalStorage()
    this.publishers=new Map()
    this.bookRequests=0
    this.transfers=new VisualTransfers()
    const live=mode!=='fixture'
    this.engine={live,target:()=>this.route.getStore()?.target,timeoutMs:600000,
      model:mode==='dsh-agent'?bookAgent(ctx,()=>this.route.getStore()):undefined}
    ctx.on('dispose',async()=>{
      this.updates?.close()
      this.transfers.close()
      try {await Promise.all([this.textProjects?.service.idle(),...[...this.publishers.values()].map(p=>p.publisher.close())])}
      finally {for(const p of this.publishers.values())p.unlock();this.textProjects?.release()}
    })
  }

  // Profile services are optional. Keep development builds and legacy hosts offline.
  updateHost() {
    if(this.mode!=='session')return
    const profile=this.ctx.get('profileContext'),manager=this.ctx.get('pluginManager')
    if(!isAbsolute(profile?.dir??'')||typeof manager?.listBundles!=='function'||typeof manager.installBundle!=='function')return
    try{
      const key=createHash('sha256').update(workspacePathKey(profile.dir)).digest('hex')
      // On older launchers the home-paths peer ships in lockstep with DSH.
      const dsh=profile.runtimeVersion??JSON.parse(readFileSync(
        new URL(import.meta.resolve('@deepseek-ai/dsh-home-paths/package.json')),'utf8')).version
      if(typeof dsh==='string')return {directory:dshHomePath('data',pluginName,'updates',key),
        current:workbenchVersion,dsh,manager,
        busy:()=>this.bookRequests>0||[...this.publishers.values()].some(p=>p.publisher.busy)}
    }catch{return}
  }

  // Only an explicit standalone request takes ownership of the shared text library.
  // The session homepage must never scan or recover projects from other workspaces.
  dispatchText(req) {
    if (!this.textProjects) {
      apiRequest.parse(req)
      if (!this.projectRoot) throw new WorkbenchError('SETUP','未指定文本项目目录。')
      const release=reserveProjects(this.projectRoot)
      try {
        const live=this.engine.live
        const service=new ExecutionService(this.projectRoot,this.mode,
          live ? createModel(request=>this.ctx.llm.stream(request)) : fixtureModel,
          !live || Boolean(process.env.DEEPSEEK_API_KEY?.trim()))
        this.textProjects={service,release}
      } catch (error) {
        release()
        throw error
      }
    }
    return this.textProjects.service.dispatch(req)
  }

  resolveSession(id) {
    if(typeof id!=='string'||!id||id.length>160)throw new WorkbenchError('SESSION','请先打开一个 DSH 会话。')
    const registry=this.ctx.workspaceRegistry
    let workspace
    try{
      const owners=registry.list().filter(w=>w.sessionIds.includes(id))
      if(owners.length!==1||typeof owners[0].id!=='string'||!owners[0].id.trim())throw Error()
      const [entry]=owners
      const modern='environments' in registry||'defaultEnvironmentId' in entry
      // 0.2 filters sessionIds by the stored path and has no header listing.
      // Later hosts also expose indexed headers for sessions that are not live.
      const session=this.ctx.sessions.get(id)
      const header=session?session.header:entry.getSessionHeaders?.().find(h=>h.id===id)
      if((session||modern||entry.getSessionHeaders)&&header?.id!==id)throw Error()
      // Both host generations store physical directories. A link installed
      // since registration must not silently grant access to a different root.
      const environmentId=entry.defaultEnvironmentId
      if(modern&&(typeof environmentId!=='string'||!environmentId.trim()))throw Error()
      const cwd=modern?registry.environments.mainDirectory(environmentId):entry.path
      if(!isAbsolute(cwd)||(process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(cwd)))throw Error()
      const path=realpathSync.native(cwd)
      const stat=lstatSync(cwd,{bigint:true})
      if(relative(cwd,path)!==''||!stat.isDirectory())throw Error()
      accessSync(path,constants.R_OK|constants.W_OK|constants.X_OK)
      // A precondition for this tab only, never an authorization or storage key.
      const binding=fingerprint([id,entry.id,environmentId,workspacePathKey(path),String(stat.dev),String(stat.ino)])
      const sessionCwdDiffers=typeof header?.cwd==='string'&&isAbsolute(header.cwd)&&relative(header.cwd,path)!==''
      workspace={path,name:basename(path),workspaceId:entry.id,environmentId,binding,sessionCwdDiffers}
    }catch{
      throw new WorkbenchError('SESSION','无法确认会话或工作区主目录，请在 DSH 重新选择本机工作区后重开工作台页签。')
    }
    // The Session owns the model choice. Resolving it once at dispatch also
    // pins continuations and batches, even if the user switches chats.
    const agent=this.ctx.agents.get(id)
    const target=agent?.model.current()??this.ctx.agentDefaultModel.currentSelection()
    return {workspace,target:{provider:target.provider,model:target.model},reasoningEffort:target.reasoningEffort}
  }

  dispatchBook(req,session,binding) {
    const base=this.publicationRoot
    if(!base)throw new WorkbenchError('SETUP','请检查 .local/publication.json 和项目目录设置，然后重启工作台。')
    const {workspace,target,reasoningEffort}=this.resolveSession(session)
    if((req.type!=='workspace.v1'||binding!==undefined)&&binding!==workspace.binding)
      throw new WorkbenchError('SESSION','会话或工作区已变化，请核对主目录并重新打开工作台。')
    // A draft check needs no book scan and must not create a publication store.
    if(req.type==='workspace-check.v1')return true
    if(req.type==='template-preview.v1')return previewPage(req.key)
    if(req.type==='visual-part.v1'){
      const result=this.transfers.accept(binding,req)
      if(!result.request)return result
      req=result.request
    }
    const {path}=workspace
    const local=this.mode!=='session'&&relative(join(process.cwd(),'deepseek-harness','default-workspace'),path)===''
    const key=workspacePathKey(path)
    // Keep the established publication store in the original default workspace.
    const dir=local?base:join(base,'workspaces',createHash('sha256').update(key).digest('hex'))
    let pub=this.publishers.get(dir)?.publisher
    if(!pub){
      const worker=fileURLToPath(new URL('./workers/pdf_epub.py',import.meta.url))
      mkdirSync(dir,{recursive:true})
      const unlock=reserveProjects(dir)
      try{
        pub=new PublicationService(dir,worker,this.engine,undefined,path)
        this.publishers.set(dir,{publisher:pub,unlock})
      }catch(error){unlock();throw error}
    }
    const publisher=pub
    return this.route.run({path,session,target,reasoningEffort},()=>{
      if(req.type==='workspace.v1')return {...workspace,live:this.engine.live,...target,books:publisher.index()}
      if(req?.type==='book-material.v1')return publisher.materials(req)
      if(req?.type==='paper.v1')return publisher.paper(req,workspace.binding)
      if(req?.type==='workshop.v1')return publisher.workshop(req)
      if(req?.type==='book-draft.v1')return publisher.prepareDraft(req)
      if(req?.type==='flow.v1')return publisher.books.dispatch(req)
      return req?.type==='studio.v1'?publisher.studio(req):publisher.dispatch(req)
    })
  }

  async run(body) {
    if (this.ctx.invocation?.peer?.principal?.kind !== 'owner') throw Error('仅允许本机所有者操作')
    if (body === 'ping') return JSON.stringify({ready:true,modelService:typeof this.ctx.llm.stream === 'function'})
    if (typeof body !== 'string' || body.length > 250000) throw Error('请求过大，请分块提交。')
    try {
      const raw=JSON.parse(body)
      const envelope=raw?.type==='session.v1'?raw:undefined
      const req=envelope?envelope.body:raw
      const book=['workspace.v1','workspace-check.v1','template-preview.v1','paper.v1','workshop.v1','book-draft.v1','book-material.v1','visual-part.v1','publication.v1','studio.v1','flow.v1'].includes(req?.type)
      if(req?.type==='update.v1'){
        this.updates??=new PluginUpdater(this.updateHost())
        return JSON.stringify({ok:true,data:this.updates.dispatch(req)})
      }
      let data
      if(book){
        if(this.updates?.installing)throw new WorkbenchError('UPDATE','正在安装工作台更新，请稍后重试。')
        this.bookRequests++
        try{data=await this.dispatchBook(req,envelope?.session,envelope?.binding)}
        finally{this.bookRequests--}
      }else data=req?.type==='tools.v1'?tools.dispatch(req):this.dispatchText(req)
      return JSON.stringify({ok:true, data})
    } catch (error) {
      if (error instanceof WorkbenchError) return JSON.stringify({ok:false, code:error.code, message:error.message})
      const input = error instanceof ZodError || error instanceof SyntaxError
      return JSON.stringify({ok:false, code:input ? 'INVALID_INPUT' : 'UNAVAILABLE',
        message:input ? '请检查输入的段数、文字和选区。' : '项目暂不可用，请检查本地文件并重新打开。'})
    }
  }
}

Remote(WorkbenchHost.prototype.run, {
  kind:'method', name:'run',
  addInitializer(init) {init.call(Object.create(WorkbenchHost.prototype))},
})
