import {existsSync,lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {ensure,WorkbenchError} from '../../../contracts/index.ts'
import {workbenchRepository,workbenchSkill} from '../../../contracts/portable.ts'
import {updateRequest,type UpdateStatus} from '../../../contracts/updates.ts'
import {GitHubReleases,type Release} from './github.ts'
import {verifyPlugin} from './package.ts'
import {preference,prepareDirectory,savePreference} from './preferences.ts'

type Bundle={name:string,version?:string,enabled:boolean,installed?:boolean,availability?:string,source?:string,error?:unknown}
type Manager={
  listBundles(options:{names:string[]}):Promise<Bundle[]>
  installBundle(path:string):Promise<{application:string,bundle?:string,version?:string,error?:unknown}>
}
export type UpdateHost={directory:string,current:string,dsh:string,manager:Manager,busy?:()=>boolean}
type Preparation={automatic:boolean,controller:AbortController}
type Prepared={offer:Release,bytes:Buffer,sidebar:string,automatic:boolean}
const sidebarName='dsh-better-sidebar'
const list=(host:UpdateHost)=>host.manager.listBundles({names:[workbenchSkill,sidebarName]})
const unsupported='请在 DSH 插件管理器中核对工作台和 Better Sidebar 的安装状态。'
const failed='DSH 未确认更新成功，请在插件管理器中核对版本。'

// pnpm retains a file: dependency on this path. Never use a transient download
// directory, overwrite a different archive, or write to the loaded plugin.
function stage(directory:string,{archive}:Release,bytes:Buffer){
  const dir=join(directory,archive.hash),path=join(dir,archive.name)
  prepareDirectory(directory)
  prepareDirectory(dir)
  if(!existsSync(path))writeFileSync(path,bytes,{flag:'wx',mode:0o600})
  const stat=lstatSync(path)
  ensure(stat.isFile()&&stat.nlink===1&&stat.size===bytes.length&&readFileSync(path).equals(bytes),
    'UPDATE','本地安装包已变化，已停止更新。')
  return path
}

export class PluginUpdater {
  private readonly host?:UpdateHost
  private readonly feed:GitHubReleases
  private readonly stop=new AbortController()
  private readonly now:()=>number
  private pending?:Promise<void>
  private preparation?:Preparation
  private offer?:Release
  private prepared?:Prepared
  private state:UpdateStatus={enabled:false,phase:'idle'}

  constructor(host?:UpdateHost,feed=new GitHubReleases(),now=Date.now){
    this.host=host
    this.now=now
    this.feed=feed
  }

  get installing(){return this.state.phase==='installing'}

  private get canStart(){
    return !this.stop.signal.aborted&&!this.pending&&!['installed','restart'].includes(this.state.phase)
  }

  private status():UpdateStatus{
    if(this.prepared&&this.host?.busy?.())return {...this.state,phase:'deferred'}
    return {...this.state}
  }

  dispatch(input:unknown):UpdateStatus{
    const request=updateRequest.parse(input)
    if(!this.host)return {enabled:false,phase:'unavailable'}
    const {directory}=this.host
    const pref=preference(directory)
    this.state.enabled=pref.enabled
    if(request.command==='status')return this.status()
    if(request.command==='visit'||request.command==='automatic'){
      const enabled=request.command==='automatic'?request.enabled:pref.enabled
      const now=this.now()
      const due=now<pref.attempted||now-pref.attempted>=86400000
      const checking=this.state.phase==='checking'?this.preparation:undefined
      const adopt=enabled&&!pref.enabled&&!!checking
      const start=enabled&&(!pref.enabled||due)&&this.canStart&&!this.prepared
      if(enabled!==pref.enabled||start)savePreference(directory,enabled,start||adopt?now:0)
      this.state.enabled=enabled
      if(adopt)checking.automatic=true
      if(!enabled&&this.preparation?.automatic){
        this.preparation.controller.abort()
        this.preparation=undefined
        this.pending=undefined
        this.state={enabled:false,phase:'idle'}
      }
      if(!enabled&&this.prepared?.automatic){
        this.offer=this.prepared.offer
        this.prepared=undefined
        this.state.phase='available'
      }
      if(start)this.start(this.host,undefined,true)
      return this.status()
    }
    ensure(this.canStart,'UPDATE','请等待当前更新结束并核对版本。')
    if(request.command==='apply'){
      const ready=this.prepared
      ensure(ready&&request.version===ready.offer.version&&(!ready.automatic||pref.enabled),
        'UPDATE','安装请求已失效，请重新检查更新。')
      if(this.host.busy?.())return this.status()
      this.prepared=undefined
      this.state.phase='installing'
      this.watch(this.install(this.host,ready))
    }else if(request.command==='install'){
      ensure(this.offer&&this.offer.version===request.version,'UPDATE','请先检查更新并核对版本。')
      this.start(this.host,this.offer)
    }else if(request.command==='check')this.start(this.host)
    return this.status()
  }

  idle(){return this.pending}
  close(){this.stop.abort();this.prepared=undefined}

  private start(host:UpdateHost,offer?:Release,automatic=false){
    this.offer=undefined
    this.prepared=undefined
    this.state={enabled:this.state.enabled,phase:offer?'downloading':'checking',latest:offer?.version}
    this.preparation={automatic,controller:new AbortController()}
    this.watch(this.prepare(host,offer,this.preparation))
  }

  private watch(work:Promise<void>){
    const pending=work.catch(error=>{
      if(this.pending!==pending)return
      const fallback=this.state.phase==='installing'?failed:'无法读取更新，请检查网络后重试。'
      this.state.phase='error'
      this.state.message=error instanceof WorkbenchError?error.message:fallback
    }).finally(()=>{
      if(this.pending!==pending)return
      this.pending=undefined
      this.preparation=undefined
    })
    this.pending=pending
  }

  private async prepare(host:UpdateHost,offer:Release|undefined,job:Preparation){
    const signal=AbortSignal.any([this.stop.signal,job.controller.signal])
    if(!offer){
      offer=await this.feed.latest(host.current,signal)
      signal.throwIfAborted()
      this.state.latest=offer?.version
      if(!offer||!job.automatic||!preference(host.directory).enabled){
        this.offer=offer
        this.state.phase=offer?'available':'current'
        return
      }
      this.state.phase='downloading'
    }
    const bytes=await this.feed.download(offer,signal)
    signal.throwIfAborted()
    const before=await list(host)
    signal.throwIfAborted()
    const sidebar=before.find(b=>b.name===sidebarName)
    ensure(sidebar?.enabled&&!sidebar.error&&sidebar.version,'UPDATE',unsupported)
    await verifyPlugin(bytes,offer.version,{dsh:host.dsh,sidebar:sidebar.version})
    signal.throwIfAborted()
    const {automatic}=job
    if(automatic&&!preference(host.directory).enabled){
      this.offer=offer
      this.state.phase='available'
      return
    }
    // Installing can hot-reload every workbench tab. Wait for a visible home
    // screen to request the handoff, even after automatic downloads.
    this.prepared={offer,bytes,sidebar:sidebar.version,automatic}
    this.state.phase='prepared'
  }

  private async install(host:UpdateHost,ready:Prepared){
    const {offer,sidebar,bytes,automatic}=ready
    const now=await list(host)
    const current=now.find(b=>b.name===workbenchSkill),source=current?.source??''
    ensure(current?.enabled&&current.installed&&current.availability==='profile'&&!current.error&&
      current.version===host.current&&source.endsWith('.tgz')&&
      (source.startsWith('file:')||source.startsWith(workbenchRepository+'/releases/download/'))&&
      now.some(b=>b.name===sidebarName&&b.version===sidebar&&b.enabled&&!b.error),'UPDATE',unsupported)
    this.stop.signal.throwIfAborted()
    ensure(!automatic||preference(host.directory).enabled,'UPDATE','已关闭自动更新。')
    if(host.busy?.()){
      this.prepared=ready
      this.state.phase='prepared'
      return
    }
    const path=stage(host.directory,offer,bytes)
    const result=await host.manager.installBundle(path)
    ensure(!result.error&&result.bundle===workbenchSkill&&result.version===offer.version&&
      ['applied','restart-required'].includes(result.application),'UPDATE',failed)
    const installed=(await list(host)).find(b=>b.name===workbenchSkill)
    ensure(installed?.enabled&&!installed.error&&installed.version===offer.version,'UPDATE',failed)
    this.state.phase=result.application==='applied'?'installed':'restart'
  }
}
