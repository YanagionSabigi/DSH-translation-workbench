import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {test} from 'node:test'
import {createModel,fixtureModel,type DshStream} from '../../packages/adapters/dsh/model.ts'
import {ExecutionService} from '../../packages/adapters/dsh/service.ts'
import {operations} from '../../packages/contracts/agents.ts'
import {type PlanRequest,type ResultRow} from '../../packages/contracts/index.ts'
import {type Plan,type View} from '../../packages/contracts/model.ts'
import {builtins,samplePeople} from '../../packages/contracts/studio.ts'

function transport(){
  mkdirSync('.local/tmp',{recursive:true})
  const calls:Parameters<DshStream>[0][]=[]
  let packet:unknown
  const service=new ExecutionService(mkdtempSync('.local/tmp/agent-'),'dsh-agent',createModel(async function*(request){
    calls.push(request)
    const response=JSON.stringify(packet)
    yield {type:'text-delta',text:response.slice(0,16)}
    yield {type:'text-delta',text:response.slice(16)}
    yield {type:'finish',reason:{kind:'stop'}}
  }),true)
  const project=service.dispatch({type:'init',input:{kind:'demo',sample:'review'}}) as View
  const project_id=project.project_id
  const write=(input:object)=>service.dispatch({type:'write',input:{...input,project_id,idempotency_key:randomUUID()}})
  const open=()=>service.dispatch({type:'open',project_id}) as View
  const run=async(request:PlanRequest,modify?:(row:ResultRow)=>void)=>{
    const plan=service.dispatch({type:'preview',project_id,request}) as Plan
    const data=await fixtureModel(plan,new AbortController().signal) as {items:ResultRow[]}
    modify?.(data.items[0])
    packet=data
    write({command:'execute',request,input_hash:plan.input_hash})
    await service.idle()
    const job=open().jobs.at(-1)!
    assert.deepEqual(job.plan,plan)
    return {plan,job,call:calls.at(-1)!}
  }
  return {project,calls,write,open,run}
}

test('each tool-free one-shot stream is identical to the matching preview, with no other roles or notes',async()=>{
  const {project,calls,write,open,run}=transport()
  const roles={translate:'角色标识A',propose_revision:'角色标识B',check_rules:'角色标识C',review_feedback:'角色标识D'}
  write({command:'save_prompts',expected_version:0,roles})
  const rules={...builtins[0].settings.rules,people:samplePeople}
  for(const operation of operations){
    const i=operation==='translate'?3:operation==='check_rules'?1:0
    const {plan,job,call}=await run({operation,segment_ids:[project.segments[i].segment_id],instruction:'保留插入语',rules,
      ...(operation==='review_feedback'?{annotation_ids:[project.annotations[0].annotation_id]}:{})})
    assert.equal(job.state,'succeeded')
    assert.equal(call.system,plan.system)
    assert.deepEqual(call.messages,[{role:'user',content:[{type:'text',text:plan.prompt}]}])
    assert.deepEqual(call.tools,[])
    const prompt=call.messages[0].content[0].text
    const data=JSON.parse(prompt.slice(prompt.indexOf('\n')))
    assert.equal(data.segments.length,1)
    assert.equal(data.segments[0].source_text,project.segments[i].source_text)
    assert.equal(data.instruction,'保留插入语')
    assert.equal(data.policy.name_map.some((n:{source:string})=>n.source==='Newton'),i===1)
    assert.doesNotMatch(prompt,/安娜|Sōseki/)
    for(const op of operations)assert.equal((call.system+prompt).includes(roles[op]),operation===op)
    for(const [index,note] of project.annotations.entries()){
      assert.equal(prompt.includes(note.body),index===0&&i===0)
      assert.equal(call.system.includes(note.body),false)
    }
  }
  const {call}=await run({operation:'review_feedback',instruction:'',role_prompt:'这一轮只看否定词',
    segment_ids:[project.segments[0].segment_id]})
  assert.match(call.system,/这一轮只看否定词/)
  assert.doesNotMatch(call.system,/角色标识/)
  assert.equal(calls.length,5)
  assert.deepEqual(open().prompt_versions?.[0].roles,roles)
  assert.equal(open().candidates.length,1)
  assert.equal(open().decisions.length,0)
  assert.deepEqual(open().segments,project.segments)
})

test('malformed stream results never become authority, fallback edits or evidence',async()=>{
  const {project,run,open}=transport()
  const request={operation:'review_feedback' as const,instruction:'',segment_ids:[project.segments[0].segment_id]}
  const failures:[string,(row:ResultRow)=>void][]=[
    ['INVALID_EVIDENCE',r=>{r.review!.source_quote='never stated'}],
    ['INVALID_FEEDBACK',r=>{r.review!.feedback_ids=[project.annotations[1].annotation_id]}],
    ['INVALID_RESULT',r=>{Object.assign(r,{command:'apply'})}],
    ['INVALID_VERDICT',r=>{r.review!.outcome='keep'}],
  ]
  for(const [code,tamper] of failures){
    const {job}=await run(request,tamper)
    assert.equal(job.state,'failed')
    assert.equal(job.error,code)
    assert.equal(job.findings,undefined)
    assert.equal(open().proposals.length,0)
    assert.equal(open().decisions.length,0)
    assert.deepEqual(open().segments,project.segments)
  }
})
