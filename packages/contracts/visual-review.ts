import {z} from 'zod'
import {id,sha} from './index.ts'
import type {Material} from './book-material.ts'
import {textLimit} from './publication.ts'

const placeholder=/^(?:(?:未提供|未找到|没有|缺少|无)(?:图注|现成译文|本轮建议|此版本)|之前版本(?:[：:]\s*|\s+)无此版本)。?$/
export const visualPlaceholder=(value?:string)=>!!value&&value.split('·').every(part=>placeholder.test(part.trim()))
export const visualId=z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/)
  .refine(s=>!/^(con|prn|aux|nul|com[1-9]|lpt[1-9]|__proto__|constructor|prototype)$/i.test(s)&&!Object.hasOwn(Object.prototype,s))
const text=(n:number)=>z.string().max(n).refine(s=>s.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s))
const note=text(2000)
const math={syntax:z.enum(['tex','typst']),expression:text(4096).min(1)}
const edit=z.strictObject({mode:z.literal('edit'),...math})
const choice=z.discriminatedUnion('mode',[
  z.strictObject({mode:z.literal('keep')}),z.strictObject({mode:z.literal('omit')}),edit,
])
// A work order may cover the entire visual inventory.
export const visualInventoryLimit=100000
const task=z.strictObject({id:visualId,note,mode:z.enum(['redraw','text','auto']).optional()})
const token=sha
const selection=z.strictObject({id:visualId,note,mode:z.enum(['auto','redraw'])})
const view=z.strictObject({
  page:z.int().min(0).max(visualInventoryLimit),anchor:visualId.optional(),
  filter:z.enum(['all','image','formula','selected','unreviewed','mathImage','restore','decoration','uncertain','realImage','screenPending','model']),
  query:text(2000),suspects:z.boolean(),compare:z.boolean(),
})
const progressChange=z.strictObject({
  stamp:sha.optional(),put:z.array(selection).max(visualInventoryLimit),remove:z.array(visualId).max(visualInventoryLimit),
  imageNote:note,formulaNote:note,view,
})
export const visualProgressRequest=z.strictObject({command:z.literal('visual_progress'),key:sha,token,change:progressChange})
export type VisualProgressChange=z.infer<typeof progressChange>
export type VisualProgress=Pick<VisualProgressChange,'imageNote'|'formulaNote'|'view'>&{stamp:string,items:z.infer<typeof selection>[]}
const operation=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('open'),screenFrom:z.string().regex(/^[0-9a-f]{16}$/).optional()}),
  z.strictObject({kind:z.literal('mark'),token,id:visualId,choice:choice.nullable()}),
  z.strictObject({kind:z.literal('request'),token,items:z.array(task).min(1).max(visualInventoryLimit),
    imageNote:note.optional(),formulaNote:note.optional()}),
  z.strictObject({kind:z.literal('submit'),token,stamp:sha}),
  z.strictObject({kind:z.literal('recover'),token,key:sha}),
  z.strictObject({kind:z.literal('screen'),token}),
  z.strictObject({kind:z.literal('readScreen'),token,reply:text(textLimit).optional()}),
  z.strictObject({kind:z.literal('cancelScreen'),token}),
  z.strictObject({kind:z.literal('recoverScreen'),token,key:sha,requestId:id.optional()}),
  z.strictObject({kind:z.literal('omitDecorations'),token,ids:z.array(visualId).min(1).max(visualInventoryLimit)}),
  z.strictObject({kind:z.literal('receive'),token}),
  z.strictObject({kind:z.literal('upload'),token,id:visualId,key:sha}),
  z.strictObject({kind:z.literal('decide'),token,id:visualId,vote:z.enum(['approve','redo','keep']).nullable(),note:note.optional()}),
  z.strictObject({kind:z.literal('translation'),token,id:visualId,vote:z.enum(['approve','keep']).nullable()}),
  z.strictObject({kind:z.literal('retry'),token}),
  z.strictObject({kind:z.literal('cancel'),token}),
  z.strictObject({kind:z.literal('publish'),token,confirmedOnly:z.literal(true).optional()}),
])
export const visualSignalRequest=z.strictObject({command:z.literal('visual_signal'),key:sha,token,requestId:id})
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
export const visualAnswer=z.strictObject({request_id:id,items:z.array(z.discriminatedUnion('kind',[imageAnswer,formulaAnswer,textAnswer])).min(1).max(visualInventoryLimit)})
export function boundIds(ids:string[]){
  return ids.length===1?z.literal(ids[0]):z.enum(ids)
}

// Generate the narrower, per-order contract from the same field definitions
// as the reader. Relational checks (one entry per ID, rectangular tables,
// attachment hashes, TeX validity) remain authoritative at import.
export function visualAnswerSchema(requestId:string,tasks:{id:string,kind:VisualRow['kind'],mode?:VisualTask['mode']}[]){
  const ids=(kind:'image'|'text'|'formula')=>tasks.filter(t=>kind==='formula'?t.kind==='formula':
    t.kind==='image'&&(kind==='text'?t.mode==='text'||t.mode==='auto':t.mode!=='text')).map(t=>t.id)
  const images=ids('image'),formulas=ids('formula'),texts=ids('text')
  const types:z.ZodType[]=[]
  if(images.length)types.push(imageAnswer.required({drawing:true}).extend({id:boundIds(images)}))
  if(formulas.length)types.push(formulaAnswer.extend({id:boundIds(formulas)}))
  if(texts.length)types.push(textAnswer.safeExtend({id:boundIds(texts)}))
  return z.toJSONSchema(z.strictObject({
    request_id:z.literal(requestId),
    items:z.array(types.length===1?types[0]:z.union(types)).length(tasks.length)
      .describe('按本轮任务逐项交付。每个 ID 恰好一次，不可新增、遗漏或重复。表格各行等宽，正文和表格二选一。'),
  }))
}
// A project copied to a new host may retain its work orders but not the
// review database. Only annotations and verifiable evidence identify a round.
export const archivedRequest=z.object({
  request_id:id,round:z.int().min(1).max(visualInventoryLimit),source:text(4096),sha256:sha,
  imageNote:note.optional(),formulaNote:note.optional(),translation_review:z.literal(true),
  drawing:z.literal('svg-v1').optional(),
  items:z.array(task.extend({kind:z.enum(['image','formula']),mode:z.enum(['redraw','text','auto']),
    original_sha256:sha.optional(),original:text(300).optional(),display:z.boolean(),quote:z.string(),caption:z.string(),
    previous:z.never().optional(),translation_decided:z.never().optional(),
  }).strip()).min(1).max(visualInventoryLimit),
})
export type VisualOperation=z.infer<typeof operation>
export type VisualRow={
  id:string,n:number,kind:'image'|'formula',page:number|null,location:string,quote:string,
  caption:string,reason:string,suggestion:string,suspect:boolean,display:boolean,
  original?:Material,syntax?:'tex'|'typst',missing?:boolean,editIssue?:string,replacementIssue?:string,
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
// Previously stored candidates predate the reply validator. Uploads keep the source caption.
export const placeholderCaption=(candidate:VisualCandidate)=>candidate.kind!=='formula'&&
  !(candidate.kind==='image'&&candidate.origin==='user_upload')&&visualPlaceholder(candidate.caption)
export type VisualChoice={mode:'keep'}|{mode:'omit'}|(z.infer<typeof edit>&{tex:string})|
  {mode:'accepted',candidate:VisualCandidate,round:number}
export type VisualTask=z.infer<typeof task>&{candidate?:VisualCandidate,vote?:'approve'|'redo'|'keep',feedback?:string}
export type VisualRound={number:number,requestId:string,directory:string,prompt:string,drawing?:'svg-v1',answerKey?:string,
  imageNote?:string,formulaNote?:string,translationReview?:true,status:'waiting'|'compare',items:VisualTask[]}
const screened=z.strictObject({
  id:visualId,kind:z.enum(['formula','image','table','text','decoration','uncertain']),reason:text(500).trim().min(1),
})
export const screenAnswer=z.strictObject({request_id:id,items:z.array(screened).min(1).max(visualInventoryLimit)})
// Old orders only asked for labels. Actions must cover the entire new
// order, and the model never supplies a vote, a file path or an approval.
function firstPassItem(key:z.ZodType<string>){
  const base={id:key,reason:screened.shape.reason}
  const restore={...base,action:z.literal('restore'),caption:text(4000).optional()}
  return z.union([
    z.strictObject({...base,kind:z.literal('image'),action:z.literal('keep')}),
    z.strictObject({...base,kind:z.enum(['decoration','image']),action:z.literal('omit')}),
    z.strictObject({...base,kind:z.literal('image'),action:z.literal('redraw'),note:note.trim().min(1)}),
    z.strictObject({...base,kind:screened.shape.kind,action:z.literal('review')}),
    z.strictObject({...restore,kind:z.literal('formula'),expression:math.expression}),
    z.strictObject({...restore,kind:z.literal('text'),content:text(12000).trim().min(1)}),
    z.strictObject({...restore,kind:z.literal('table'),rows:textAnswer.shape.rows.unwrap(),header:z.boolean().optional()}),
  ])
}
// A formula already in the manuscript may be verified, never replaced
// by the screening pass. Only pictures can be transcribed or removed.
function formulaPassItem(key:z.ZodType<string>){
  const base={id:key,reason:screened.shape.reason}
  return z.union([
    z.strictObject({...base,kind:z.literal('formula'),action:z.literal('keep')}),
    z.strictObject({...base,kind:z.enum(['formula','uncertain']),action:z.literal('review'),
      issue:z.enum(['uncertain','suspect','error']).optional()}),
  ])
}

// Parsing a mixed batch must not build enum errors listing all picture
// IDs for every valid formula (or vice versa). Only the exported JSON
// Schema needs the literal ID lists.
function matchingIds(ids:string[]){
  const allowed=new Set(ids)
  return z.string().refine(value=>allowed.has(value))
}
export function firstPassAnswer(images:string[],formulas:string[],bind:(ids:string[])=>z.ZodType<string>=matchingIds){
  const picture=images.length?firstPassItem(bind(images)):undefined
  const math=formulas.length?formulaPassItem(bind(formulas)):undefined
  const item=picture&&math?z.union([math,picture]):picture??math??z.never()
  return z.strictObject({request_id:id,items:z.array(item).min(1).max(visualInventoryLimit)})
}
export function screenAnswerSchema(requestId:string,images:string[],formulas:string[]=[]){
  const answer=firstPassAnswer(images,formulas,boundIds)
  return z.toJSONSchema(answer.extend({
    request_id:z.literal(requestId),items:answer.shape.items.length(images.length+formulas.length)
      .describe('每个 ID 一次。已有公式仅可确认或交回复核。图片还原的表格各行等宽，行内项仅还原为行内公式、字形或单行文字。'),
  }),{reused:'ref'})
}
type WithoutId<T>=T extends unknown?Omit<T,'id'>:never
export type ScreenFinding=(Omit<z.infer<typeof screened>,'id'>&{action?:never})|
  WithoutId<z.infer<ReturnType<typeof firstPassAnswer>>['items'][number]>
export type VisualScreen={requestId:string,directory:string,prompt:string,ids:string[],answerKey?:string,
  workflow?:'draft-v1'|'draft-v2',results?:Record<string,ScreenFinding>,firstPass?:true,issues?:Record<string,string>,problem?:string}
export type ScreenChoice={requestId:string,reason:string,kind:ScreenFinding['kind']}&(
  {mode:'keep'}|{mode:'omit'}|{mode:'restore',candidate:Extract<VisualCandidate,{kind:'text'}>}
)
export function screenRecord(order:VisualScreen){
  return {request_id:order.requestId,items:order.ids.map(id=>({id,...order.results![id]}))}
}
export type VisualPublication={directory:string,file?:Material,prompt?:string,screen?:true}
export type VisualArchive={key:string,count:number,updated:number,number:number}
export type VisualState={
  archives?:VisualArchive[],
  screenArchives?:{key:string,count:number,updated:number,requestId:string}[],
  screenFrom?:string,
  token:string,source:Material,coverage:'structure'|'markdown'|'all'|'suspects'|'unknown',rows:VisualRow[],
  skipped:number,badIndices:number[],duplicateIds:string[],
  model?:Record<string,ScreenChoice>,
  choices:Record<string,VisualChoice>,translations?:Record<string,VisualTranslationDecision>,
  number:number,current?:VisualRound,published?:VisualPublication,progress?:VisualProgress,screen?:VisualScreen,
}

// Old rounds never asked reviewers for a second vote. Their suggestions
// remain evidence only. A redo carries forward any explicit translation vote.
export function needsTranslation(current:VisualRound|undefined,task:VisualTask,translations?:VisualState['translations']){
  return !!current?.translationReview&&task.vote!=='redo'&&!!task.candidate?.translation&&!translations?.[task.id]
}
