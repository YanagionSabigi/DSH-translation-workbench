import {z} from 'zod'
import {id,sha,version} from './index.ts'
import type {Reference} from './workshop.ts'
import {trialPages} from './flow.ts'

export const domains={general:'通用',math:'数学',economics:'经济学',marxism:'马克思主义'} as const
// The three studio designs each ship with matching reflowable and print resources.
export const classics={manuscript:'中文书稿',essays:'文学随笔',academic:'学术读本'} as const
export type Classic=keyof typeof classics
export const isClassic=(key:unknown):key is Classic=>typeof key==='string'&&Object.hasOwn(classics,key)
export const templates={epub:'EPUB',rosepine:'玫瑰松',mathemagic:'Mathemagic',mathtranslations:'数译',...classics} as const
export type Domain=keyof typeof domains
export type Template=keyof typeof templates
export const hasPaperChoices=(template:Template)=>template==='rosepine'||template==='mathemagic'
export const templateLabel=(template:Template,white:boolean)=>templates[template]+(hasPaperChoices(template)?white?'·白底':'·暖色':'')

export const taskNames={
  quick:'整书翻译',resume:'采用词表并继续翻译',trial:'选页试译',terms:'提取术语表',
  polish:'润色校对',layout:'排版',repair:'修复并继续排版',checks:'规格检查',review:'审校',cover:'设计封面',
} as const
export type Stage=keyof typeof taskNames
export const domainId=z.enum(Object.keys(domains) as Domain[])
export const bookSource=z.discriminatedUnion('kind',[
    z.strictObject({kind:z.literal('book'),id,revision:version}),
    z.strictObject({kind:z.literal('pdf'),id}),
    z.strictObject({kind:z.literal('indexed'),id:z.string().regex(/^[a-f0-9]{64}$/)}),
    z.strictObject({kind:z.literal('upload'),id,file:z.enum(['cache.json','book.json']),title:z.string().trim().min(1).max(156)}),
  ])
export type BookSource=z.infer<typeof bookSource>

// The browser may name a verified item, never an arbitrary path or command.
export const draftRequest=z.strictObject({
  type:z.literal('book-draft.v1'),source:bookSource,
  stage:z.enum(Object.keys(taskNames) as Stage[]).optional(),
  basis:sha.optional(),lexicon:sha.optional(),attachment:sha.optional(),cover:sha.optional(),
  pages:trialPages.optional(),
  domain:domainId.optional(),customModule:sha.optional(),
  memories:z.array(sha).min(1).max(16).refine(v=>new Set(v).size===v.length).optional(),
  template:z.enum(Object.keys(templates) as Template[]).optional(),
  logos:z.boolean().optional(),
})
export type DraftRequest=z.infer<typeof draftRequest>
export type DraftSelection=Omit<DraftRequest,'type'>
export type DraftFiles={
  project:string, work:string, input:string, glossary?:string, originalPdf?:string, originalTex?:string,
  guide?:string, edition?:string, basis?:string, lexicon?:string, attachment?:string, cover?:string,
  reviewedGlossary?:string,reviewedVectors?:true,reviewedVectorManifest?:string,
  attachmentKind?:'pdf'|'weread'|'zotero'|'issues',
  customModule?:Reference,memories?:Reference[],
  domain?:string, template?:string, logos?:string, extractedPages?:string, external?:boolean,
}
