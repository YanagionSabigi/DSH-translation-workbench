import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the synthetic case preserves all five seed paragraphs and distinguishes both occurrences', () => {
  const input = readFileSync(new URL('./seed_case.md', import.meta.url), 'utf8')
  const data = JSON.parse(readFileSync(new URL('./case.json', import.meta.url), 'utf8'))
  const expected = [...input.matchAll(/^## P\d\r?\n\r?\n(.+)$/gm)].map(m => m[1])
  assert.equal(expected.length, 5)
  assert.deepEqual(data.segments.map((s: { source_text: string }) => s.source_text), expected)
  const ids = data.segments.map((s: { segment_id: string }) => s.segment_id)
  assert.equal(new Set(ids).size, 5)
  assert.equal(data.anchors.length, 2)
  assert.deepEqual(data.anchors.map((a: { segment_id: string }) => a.segment_id), ids.slice(2, 4))
  for (const anchor of data.anchors) {
    const s = data.segments[ids.indexOf(anchor.segment_id)]
    assert.equal([...s.source_text].slice(anchor.start, anchor.end).join(''), 'This sentence occurs twice.')
  }
})
