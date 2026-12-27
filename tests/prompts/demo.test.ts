import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {fixtureModel} from '../../packages/adapters/dsh/model.ts'
import {builtins,samplePeople} from '../../packages/contracts/studio.ts'
import {identity} from '../../packages/contracts/model.ts'
import {type Envelope,type PlanRequest} from '../../packages/contracts/index.ts'
import {library} from '../core/helpers.ts'

function demo(){
  const {db,project}=library()
  const sample=db.init({kind:'demo',sample:'review'})
  assert.notEqual(sample.project_id,project.project_id)
  assert.equal(sample.annotations.length,3)
  assert.equal(sample.decisions.length,0)
  const project_id=sample.project_id
  const view=()=>db.open(project_id)
  async function run(request:PlanRequest){
    const plan=db.preview(project_id,request)
    db.write({project_id,idempotency_key:randomUUID(),command:'execute',request,input_hash:plan.input_hash})
    const job=view().jobs.at(-1)!
    const data=await fixtureModel(job.plan,new AbortController().signal)
    db.receive({...identity(job),result_id:randomUUID(),result:data as Envelope['result']})
    return view().jobs.at(-1)!
  }
  return {db,project_id,sample,view,run}
}
test('all four offline paths exercise immutable evidence on distinct synthetic book sample',async()=>{
  const {view,sample,run}=demo()
  const ids=sample.segments.map(s=>s.segment_id)
  const audit=await run({operation:'review_feedback',instruction:'',segment_ids:ids.slice(0,3)})
  assert.equal(audit.findings?.length,3)
  assert.equal(audit.findings?.[0].review?.source_quote,'need not')
  assert.equal(audit.findings?.[2].review?.outcome,'clarify')
  assert.equal(view().proposals.length,2)
  assert.match(view().proposals[0].patches[0].after,/未必/)
  const rules={...builtins[0].settings.rules,people:samplePeople}
  const checks=await run({operation:'check_rules',instruction:'',rules,segment_ids:[ids[1]]})
  assert.match(checks.findings![0].text,/牛顿/)
  assert.ok(checks.findings![0].text.includes('3.14'))
  assert.equal(checks.plan.notes?.length,0)
  assert.doesNotMatch(checks.plan.prompt,/安娜|Sōseki|补全他/)
  await run({operation:'propose_revision',instruction:'',segment_ids:[ids[0]]})
  await run({operation:'translate',instruction:'',segment_ids:[ids[3]]})
  assert.equal(view().candidates.length,1)
  assert.deepEqual(view().segments,sample.segments)
  assert.equal(view().annotations.every(a=>a.status==='open'),true)
})
test('selected conflicting reader suggestions stay separate and are never applied by the fixture',async()=>{
  const {db,project_id,run,sample,view}=demo()
  const row=sample.segments[0],segment_ids=[row.segment_id]
  db.write({project_id,idempotency_key:randomUUID(),command:'create_reading',expected_revision:1,segment_ids})
  const r=view().readings![0]
  for(const [reader,suggestion] of [['甲','未必'],['乙','不一定']]){
    db.write({project_id,idempotency_key:randomUUID(),command:'import_feedback',feedback:{
      schema:'dsh.feedback.v1',state:'submitted',project_id,submission_id:randomUUID(),reader,
      package_id:r.package_id,document_id:r.document_id,material_hash:r.material_hash,base_revision:r.base_revision,
      entries:[{entry_id:randomUUID(),spans:sample.annotations[0].spans,body:'建议替换选区',suggestion}]}})
  }
  const annotations=view().annotations.slice(3)
  const req={operation:'review_feedback' as const,instruction:'',segment_ids}
  const job=await run({...req,annotation_ids:annotations.map(a=>a.annotation_id)})
  assert.equal(job.findings?.[0].review?.outcome,'clarify')
  assert.equal(view().proposals.length,0)
  const alone=await run({...req,annotation_ids:[annotations[0].annotation_id]})
  assert.equal(alone.findings?.[0].review?.outcome,'change')
  assert.match(alone.findings![0].text,/未必/)
  assert.equal(view().proposals[0].annotation_ids.length,1)
  assert.equal(view().segments[0].target_text,row.target_text)
})

test('single local target suggestions use the exact selected span and cannot replace sources, cross paragraphs or mutate text',async()=>{
  const {db,project_id,run,sample,view}=demo()
  const spans=sample.annotations[0].spans
  const note={project_id,command:'annotate' as const,body:'这里仍有其他可能',suggestion:'不一定',spans}
  const original=sample.segments[0]
  assert.throws(()=>db.write({...note,idempotency_key:randomUUID(),spans:[...spans,...sample.annotations[1].spans]}))
  assert.throws(()=>db.write({...note,idempotency_key:randomUUID(),spans:[{...spans[0],text_layer:'source',
    start:0,end:3,exact:'The',prefix:'',suffix:''}]}))
  db.write({...note,idempotency_key:randomUUID()})
  const n=view().annotations.at(-1)!
  assert.equal(n.author_id,'owner')
  assert.equal(n.feedback,undefined)
  const segment_ids=[original.segment_id]
  const job=await run({operation:'review_feedback',instruction:'',segment_ids,annotation_ids:[n.annotation_id]})
  assert.match(job.plan.prompt,/"suggested_text": "不一定"/)
  assert.equal(job.findings?.[0].text,'潮水不一定会在正午转向。')
  assert.equal(view().proposals.length,1)
  assert.equal(view().segments[0].target_text,original.target_text)
  assert.equal(view().decisions.length,0)
  assert.doesNotMatch(db.preview(project_id,{operation:'check_rules',instruction:'',segment_ids}).prompt,/不一定/)
})
