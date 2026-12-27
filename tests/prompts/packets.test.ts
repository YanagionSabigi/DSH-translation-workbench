import assert from 'node:assert/strict'
import {test} from 'node:test'
import {randomUUID} from 'node:crypto'
import {type Feedback,spanFromUtf16,type Span} from '../../packages/contracts/index.ts'
import {workflow} from '../core/helpers.ts'

function ready(){
  const x=workflow()
  x.db.receive(x.result(x.begin('translate',4)))
  for (const i of [0,1,2,3])x.adopt(i)
  const p=x.view(),selected=p.segments.slice(2,4)
  x.write({command:'create_reading',expected_revision:p.project_revision,segment_ids:selected.map(s=>s.segment_id)})
  const packet=x.view().readings!.at(-1)!
  const make=(reader='甲',spans:Span[]=selected.map(s=>({
    segment_id:s.segment_id,source_version:s.source_version,text_layer:'target',layer_version:s.target_version,
    ...spanFromUtf16(s.target_text,0,s.target_text.length),
  }))):Feedback=>({
    schema:'dsh.feedback.v1',state:'submitted',submission_id:randomUUID(),reader,
    project_id:p.project_id,document_id:p.document_id,package_id:packet.package_id,material_hash:packet.material_hash,
    base_revision:packet.base_revision,entries:[{entry_id:randomUUID(),spans,body:'请保留两个不同的位置。'}],
  })
  const receive=(feedback:Feedback)=>x.write({command:'import_feedback',feedback})
  return {...x,p,selected,packet,make,receive}
}

test('recorded reading scope, payload replay and competing feedback, no automatic approvals',()=>{
  const {view,selected,make,receive,packet,db,project_id}=ready()
  assert.deepEqual(packet.rows.map(r=>r.segment_id),selected.map(s=>s.segment_id))
  assert.equal(packet.rows[0].number,3)
  assert.doesNotMatch(JSON.stringify(packet),/prompt|system|receipt|original\.txt|decisions/)
  const a=make(),b=make('乙')
  b.entries[0].body='这两个位置应分别译出。'
  const first=receive(a)
  assert.deepEqual(receive(a),first)
  assert.throws(()=>receive({...a,reader:'另一人'}),{code:'KEY_REUSED'})
  receive(b)
  const v=view()
  assert.equal(v.annotations.length,2)
  assert.deepEqual(v.annotations.map(n=>n.feedback?.reader),['甲','乙'])
  assert.equal(v.proposals.length+v.decisions.length+v.applications.length,0)
  assert.deepEqual(v.segments.slice(2,4),selected)
  const request={operation:'review_feedback' as const,segment_ids:selected.map(s=>s.segment_id),instruction:''}
  const plan=db.preview(project_id,request)
  assert.match(plan.prompt,/请保留两个/)
  assert.match(plan.prompt,/这两个位置应/)
  assert.throws(()=>db.preview(project_id,{...request,segment_ids:request.segment_ids.slice(0,1)}),{code:'PARTIAL_SPAN'})
  const one=db.preview(project_id,{...request,annotation_ids:[v.annotations[1].annotation_id]})
  assert.doesNotMatch(one.prompt,/请保留两个/)
  assert.doesNotMatch(db.preview(project_id,{...request,operation:'propose_revision'}).prompt,/请保留两个/)
})
test('drafts, unknown materials, invalid context and off-scope text fail atomically',()=>{
  const {view,make,receive,p}=ready()
  const v=view()
  for(const invalid of [{state:'draft'},{package_id:randomUUID()},{material_hash:'a'.repeat(64)},
    {project_id:randomUUID()},{base_revision:999},{document_id:randomUUID()},{command:'apply'}]){
    assert.throws(()=>receive({...make(),...invalid} as Feedback))
  }
  for(const invalid of [{exact:'假引文'},{source_version:120},{start:5},{prefix:'伪上下文'},
    {segment_id:p.segments[0].segment_id},{layer_version:0}]){
    const data=make()
    const copy=structuredClone(data.entries[0])
    copy.entry_id=randomUUID()
    Object.assign(copy.spans[0],invalid)
    data.entries.push(copy)
    assert.throws(()=>receive(data))
  }
  const dup=make()
  dup.entries.push(dup.entries[0])
  assert.throws(()=>receive(dup))
  assert.deepEqual(view(),v)
})
test('a stale reply is preserved alongside the exact baseline but cannot be routed as a new annotation',()=>{
  const {view,make,receive,selected,write,db,project_id}=ready()
  const s=selected[0],fb=make()
  const replacement='读者新稿。'+s.target_text
  write({command:'edit',segment_id:s.segment_id,layer:'target',expected_version:s.version,text:replacement})
  receive(fb)
  assert.equal(view().annotations[0].status,'needs_reanchor')
  assert.equal(view().readings![0].rows[0].target_text,s.target_text)
  assert.equal(view().segments[2].target_text,replacement)
  assert.throws(()=>db.preview(project_id,{operation:'review_feedback',instruction:'',
    segment_ids:selected.map(i=>i.segment_id),annotation_ids:[view().annotations[0].annotation_id]}))
})
test('source selections use codepoints and stale when the exported target changes',()=>{
  const {selected,make,receive,view,write}=ready()
  const s=selected[0],pos=s.source_text.indexOf('🙂')
  const span={segment_id:s.segment_id,source_version:s.source_version,text_layer:'source' as const,layer_version:s.source_version,
    ...spanFromUtf16(s.source_text,pos,pos+2)}
  receive(make('读者',[span]))
  assert.equal(view().annotations[0].status,'open')
  write({command:'edit',segment_id:s.segment_id,layer:'target',expected_version:s.version,text:'又改了。'+s.target_text})
  assert.equal(view().annotations[0].status,'needs_reanchor')
})
