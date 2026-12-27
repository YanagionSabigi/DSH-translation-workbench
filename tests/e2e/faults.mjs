import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {workflow,reviewing} from '../core/helpers.ts'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {evidence} from './host/harness.mjs'

const report = {kind:'fault fixtures, no paid call'}
function rejects(code, fn) {
  assert.throws(fn,e=>e.code===code)
  return code
}
{
  const {begin,result,db,view}=workflow()
  const job=begin()
  const packet=result(job)
  const items=packet.result.items
  const bad=rows=>db.receive({...packet,result:{items:rows}})
  const errors=[
    rejects('MISSING_ID',()=>bad(items.slice(1))),
    rejects('DUPLICATE_ID',()=>bad([items[0],...items.slice(0,4)])),
    rejects('UNKNOWN_ID',()=>bad([{...items[0],segment_id:randomUUID()},...items.slice(1)])),
    rejects('PROTECTED_TOKEN',()=>bad([{...items[0],text:'缺少链接和小数'},...items.slice(1)])),
  ]
  assert.equal(view().candidates.length,0)
  const one = db.receive(packet)
  const before = view()
  const two = db.receive(packet)
  assert.deepEqual(one,two)
  const different=rejects('KEY_REUSED',()=>bad([{...items[0],text:'新文字'+items[0].text},...items.slice(1)]))
  assert.deepEqual(view(),before)
  report.rows={job:job.job_id,result:packet.result_id,errors,one,two,different,
    candidateCount:before.candidates.length,revision:before.project_revision,eventCount:before.events.length}
}
{
  const {view,db,decide,apply}=reviewing()
  const [a,b]=view().proposals
  const before=view()
  const unapproved=rejects('NOT_APPROVED',()=>db.write(apply(a,{decision_id:randomUUID(),patch_hash:a.patch_hash})))
  assert.deepEqual(view(),before)
  const da=decide(a,'accept'),dbb=decide(b,'keep')
  const [qa,qb]=view().proposals
  const rejected=rejects('NOT_APPROVED',()=>db.write(apply(qb,dbb)))
  const cmd=apply(qa,da)
  const once=db.write(cmd)
  const saved=view()
  const twice=db.write(cmd)
  assert.deepEqual(once,twice)
  assert.deepEqual(view(),saved)
  assert.equal(saved.applications.length,1)
  assert.equal(saved.segments[0].target_text,da.final_content[0].after)
  assert.deepEqual(saved.segments[1],before.segments[1])
  report.apply={proposal:a.proposal_id,decision:da.decision_id,patch:da.patch_hash,unapproved,rejected,
    once,twice,revision:saved.project_revision,eventCount:saved.events.length,
    before:before.segments.slice(0,2),after:saved.segments.slice(0,2)}
}
{
  const {begin,result,write,view,db}=workflow()
  const job=begin('translate',2)
  const initial=view().segments[0]
  write({command:'edit',layer:'source',expected_version:initial.version,segment_id:initial.segment_id,
    text:'Updated: '+initial.source_text})
  const edited=view().segments[0]
  const receipt=db.receive(result(job))
  const changed=view()
  assert.equal(receipt.status,'partial')
  assert.deepEqual(changed.segments[0],edited)
  assert.equal(changed.candidates.length,1)
  assert.equal(changed.candidates[0].base.segment_id,changed.segments[1].segment_id)
  assert.equal(changed.jobs[0].conflicts[0].current.source_text,'Updated: '+initial.source_text)
  const old=begin('translate',1)
  write({command:'cancel',job_id:old.job_id,epoch:old.epoch,expected_version:old.version})
  const pending=result(old)
  const {result_id,result: ignored,...identity}=pending
  db.settle(identity,'cancelled')
  const active=begin('translate',1)
  const snapshot=view()
  const late=db.receive(pending)
  const after=view()
  assert.equal(late.status,'ignored')
  assert.equal(after.project_revision,snapshot.project_revision)
  assert.deepEqual(after.candidates,snapshot.candidates)
  assert.deepEqual(after.jobs.at(-1),active)
  assert.deepEqual(after.segments,snapshot.segments)
  report.conflict={job:job.job_id,details:changed.jobs[0].conflicts,receipt,old:old.job_id,epoch:old.epoch,
    superseded:after.jobs.at(-2).epoch,replacement:active.job_id,late,unchanged:after.project_revision}
}
{
  const {db,view,decide,write,apply}=reviewing()
  const q=view().proposals[0]
  const decision=decide(q,'accept')
  const cmd=apply(view().proposals[0],decision)
  const current=view().segments[0]
  write({command:'edit',layer:'target',expected_version:current.version,
    segment_id:current.segment_id,text:'人工修订。'+current.target_text})
  const saved=view()
  const stale=rejects('STALE',()=>db.write(cmd))
  assert.deepEqual(view(),saved)
  report.stale={decision:decision.decision_id,stale,patch:decision.final_content[0],
    kept:saved.segments[0],proposalStatus:saved.proposals[0].status}
}
mkdirSync(evidence,{recursive:true})
writeFileSync(join(evidence,'faults-'+randomUUID()+'.json'),JSON.stringify(report,null,2)+'\n')
console.log('T03/T05/T06/T08 IDs, invalid approvals, repeated results and applications, conflicts and late epochs passed')
