import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Library} from '../../packages/core/index.ts'
import {library} from './helpers.ts'

test('T02 a Unicode project reopens without OCR, re-init never overwrites a manuscript', () => {
  const {root, db, project} = library()
  const input = {kind:'text' as const, project_id:randomUUID(), name:'  学术翻译  ', paragraphs:['A','A','α🙂']}
  const p = db.init(input)
  assert.notEqual(p.project_id, project.project_id)
  assert.equal(p.name, '学术翻译')
  assert.notEqual(p.segments[0].segment_id, p.segments[1].segment_id)
  assert.equal(p.segments[0].source_hash, p.segments[1].source_hash)
  assert.equal(db.catalog().capabilities.ocr, 'unconfigured')
  assert.equal(db.catalog().projects.length, 2)
  assert.deepEqual(new Library(root, 'dsh-agent').init(input), p)
  assert.throws(() => db.init({...input, paragraphs:['C']}), {code:'EXISTS'})
  assert.throws(() => db.open('../other'))
  assert.deepEqual(db.open(p.project_id), p)
})

test('T06 the same edit is applied once, cannot reuse key for other text or replay a stale version', () => {
  const {db, project, command, view, write} = library()
  const {segment_id, version} = project.segments[0]
  const edit = {command:'edit' as const, segment_id, layer:'target' as const, expected_version:version,
    text:'1.25 链接 https://example.org/a.b'}
  const first = command(edit)
  const receipt = db.write(first)
  const after = view()
  assert.deepEqual(db.write(first), receipt)
  assert.throws(() => db.write({...first, text:edit.text+'修改'} as typeof first), {code:'KEY_REUSED'})
  assert.throws(() => write(edit), {code:'STALE'})
  assert.deepEqual(view(), after)
  assert.equal(after.segments[0].target_version, 1)
  assert.equal(after.events.length, 1)
  assert.equal(after.receipts[0].receipt_id, receipt.receipt_id)
  assert.equal(after.project_revision, 2)
})

test('T08 source corrections invalidate only affected anchors and never erase the prior source', () => {
  const {project, view, write, db, project_id} = library()
  const s = project.segments[3]
  const span = {segment_id:s.segment_id, source_version:1, layer_version:1, text_layer:'source' as const,
    start:19,end:46,exact:'This sentence occurs twice.',prefix:'occurrence: ',suffix:' An'}
  assert.throws(() => write({command:'annotate', spans:[{...span, start:18}], body:'检查对应段落'}), {code:'INVALID_RANGE'})
  write({command:'annotate',spans:[span],body:'检查第二处'})
  write({command:'edit',segment_id:s.segment_id,layer:'source',expected_version:1,text:s.source_text+'!'})
  assert.equal(view().annotations[0].status, 'needs_reanchor')
  assert.equal(view().segments[2].source_version, 1)
  assert.equal(view().segments[3].source_version, 2)
  assert.equal(db.revision(project_id, 1).segments[3].source_text, s.source_text)
})

test('T02 incomplete sibling projects cannot block intact projects and remain untouched', () => {
  const {db, root, project} = library()
  const orphan = randomUUID()
  mkdirSync(join(root, orphan))
  assert.equal(db.catalog().projects[0].project_id,project.project_id)
  assert.deepEqual(db.catalog().unavailable,[orphan])
  assert.throws(() => db.open(orphan),{code:'INVALID_PROJECT'})
  assert.throws(() => db.init({kind:'text',project_id:orphan,name:'orphan',paragraphs:['one']}),{code:'INVALID_PROJECT'})
})
