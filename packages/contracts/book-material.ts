import {z} from 'zod'
import {visualRequest,visualSourcesRequest,visualProgressRequest,visualSignalRequest,type VisualState} from './visual-review.ts'
import {roundRequest,type RoundState} from './review-round.ts'
import {pdfNotesRequest,zoteroRequest,type PdfNotes,type ZoteroResult} from './reader-sources.ts'
import {id,sha} from './index.ts'
import {blockBytes,maxPdfBytes} from './publication.ts'
import {bookSource,domainId,type BookSource} from './book-draft.ts'

export const imageLimit=16*1024**2
export const textLimit=12*1024**2
const kinds=z.enum(['pdf','json','txt','md','png','jpg','webp'])
export type UploadKind=z.infer<typeof kinds>
export const fileLimit=(kind:UploadKind)=>kind==='pdf'?maxPdfBytes:['json','txt','md'].includes(kind)?textLimit:imageLimit
const part=z.int().min(0).max(2**32)
const data=z.string().min(4).max(blockBytes*4/3).regex(/^[a-zA-Z0-9+/]+={0,2}$/)
export const materialRequest=z.strictObject({
  type:z.literal('book-material.v1'),source:bookSource,
  action:z.discriminatedUnion('command',[
    roundRequest,zoteroRequest,pdfNotesRequest,visualRequest,visualSourcesRequest,visualProgressRequest,visualSignalRequest,
    z.strictObject({command:z.literal('list')}),
    z.strictObject({command:z.literal('read'),key:sha,offset:part}),
    z.strictObject({command:z.literal('reference'),domain:domainId,offset:part}),
    z.strictObject({command:z.literal('begin'),kind:kinds,size:z.int().positive().max(maxPdfBytes),sha256:sha,
      purpose:z.literal('visual').optional()}),
    z.strictObject({command:z.literal('append'),id,offset:part,data}),
    z.strictObject({command:z.literal('finish'),id}),
    z.strictObject({command:z.literal('cancel'),id}),
  ]),
})
export type MaterialRequest=z.infer<typeof materialRequest>
export type MaterialAction=MaterialRequest['action']
export type MaterialGroup='work'|'product'|'terms'|'feedback'|'issues'|'cover'|'proof'|'review'|'record'
export type Material={key:string,path:string,name:string,group:MaterialGroup,size:number,updated:number,
  // List only. The host verified a publication in this project with this file version.
  reviewedGlossary?:true}
/** projectKey groups browser preferences across imports of one book. It never authorizes file access. */
export type Catalog={items:Material[],truncated:boolean,visualBases?:Material[],projectKey?:string,diagnosis?:ChecklistDiagnosis}
export type ChecklistDiagnosis={key:string,badIndices:number[],duplicateIds:string[]}
export type Block={data:string,size:number}
export type MaterialAnswer<A extends MaterialAction>=A['command'] extends 'zotero'?ZoteroResult:A['command'] extends 'pdf_notes'?PdfNotes:
  A['command'] extends 'visual_signal'?{key?:string}:
  A['command'] extends 'visual_progress'?{stamp:string}:
  A['command'] extends 'visual'?VisualState:
  A['command'] extends 'round'?RoundState:A['command'] extends 'list'|'visual_sources'?Catalog:
  A['command'] extends 'read'|'reference'?Block:A['command'] extends 'begin'?{id:string}:
  A['command'] extends 'append'?{received:number}:A['command'] extends 'finish'?Material:{cancelled:true}
export type Materials=<A extends MaterialAction>(source:BookSource,action:A)=>Promise<MaterialAnswer<A>>
