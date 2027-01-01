import {z} from 'zod'
import {id,sha,version} from './index.ts'

export const maxPdfBytes = 1024 * 1024 * 1024
export const blockBytes = 144 * 1024
export const textLimit = 12 * 1024 ** 2
export const maxPages = 10000
const line = (length:number) => z.string().max(length).regex(/^[^\u0000-\u001f]*$/u).refine(s=>s.isWellFormed())
const apiPort=z.int().min(1024).max(65535).optional()
export const ocrEngineId=z.string().regex(/^[a-z][a-z0-9-]{0,30}$/)
const options = z.strictObject({
  apiPort,reuseBatches:z.boolean().optional(),keepEmptyScans:z.literal(true).optional(),
  title:line(160).refine(s=>!!s.trim()),author:line(160),
  engine:ocrEngineId.optional(),
  pages:line(500).refine(s=>!!s.trim()),mode:z.enum(['auto','text','ocr']),
})
const type = z.literal('publication.v1')
export const publicationRequest = z.discriminatedUnion('command',[
  z.strictObject({type,command:z.literal('list')}),
  z.strictObject({type,command:z.literal('indexed'),id,key:sha,intent:z.enum(['quick','reflow','pro'])}),
  z.strictObject({type,command:z.literal('begin'),id,intent:z.enum(['quick','reflow','pro']).optional(),
    name:line(255).refine(s=>/^[^\\/:*?"<>|]+\.pdf$/i.test(s)),
    size:z.int().min(8).max(maxPdfBytes),sha256:sha}),
  z.strictObject({type,command:z.literal('append'),id,offset:version,
    data:z.string().min(4).max(blockBytes*4/3).regex(/^[a-zA-Z0-9+/]+={0,2}$/)}),
  z.strictObject({type,command:z.literal('inspect'),id}),
  z.strictObject({type,command:z.literal('refresh'),id}),
  z.strictObject({type,command:z.literal('reopen'),id,newId:id,rescan:z.literal(true).optional(),intent:z.enum(['quick','reflow']).optional()}),
  z.strictObject({type,command:z.literal('start'),id,options,next:z.enum(['quick','reflow']).optional()}),
  z.strictObject({type,command:z.literal('get'),id}),
  z.strictObject({type,command:z.literal('cancel'),id}),
  z.strictObject({type,command:z.literal('download'),id,offset:version}),
])
const pages=z.int().min(1).max(maxPages)
const ready=z.strictObject({status:z.literal('ready'),pages,
  routes:z.array(z.enum(['native','blank','ocr'])).max(maxPages),title:z.string().max(140),
  engines:z.array(z.strictObject({id:z.string().max(31),label:z.string().max(64),apiPort,
    profile:z.string().regex(/^[A-Za-z0-9_+-]{1,48}$/).optional()})).max(32),
  ocrAvailable:z.boolean()})
const result=z.strictObject({
  status:z.literal('done'),artifact:z.literal('book.json').optional(),pages,chapters:z.int().positive(),size:z.int().positive(),
  sourceHash:sha,sha256:sha,reviewed:z.literal(false),preview:z.string().max(1200),
  issues:z.array(z.string().max(512)).max(24),issueCount:version,
  preservedPages:z.array(pages).max(maxPages).optional(),
  native:version,blank:version,ocr:version,tables:version,images:version,proofs:version,
})
const progress=z.strictObject({status:z.literal('progress'),stage:z.enum(['inspect','ocr','extract','package','verify']),
  done:version,total:z.int().positive()})
export const publicationEvent=z.discriminatedUnion('status',[
  ready,result,progress,z.strictObject({status:z.literal('error'),code:z.string().max(40),message:z.string().max(400)}),
])
export type PublicationEvent=z.infer<typeof publicationEvent>
export type PublicationRequest=z.infer<typeof publicationRequest>
export type EditionOptions=z.infer<typeof options>
export type Edition = {
  paper?:import('./paper.ts').PaperInfo,
  previouslyExtracted?:true,
  indexKey?:string,intent?:'quick'|'reflow'|'pro',next?:'quick'|'reflow',project?:string,handoffError?:string,parent?:string,rescan?:true, priorOptions?:EditionOptions,
  bookHash?:string, id:string, name:string, size:number, sha256:string, received:number, updated:number,
  state:'uploading'|'inspecting'|'ready'|'running'|'cancelled'|'done'|'failed'|'interrupted',
  inspection?:z.infer<typeof ready>, options?:EditionOptions, progress?:z.infer<typeof progress>,
  result?:z.infer<typeof result>, error?:string,
}
export type RecentEdition = Pick<Edition,'id'|'name'|'state'|'updated'> & Partial<Pick<Edition,'intent'|'project'|'next'|'received'|'size'|'progress'|'parent'|'rescan'>> & {title?:string,initialComplete?:boolean,hasProduct?:boolean,archived?:boolean}
export type DownloadPart = {offset:number,data:string}
type Action<T> = T extends unknown ? Omit<T,'type'> : never
export type PublicationAction = Action<PublicationRequest>
type Answer<T> = T extends {command:'list'} ? RecentEdition[] :
  T extends {command:'download'} ? DownloadPart : Edition
export type Publisher = <T extends PublicationAction>(action:T)=>Promise<Answer<T>>

export function selectedPages(spec:string,total:number) {
  const numbers=new Set<number>()
  if (!spec.trim()) return Array.from({length:total},(_,index)=>index+1)
  for (const part of spec.replace(/，/g,',').split(',')) {
    const range=/^\s*([1-9]\d{0,5})(?:\s*[-–]\s*([1-9]\d{0,5}))?\s*$/.exec(part)
    if (!range) return []
    const a=Number(range[1])
    const b=Number(range[2] || range[1])
    if (a>b || b>total) return []
    for (let n=a;n<=b;n++) numbers.add(n)
  }
  return [...numbers].sort((a,b)=>a-b)
}
