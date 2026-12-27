import {z} from 'zod'
import {sha} from './index.ts'
import type {Material} from './book-material.ts'

// Scope and URL are fixed by the owner. No API keys, paths or annotation text in requests.
const key=z.string().regex(/^[A-Z0-9]{8}$/)
const selected={book:key,attachment:key,filter:z.enum(['comments','all'])}
export const zoteroRequest=z.strictObject({
  command:z.literal('zotero'),operation:z.discriminatedUnion('kind',[
    z.strictObject({kind:z.literal('search'),query:z.string().trim().min(1).max(160)}),
    z.strictObject({kind:z.literal('attachments'),book:key}),
    z.strictObject({kind:z.literal('inspect'),...selected}),
    z.strictObject({kind:z.literal('save'),...selected,token:sha}),
  ]),
})
export type ZoteroOperation=z.infer<typeof zoteroRequest>['operation']
export type ZoteroBook={key:string,title:string,author:string,date:string}
export type ZoteroFile={key:string,title:string,format:'PDF'|'EPUB'}
export type ZoteroNote={key:string,kind:string,quote:string,comment:string,location:string,position:string,color:string,tags:string[]}
export type ZoteroResult=
  |{kind:'books',books:ZoteroBook[],more:boolean}
  |{kind:'files',files:ZoteroFile[]}
  |{kind:'notes',token:string,total:number,count:number,sample:ZoteroNote[]}
  |{kind:'saved',file:Material}

export const pdfNotesRequest=z.strictObject({command:z.literal('pdf_notes'),key:sha})
export type PdfNotes={pages:number,total:number,limited:boolean,
  sample:{page:number,kind:string,quote:string,comment:string,reply:boolean}[]}
export const zoteroSnapshot=(name:string)=>/^Zotero批注-[a-f0-9]{64}\.json$/u.test(name)
