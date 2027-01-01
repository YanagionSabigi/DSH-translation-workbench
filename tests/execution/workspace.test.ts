import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test,type TestContext} from 'node:test'

// Exercise the real owner RPC and publication store without installing a DSH
// runtime in the source tree. Only the three host-provided imports are doubles.
const hostModules=new Map([
  ['@deepseek-ai/dsh-typert-protocol','export class TypertRemoteService {constructor(ctx){this.ctx=ctx}};export function Remote(){}'],
  ['@deepseek-ai/dsh-home-paths','export function dshHomePath(){throw Error("unexpected global home")}'],
  ['@deepseek-ai/dsh-llm','export function createUserMessage(){throw Error("no model")}'],
])
const hooks=registerHooks({resolve(name,context,next){
  const source=hostModules.get(name)
  return source?{shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(source)}:next(name,context)
}})
const hostUrl=new URL('../../packages/adapters/dsh/host.mjs',import.meta.url)
const {default:WorkbenchHost}=await import(hostUrl.href).finally(()=>hooks.deregister())

type Entry={id:string,defaultEnvironmentId?:string,path?:string,sessionIds:string[],getSessionHeaders?:()=>{id:string}[]}
type Registry={list:()=>Entry[],environments?:{mainDirectory:(id:string)=>string|undefined}}
function fixture(t:TestContext){
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'dsh-workspace-')))
  const a=join(root,'A'),b=join(root,'B')
  for(const dir of [a,b])mkdirSync(dir)
  const entry:Entry={id:'book',defaultEnvironmentId:'env',sessionIds:['s']}
  const directories=[b,a]
  const registry:Registry={
    list:()=>[entry],
    environments:{mainDirectory:(id:string)=>id==='env'?directories[0]:undefined},
  }
  let close:()=>Promise<void>
  const ctx={
    invocation:{peer:{principal:{kind:'owner'}}},
    workspaceRegistry:registry,
    sessions:{get:(id:string):{header:{id:string,cwd:string}}|undefined=>({header:{id,cwd:a}})},
    agents:{get:()=>undefined},
    agentDefaultModel:{currentSelection:()=>({provider:'fixture',model:'offline'})},
    on:(_:string,dispose:typeof close)=>{close=dispose},
  }
  function start():{run:(body:string)=>Promise<string>}{
    const previous=process.env
    process.env={...previous,WORKBENCH_MODE:'fixture',WORKBENCH_PUBLICATION_DIR:join(root,'publication')}
    try{return new WorkbenchHost(ctx)}finally{process.env=previous}
  }
  let host=start()
  async function restart(){await close();host=start()}
  t.after(async()=>{await close();rmSync(root,{recursive:true,force:true})})
  async function run(body:object,binding?:string,session='s'){
    return JSON.parse(await host.run(JSON.stringify({type:'session.v1',session,binding,body})))
  }
  return {root,a,b,entry,ctx,registry,directories,run,restart,info:()=>run({type:'workspace.v1'})}
}

test('plugin updates require the owner and remain offline for unsupported hosts without opening any book',async t=>{
  const {root,ctx,run}=fixture(t)
  const visit={type:'update.v1',command:'visit'}
  ctx.invocation.peer.principal.kind='guest'
  await assert.rejects(run(visit),/所有者/)
  ctx.invocation.peer.principal.kind='owner'
  assert.deepEqual((await run(visit)).data,{enabled:false,phase:'unavailable'})
  assert.equal((await run({...visit,path:'other.tgz'})).ok,false)
  assert.deepEqual(readdirSync(root).sort(),['A','B'])
})

test('0.4 uses the owning workspace main directory B even when the session started in A and still lists A',async t=>{
  const {a,b,info,directories}=fixture(t)
  const reply=await info()
  assert.equal(reply.ok,true,reply.message)
  assert.equal(reply.data.path,b)
  assert.equal(reply.data.sessionCwdDiffers,true)
  assert.ok(!Object.values(reply.data).includes(a),'old cwd stays private')
  directories.reverse()
  assert.equal((await info()).data.sessionCwdDiffers,false)
})

test('invalid 0.4 environments do not open a store or fall back to a stale path, cwd or secondary directory',async t=>{
  const {a,b,root,entry,registry,directories,info}=fixture(t)
  entry.path=a
  const file=join(root,'file'),link=join(root,'link')
  writeFileSync(file,'synthetic')
  symlinkSync(b,link,'junction')
  async function blocked(reason:string){
    const reply=await info()
    assert.equal(reply.code,'SESSION',reason)
    assert.match(reply.message,/工作区/)
    assert.ok(!reply.message.includes(root))
    assert.equal(existsSync(join(root,'publication')),false)
    assert.deepEqual(readdirSync(a),[])
  }
  for(const path of ['', 'relative',join(root,'missing'),file,link]){
    directories[0]=path
    await blocked(path)
  }
  registry.environments!.mainDirectory=()=>{throw Error(root)}
  await blocked('deleted environment')
  delete registry.environments
  await blocked('missing environments service')
  registry.environments={mainDirectory:()=>b}
  delete entry.defaultEnvironmentId
  await blocked('missing default environment id')
})

test('only the owner with one unambiguous session membership can open a book workspace',async t=>{
  const {a,b,entry,registry,root,ctx,info}=fixture(t)
  const principal=ctx.invocation.peer.principal
  principal.kind='guest'
  await assert.rejects(info,/所有者/)
  principal.kind='owner'
  registry.list=()=>[]
  assert.equal((await info()).code,'SESSION','unattached session with old cwd')
  registry.list=()=>[entry,{...entry,id:'other'}]
  assert.equal((await info()).code,'SESSION','multiple owners')
  registry.list=()=>[entry]
  ctx.sessions.get=()=>({header:{id:'different',cwd:a}})
  assert.equal((await info()).code,'SESSION','wrong live header')
  ctx.sessions.get=()=>undefined
  assert.equal((await info()).code,'SESSION','missing session')
  assert.equal(existsSync(join(root,'publication')),false)
  entry.getSessionHeaders=()=>[{id:'s'}]
  assert.equal((await info()).data.path,b,'persisted session without live agent')
})

test('0.2 can reopen a stored session using its path-validated membership without a header listing API',async t=>{
  const {a,registry,entry,ctx,info}=fixture(t)
  delete registry.environments
  delete entry.defaultEnvironmentId
  entry.path=a
  ctx.sessions.get=()=>undefined
  const saved=await info()
  assert.equal(saved.ok,true,saved.message)
  assert.equal(saved.data.path,a)
  entry.sessionIds=[]
  assert.equal((await info()).code,'SESSION')
})

const create=()=>({type:'flow.v1',command:'create',id:randomUUID(),mode:'quick',
  input:{kind:'text',title:'一条小船',text:'A synthetic boat.'}})

test('a stale or missing binding cannot redirect book requests, even to a workspace sharing the same root',async t=>{
  const {root,a,b,entry,registry,directories,run,info}=fixture(t)
  const original=(await info()).data
  const rejected=async (reason:string,session='s')=>{
    const result=await run(create(),original.binding,session)
    assert.equal(result.code,'SESSION',reason)
    assert.match(result.message,/工作区/)
  }
  assert.equal((await run(create())).code,'SESSION','missing binding')
  assert.equal(original.workspaceId,'book')
  assert.equal(original.environmentId,'env')
  entry.sessionIds.push('other')
  await rejected('different session','other')
  entry.id='new'
  await rejected('new workspace, same path')
  entry.id='book'
  registry.environments!.mainDirectory=()=>directories[0]
  entry.defaultEnvironmentId='another'
  await rejected('new environment, same path')
  entry.defaultEnvironmentId='env'
  directories.reverse()
  await rejected('same workspace, new main directory')
  assert.equal((await run({type:'workspace.v1'},original.binding)).code,'SESSION','background poll')
  assert.equal(readdirSync(join(root,'publication','workspaces')).length,1,'no new store')
  assert.deepEqual(readdirSync(a),[])
  assert.deepEqual(readdirSync(b),[])
  const current=(await info()).data
  assert.equal(current.path,a)
  assert.equal((await run(create(),current.binding)).ok,true)
  assert.deepEqual(readdirSync(b),[])
})

test('0.2/0.3 path-based history follows the physical book root across 0.4 workspace ids, not the display name',async t=>{
  const {root,a,b,entry,registry,directories,run,restart,info}=fixture(t)
  const same=join(a,'B')
  mkdirSync(same)
  const environments=registry.environments
  delete registry.environments
  delete entry.defaultEnvironmentId
  entry.path=b
  const old=(await info()).data
  assert.equal(old.path,b)
  const book=create()
  const saved=await run(book,old.binding)
  assert.equal(saved.ok,true,saved.message)
  const key=process.platform==='win32'?b.toLowerCase():b
  const legacy=join(root,'publication','workspaces',createHash('sha256').update(key).digest('hex'))
  assert.ok(existsSync(join(legacy,'publication.sqlite')))
  const list=async()=>{
    const space=(await info()).data
    const response=await run({type:'flow.v1',command:'list'},space.binding)
    assert.equal(response.ok,true,response.message)
    return response.data.map((row:{id:string})=>row.id)
  }
  registry.environments=environments
  delete entry.path
  entry.defaultEnvironmentId='env'
  await restart()
  assert.deepEqual(await list(),[book.id])
  entry.id='shared'
  if(process.platform==='win32')directories[0]=b.toLowerCase()
  assert.deepEqual(await list(),[book.id])
  directories[0]=same
  assert.deepEqual(await list(),[])
  const other=create()
  assert.equal((await run(other,(await info()).data.binding)).ok,true)
  assert.deepEqual(await list(),[other.id])
  directories[0]=b
  await restart()
  assert.deepEqual(await list(),[book.id])
  const reopened=await run({type:'flow.v1',command:'open',id:book.id},(await info()).data.binding)
  assert.equal(reopened.data.revision,saved.data.revision)
})

test('two owners of the same main directory share history but cannot share binding proofs',async t=>{
  const {b,entry,registry,run,info}=fixture(t)
  registry.list=()=>[entry,{...entry,id:'other',defaultEnvironmentId:'second',sessionIds:['another']}]
  registry.environments!.mainDirectory=()=>b
  const first=(await info()).data
  const second=(await run({type:'workspace.v1'},undefined,'another')).data
  assert.notEqual(first.binding,second.binding)
  const book=create()
  assert.equal((await run(book,first.binding,'another')).code,'SESSION')
  assert.equal((await run(book,first.binding)).ok,true)
  const open=await run({type:'flow.v1',command:'open',id:book.id},second.binding,'another')
  assert.equal(open.ok,true,open.message)
  assert.equal(open.data.id,book.id)
})

test('only B receives the synthetic manuscript and replacing B on disk invalidates the open tab',async t=>{
  const {root,a,b,run,info}=fixture(t)
  const original=join(a,'翻译项目','一条小船','源文件')
  mkdirSync(original,{recursive:true})
  const source=join(original,'source.txt')
  writeFileSync(source,'Keep the original.')
  const {binding}=(await info()).data
  const confirm={type:'workspace-check.v1'}
  const paper={type:'paper.v1',command:'begin',id:randomUUID(),identifier:'invalid'}
  assert.equal((await run(paper)).code,'SESSION')
  assert.equal((await run(paper,binding)).code,'PAPER_ID')
  assert.equal((await run(confirm,binding)).data,true)
  assert.equal((await run(confirm)).code,'SESSION')
  const book=create()
  const saved=await run(book,binding)
  assert.equal(saved.ok,true,saved.message)
  const draft={type:'book-draft.v1',source:{kind:'book',id:book.id,revision:saved.data.revision}}
  const prepared=await run(draft,binding)
  assert.equal(prepared.ok,true,prepared.message)
  assert.equal(readFileSync(join(b,'翻译项目','一条小船','源文件','一条小船.txt'),'utf8'),book.input.text)
  renameSync(b,join(root,'old-B'))
  assert.equal((await run(confirm,binding)).code,'SESSION')
  assert.equal(existsSync(b),false)
  mkdirSync(b)
  assert.equal((await run(draft,binding)).code,'SESSION')
  assert.deepEqual(readdirSync(b),[])
  assert.deepEqual(readdirSync(join(a,'翻译项目')),['一条小船'])
  assert.equal(readFileSync(source,'utf8'),'Keep the original.')
})
