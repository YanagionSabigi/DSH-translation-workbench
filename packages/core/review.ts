import {randomUUID} from 'node:crypto'
import {ensure, checkTokens, type HumanCommand} from '../contracts/index.ts'
import type {Project, Segment} from '../contracts/model.ts'
import {hash, segment} from './state.ts'

type Kind<T extends HumanCommand['command']> = Extract<HumanCommand, {command:T}>

export function invalidate(p: Project, s: Segment) {
  for (const c of p.candidates) {
    if (c.status === 'pending' && c.base.segment_id === s.segment_id) c.status = 'stale'
  }
  for (const q of p.proposals) {
    if ((q.status === 'proposed' || q.status === 'approved') && q.patches.some(x => x.entity_id === s.segment_id)) {
      q.status = 'stale'
      q.version++
    }
  }
  for (const a of p.annotations) {
    if (a.status === 'open' && a.spans.some(x => x.segment_id === s.segment_id &&
      (!!a.feedback || s.source_version !== x.source_version || (x.text_layer === 'target' && x.layer_version !== s.target_version)))) {
      a.status = 'needs_reanchor'
      a.version++
    }
  }
}

export function replaceTarget(p: Project, s: Segment, value: string, status: 'draft' | 'reviewed') {
  checkTokens(s.protected_tokens, value)
  s.target_text = value
  s.target_hash = hash(value)
  s.target_version++
  s.target_state = status
  s.version++
  invalidate(p, s)
}

export function edit(p: Project, c: Kind<'edit'>) {
  const s = segment(p, c.segment_id)
  ensure(c.expected_version === s.version, 'STALE', '段落已改动，请重新核对。')
  if (c.layer === 'target') replaceTarget(p, s, c.text, 'draft')
  else {
    checkTokens(s.protected_tokens, c.text)
    s.source_text = c.text
    s.source_hash = hash(c.text)
    s.source_version++
    s.version++
    if (s.target_version) s.target_state = 'stale'
    invalidate(p, s)
  }
  return {ids: [s.segment_id]}
}

export function annotate(p: Project, c: Kind<'annotate'>) {
  ensure(c.suggestion===undefined||c.spans.length===1&&c.spans[0].text_layer==='target',
    'INVALID_SCOPE','替换建议仅限单个译文选区。')
  let last = -1
  for (const x of c.spans) {
    const s = segment(p, x.segment_id)
    const index = p.segments.indexOf(s)
    ensure(index > last, 'INVALID_RANGE', '跨段批注须按阅读顺序排列。')
    last = index
    const source = x.text_layer === 'source'
    const chars = [...(source ? s.source_text : s.target_text)]
    ensure(x.source_version === s.source_version && x.layer_version === (source ? s.source_version : s.target_version),
      'STALE', '引文已有新版本，请重新划选。')
    ensure(x.start < x.end && x.end <= chars.length && chars.slice(x.start, x.end).join('') === x.exact &&
      chars.slice(0, x.start).join('').endsWith(x.prefix) && chars.slice(x.end).join('').startsWith(x.suffix),
      'INVALID_RANGE', '引文或上下文与当前稿不一致。')
  }
  const annotation_id = randomUUID()
  p.annotations.push({annotation_id, version:1, project_id:p.project_id, document_id:p.document_id,
    base_revision:p.project_revision, author_id:'owner', status:'open', body:c.body, spans:c.spans,
    ...(c.suggestion!==undefined?{local_suggestion:c.suggestion}:{})})
  return {ids:[annotation_id]}
}
