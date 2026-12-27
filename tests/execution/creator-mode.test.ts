import assert from 'node:assert/strict'
import {test} from 'node:test'
import {creatorMode} from '../../packages/adapters/dsh/creator-mode.ts'

type Host=ReturnType<Parameters<typeof creatorMode>[1]>
const prompt='工具需求'
function fixture(blank=true,preset='standard'){
  const calls:unknown[]=[]
  const ctl=new AbortController()
  const byId={
    source:{blank,projectionValues:{agentPreset:preset}},
    next:{blank:true,projectionValues:{agentPreset:'cordis'}},
  }
  const bindings=new Map([['source',{sessionId:'source'}],['next',{sessionId:'next'}]])
  const items=[{workspaceId:'other',path:'/A',sessionIds:['unrelated']},{workspaceId:'book',path:'/B',sessionIds:['source','next']}]
  const host:Host={
    sessions:{binding:id=>bindings.get(id),list:{getSnapshot:()=>({byId})}},
    workspaces:{list:{getSnapshot:()=>({items})}},
    input:{requestDraftInitialization(binding,options){
      calls.push(['draft',binding,options])
      return 'applied'
    }},
    presets:{async select(id,preset){
      calls.push(['select',id,preset])
      byId.source.projectionValues.agentPreset=preset
      return {ok:true,value:preset}
    }},
    navigation:{async openWorkspace(id,beforeOpen,options){
      calls.push(['open',id,options])
      beforeOpen('next')
      calls.push('navigated')
    }},
  }
  const mode=creatorMode('source',()=>host)
  return {host,calls,ctl,mode,byId,items,bindings,
    run:(route:'new'|'current'|'switch')=>mode.load(route,prompt,ctl.signal)}
}

test('Creator switches one blank session only, then reuses it and keeps the existing draft',async()=>{
  const {mode,run,calls,host}=fixture()
  assert.equal(mode.route(),'switch')
  assert.deepEqual(calls,[])
  assert.equal(await run('switch'),'applied')
  assert.deepEqual(calls,[['select','source','cordis'],['draft',{sessionId:'source'},{prompt,whenDraftExists:'keep'}]])
  assert.equal(mode.route(),'current')
  host.input={requestDraftInitialization(_,options){
    assert.equal(options.whenDraftExists,'keep')
    return 'preserved'
  }}
  assert.equal(await run('current'),'preserved')
  assert.equal(calls.length,2)
})

test('A started creator session needs no navigation or preset update',async()=>{
  const {mode,run,calls,host}=fixture(false,'cordis')
  delete host.presets
  assert.equal(mode.route(),'current')
  assert.equal(await run('current'),'applied')
  assert.deepEqual(calls,[['draft',{sessionId:'source'},{prompt,whenDraftExists:'keep'}]])
})

test('Only the explicit new route selects a blank creator session from the same workspace',async()=>{
  const {mode,run,calls,byId}=fixture(false)
  assert.equal(mode.route(),'new')
  assert.equal(await run('switch'),'changed')
  assert.equal(await run('current'),'changed')
  assert.deepEqual(calls,[])
  assert.equal(await run('new'),'opened')
  assert.deepEqual(calls,[
    ['open','book',{agentPreset:'cordis'}],['draft',{sessionId:'next'},{prompt,whenDraftExists:'keep'}],'navigated',
  ])
  assert.equal(byId.source.projectionValues.agentPreset,'standard')
})

test('A reused blank with unsent text stays intact and the previous session remains selected',async()=>{
  const {run,calls,host}=fixture(false)
  host.input={requestDraftInitialization(binding,options){
    assert.deepEqual(binding,{sessionId:'next'})
    assert.equal(options.whenDraftExists,'keep')
    return 'preserved'
  }}
  assert.equal(await run('new'),'occupied')
  assert.deepEqual(calls,[['open','book',{agentPreset:'cordis'}]])
})

test('A stale navigation, an unexpected target or a failed binding never receives the prompt',async()=>{
  for(const state of ['cancel','different','started','missing','switched','rebound','superseded','foreign']){
    const {run,calls,host,byId,ctl,bindings,items}=fixture(false)
    host.navigation={async openWorkspace(_,prepare){
      if(state==='superseded')return
      if(state==='cancel')ctl.abort()
      if(state==='different')byId.next.projectionValues.agentPreset='other'
      if(state==='started')byId.next.blank=false
      if(state==='missing')bindings.delete('next')
      if(state==='switched')items.pop()
      if(state==='foreign')items[0].sessionIds.push(items[1].sessionIds.pop()!)
      if(state==='rebound')bindings.set('source',{sessionId:'source'})
      prepare('next')
      calls.push('navigated')
    }}
    assert.equal(await run('new'),state==='superseded'?'changed':'unavailable',state)
    assert.deepEqual(calls,[],state)
  }
})

test('Locked, unconfirmed or stale switches never fall through to another route',async()=>{
  for(const state of ['locked','wrong','error','aborted','rebound']){
    const {host,run,calls,ctl,bindings}=fixture()
    host.presets={async select(){
      if(state==='locked')return {ok:false,error:{code:'agent-preset/locked'}}
      if(state==='wrong')return {ok:true,value:'standard'}
      if(state==='error')throw Error('sensitive detail')
      if(state==='aborted')ctl.abort()
      if(state==='rebound')bindings.set('source',{sessionId:'source'})
      return {ok:true,value:'cordis'}
    }}
    assert.equal(await run('switch'),state==='locked'?'locked':
      state==='aborted'||state==='rebound'?'changed':'unavailable',state)
    assert.deepEqual(calls,[],state)
  }
})

test('Unsupported, missing and cancelled routes and empty prompts cause no side effects',async()=>{
  const {mode,calls,run,ctl,host,items}=fixture(false)
  assert.equal(await mode.load('new','  ',ctl.signal),'changed')
  items.pop()
  assert.equal(mode.route(),'manual')
  assert.equal(await run('new'),'changed')
  delete host.sessions
  assert.equal(mode.route(),'manual')
  assert.equal(creatorMode('source',()=>{throw Error('offline')}).route(),'manual')
  assert.deepEqual(calls,[])
  const blank=fixture()
  blank.ctl.abort()
  assert.equal(await blank.run('switch'),'changed')
  delete blank.host.presets
  assert.equal(blank.mode.route(),'manual')
  assert.deepEqual(blank.calls,[])
})

test('preset selection cannot fill a draft after the source workspace, main directory or membership changes',async()=>{
  for(const change of ['moved','duplicated','missing','reordered','environment','started']){
    const {host,run,calls,items,byId}=fixture()
    const workspace=Object.assign(items[1],{defaultEnvironmentId:undefined as string|undefined})
    host.presets={async select(){
      if(change==='moved')workspace.workspaceId='different'
      if(change==='duplicated')items[0].sessionIds.push('source')
      if(change==='missing')items.pop()
      if(change==='reordered')workspace.path='/A'
      if(change==='environment')workspace.defaultEnvironmentId='new'
      if(change==='started')byId.source.blank=false
      return {ok:true,value:'cordis'}
    }}
    assert.equal(await run('switch'),'changed',change)
    assert.deepEqual(calls,[])
  }
})

test('an unconfirmed or ambiguous navigation destination cannot receive a creator draft',async()=>{
  for(const change of ['unknown','duplicated','unlisted']){
    const {host,run,calls,byId,items}=fixture(false)
    host.navigation={async openWorkspace(_,prepare){
      if(change==='unknown')items[1].sessionIds.pop()
      if(change==='duplicated')items[0].sessionIds.push('next')
      if(change==='unlisted')Reflect.deleteProperty(byId,'next')
      prepare('next')
    }}
    assert.equal(await run('new'),'unavailable',change)
    assert.deepEqual(calls,[])
  }
})
