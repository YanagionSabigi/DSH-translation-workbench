import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {workflow} from './helpers.ts'

test('T03/T06 results remain candidates, are replayable and cannot be edited under the same ID', () => {
  const {db, view, begin, result, adopt} = workflow()
  const job = begin()
  const envelope = result(job)
  const invalid = structuredClone(envelope)
  invalid.result.items.pop()
  assert.throws(() => db.receive(invalid), {code:'MISSING_ID'})
  assert.equal(view().candidates.length, 0)
  const receipt = db.receive(envelope)
  const after = view()
  assert.equal(after.candidates.length, 5)
  assert.ok(after.segments.every(s => !s.target_text))
  assert.equal(after.jobs[0].state, 'succeeded')
  assert.deepEqual(db.receive(envelope), receipt)
  envelope.result.items[3].text += '!'
  assert.throws(() => db.receive(envelope), {code:'KEY_REUSED'})
  assert.deepEqual(view(), after)
  adopt(0)
  assert.equal(view().segments[0].target_state, 'draft')
  assert.equal(view().segments[0].target_text, envelope.result.items[0].text)
})

test('T08 stale previews never start, an in-flight human edit conflicts only with its segment', () => {
  const {db, project, project_id, write, view, begin, result} = workflow()
  const s = project.segments[2]
  const request = {operation:'translate' as const, segment_ids:[s.segment_id], instruction:''}
  const plan = db.preview(project_id, request)
  write({command:'edit',layer:'source',text:s.source_text+'!',expected_version:1,segment_id:s.segment_id})
  assert.throws(() => write({command:'execute',request,input_hash:plan.input_hash}), {code:'STALE'})
  const job = begin()
  write({command:'edit',layer:'target',text:'人工 α 🙂',expected_version:2,segment_id:s.segment_id})
  const receipt = db.receive(result(job))
  assert.equal(receipt.status, 'partial')
  const p = view()
  assert.equal(p.jobs[0].conflicts[0].current.target_text, '人工 α 🙂')
  assert.equal(p.candidates.length, 4)
  assert.equal(p.segments[2].target_text, '人工 α 🙂')
})

import {identity} from '../../packages/contracts/model.ts'
import {Library} from '../../packages/core/index.ts'

test('T07/T08 cancel retires an epoch immediately, then the worker confirms or recovery marks unknown', () => {
  const {db, root, view, begin, result, write} = workflow()
  const first = begin()
  const late = result(first)
  write({command:'cancel', job_id:first.job_id, epoch:first.epoch, expected_version:first.version})
  const before = view()
  assert.equal(before.jobs[0].state,'cancelling')
  assert.ok(before.jobs[0].epoch > first.epoch)
  assert.equal(db.receive(late).status,'ignored')
  assert.equal(view().project_revision,before.project_revision)
  db.settle(identity(first), 'cancelled')
  assert.equal(view().jobs[0].state,'cancelled')
  const second = begin()
  const restarted = new Library(root,'dsh-agent')
  restarted.recover()
  const after = view()
  assert.equal(after.jobs[1].state,'interrupted')
  assert.equal(after.candidates.length,0)
  restarted.recover()
  assert.deepEqual(view(),after)
  const third = begin()
  assert.equal(restarted.receive(result(second)).status,'ignored')
  assert.equal(view().jobs[2].state,'running')
  restarted.receive(result(third))
  restarted.recover()
  assert.equal(view().jobs[2].state,'succeeded')
  assert.equal(view().candidates.length,5)
})

test('T07 failure is durable and stale callbacks cannot settle an unrelated run', () => {
  const {db, view, begin, result} = workflow()
  const job = begin()
  const wrong = result(job)
  wrong.run_id = crypto.randomUUID()
  assert.throws(() => db.receive(wrong),{code:'WRONG_RUN'})
  db.settle(identity(job),'failed','INVALID_RESULT')
  assert.equal(view().jobs[0].error,'INVALID_RESULT')
  assert.equal(db.receive(result(job)).status,'ignored')
  assert.equal(view().jobs[0].state,'failed')
})

test('T08 stale termination cannot consume a valid settle key or persist arbitrary provider diagnostics', () => {
  const {db,begin,view,write} = workflow()
  const job = begin()
  const run = identity(job)
  assert.throws(() => db.settle({...run,epoch:0},'failed'), {code:'WRONG_EPOCH'})
  const privateDiagnostic = 'provider-internal-diagnostic-for-this-test-only'
  const receipt = db.settle(run,'failed',privateDiagnostic)
  const stored = readFileSync(join(db.root,run.project_id,'workbench.sqlite'))
  assert.ok(!stored.includes(Buffer.from(privateDiagnostic)))
  assert.equal(view().jobs[0].error,'EXECUTION_FAILED')
  assert.deepEqual(db.settle(run,'failed','a different diagnostic for the same failure'), receipt)
  const next = begin()
  write({command:'cancel', job_id:next.job_id, epoch:next.epoch, expected_version:next.version})
  assert.throws(() => db.settle({...identity(next), epoch:next.epoch+1},'cancelled'), {code:'WRONG_EPOCH'})
  db.settle(identity(next),'cancelled')
  assert.equal(view().jobs[1].state,'cancelled')
})

test('T02 an unconfigured live runtime does not report models ready or start jobs', () => {
  const {root,project_id,project} = workflow()
  const db = new Library(root,'dsh-agent')
  assert.equal(db.catalog().capabilities.translation,'unconfigured')
  const request = {operation:'translate' as const,segment_ids:[project.segments[0].segment_id],instruction:''}
  const {input_hash} = db.preview(project_id,request)
  assert.throws(() => db.write({command:'execute',project_id,request,input_hash,idempotency_key:crypto.randomUUID()}),{code:'NOT_CONFIGURED'})
  assert.equal(db.open(project_id).jobs.length,0)
})
