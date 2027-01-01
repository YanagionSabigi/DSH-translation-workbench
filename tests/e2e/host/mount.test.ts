import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mountTab,tabSession} from '../../../packages/adapters/dsh/mount.ts'
import {createClient} from '../../../packages/adapters/dsh/bridge.ts'

test('T01 a disposable single-instance tab can be mounted again', () => {
  const tabs = new Set<string>()
  const sidebar = {registerTab(tab: {id: string, single: boolean}) {
    assert.equal(tab.single, true)
    assert(!tabs.has(tab.id))
    tabs.add(tab.id)
    return () => {tabs.delete(tab.id)}
  }}
  for (let i = 0; i < 2; i++) {
    const dispose = mountTab(sidebar, () => null)
    assert.deepEqual([...tabs], ['dsh-translation-workbench'])
    dispose()
    assert.equal(tabs.size, 0)
  }
})

test('parallel home requests and later book operations stay on the workspace the tab originally opened',async()=>{
  const calls:{session:string,binding?:string,type:string}[]=[]
  const run=async(raw:string)=>{
    const {session,binding,body:{type}}=JSON.parse(raw)
    calls.push({session,binding,type})
    const data=type==='workspace.v1'?{binding:'initial',path:'/book',workspaceId:'book'}:[]
    return {ok:true,value:JSON.stringify({ok:true,data})}
  }
  const client=createClient(run,{id:'one',draft:()=>'blocked'})
  await Promise.all([client.flow!({command:'list'}),client.publication!({command:'list'}),client.session!.info()])
  await client.session!.info()
  assert.deepEqual(calls[0],{session:'one',binding:undefined,type:'workspace.v1'})
  assert.deepEqual(calls.slice(1).map(c=>c.type).sort(),['flow.v1','publication.v1','workspace.v1'])
  assert.ok(calls.slice(1).every(c=>c.binding==='initial'&&c.session==='one'))
})

function panel(pause?:Promise<void>,path='/B'){
  const calls:unknown[]=[]
  const space={workspaceId:'book',environmentId:'env',binding:'initial',path}
  const entry={workspaceId:'book',sessionIds:['one'],defaultEnvironmentId:'env',path}
  const resource={kind:'dir',path}
  const current={sessionId:'one',visible:true,binding:{sessionId:'one'},valid:true,revision:1,state:'idle'}
  const unavailable=new Set<string>()
  const tab=tabSession('one',()=>({
    visible:current.visible,activeId:current.sessionId,
    sessions:{binding:()=>current.binding,list:{getSnapshot:()=>({byId:{one:{blank:true}}})}},
    workspaces:{list:{getSnapshot:()=>({items:[entry],state:current.state})},
      unavailableDirectories:{getSnapshot:()=>unavailable},environments:{getSnapshot:()=>[
      {environmentId:'env',resources:[resource,{kind:'dir',path:'/A'}]},
    ]}},
    input:{for:()=>({state:{getSnapshot:()=>({draftRev:current.revision})}}),requestDraftInitialization(binding,options){
      calls.push([binding,options])
      return options.whenDraftExists==='keep'?'preserved':'applied'
    }},
  }))
  const client=createClient(async raw=>{
    const {body:{type},binding}=JSON.parse(raw)
    if(type==='book-draft.v1'||type==='workspace-check.v1')await pause
    const data=type==='workspace-check.v1'?binding===space.binding:space
    return {ok:true,value:JSON.stringify(current.valid?{ok:true,data}:
      {ok:false,code:'SESSION',message:'请重选工作区'})}
  },tab)
  return {session:client.session!,current,entry,resource,unavailable,space,calls}
}

test('a tab may only keep, append or replace drafts in its visible, unchanged session and main directory',async()=>{
  for(const change of ['hidden','switched','rebound','moved','reordered','removed','invalid','loading','unavailable']){
    const {session,current,entry,resource,calls,unavailable}=panel()
    assert.equal(await session.draft('early'),'blocked')
    await session.info()
    assert.equal(await session.draft('keep'),'preserved')
    assert.deepEqual(calls,[[current.binding,{prompt:'keep',whenDraftExists:'keep'}]])
    if(change==='hidden')current.visible=false
    if(change==='switched')current.sessionId='two'
    if(change==='rebound')current.binding={sessionId:'one'}
    if(change==='moved')entry.workspaceId='other'
    if(change==='reordered')resource.path='/A'
    if(change==='removed')entry.sessionIds=[]
    if(change==='loading')current.state='loading'
    if(change==='unavailable')unavailable.add('/B')
    if(change==='invalid'){
      current.valid=false
      await assert.rejects(session.info(),/工作区/)
    }
    for(const policy of ['keep','append','replace'] as const)
      assert.equal(await session.draft('never',policy),'blocked',change)
    assert.equal(calls.length,1,change)
  }
})

const attachment={kind:'book',id:'book',revision:4} as const
const uploadMeta={command:'begin',size:8,sha256:'a'.repeat(64)} as const
function uploading(){
  let current=true
  const calls:string[]=[]
  const gate=Promise.withResolvers<void>()
  const client=createClient(async raw=>{
    const {session,binding,body}=JSON.parse(raw)
    assert.equal(session,'original')
    const reply=(data:unknown)=>({ok:true,value:JSON.stringify({ok:true,data})})
    if(body.type==='workspace.v1')return reply({binding:'pinned',workspaceId:'book',path:'/book'})
    assert.equal(binding,'pinned')
    const action=body.action??body
    calls.push(action.command)
    if(body.action)assert.deepEqual(body.source,attachment)
    if(action.command==='begin'){
      await gate.promise
      return reply(body.type==='paper.v1'?{state:'pdf'}:body.action?{id:'file'}:{id:action.id,state:'uploading'})
    }
    if(body.type==='paper.v1'){
      assert.equal(action.id,'paper')
      return reply({state:action.command==='save'?'saved':'cancelled'})
    }
    assert.equal(action.id,body.action?'file':'pdf')
    return reply({cancelled:true})
  },{id:'original',draft:()=>'blocked',workspace:{
    bind:()=>{},check:()=>current,invalidate:()=>{current=false},draftRevision:()=>0,
  }})
  const material=client.session!.materials,pdf=client.publication!
  return {calls,gate,hide:()=>{current=false},material,pdf,paper:client.session!.paper!,open:()=>client.session!.info(),
    begin:(kind:string)=>kind==='paper'?client.session!.paper!({command:'begin',id:'paper',identifier:'2201.00012'}):kind==='attachment'?material(attachment,{...uploadMeta,kind:'txt'}):
      pdf({...uploadMeta,id:'pdf',name:'source.pdf'})}
}

test('closing the tab during begin cleans up the acknowledged upload before rejecting its late result',async()=>{
  for(const kind of ['attachment','pdf','paper']){
    const u=uploading()
    await u.open()
    const late=u.begin(kind)
    assert.deepEqual(u.calls,['begin'])
    u.hide()
    u.gate.resolve()
    await assert.rejects(late,/会话/)
    assert.deepEqual(u.calls,['begin','cancel'],kind)
  }
})

test('a hidden tab may only abandon its own unfinished paper and cannot save a late result',async()=>{
  for(const saved of [false,true]){
    const u=uploading()
    u.gate.resolve()
    await u.begin('paper')
    if(saved)await u.paper({command:'save',id:'paper'})
    u.hide()
    for(const command of ['poll','save'] as const)await assert.rejects(u.paper({command,id:'paper'}),/会话/)
    await assert.rejects(u.paper({command:'cancel',id:'other'}),/会话/)
    await assert.rejects(u.paper({command:'cancel',id:'paper'}),/会话/)
    await assert.rejects(u.paper({command:'cancel',id:'paper'}),/会话/)
    assert.deepEqual(u.calls,['begin',saved?'save':'cancel'])
  }
})

test('after switching sessions only a matching pending upload can be cancelled on its original binding',async()=>{
  const u=uploading()
  u.gate.resolve()
  await u.begin('attachment')
  await u.begin('pdf')
  u.hide()
  await assert.rejects(u.material({...attachment,revision:5},{command:'cancel',id:'file'}),/会话/)
  await assert.rejects(u.material(attachment,{command:'cancel',id:'pdf'}),/会话/)
  await assert.rejects(u.pdf({command:'cancel',id:'other'}),/会话/)
  await assert.rejects(u.pdf({command:'append',id:'pdf',data:'YQ==',offset:0}),/会话/)
  await assert.rejects(u.material(attachment,{command:'finish',id:'file'}),/会话/)
  assert.deepEqual(u.calls,['begin','begin'])
  // Deliver the cleanup, but never return a stale response to the hidden tab.
  await assert.rejects(u.material(attachment,{command:'cancel',id:'file'}),/会话/)
  await assert.rejects(u.pdf({command:'cancel',id:'pdf'}),/会话/)
  await assert.rejects(u.material(attachment,{command:'cancel',id:'file'}),/会话/)
  await assert.rejects(u.pdf({command:'cancel',id:'pdf'}),/会话/)
  assert.deepEqual(u.calls,['begin','begin','cancel','cancel'])
})

test('completed transfers cannot be cancelled by a hidden client',async()=>{
  const u=uploading()
  u.gate.resolve()
  await u.begin('attachment')
  await u.begin('pdf')
  await u.material(attachment,{command:'finish',id:'file'})
  await u.pdf({command:'inspect',id:'pdf'})
  u.hide()
  await assert.rejects(u.material(attachment,{command:'cancel',id:'file'}),/会话/)
  await assert.rejects(u.pdf({command:'cancel',id:'pdf'}),/会话/)
  assert.deepEqual(u.calls,['begin','begin','finish','inspect'])
})

test('browser book preferences share a physical root across tabs without exposing its path',async()=>{
  async function keyFor(path:string){
    const {session}=panel(undefined,path)
    assert.equal(session.bookRootKey,undefined)
    await session.info()
    assert.match(session.bookRootKey??'',/^[a-f0-9]{64}$/)
    return session.bookRootKey
  }
  assert.equal(await keyFor('D:/Books/Main'),await keyFor('d:/books/main'))
  assert.notEqual(await keyFor('/Books/Main'),await keyFor('/Other/Main'))
  assert.notEqual(await keyFor('/Books/Main'),await keyFor('/books/main'))
})

test('a changed workspace cannot be adopted between opening the tab and receiving its first reply',async()=>{
  const {session,entry,resource,space,calls}=panel()
  entry.path=resource.path=space.path='/A'
  await assert.rejects(session.info(),/主目录/)
  assert.equal(await session.draft('late'),'blocked')
  assert.deepEqual(calls,[])
})

test('a late preparation cannot deliver a prompt to the previous or the new chat',async()=>{
  const gate=Promise.withResolvers<void>()
  const {session,current,calls}=panel(gate.promise)
  await session.info()
  const operation=session.prepare({source:{kind:'indexed',id:'a'.repeat(64)}}).then(()=>session.draft('late'))
  current.sessionId='two'
  gate.resolve()
  await assert.rejects(operation,/会话/)
  assert.deepEqual(calls,[])
})

test('Windows drive paths tolerate the stored casing of the same main directory, POSIX names remain distinct',async()=>{
  for(const path of ['D:\\Shelf\\Book','/Shelf/Book']){
    const {session,entry,resource,calls}=panel(undefined,path)
    entry.path=resource.path=path.toLowerCase()
    if(path.startsWith('/')){
      await assert.rejects(session.info(),/主目录/)
      assert.deepEqual(calls,[])
    }else{
      await session.info()
      assert.equal(await session.draft('ok'),'preserved')
    }
  }
})

test('a detected change of main directory requires reopening even after the old path returns',async()=>{
  const {session,resource,calls}=panel()
  await session.info()
  resource.path='/A'
  assert.equal(await session.draft('old','replace'),'blocked')
  resource.path='/B'
  assert.equal(await session.draft('old','replace'),'blocked')
  await assert.rejects(session.info(),/重新打开/)
  assert.deepEqual(calls,[])
})

test('a missing directory blocks a draft immediately, before the next home refresh',async()=>{
  for(const policy of ['keep','append','replace'] as const){
    const {session,current,calls}=panel()
    await session.info()
    current.valid=false
    assert.equal(await session.draft('new',policy),'blocked')
    assert.deepEqual(calls,[])
  }
})

test('a delayed confirmation cannot overwrite new typing or outlive a dismissed offer',async()=>{
  for(const change of ['typing','closed','switched','unchanged']){
    const gate=Promise.withResolvers<void>(),cancel=new AbortController()
    const {session,current,calls}=panel(gate.promise)
    await session.info()
    const result=session.draft('new','replace',cancel.signal)
    if(change==='typing')current.revision++
    if(change==='closed')cancel.abort()
    if(change==='switched')current.sessionId='two'
    gate.resolve()
    assert.equal(await result,change==='unchanged'?'applied':'blocked',change)
    assert.equal(calls.length,change==='unchanged'?1:0)
  }
})
