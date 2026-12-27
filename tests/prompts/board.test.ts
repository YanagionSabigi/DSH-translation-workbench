import {test} from 'node:test'
import assert from 'node:assert/strict'
import {board,reviewPackage,reviewPage} from '../../packages/ui/agents/board.ts'
import {reviewing} from '../core/helpers.ts'

test('proposal display and portable package preserve source evidence, manual and original versions',()=>{
  const {view,decide,db,apply}=reviewing()
  const first=view(),q=first.proposals[0]
  const proposed=q.patches[0].after
  const manual='手动改稿 <script>alert(1)</script> '+proposed.replace('不一定','未必')
  const d=decide(q,'edit',manual)
  db.write(apply(view().proposals[0],d))
  const p=view(),rows=board(p)
  const r=rows.find(x=>x.id===q.proposal_id)!
  assert.equal(r.parts[0].after,manual)
  assert.equal(r.parts[0].original,proposed)
  const packet=reviewPackage(p,[r])
  assert.equal(packet.base_commit,null)
  const item=packet.items[0]
  assert.equal(item.before[0].text,q.patches[0].before)
  assert.equal(item.baseline[0].text,manual)
  assert.equal(item.proposal?.[0].text,manual)
  assert.ok(item.evidence.some(b=>b.text===first.segments[0].source_text))
  assert.ok(item.evidence.some(b=>b.id==='excerpt'))
  assert.ok(item.evidence.some(b=>b.id==='thought-1'))
  const page=reviewPage(p,rows)
  assert.match(page,/原文提示/)
  assert.match(page,/href="#item-1"/)
  assert.match(page,/id="item-1"/)
  assert.match(page,/只读/)
  assert.match(page,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(page,/<ins>/)
  assert.match(page,/<del>/)
  assert.doesNotMatch(page,/<script|<iframe|onclick|提示词中的隐私/)
  assert.ok(!page.includes(p.jobs[0].plan.system))
})
test('changes to source cannot relabel frozen review evidence or revive a stale proposal',()=>{
  const {view,write}=reviewing()
  const original=view().segments[0]
  write({command:'edit',layer:'source',segment_id:original.segment_id,expected_version:original.version,
    text:'New sentence. '+original.source_text})
  const p=view(),row=board(p).find(i=>i.parts[0].base.segment_id===original.segment_id)!
  assert.equal(row.state,'stale')
  assert.equal(row.parts[0].base.source_text,original.source_text)
  assert.notEqual(row.parts[0].current.source_text,original.source_text)
  assert.equal(reviewPackage(p,[row]).items[0].proposal,null)
  assert.match(reviewPage(p,[row]),/New sentence/)
})
test('spanning proposals stay atomic and show all distinct locations',()=>{
  const {view}=reviewing(true)
  const p=view(),rows=board(p)
  assert.equal(rows.length,1)
  assert.equal(rows[0].parts.length,2)
  const item=reviewPackage(p,rows).items[0]
  assert.equal(item.before.length,2)
  assert.equal(item.proposal?.length,2)
  assert.deepEqual(item.before.map(b=>b.id),item.baseline.map(b=>b.id))
  assert.deepEqual(item.before.map(b=>b.id),item.proposal?.map(b=>b.id))
})
