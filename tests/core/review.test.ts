import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewing, workflow} from './helpers.ts'
import {Library} from '../../packages/core/index.ts'

test('T05/T06 only the accepted text is applied, exactly once, with evidence after restart', () => {
  const {view, decide, apply, db, root, project_id, items, write} = reviewing()
  const before = view()
  assert.equal(before.proposals.length,2)
  const [first, second] = before.proposals
  assert.throws(() => write({command:'apply',proposal_id:first.proposal_id, expected_version:first.version,
    patch_hash:first.patch_hash,decision_id:crypto.randomUUID()}), {code:'NOT_APPROVED'})
  assert.throws(() => decide({...first,display_material_hash:'0'.repeat(64)}, 'accept'),{code:'STALE'})
  const approved = decide(first, 'accept')
  const rejected = decide(second, 'keep')
  const prepared = view()
  assert.deepEqual(prepared.segments, before.segments)
  assert.throws(() => db.write(apply(prepared.proposals[1], rejected)), {code:'NOT_APPROVED'})
  const command = apply(prepared.proposals[0], approved)
  const receipt = db.write(command)
  const restarted = new Library(root, 'dsh-agent')
  assert.deepEqual(restarted.write(command),receipt)
  const after = restarted.open(project_id)
  assert.equal(after.segments[0].target_text, items[0].text)
  assert.equal(after.segments[1].target_text, before.segments[1].target_text)
  assert.deepEqual(after.proposals.map(q => q.status), ['applied','rejected'])
  assert.equal(after.applications.length,1)
  assert.equal(after.applications[0].receipt_id,receipt.receipt_id)
  assert.equal(after.segments[0].target_version,2)
})

test('T05 comment does not approve, a manual final text gets its own frozen hash and no model call', () => {
  const {view, decide, apply, db} = reviewing()
  const original = view().proposals[0]
  const comment = decide(original,'comment','再看上下文')
  assert.throws(() => db.write(apply(view().proposals[0],comment)), {code:'NOT_APPROVED'})
  const final = '新的人工稿 1.25 https://example.org/a.b'
  const manual = decide(view().proposals[0], 'edit', final)
  assert.notEqual(manual.patch_hash,original.patch_hash)
  const current = view()
  const cmd = apply(current.proposals[0],manual)
  assert.throws(() => db.write(Object.assign({},cmd,{patch_hash:original.patch_hash})),{code:'STALE'})
  db.write(cmd)
  assert.equal(view().segments[0].target_text,final)
  assert.equal(view().jobs.length,current.jobs.length)
})

test('T08 changing either layer invalidates a whole multi-paragraph approval with no partial write', () => {
  for (const layer of ['source','target'] as const) {
    const {view, decide, apply, db, write} = reviewing(true)
    assert.equal(view().proposals.length,1)
    const q = view().proposals[0]
    assert.equal(q.patches.length,2)
    const decision = decide(q, 'accept')
    const cmd = apply(view().proposals[0],decision)
    const s = view().segments[1]
    write({command:'edit',layer,segment_id:s.segment_id,expected_version:s.version,
      text: (layer === 'source' ? s.source_text : s.target_text) + '!'})
    const changed = view()
    assert.equal(changed.proposals[0].status,'stale')
    assert.throws(() => db.write(cmd),{code:'STALE'})
    assert.deepEqual(view(), changed)
  }
})

test('T05 editing one of two linked paragraphs cannot split an approved group. A fresh job has no approval', () => {
  const {db,view,decide,apply,begin,result,write} = reviewing(true)
  const q = view().proposals[0]
  assert.throws(() => decide(q, 'edit', '单段手改'), {code:'GROUP_EDIT'})
  const d = decide(q, 'accept')
  db.write(apply(view().proposals[0], d))
  const current = view()
  assert.equal(current.segments[0].target_state, 'reviewed')
  assert.equal(current.segments[1].target_state, 'reviewed')
  assert.equal(current.annotations[0].status,'resolved')
  const s = current.segments[0]
  write({command:'annotate', body:'再核一次', spans:[{
    segment_id:s.segment_id, source_version:s.source_version, text_layer:'target', layer_version:s.target_version,
    start:0, end:2, exact:'修订',prefix:'',suffix:'0',
  }]})
  const packet = result(begin('propose_revision',1))
  assert.throws(() => db.receive(packet), {code:'MISSING_REASON'})
  db.receive({...packet, result:{items:[{...packet.result.items[0], reason:'改为初稿的措辞'}]}})
  const fresh = view().proposals.at(-1)!
  assert.equal(fresh.status,'proposed')
  assert.throws(() => db.write(apply(fresh,d)),{code:'NOT_APPROVED'})
  assert.equal(view().segments[0].target_text, s.target_text)
})

test('T08 a second human edit cannot be overwritten by an obsolete candidate', () => {
  const {project,db,begin,result,write,view} = workflow()
  db.receive(result(begin()))
  const candidate_id = view().candidates[0].candidate_id
  const {segment_id} = project.segments[0]
  write({command:'edit',layer:'target',segment_id,expected_version:1,text:'人工稿 1.25 https://example.org/a.b'})
  assert.throws(() => write({command:'adopt',candidate_id,segment_id,expected_version:2}), {code:'STALE'})
  assert.equal(view().candidates[0].status,'stale')
})

test('one approval applies a group exactly once with a shared receipt and rolls back stale decisions',()=>{
  const {command,db,view,root,project_id}=reviewing(true)
  const before=view(),q=before.proposals[0]
  const now=command({command:'decide',action:'accept',apply_now:true,proposal_id:q.proposal_id,
    expected_version:q.version,patch_hash:q.patch_hash,display_material_hash:q.display_material_hash})
  assert.throws(()=>db.write({...now,display_material_hash:'0'.repeat(64)} as typeof now),{code:'STALE'})
  assert.deepEqual(view(),before)
  const receipt=db.write(now)
  const after=view()
  assert.equal(after.project_revision,before.project_revision+1)
  assert.equal(after.proposals[0].status,'applied')
  assert.deepEqual(after.segments.slice(0,2).map(s=>s.target_text),q.patches.map(p=>p.after))
  assert.equal(after.decisions.length,1)
  assert.equal(after.applications.length,1)
  assert.equal(after.applications[0].receipt_id,receipt.receipt_id)
  assert.ok([after.decisions[0].decision_id,after.applications[0].apply_id].every(id=>receipt.changed_ids.includes(id)))
  const reopened=new Library(root,'dsh-agent')
  assert.deepEqual(reopened.write(now),receipt)
  assert.throws(()=>db.write({...now,idempotency_key:crypto.randomUUID()}),{code:'STALE'})
  assert.deepEqual(reopened.open(project_id),after)
})
test('manual one-click application binds the edited text and cannot be requested for a rejection',()=>{
  const {view,command,db}=reviewing()
  const before=view(),q=before.proposals[0]
  const final='手动校订稿 1.25 https://example.org/a.b'
  const now=command({command:'decide',action:'edit',apply_now:true,final_content:final,proposal_id:q.proposal_id,
    expected_version:q.version,patch_hash:q.patch_hash,display_material_hash:q.display_material_hash})
  assert.throws(()=>db.write({...now,action:'keep'} as typeof now))
  assert.throws(()=>db.write({...now,final_content:'删除了受保护的内容'} as typeof now))
  assert.deepEqual(view(),before)
  db.write(now)
  const after=view()
  assert.equal(after.segments[0].target_text,final)
  assert.notEqual(after.applications[0].patch_hashes[0],q.patch_hash)
  assert.equal(after.applications[0].patch_hashes[0],after.decisions[0].patch_hash)
})
