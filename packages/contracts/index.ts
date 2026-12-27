import {z} from 'zod'
import {ruleSet} from './rules.ts'
import {isAudit, operations, review, rolePrompt, roles, type Operation} from './agents.ts'

export const id = z.uuid()
export const sha = z.string().regex(/^[a-f0-9]{64}$/)
export const version = z.int().nonnegative()
export const text = z.string().min(1).max(12000).regex(/\S/u).refine(value => value.isWellFormed())
export const row = z.strictObject({segment_id: id, text, reason: z.string().trim().min(1).max(1500).refine(s=>s.isWellFormed()).optional(), review:review.optional()})
export const response = z.strictObject({items: z.array(row).max(5)})
export type ResultRow = z.infer<typeof row>

export class WorkbenchError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}
export function ensure(condition: unknown, code: string, message: string): asserts condition {
  if (!condition) throw new WorkbenchError(code, message)
}

type Target = {segment_id: string, protected_tokens: readonly string[]}

/** Only demo-v1 token classes. Never normalize whitespace or Unicode before checking. */
export function protectedTokens(value: string): string[] {
  return value.match(/⟦AT:[^⟦⟧\r\n]+⟧|https?:\/\/[a-zA-Z0-9._~:/?#@!$&'()*+,;=%-]*[a-zA-Z0-9_~/#=%?&'()*+;@:-]|\d+\.\d+|α|🙂|\bP\d+[\w-]*/gu) ?? []
}

export function checkTokens(expected: readonly string[], content: string) {
  const observed = protectedTokens(content)
  ensure(observed.length === expected.length && observed.every((v, i) => v === expected[i]) &&
    !/[⟦⟧]/u.test(content.replace(/⟦AT:[^⟦⟧\r\n]+⟧/gu, '')),
    'PROTECTED_TOKEN', '受保护标记、链接或小数有改动，请核对原文。')
}

export function validateRows(targets: readonly Target[], value: unknown, operation: Operation = 'translate'): ResultRow[] {
  return validateAssignment(targets,value,operation,response)
}

// The original short-task protocol still accepts at most five rows. A book
// window gets its exact membership from the immutable task manifest.
const bookResponse=z.strictObject({items:z.array(row)})
export function validateBookRows(targets:readonly Target[],value:unknown,operation:Operation):ResultRow[]{
  return validateAssignment(targets,value,operation,bookResponse)
}
function validateAssignment(targets:readonly Target[],value:unknown,operation:Operation,schema:typeof response){
  const parsed = schema.safeParse(value)
  ensure(parsed.success, 'INVALID_RESULT', '返回格式不符合工作台协议。')
  const expected = new Set(targets.map(t => t.segment_id))
  ensure(expected.size === targets.length && expected.size > 0, 'INVALID_SCOPE', '输入范围必须非空且不重复。')
  const rows = new Map<string, ResultRow>()
  for (const item of parsed.data.items) {
    ensure(expected.has(item.segment_id), 'UNKNOWN_ID', '结果包含任务外的段落。')
    ensure(!rows.has(item.segment_id), 'DUPLICATE_ID', '结果包含重复段落。')
    rows.set(item.segment_id, item)
  }
  return targets.map(target => {
    const item = rows.get(target.segment_id)
    ensure(item, 'MISSING_ID', '返回的段落不完整。')
    ensure(operation === 'translate' || item.reason, 'MISSING_REASON', '校润和审校结果需要逐段说明理由。')
    ensure(isAudit(operation)===!!item.review, 'INVALID_RESULT', '此任务的审校字段不完整或多余。')
    checkTokens(target.protected_tokens, item.text)
    return item
  })
}

export const span = z.strictObject({
  segment_id: id, source_version: version, text_layer: z.enum(['source', 'target']),
  layer_version: version, start: version, end: version, exact: text,
  prefix: z.string().max(64), suffix: z.string().max(64),
})
export type Span = z.infer<typeof span>

export function spanFromUtf16(value: string, from: number, to: number) {
  const left = value.slice(0, from), exact = value.slice(from, to), right = value.slice(to)
  ensure(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from < to && to <= value.length &&
    left.isWellFormed() && exact.isWellFormed() && right.isWellFormed(),
    'INVALID_RANGE', '选区无效，请重新选择完整字符。')
  const start = [...left].length
  return {start, end: start + [...exact].length, exact, prefix: [...left].slice(-16).join(''), suffix: [...right].slice(0, 16).join('')}
}

const feedbackText=(max:number)=>z.string().max(max).regex(/\S/u).refine(s=>s.isWellFormed()&&s.length<=max)
export const feedback=z.strictObject({
  schema:z.literal('dsh.feedback.v1'),state:z.literal('submitted'),
  submission_id:id,project_id:id,document_id:id,package_id:id,material_hash:sha,base_revision:version,
  reader:feedbackText(48).refine(s=>!/[\u0000-\u001f\u007f]/u.test(s)),
  entries:z.array(z.strictObject({
    entry_id:id,spans:z.array(span).min(1).max(5),body:feedbackText(2000),
    suggestion:feedbackText(12000).optional(),
  })).min(1).max(50),
})
export type Feedback=z.infer<typeof feedback>

export const initRequest = z.discriminatedUnion('kind', [
  z.strictObject({kind: z.literal('demo'), sample:z.literal('review').optional()}),
  z.strictObject({kind: z.literal('text'), project_id: id, name: z.string().trim().min(1).max(80),
    paragraphs: z.array(text).min(1).max(5)}),
])
export type Init = z.infer<typeof initRequest>
export const planRequest = z.strictObject({
  operation: z.enum(operations),
  role_prompt: rolePrompt.optional(),
  annotation_ids: z.array(id).min(1).max(50).optional(),
  segment_ids: z.array(id).min(1).max(5),
  instruction: z.string().max(1500).refine(s=>s.isWellFormed()),
  rules: ruleSet.optional(),
})
export type PlanRequest = z.infer<typeof planRequest>
const key = {project_id: id, idempotency_key: id}
const target = {segment_id: id, expected_version: version}
const proposal = {proposal_id: id, expected_version: version, patch_hash: sha}
const decide = {...key, command: z.literal('decide'), ...proposal, display_material_hash: sha}
const change = z.strictObject({...key, command: z.literal('edit'), ...target, layer: z.enum(['source','target']), text})
const adopt = z.strictObject({...key, command: z.literal('adopt'), ...target, candidate_id: id})
const annotate = z.strictObject({...key, command: z.literal('annotate'),
  spans: z.array(span).min(1).max(5), body: z.string().trim().min(1).max(2000),suggestion:feedbackText(12000).optional()})
const keep = z.strictObject({...decide, action:z.literal('keep')})
const approve = z.strictObject({...decide, action:z.literal('accept'), apply_now:z.literal(true).optional()})
const rewrite = z.strictObject({...decide, action: z.literal('edit'), final_content: text, apply_now:z.literal(true).optional()})
const comment = z.strictObject({...decide, action: z.literal('comment'), body: z.string().trim().min(1).max(2000)})
const apply = z.strictObject({...key, command: z.literal('apply'), ...proposal, decision_id: id})
const execute = z.strictObject({...key, command: z.literal('execute'), request: planRequest, input_hash: sha})
const cancel = z.strictObject({...key, command: z.literal('cancel'), job_id: id, expected_version: version, epoch: version})
const reading=z.strictObject({...key,command:z.literal('create_reading'),expected_revision:version,
  segment_ids:z.array(id).min(1).max(5)})
const importFeedback=z.strictObject({...key,command:z.literal('import_feedback'),feedback})
const savePrompts=z.strictObject({...key,command:z.literal('save_prompts'),expected_version:version,roles})
export const humanCommand = z.union([reading,importFeedback,savePrompts,change, adopt, annotate, keep, approve, rewrite, comment, apply, execute, cancel])
export type HumanCommand = z.infer<typeof humanCommand>
export type Body<T> = T extends unknown ? Omit<T, 'project_id' | 'idempotency_key'> : never
export type Intent = Body<HumanCommand>

export const resultEnvelope = z.strictObject({
  project_id: id, job_id: id, run_id: id, epoch: version, request_id: id, input_hash: sha, result_id: id, result: response,
})
export type Envelope = z.infer<typeof resultEnvelope>
export const apiRequest = z.discriminatedUnion('type', [
  z.strictObject({type: z.literal('catalog')}),
  z.strictObject({type: z.literal('init'), input: initRequest}),
  z.strictObject({type: z.literal('open'), project_id: id}),
  z.strictObject({type: z.literal('preview'), project_id: id, request: planRequest}),
  z.strictObject({type: z.literal('write'), input: humanCommand}),
])
export type ApiRequest = z.infer<typeof apiRequest>
