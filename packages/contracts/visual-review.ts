import {z} from 'zod'
import {id,sha} from './index.ts'
import type {Material} from './book-material.ts'

export const visualId=z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/)
  .refine(s=>!/^(con|prn|aux|nul|com[1-9]|lpt[1-9]|__proto__|constructor|prototype)$/i.test(s)&&!Object.hasOwn(Object.prototype,s))
const text=(n:number)=>z.string().max(n).refine(s=>s.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s))
const note=text(2000)
const math={syntax:z.enum(['tex','typst']),expression:text(4096).min(1)}
const edit=z.strictObject({mode:z.literal('edit'),...math})
const choice=z.discriminatedUnion('mode',[
  z.strictObject({mode:z.literal('keep')}),z.strictObject({mode:z.literal('omit')}),edit,
])
export const visualBatchLimit=200
const task=z.strictObject({id:visualId,note,mode:z.enum(['redraw','text','auto']).optional()})
const token=sha
const operation=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('open')}),
  z.strictObject({kind:z.literal('mark'),token,id:visualId,choice:choice.nullable()}),
  z.strictObject({kind:z.literal('request'),token,items:z.array(task).min(1).max(visualBatchLimit),
    imageNote:note.optional(),formulaNote:note.optional()}),
  z.strictObject({kind:z.literal('receive'),token}),
  z.strictObject({kind:z.literal('upload'),token,id:visualId,key:sha}),
  z.strictObject({kind:z.literal('decide'),token,id:visualId,vote:z.enum(['approve','redo','keep']).nullable(),note:note.optional()}),
  z.strictObject({kind:z.literal('translation'),token,id:visualId,vote:z.enum(['approve','keep']).nullable()}),
  z.strictObject({kind:z.literal('retry'),token}),
  z.strictObject({kind:z.literal('cancel'),token}),
  z.strictObject({kind:z.literal('publish'),token}),
])
export const visualSourcesRequest=z.strictObject({command:z.literal('visual_sources'),diagnose:sha.optional()})
export const visualRequest=z.strictObject({command:z.literal('visual'),key:sha,operation})
const drawing=z.enum(['html','tex'])
const base={id:visualId,reason:text(2000).trim().min(1),translation_proposal:text(20000).optional()}
const imageAnswer=z.strictObject({...base,kind:z.literal('image'),caption:text(4000),drawing:drawing.optional()})
const formulaAnswer=z.strictObject({...base,kind:z.literal('formula'),...math})
// Keep accepted text within the book reader's inline and table limits.
export const textAnswer=z.strictObject({...base,kind:z.literal('text'),content:text(12000),caption:text(4000),
  rows:z.array(z.array(text(4000)).min(1).max(500)).min(1).max(10000).optional(),header:z.boolean().optional()})
  .superRefine((value,ctx)=>{
    if(!value.rows){
      if(!value.content.trim())ctx.addIssue({code:'custom',message:'正文不能为空'})
      if(value.header)ctx.addIssue({code:'custom',message:'只有表格可以指定表头'})
    }
    else{
      if(value.content!=='')ctx.addIssue({code:'custom',message:'正文与表格行不能同时提供'})
      const width=value.rows[0]?.length??0
      if(!width||value.rows.some(row=>row.length!==width))ctx.addIssue({code:'custom',message:'表格必须是非空矩形'})
      if(!value.rows.some(row=>row.some(cell=>cell.trim())))ctx.addIssue({code:'custom',message:'表格不能全为空白'})
    }
  })
export const visualAnswer=z.strictObject({request_id:id,items:z.array(z.discriminatedUnion('kind',[imageAnswer,formulaAnswer,textAnswer])).min(1).max(visualBatchLimit)})
export type VisualOperation=z.infer<typeof operation>
export type VisualRow={
  id:string,n:number,kind:'image'|'formula',page:number|null,location:string,quote:string,
  caption:string,reason:string,suggestion:string,suspect:boolean,display:boolean,
  original?:Material,syntax?:'tex'|'typst',missing?:boolean,editIssue?:string,
  current_translation?:string,previous_translation?:string,
}
export type Drawing={kind:z.infer<typeof drawing>,source:Material,sha:string}
export type VisualTranslation={current:string,previous?:string,proposal:string}
export type VisualTranslationDecision=VisualTranslation&{vote:'approve'|'keep',round:number}
export type VisualCandidate=(
  |{kind:'image',caption:string,reason:string,image:Material,sha:string,drawing?:Drawing,origin?:'user_upload'}
  |{kind:'formula',syntax:'tex'|'typst',expression:string,tex:string,reason:string}
  |{kind:'text',content:string,rows?:string[][],caption:string,reason:string,header?:boolean}
)&{translation?:VisualTranslation}
export type VisualChoice={mode:'keep'}|{mode:'omit'}|(z.infer<typeof edit>&{tex:string})|
  {mode:'accepted',candidate:VisualCandidate,round:number}
export type VisualTask=z.infer<typeof task>&{candidate?:VisualCandidate,vote?:'approve'|'redo'|'keep',feedback?:string}
export type VisualRound={number:number,requestId:string,directory:string,prompt:string,drawing?:'svg-v1',
  imageNote?:string,formulaNote?:string,translationReview?:true,status:'waiting'|'compare',items:VisualTask[]}
export type VisualPublication={directory:string,file?:Material,prompt?:string}
export type VisualState={
  token:string,source:Material,coverage:'structure'|'markdown'|'all'|'suspects'|'unknown',rows:VisualRow[],
  skipped:number,badIndices:number[],duplicateIds:string[],
  choices:Record<string,VisualChoice>,translations?:Record<string,VisualTranslationDecision>,
  number:number,current?:VisualRound,published?:VisualPublication,
}

// Old rounds never asked reviewers for a second vote. Their suggestions
// remain evidence only. A redo carries forward any explicit translation vote.
export function needsTranslation(current:VisualRound|undefined,task:VisualTask,translations?:VisualState['translations']){
  return !!current?.translationReview&&task.vote!=='redo'&&!!task.candidate?.translation&&!translations?.[task.id]
}
