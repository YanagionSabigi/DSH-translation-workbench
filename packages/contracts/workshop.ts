import {z} from 'zod'
import {domainId,type Domain} from './book-draft.ts'
import {sha} from './index.ts'

export const ruleLimit=30000
const safeText=(limit:number)=>z.string().trim().min(1).max(limit).refine(s=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(s))
const name=z.string().trim().min(1).max(60).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u)
export const memoryInput=z.strictObject({name,rules:safeText(ruleLimit)})
export const memoryFile=memoryInput.extend({type:z.literal('work-memory.v1')})
export const moduleFile=z.strictObject({
  type:z.literal('translation-module.v1'),name,base:domainId,rules:safeText(ruleLimit),
  terms:z.array(z.strictObject({source:safeText(200),target:safeText(200),sense:safeText(500).optional()})).max(1000).optional(),
})
export type Reference={key:string,path:string,name:string,sha:string}
export type Resource=Reference&{base?:Domain,preview:string}
export type Workshop={memories:Resource[],modules:Resource[],ignored:number}
export type Recipe=z.infer<typeof recipe>
export type Memory=z.infer<typeof memoryInput>
export type Distilled={memory?:Reference,glossary?:string}
const distinct=(v:string[])=>new Set(v).size===v.length
const recipe=z.strictObject({
  name,instruction:safeText(4000),builtins:z.array(domainId).max(4).refine(distinct),
  modules:z.array(sha).max(16).refine(distinct),memories:z.array(sha).max(16).refine(distinct),
})
export const workshopRequest=z.discriminatedUnion('command',[
  z.strictObject({type:z.literal('workshop.v1'),command:z.literal('list')}),
  z.strictObject({type:z.literal('workshop.v1'),command:z.literal('compose'),recipe}),
])
export type WorkshopRequest=z.infer<typeof workshopRequest>
export type WorkshopResult=Workshop&{prompt?:string,output?:string}
