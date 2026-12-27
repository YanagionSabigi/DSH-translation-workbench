import {test} from 'node:test'
import assert from 'node:assert/strict'
import {humanCommand, resultEnvelope, spanFromUtf16} from './index.ts'
import seed from '../../tests/fixtures/case.json' with {type: 'json'}

test('human and worker commands have distinct closed schemas', () => {
  const proposal_id = crypto.randomUUID()
  const commit = {project_id: seed.project_id, idempotency_key: crypto.randomUUID(),
    command: 'decide', proposal_id, expected_version: 1, action: 'edit',
    patch_hash: 'a'.repeat(64), display_material_hash: 'b'.repeat(64), final_content: '确定的最终文字'}
  assert.ok(humanCommand.safeParse(commit).success)
  assert.ok(!resultEnvelope.safeParse(commit).success)
  for (const invalid of [{action: 'accept'}, {action: 'edit', final_content: ' '},
    {patch_hash: null}, {actor:'owner'}, {command: 'submit_result'}]) {
    assert.ok(!humanCommand.safeParse({...commit, ...invalid}).success)
  }
})

test('Unicode selection converts UTF-16 to code points without splitting a surrogate pair', () => {
  const s = '甲🙂e\u0301 张'
  assert.deepEqual(spanFromUtf16(s, 1, 5), {start:1, end:4, exact:'🙂e\u0301', prefix:'甲', suffix:' 张'})
  assert.throws(() => spanFromUtf16(s, 2, 4))
})
