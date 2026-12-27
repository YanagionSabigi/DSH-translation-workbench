import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import sample from '../fixtures/mock-result.json' with {type:'json'}
import {ExecutionService} from '../../packages/adapters/dsh/service.ts'
import {createModel, type DshStream} from '../../packages/adapters/dsh/model.ts'
import type {Plan, View} from '../../packages/contracts/model.ts'

function fixture(stream: DshStream) {
  const dir = join(process.cwd(), '.local', 'tmp')
  mkdirSync(dir,{recursive:true})
  const root = mkdtempSync(join(dir,'dsh-'))
  const service = new ExecutionService(root, 'dsh-agent', createModel(stream), true)
  const p = service.dispatch({type:'init',input:{kind:'demo'}}) as View
  const project_id = p.project_id
  const request = {operation:'translate',segment_ids:p.segments.map(s => s.segment_id),instruction:''}
  const plan = service.dispatch({type:'preview',project_id,request}) as Plan
  const command = {type:'write',input:{command:'execute',project_id,idempotency_key:crypto.randomUUID(),request,input_hash:plan.input_hash}}
  const get = () => service.dispatch({type:'open', project_id}) as View
  return {root,service,project_id,plan,command,get}
}

test('T03 one tool-free DSH stream produces candidates once despite duplicate submits', async () => {
  const calls: unknown[] = []
  const {service,get,command,plan} = fixture(async function* (request) {
    calls.push(request)
    yield {type:'text-delta',text:'```json\n'+JSON.stringify(sample).slice(0,30)}
    yield {type:'text-delta',text:JSON.stringify(sample).slice(30)+'\n```'}
    yield {type:'finish',reason:{kind:'stop'}}
  })
  const receipt = service.dispatch(command)
  assert.deepEqual(service.dispatch(command),receipt)
  await service.idle()
  assert.equal(get().candidates.length,5)
  assert.deepEqual(service.dispatch(command),receipt)
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0],{provider:'deepseek-official',model:plan.model_id, system:plan.system,
    messages:[{role:'user',content:[{type:'text',text:plan.prompt}]}],tools:[],maxTokens:6000,
    signal:(calls[0] as {signal:AbortSignal}).signal})
  assert.throws(() => service.dispatch({type:'receive',result:sample}))
})

test('T07/T08 cancel signals the worker, never relaunches on retry, and ignores late content', async () => {
  let unblock!: () => void
  const gate = new Promise<void>(resolve => {unblock=resolve})
  let aborted = false
  const {service,project_id,get,command} = fixture(async function* (request) {
    request.signal.onabort = () => {aborted = true}
    await gate
    yield {type:'text-delta',text:JSON.stringify(sample)}
    yield {type:'finish',reason:{kind:'stop'}}
  })
  service.dispatch(command)
  const job = get().jobs[0]
  service.dispatch({type:'write', input:{project_id, idempotency_key:crypto.randomUUID(),
    command:'cancel',job_id:job.job_id,expected_version:job.version,epoch:job.epoch}})
  assert.equal(get().jobs[0].state,'cancelling')
  assert.equal(aborted,true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(get().jobs[0].state,'cancelling','signalling a worker does not prove it has exited')
  unblock()
  await service.idle()
  service.dispatch(command)
  assert.equal(get().jobs[0].state, 'cancelled')
  assert.equal(get().candidates.length,0)
})

test('T03 malformed, partial and tool requests do not enter drafts or trigger any fallback', async () => {
  for (const [payload,end,expected] of [
    ['plain reply','stop','INVALID_RESULT'],
    [JSON.stringify(sample), 'tool-calls', 'TOOL_CALL'],
    [JSON.stringify(sample), 'max-tokens', 'MAX_TOKENS'],
    [JSON.stringify(sample), '', 'INCOMPLETE'],
    [JSON.stringify({...sample, approve:true}), 'stop', 'INVALID_RESULT'],
  ]) {
    const {service,command,get} = fixture(async function* () {
      yield {type:'text-delta',text:payload}
      if(end) yield {type:'finish',reason:{kind:end}}
    })
    service.dispatch(command)
    await service.idle()
    assert.equal(get().jobs[0].error,expected)
    assert.equal(get().candidates.length,0)
  }
})


test('T06 a second initialized service cannot replay someone else’s running receipt', async()=>{
  let calls=0, unblock!:()=>void
  const pending = new Promise<void>(resolve=>{unblock=resolve})
  const stream:DshStream = async function*(){
    calls++
    await pending
    yield {type:'text-delta',text:JSON.stringify(sample)}
    yield {type:'finish',reason:{kind:'stop'}}
  }
  const {root,service,command,get}=fixture(stream)
  const other = new ExecutionService(root,'dsh-agent',createModel(stream),true)
  const receipt = service.dispatch(command)
  assert.deepEqual(other.dispatch(command),receipt)
  unblock()
  await Promise.all([service.idle(),other.idle()])
  assert.equal(calls,1)
  assert.equal(get().candidates.length,5)
})

test('T06 a failed durable response cannot cause another model call on receipt replay',async t=>{
  let calls=0
  const {root,service,command,project_id,get}=fixture(async function*(){
    calls++
    yield {type:'text-delta',text:JSON.stringify(sample)}
    yield {type:'finish',reason:{kind:'stop'}}
  })
  const db=new DatabaseSync(join(root,project_id,'workbench.sqlite'))
  // Local fault injection only. Both result and failure receipts become unwritable.
  try {
    db.exec(`CREATE TRIGGER fail_reply BEFORE INSERT ON ledger WHEN NEW.command IN ('receive','settle')
      BEGIN SELECT RAISE(ABORT,'test disk failure'); END;`)
  } finally {db.close()}
  const log = t.mock.method(console,'error',()=>{})
  const receipt=service.dispatch(command)
  await service.idle()
  assert.equal(get().jobs[0].state,'running')
  assert.deepEqual(service.dispatch(command),receipt)
  await service.idle()
  assert.equal(calls,1)
  assert.equal(log.mock.callCount(),1)
  const reopened=new ExecutionService(root,'dsh-agent',async()=>{calls++;return sample},true)
  assert.deepEqual(reopened.dispatch(command),receipt)
  await reopened.idle()
  assert.equal(calls,1)
  assert.equal(get().jobs[0].state,'interrupted')
})

test('T07 a model ignoring abort cannot leave a job permanently running',async()=>{
  const {root,command,get}=fixture(async function*(){})
  const service=new ExecutionService(root,'dsh-agent',()=>new Promise(()=>{}),true,25)
  service.dispatch(command)
  const deadline = setTimeout(()=>{},1000)
  try {
    await service.idle()
    assert.equal(get().jobs[0].state,'failed')
    assert.equal(get().jobs[0].error,'TIMEOUT')
  } finally {clearTimeout(deadline)}
})

test('T07 an unresponsive cancellation is interrupted with unknown external status, never confirmed',async()=>{
  const {root,command,get,project_id}=fixture(async function*(){})
  const service=new ExecutionService(root,'dsh-agent',()=>new Promise(()=>{}),true,200)
  service.dispatch(command)
  const job=get().jobs[0]
  service.dispatch({type:'write',input:{project_id,idempotency_key:crypto.randomUUID(),
    command:'cancel',job_id:job.job_id,expected_version:job.version,epoch:job.epoch}})
  const deadline=setTimeout(()=>{},2000)
  try {
    await service.idle()
    assert.equal(get().jobs[0].state,'interrupted')
    assert.equal(get().jobs[0].error,'EXTERNAL_STATE_UNKNOWN')
    assert.equal(get().receipts.at(-1)?.status,'interrupted')
    assert.equal(get().candidates.length,0)
  } finally {clearTimeout(deadline)}
})
