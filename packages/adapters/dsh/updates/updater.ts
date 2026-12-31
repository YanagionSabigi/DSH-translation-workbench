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
export type UpdateHost={directory:string,current:string,dsh:string,manager:Manager}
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
  private offer?:Release
  private prepared?:Prepared
  private state:UpdateStatus={enabled:false,phase:'idle'}

  constructor(host?:UpdateHost,feed=new GitHubReleases(),now=Date.now){
    this.host=host
    this.now=now
    this.feed=feed
  }

  dispatch(input:unknown):UpdateStatus{
    const request=updateRequest.parse(input)
    if(!this.host)return {enabled:false,phase:'unavailable'}
    const {directory}=this.host
    const pref=preference(directory)
    this.state.enabled=pref.enabled
    if(request.command==='status')return {...this.state}
    if(request.command==='visit'||request.command==='automatic'){
      const enabled=request.command==='automatic'?request.enabled:pref.enabled
      const now=this.now()
      const due=now<pref.attempted||now-pref.attempted>=86400000
      const start=enabled&&(!pref.enabled||due)&&!this.stop.signal.aborted&&!this.pending&&
        !['installed','restart'].includes(this.state.phase)
      if(enabled!==pref.enabled||start)savePreference(directory,enabled,start?now:0)
      this.state.enabled=enabled
      if(!enabled&&this.prepared?.automatic){
        this.offer=this.prepared.offer
        this.prepared=undefined
        this.state.phase='available'
      }
      if(start)this.start(this.host,undefined,true)
      return {...this.state}
    }
    ensure(!this.stop.signal.aborted&&!this.pending&&!['installed','restart'].includes(this.state.phase),
      'UPDATE','请等待当前更新结束并核对版本。')
    if(request.command==='apply'){
      const ready=this.prepared
      ensure(ready&&request.version===ready.offer.version&&(!ready.automatic||pref.enabled),
        'UPDATE','安装请求已失效，请重新检查更新。')
      this.prepared=undefined
      this.state.phase='installing'
      this.watch(this.install(this.host,ready))
    }else if(request.command==='install'){
      ensure(this.offer&&this.offer.version===request.version,'UPDATE','请先检查更新并核对版本。')
      this.start(this.host,this.offer)
    }else if(request.command==='check')this.start(this.host)
    return {...this.state}
  }

  idle(){return this.pending}
  close(){this.stop.abort();this.prepared=undefined}

  private start(host:UpdateHost,offer?:Release,automatic=false){
    this.offer=undefined
    this.prepared=undefined
    this.state={enabled:this.state.enabled,phase:offer?'downloading':'checking',latest:offer?.version}
    this.watch(this.prepare(host,offer,automatic))
  }

  private watch(work:Promise<void>){
    this.pending=work.catch(error=>{
      const fallback=this.state.phase==='installing'?failed:'无法读取更新，请检查网络后重试。'
      this.state.phase='error'
      this.state.message=error instanceof WorkbenchError?error.message:fallback
    }).finally(()=>{this.pending=undefined})
  }

  private async prepare(host:UpdateHost,offer:Release|undefined,automatic:boolean){
    const signal=this.stop.signal
    if(!offer){
      offer=await this.feed.latest(host.current,signal)
      this.state.latest=offer?.version
      if(!offer||!automatic||!preference(host.directory).enabled){
        this.offer=offer
        this.state.phase=offer?'available':'current'
        return
      }
      this.state.phase='downloading'
    }
    const bytes=await this.feed.download(offer,signal)
    const before=await list(host)
    const sidebar=before.find(b=>b.name===sidebarName)
    ensure(sidebar?.enabled&&!sidebar.error&&sidebar.version,'UPDATE',unsupported)
    await verifyPlugin(bytes,offer.version,{dsh:host.dsh,sidebar:sidebar.version})
    signal.throwIfAborted()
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

  private async install(host:UpdateHost,{offer,sidebar,bytes,automatic}:Prepared){
    const now=await list(host)
    const current=now.find(b=>b.name===workbenchSkill),source=current?.source??''
    ensure(current?.enabled&&current.installed&&current.availability==='profile'&&!current.error&&
      current.version===host.current&&source.endsWith('.tgz')&&
      (source.startsWith('file:')||source.startsWith(workbenchRepository+'/releases/download/'))&&
      now.some(b=>b.name===sidebarName&&b.version===sidebar&&b.enabled&&!b.error),'UPDATE',unsupported)
    this.stop.signal.throwIfAborted()
    ensure(!automatic||preference(host.directory).enabled,'UPDATE','已关闭自动更新。')
    const path=stage(host.directory,offer,bytes)
    const result=await host.manager.installBundle(path)
    ensure(!result.error&&result.bundle===workbenchSkill&&result.version===offer.version&&
      ['applied','restart-required'].includes(result.application),'UPDATE',failed)
    const installed=(await list(host)).find(b=>b.name===workbenchSkill)
    ensure(installed?.enabled&&!installed.error&&installed.version===offer.version,'UPDATE',failed)
    this.state.phase=result.application==='applied'?'installed':'restart'
  }
}
