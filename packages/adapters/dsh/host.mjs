import {Remote, TypertRemoteService} from '@deepseek-ai/dsh-typert-protocol'
import {dshHomePath} from '@deepseek-ai/dsh-home-paths'
import {ZodError} from 'zod'
import {apiRequest,WorkbenchError} from '../../contracts/index.ts'
import {pluginName,serviceName} from './descriptor.mjs'
import {bookAgent} from './book-agent.mjs'
import {createModel,fixtureModel} from './model.ts'
import {reserveProjects} from './ownership.ts'
import {mkdirSync,realpathSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {AsyncLocalStorage} from 'node:async_hooks'
import {isAbsolute,basename,join,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tools} from '../../core/tool-environment.ts'
import {PublicationService} from '../../core/publication.ts'
import {ExecutionService} from './service.ts'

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
    const live=mode!=='fixture'
    this.engine={live,target:()=>this.route.getStore()?.target,timeoutMs:600000,
      model:mode==='dsh-agent'?bookAgent(ctx,()=>this.route.getStore()):undefined}
    ctx.on('dispose',async()=>{
      try {await Promise.all([this.textProjects?.service.idle(),...[...this.publishers.values()].map(p=>p.publisher.close())])}
      finally {for(const p of this.publishers.values())p.unlock();this.textProjects?.release()}
    })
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
    const entry=this.ctx.workspaceRegistry.list().find(w=>w.sessionIds.includes(id))
    const session=this.ctx.sessions.get(id)
    const cwd=entry?.path??session?.header.cwd
    if(!cwd||!isAbsolute(cwd))throw new WorkbenchError('SESSION','当前会话尚未绑定目录，请在 DSH 选择工作区后重开侧栏。')
    const path=realpathSync.native(cwd)
    // The Session owns the model choice. Resolving it once at dispatch also
    // pins continuations and batches, even if the user switches chats.
    const agent=this.ctx.agents.get(id)
    const target=agent?.model.current()??this.ctx.agentDefaultModel.currentSelection()
    return {path,name:basename(path),target:{provider:target.provider,model:target.model},reasoningEffort:target.reasoningEffort}
  }

  dispatchBook(req,session) {
    const base=this.publicationRoot
    if(!base)throw new WorkbenchError('SETUP','请检查 .local/publication.json 和项目目录设置，然后重启工作台。')
    const {path,name,target,reasoningEffort}=this.resolveSession(session)
    const local=this.mode!=='session'&&relative(join(process.cwd(),'deepseek-harness','default-workspace'),path)===''
    const key=process.platform==='win32'?path.toLowerCase():path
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
      if(req?.type==='workspace.v1')return {path,name,live:this.engine.live,...target,books:publisher.index()}
      if(req?.type==='book-material.v1')return publisher.materials(req)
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
      const req=raw?.type==='session.v1'?raw.body:raw
      const data=req?.type==='tools.v1'?tools.dispatch(req):['workspace.v1','book-draft.v1','book-material.v1','publication.v1','studio.v1','flow.v1'].includes(req?.type) ? await this.dispatchBook(req,raw?.type==='session.v1'?raw.session:undefined) : this.dispatchText(req)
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
