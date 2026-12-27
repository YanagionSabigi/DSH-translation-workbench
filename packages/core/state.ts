import {createHash, randomUUID} from 'node:crypto'
import {sample,sampleNotes} from './review-sample.ts'
import seed from '../../tests/fixtures/case.json' with {type: 'json'}
import {ensure, protectedTokens, type Init} from '../contracts/index.ts'
import type {Project, Segment} from '../contracts/model.ts'

export function hash(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}
export function fingerprint(value: unknown): string {
  const encoded = JSON.stringify(value, (_key, child) => {
    if (typeof child === 'number' && !Number.isFinite(child)) throw TypeError('Invalid JSON number')
    if (!child || Array.isArray(child) || typeof child !== 'object') return child
    return Object.fromEntries(Object.keys(child).sort().map(key => [key, child[key]]))
  })
  return hash(encoded)
}

export const demoId = seed.project_id
export function projectFor(input:Init) {
  return input.kind==='demo'?(input.sample==='review'?sample.project_id:demoId):input.project_id
}
export const demoRules = Object.freeze({
  version: 1, preset: seed.rules.executed_ruleset, names: seed.rules.person_names,
  punctuation: seed.rules.ordinary_chinese_only, approved_terms: [], glossary_revision: 0,
})
export function initial(input: Init): {state: Project, original: string} {
  const example=input.kind==='demo'&&input.sample==='review'
  const book=example?sample:seed
  const values = input.kind === 'demo' ? book.segments : input.paragraphs.map(source_text => ({
    segment_id: randomUUID(), node_id: randomUUID(), source_text,
  }))
  const original = values.map(v => v.source_text).join('\n\n')
  const segments: Segment[] = values.map(({node_id, segment_id, source_text}) => ({
    node_id, segment_id, version: 1, source_version: 1, source_text, source_hash: hash(source_text),
    target_version: 0, target_text: '', target_hash: hash(''), target_state: 'empty',
    protected_tokens: protectedTokens(source_text),
  }))
  const state:Project={
    schema_version: 1, kind: input.kind, project_id: projectFor(input),
    document_id: input.kind === 'demo' ? book.document_id : randomUUID(),
    project_revision: 1, name: input.kind === 'demo' ? book.name : input.name,
    source_sha256: hash(original), rule_snapshot_id: fingerprint(demoRules), segments,
    annotations: [], candidates: [], proposals: [], decisions: [], jobs: [], applications: [],
  }
  if(example){
    for(const [i,s] of segments.entries()){
      const {draft}=sample.segments[i]
      if(draft)Object.assign(s,{target_state:'draft',target_version:1,target_text:draft,target_hash:hash(draft)})
    }
    state.annotations=sampleNotes(state)
  }
  return {original,state}
}
export function segment(p: Project, id: string) {
  const s = p.segments.find(item => item.segment_id === id)
  ensure(s, 'UNKNOWN_ID', '找不到指定段落。')
  return s
}
