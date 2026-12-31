import {z} from 'zod'
import {sha} from './index.ts'
import type {Material} from './book-material.ts'

// No caller-supplied path, previous wording, AI answer or approval state.
export const reviewRowLimit=20000
const line=z.string().max(4000).refine(s=>!!s.trim()&&!s.includes('\0'))
const rowId=z.string().regex(/^[a-zA-Z0-9._-]{1,96}$/).refine(k=>!Object.hasOwn(Object.prototype,k))
const choice=z.discriminatedUnion('mode',[
  z.strictObject({mode:z.literal('keep')}),
  z.strictObject({mode:z.literal('accept')}),
  z.strictObject({mode:z.literal('edit'),text:line}),
  z.strictObject({mode:z.literal('ask'),comment:line}),
])
const operation=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('open')}),
  z.strictObject({kind:z.literal('choose'),token:sha,id:rowId,choice:choice.nullable()}),
  // IDs are assigned by termSheet within this exact edition, never by a model.
  z.strictObject({kind:z.literal('accept_terms'),token:sha,ids:z.array(z.string().regex(/^t[1-9]\d{0,4}$/)).min(1).max(reviewRowLimit)}),
  z.strictObject({kind:z.literal('rest'),token:sha}),
  z.strictObject({kind:z.literal('request'),token:sha,renew:sha.optional()}),
  z.strictObject({kind:z.literal('receive'),token:sha,answer:sha}),
  z.strictObject({kind:z.literal('publish'),token:sha,renew:sha.optional()}),
  z.strictObject({kind:z.literal('audit'),token:sha,candidate:sha}),
  z.strictObject({kind:z.literal('apply_local'),token:sha}),
])
export const roundRequest=z.strictObject({command:z.literal('round'),key:sha,operation})
export type RoundOperation=z.infer<typeof operation>
export type Decision=z.infer<typeof choice>
// A question can refer back to a saved human choice. That choice is
// recovered by the host, never accepted from a UI request or model file.
type Picked=Exclude<Decision,{mode:'ask'}>
export type SavedDecision=Picked|{mode:'ask',comment:string,prior?:Picked}
export type Decisions=Record<string,SavedDecision>

export type AuditMissingItem={
  id:string
  location:string
  before:string
  expected:string
  reason:string
}
export type AuditUnexpectedChange={
  kind:'modified'|'missing'|'added'
  location:string
  expected:string
  actual:string
  reason:string
}
export type AuditSummary={
  ok:boolean
  candidatePath:string
  candidateName:string
  // The host attaches these identities after reading both files. A path is never a version.
  candidateKey?:string
  basisKey?:string
  basisListed?:boolean
  basisPath:string
  basisMatched:boolean
  totalDecisions:number
  appliedCount:number
  keptCount:number
  missingItems:AuditMissingItem[]
  unexpectedChanges:AuditUnexpectedChange[]
  repairPrompt?:string
}

export type RoundState={
  token:string
  choices:Decisions
  waiting?:{output:string,ticket:string,answer?:string,problem?:string,repairPrompt?:string}
  next?:Material
  published?:Material
  expiredDecision?:string
  applied?:Material
  audit?:AuditSummary
  auditExpired?:boolean
  prompt?:string
  previousRequest?:boolean
}
export type Profile='terms'|'review'

const text=z.string().max(4000)
export const revisionLine=z.object({
  id:rowId, target_id:rowId.optional(), location:line,
  before:line,proposal:line.nullable(),context:line,comment:text.default(''),
  evidence:text.default(''),rationale:line,baseline:line.optional(),question:text.default(''),
  turn:z.int().positive().optional(),
})
export const reviewContent=z.object({
  round:z.int().positive().max(10000).default(1),
  items:z.array(revisionLine).max(reviewRowLimit),
  basis:z.string().trim().max(1200).optional(),
  basis_sha256:z.string().trim().toLowerCase().regex(/^[0-9a-f]{64}$/).optional().catch(undefined),
})
export const answerItem=z.object({
  id:rowId,proposal:line.nullable(),rationale:line,evidence:text.default(''),
})
export const answerContent=z.object({
  request_id:z.string().min(1).max(100),
  items:z.array(answerItem).max(reviewRowLimit),
})
export type ReviewRow={
  id:string,target_id:string,source:string,location:string,
  baseline:string,before:string,proposal:string|null,
  context:string,comment:string,evidence:string,rationale:string,question:string,turn:number,
}
export function resolved(row:ReviewRow,decision?:Decision){
  switch(decision?.mode){
    case 'accept':return row.proposal
    case 'keep':return row.before
    case 'edit':return decision.text
    default:return null
  }
}
export function wording(row:ReviewRow,decision?:SavedDecision){
  return resolved(row,decision?.mode==='ask'?decision.prior:decision)??row.proposal??row.before
}
export const decisionLabel={keep:'保留上版',accept:'采用本轮',edit:'手动修改',ask:'待答复'}
export const reviewDecisionLabel={...decisionLabel,keep:'沿用上一版',accept:'已接受'}
export function canAccept(row:ReviewRow){
  return !!row.proposal?.trim()
}

/** Safely strip leading UTF-8 BOM and an outer single Markdown fenced code block without relaxing inner schema checks. */
export function unwrapJsonText(raw:string):string{
  const trimmed=raw.replace(/^\uFEFF/,'').trim()
  const fenced=/^```(?:json|jsonl|ndjson|javascript|js)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed)
  return fenced?fenced[1].replace(/^\uFEFF/,'').trim():trimmed
}
