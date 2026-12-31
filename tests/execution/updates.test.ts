import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {existsSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import type {TestContext} from 'node:test'
import {PluginUpdater} from '../../packages/adapters/dsh/updates/updater.ts'
import {packTar} from 'modern-tar'
import {verifyPlugin} from '../../packages/adapters/dsh/updates/package.ts'
import {GitHubReleases} from '../../packages/adapters/dsh/updates/github.ts'

const repository='YanagionSabigi/DSH-translation-workbench'
const api='https://api.github.com/repos/'+repository+'/releases/latest'
const name='dsh-translation-workbench'
const version='0.10.0'
const file=name+'-'+version+'.tgz'
const url='https://github.com/'+repository+'/releases/download/v'+version+'/',assetApi='https://api.github.com/repos/'+repository+'/releases/assets/'
const sha=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex')
const signal=new AbortController().signal

function publication(archive=Buffer.from('test')){
  const asset=(name:string,data:Uint8Array)=>({name,browser_download_url:url+name,id:name===file?21:22,
    state:'uploaded',size:data.length,digest:'sha256:'+sha(data)})
  const sums=Buffer.from(sha(archive)+'  '+file+'\n')
  const release={tag_name:'v'+version,draft:false,prerelease:false,
    assets:[asset(file,archive),asset('SHA256SUMS',sums)]}
  return {release,archive,sums}
}

test('checking reads only this public repository and offers complete, newer stable releases',async()=>{
  const {release}=publication()
  const seen:string[]=[]
  const feed=new GitHubReleases(async(input,options)=>{
    seen.push(String(input))
    assert.equal(options?.redirect,'manual')
    assert.equal(options?.credentials,'omit')
    assert.equal(new Headers(options?.headers).has('authorization'),false)
    return Response.json(release)
  })
  assert.equal((await feed.latest('0.9.8',signal))?.version,'0.10.0')
  assert.deepEqual(seen,[api])
  assert.equal(await feed.latest(version,signal),undefined)
  assert.equal(await feed.latest('1.1.0',signal),undefined)
  for(const change of [{draft:true},{prerelease:true},{tag_name:'v1.1.0-rc.1'},
    {tag_name:'v0.10.0/next'},{assets:release.assets.slice(0,1)},{assets:release.assets.concat(release.assets)},
    {assets:[{...release.assets[0],browser_download_url:'https://example.org/other'},release.assets[1]]}]){
    const invalid=new GitHubReleases(async()=>Response.json({...release,...change}))
    await assert.rejects(invalid.latest('0.9.8',signal))
  }
})

function fixture({release,archive,sums}=publication(),redirect='https://release-assets.githubusercontent.com/download?sample=1'){
  const seen:string[]=[]
  const feed=new GitHubReleases(async(input,options)=>{
    const at=String(input)
    seen.push(at)
    assert.equal(options?.redirect,'manual')
    if(at===api)return Response.json(release)
    if(at.startsWith(assetApi))assert.equal(new Headers(options?.headers).get('Accept'),'application/octet-stream')
    if(at===assetApi+22)return new Response(sums)
    if(at===assetApi+21)return new Response(null,{status:302,headers:{location:redirect}})
    if(at===redirect)return new Response(archive)
    throw Error('unexpected request')
  })
  return {seen,feed}
}

test('download follows GitHub asset delivery only and requires matching digest, length and SHA256SUMS',async()=>{
  const {feed}=fixture()
  const offer=await feed.latest('0.9.8',signal)
  assert.ok(offer)
  assert.deepEqual(await feed.download(offer,signal),Buffer.from('test'))
  const {release,archive,sums}=publication()
  for(const change of [{archive:Buffer.from('oops')},{archive:Buffer.from('test!')},
    {sums:Buffer.from('invalid')},{sums:publication(Buffer.from('oops')).sums}]){
    const bad=fixture({release,archive,sums,...change})
    await assert.rejects(bad.feed.download(offer,signal))
  }
  for(const redirect of ['https://example.org/download','http://release-assets.githubusercontent.com/test',
    'https://release-assets.githubusercontent.com:9443/asset','https://user@release-assets.githubusercontent.com/test']){
    const bad=fixture(undefined,redirect)
    await assert.rejects(bad.feed.download(offer,signal))
    assert.equal(bad.seen.includes(redirect),false)
  }
  // Valid GitHub digests for two different builds must not suffice.
  const split=fixture({...publication(Buffer.from('oops')),archive,
    release:{...release,assets:[release.assets[0],publication(Buffer.from('oops')).release.assets[1]]}})
  await assert.rejects(split.feed.download((await split.feed.latest('0.9.8',signal))!,signal))
  assert.ok(!split.seen.includes(assetApi+21))
})

const runtime={dsh:'0.4.1-alpha.1',sidebar:'0.37.0'}
async function bundle(change:Record<string,unknown>={},extra:string[]=[]){
  const manifest={name,version,main:'./host.js',dsh:{manifestVersion:1,bundle:{patch:'./cordis.patch.yml'}},
    engines:{node:'>=24.12.0',dsh:'0.4.0-rc.1 || 0.4.1-alpha.1'},
    peerDependencies:{'dsh-better-sidebar':'^0.37.0'},...change}
  const entries=['package.json','host.js','client.js','typert.js','cordis.patch.yml',...extra].map(path=>{
    const body=Buffer.from(path==='package.json'?JSON.stringify(manifest):'fixture')
    return {header:{name:'package/'+path,size:body.length,type:'file' as const},body}
  })
  return gzipSync(await packTar(entries))
}

test('preflight requires the matching self-contained plugin and compatible DSH, sidebar and Node',async()=>{
  const bytes=await bundle()
  await verifyPlugin(bytes,version,runtime)
  await assert.rejects(verifyPlugin(bytes,version,{...runtime,dsh:'0.4.1'}))
  await assert.rejects(verifyPlugin(bytes,version,{...runtime,sidebar:'0.36.0'}))
  for(const patch of [{name:'another-plugin'},{version:'0.11.0'},{dsh:{}},{engines:{dsh:'*',node:'>=999'}},
    {scripts:{install:'blocked'}},{dependencies:{surprise:'*'}},{peerDependencies:{}}]){
    await assert.rejects(verifyPlugin(await bundle(patch),version,runtime))
  }
  for(const extra of [['package.json'],['../outside'],['node_modules/nested/package.json']]){
    await assert.rejects(verifyPlugin(await bundle({},extra),version,runtime))
  }
  await assert.rejects(verifyPlugin(Buffer.from('broken'),version,runtime))
})

function profile(t:TestContext){
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'workbench-updates-')))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const current='0.9.8',directory=join(root,'updates')
  const plugin={name,version:current,installed:true,enabled:true,availability:'profile',source:'file:/folder/old.tgz'}
  const sidebar={name:'dsh-better-sidebar',version:runtime.sidebar,enabled:true}
  const installed:string[]=[]
  const manager={
    listBundles:async()=>[plugin,sidebar],
    installBundle:async(path:string)=>{
      installed.push(path)
      plugin.version=version
      plugin.source='file:'+path
      return {application:'restart-required',bundle:name,version}
    },
  }
  const host={directory,current,dsh:runtime.dsh,manager}
  return {host,installed,plugin,sidebar}
}

const visit={type:'update.v1',command:'visit'},check={...visit,command:'check'}
const enable={...visit,command:'automatic',enabled:true}
const status={...visit,command:'status'}
const install={...visit,command:'install',version},apply={...visit,command:'apply',version}

test('updates are opt-in, check alone does not install, and the owner can install the checked version once',async t=>{
  const {host,installed}=profile(t)
  const archive=await bundle()
  const {feed,seen}=fixture(publication(archive))
  const updates=new PluginUpdater(host,feed)
  assert.equal(updates.dispatch(visit).enabled,false)
  assert.equal(existsSync(host.directory),false)
  assert.deepEqual(seen,[])
  assert.throws(()=>updates.dispatch({...check,url:'https://example.org'}))
  assert.throws(()=>updates.dispatch(install))
  assert.equal(updates.dispatch(check).phase,'checking')
  await updates.idle()
  assert.equal(updates.dispatch(status).latest,version)
  assert.deepEqual(seen,[api])
  assert.equal(installed.length,0)
  assert.throws(()=>updates.dispatch({...install,version:'9.9.9'}))
  updates.dispatch(install)
  await updates.idle()
  assert.equal(updates.dispatch(visit).phase,'prepared')
  assert.equal(installed.length,0)
  assert.throws(()=>updates.dispatch({...apply,version:'99.0.0'}))
  updates.dispatch(apply)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'restart')
  assert.equal(installed.length,1)
  assert.deepEqual(readFileSync(installed[0]),archive)
  assert.ok(installed[0].startsWith(host.directory))
})

test('enabling installs now, shares one attempt across tabs and persists the 24-hour interval by profile',async t=>{
  const {host,installed}=profile(t)
  let now=Date.now()
  const {feed,seen}=fixture(publication(await bundle()))
  const open=()=>new PluginUpdater(host,feed,()=>now)
  let updates=open()
  assert.equal(updates.dispatch(enable).enabled,true)
  for(let n=0;n<5;n++)updates.dispatch(visit)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'prepared')
  assert.equal(installed.length,0)
  updates.dispatch(apply)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'restart')
  assert.equal(installed.length,1)
  updates.close()
  host.current=version
  updates=open()
  now+=23*3600000
  assert.equal(updates.dispatch(visit).enabled,true)
  assert.equal(seen.filter(u=>u===api).length,1)
  now+=3600000
  updates.dispatch(visit)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'current')
  assert.equal(seen.filter(u=>u===api).length,2)
  assert.equal(installed.length,1)
  updates.dispatch({...enable,enabled:false})
  updates.close()
  now+=2*86400000
  assert.equal(open().dispatch(visit).enabled,false)
  assert.equal(seen.filter(u=>u===api).length,2)
})

test('switching on while a manual check is in flight reuses that check for the automatic download',async t=>{
  const {host}=profile(t)
  const {feed,seen}=fixture(publication(await bundle()))
  const updates=new PluginUpdater(host,feed)
  updates.dispatch(check)
  updates.dispatch(enable)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'prepared')
  assert.equal(new PluginUpdater(host,feed).dispatch(visit).phase,'idle')
  assert.equal(seen.filter(url=>url===api).length,1)
})

test('switching off during the checksum request aborts the automatic operation before the archive request',async t=>{
  const {host,installed}=profile(t)
  const {release,sums}=publication(await bundle())
  let paused!:()=>void,resume!:()=>void,downloadSignal:AbortSignal|null|undefined
  const reading=new Promise<void>(r=>{paused=r}),releaseResponse=new Promise<void>(r=>{resume=r})
  const seen:string[]=[]
  const updates=new PluginUpdater(host,new GitHubReleases(async(url,options)=>{
    seen.push(String(url))
    if(url===api)return Response.json(release)
    downloadSignal=options?.signal
    paused()
    await releaseResponse
    return new Response(sums)
  }))
  updates.dispatch(enable)
  await reading
  const finished=updates.idle()
  updates.dispatch({...enable,enabled:false})
  resume()
  await finished
  assert.deepEqual(seen,[api,assetApi+22])
  assert.equal(downloadSignal?.aborted,true)
  assert.equal(updates.dispatch(status).phase,'idle')
  assert.equal(installed.length,0)
  updates.dispatch(check)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'available')
})

test('a cancelled request settling late cannot overwrite a fresh check or abort a manual installation',async t=>{
  const {host,installed}=profile(t)
  const {release,sums,archive}=publication(await bundle())
  let checks=0,resume!:()=>void
  const first=new Promise<void>(r=>{resume=r})
  const updates=new PluginUpdater(host,new GitHubReleases(async url=>{
    if(url===api){
      if(++checks===1)await first
      return Response.json(release)
    }
    return new Response(url===assetApi+22?sums:archive)
  }))
  updates.dispatch(enable)
  const cancelled=updates.idle()
  updates.dispatch({...enable,enabled:false})
  updates.dispatch(check)
  await updates.idle()
  resume()
  await cancelled
  assert.equal(updates.dispatch(status).phase,'available')
  updates.dispatch(install)
  updates.dispatch({...enable,enabled:false})
  await updates.idle()
  updates.dispatch(apply)
  await updates.idle()
  assert.equal(installed.length,1)
})

test('background extraction defers handoff and is checked again after the asynchronous profile lookup',async t=>{
  const {host,installed}=profile(t)
  let busy=true
  const {feed,seen}=fixture(publication(await bundle()))
  const updates=new PluginUpdater({...host,busy:()=>busy},feed)
  updates.dispatch(enable)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'deferred')
  assert.equal(updates.dispatch(apply).phase,'deferred')
  busy=false
  assert.equal(updates.dispatch(status).phase,'prepared')
  updates.dispatch(apply)
  busy=true
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'deferred')
  assert.deepEqual(installed,[])
  busy=false
  updates.dispatch(apply)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'restart')
  assert.equal(installed.length,1)
  assert.equal(seen.filter(url=>url===assetApi+21).length,1)
})

test('turning off automatic updates before handoff cancels the pending install',async t=>{
  const {host,installed}=profile(t)
  const {feed}=fixture(publication(await bundle()))
  const updates=new PluginUpdater(host,feed)
  updates.dispatch(enable)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'prepared')
  assert.equal(updates.dispatch({...enable,enabled:false}).phase,'available')
  assert.throws(()=>updates.dispatch(apply))
  assert.equal(installed.length,0)
})

test('a network failure is retryable and a failed manager result is never shown as success',async t=>{
  const {host,installed}=profile(t)
  const data=publication(await bundle())
  let offline=true
  const feed=new GitHubReleases(async url=>{
    if(offline)throw Error('private connection details')
    if(url===api)return Response.json(data.release)
    return new Response(url===assetApi+21?data.archive:data.sums)
  })
  const updates=new PluginUpdater(host,feed)
  updates.dispatch(enable)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'error')
  assert.doesNotMatch(JSON.stringify(updates.dispatch(status)),/private/)
  assert.equal(installed.length,0)
  offline=false
  updates.dispatch(check)
  await updates.idle()
  updates.dispatch(install)
  await updates.idle()
  host.manager.installBundle=async()=>({application:'failed',bundle:name,version})
  updates.dispatch(apply)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'error')
  assert.match(updates.dispatch(status).message!,/插件管理器/)
  updates.dispatch(check)
  await updates.idle()
  assert.equal(updates.dispatch(status).phase,'available')
})

test('a changed profile, local source checkout or changed sidebar cannot be overwritten during handoff',async t=>{
  const data=publication(await bundle())
  for(const change of ['version','source','enabled','sidebar']){
    const {host,installed,plugin,sidebar}=profile(t)
    const updates=new PluginUpdater(host,fixture(data).feed)
    updates.dispatch(enable)
    await updates.idle()
    if(change==='version')plugin.version='2.0.0'
    if(change==='source')plugin.source='link:/dev'
    if(change==='enabled')plugin.enabled=false
    if(change==='sidebar')sidebar.version='0.36.0'
    updates.dispatch(apply)
    await updates.idle()
    assert.equal(updates.dispatch(status).phase,'error')
    assert.equal(installed.length,0)
  }
})

test('an incompatible or damaged package never reaches DSH',async t=>{
  const corrupt=publication(await bundle())
  corrupt.archive[10]^=1
  for(const data of [corrupt,publication(await bundle({name:'other-plugin'})),publication(await bundle({engines:{dsh:'0.3.1',node:'*'}}))]){
    const {host,installed}=profile(t)
    const updates=new PluginUpdater(host,fixture(data).feed)
    updates.dispatch(enable)
    await updates.idle()
    assert.equal(updates.dispatch(status).phase,'error')
    assert.throws(()=>updates.dispatch(apply))
    assert.equal(installed.length,0)
  }
})
