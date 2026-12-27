import {test} from 'node:test'
import assert from 'node:assert/strict'
import seed from '../../tests/fixtures/case.json' with {type: 'json'}
import mock from '../../tests/fixtures/mock-result.json' with {type: 'json'}
import examples from '../../tests/fixtures/counterexamples.json' with {type: 'json'}
import {validateRows} from './index.ts'

test('T03 ordered by identity even when the provider returns a different order', () => {
  assert.deepEqual(validateRows(seed.segments, {items: [...mock.items].reverse()}), mock.items)
})

test('T03 incomplete, duplicated or foreign IDs and a missing formula do not pass validation', () => {
  for (const example of examples.slice(0, 4)) {
    const data = structuredClone(mock)
    const index = data.items.findIndex(r => r.segment_id === example.segment_id)
    if (example.action === 'drop') data.items.splice(index, 1)
    if (example.action === 'duplicate') data.items[0] = {segment_id: example.segment_id, text: '不同内容'}
    if (example.action === 'replace_id') data.items[index].segment_id = crypto.randomUUID()
    if (example.action === 'erase_math') data.items[index].text = '遗漏了公式。⟦AT:footnote:n01⟧'
    assert.throws(() => validateRows(seed.segments, data), {code: example.expected})
  }
})

test('T03 results cannot inject a decision, forged fields, reordered or invented markers', () => {
  assert.throws(() => validateRows(seed.segments, {...mock, action: 'approve'}), {code: 'INVALID_RESULT'})
  for (const text of ['⟦AT:footnote:n01⟧ ⟦AT:math:m01⟧', mock.items[1].text + '⟦AT:extra⟧']) {
    const result = structuredClone(mock)
    result.items[1].text = text
    assert.throws(() => validateRows(seed.segments, result), {code: 'PROTECTED_TOKEN'})
  }
})

test('P3 references and URL suffixes are exact, and revisions need a reason', () => {
  for (const [n, before, after] of [[3, 'P3','P30'], [0,'/a.b','/a.b+']] as const) {
    const bad = structuredClone(mock)
    bad.items[n].text = bad.items[n].text.replace(before,after)
    assert.throws(() => validateRows(seed.segments, bad), {code:'PROTECTED_TOKEN'})
  }
  assert.throws(() => validateRows(seed.segments, mock, 'propose_revision'), {code:'MISSING_REASON'})
})
