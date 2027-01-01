import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {textAnswer,visualPlaceholder,type ScreenChoice,type ScreenFinding,type VisualProgress,type VisualRow,
  type VisualScreen,type VisualState} from '../../contracts/visual-review.ts'
import {notation} from '../../math/notation.ts'
import {checkText} from './visual-document.ts'
import {compileMath} from './visual-files.ts'
import type {Inventory} from './visual-inventory.ts'

type Restore=Extract<ScreenFinding,{action:'restore'}>
type Decisions=Pick<VisualState,'choices'|'model'|'current'|'translations'>

function restored(row:VisualRow,finding:Restore,markdown:boolean){
  const {id,display}=row
  const caption=finding.caption??(display&&!visualPlaceholder(row.caption)?row.caption:'')
  const delimiter=display?'$$':'$'
  const content=finding.kind==='formula'?
    delimiter+compileMath({syntax:'tex',expression:finding.expression},display)+delimiter:
    finding.kind==='text'?finding.content:''
  const table=finding.kind==='table'?{rows:finding.rows,header:finding.header}:{}
  const candidate={kind:'text' as const,reason:finding.reason,content,caption,...table}
  ensure(!visualPlaceholder(caption)&&!visualPlaceholder(content)&&textAnswer.safeParse({id,...candidate}).success,
    'INPUT','请核对还原内容、图注及表格列数。')
  // An automatic transcription may introduce text and math, never active
  // markup, external references or new document structure.
  const markup=/<(?:\/?[a-z][\w:.-]*(?=\s|\/?>)|!|\?)[^<>]*>|\]\s*[(\[]|(?:https?|file|javascript|data):|^\s*(?:#{1,6}\s|~~~|```)/im
  ensure(![content,caption,...(candidate.rows??[]).flat()].some(value=>markup.test(value)),
    'INPUT','还原内容含标记或外部引用，请人工核对。')
  checkText(row,candidate,markdown)
  return candidate
}

// Check *all* model votes at the publication boundary, including completed
// image-only rounds from older releases. An image and its caption formulas
// may belong to different requests. Never rewrite a human vote or old copy.
export function protectCaptionFormulas(book:Inventory,state:Pick<VisualState,'model'|'screen'>){
  const {model,screen}=state
  if(!model)return
  for(const row of book.rows){
    const {id}=row
    if(row.kind!=='image'||!model[id]||model[id].mode==='keep')continue
    // Markdown titles, alt text and separate caption fields have no child IDs.
    if(!book.formulaParents?.has(id)&&![row.caption,row.quote].some(label=>notation(label).some(p=>'expression' in p)))continue
    delete model[id]
    if(screen){
      screen.issues??={}
      screen.issues[id]='图注或替代文字中含有公式，请核对后再决定是否移除或还原图片。'
    }
  }
}

// Project a complete, bound reply exactly once. An in-flight request, a
// draft annotation or a separate translation vote always owns its row.
export function prepareFirstPass(book:Inventory,order:VisualScreen,state:Decisions,progress?:VisualProgress){
  const model:Record<string,ScreenChoice>={},queued:VisualProgress['items']=[]
  const occupied=new Set([...(progress?.items??[]),...(state.current?.items??[])].map(t=>t.id))
  const rows=new Map(book.rows.map(row=>[row.id,row]))
  const {requestId}=order
  for(const id of order.ids){
    const row=rows.get(id),finding=order.results?.[id]
    ensure(row&&finding?.action&&(row.kind==='formula'?order.workflow==='draft-v2':book.files.has(id)&&!row.editIssue),
      'STALE','初筛范围或原件已变化，请重新初筛。')
    if(state.choices[id]||state.model?.[id]||state.translations?.[id]||occupied.has(id)||finding.action==='review')continue
    const source={requestId,kind:finding.kind,reason:finding.reason}
    try{
      if(row.kind==='formula'){
        ensure(finding.kind==='formula'&&finding.action==='keep','INPUT','公式初筛只能确认或交回复核。')
        ensure(!row.editIssue&&!row.missing&&row.quote.trim(),'MATH',row.editIssue||row.reason||'公式证据不足，请核对原页。')
        // Validate displayability without rewriting the original expression,
        // normalising TeX, or changing the OCR verification flags.
        compileMath({syntax:row.syntax??'tex',expression:row.quote},row.display)
        model[id]={...source,mode:'keep'}
        continue
      }
      if((finding.action==='restore'||finding.action==='omit')&&row.replacementIssue)
        throw new WorkbenchError('IMAGE',row.replacementIssue)
      if(finding.action==='redraw')queued.push({id,note:finding.note,mode:'redraw'})
      else if(finding.action==='restore'){
        const candidate=restored(row,finding,book.coverage==='markdown')
        book.captionChecks?.get(id)?.(candidate.caption)
        model[id]={...source,mode:'restore',candidate}
      }else{
        if(finding.action==='omit')ensure(!/(?:^\s*(?:图|表|fig(?:ure)?\.?|table)\s*[\d一二三四五六七八九十]|\[\^|\\(?:label|ref)\{)/i.test(row.caption),
          'IMAGE','可能含编号、注释或引用，请确认是否删除。')
        model[id]={...source,mode:finding.action}
      }
    }catch(error){
      if(!(error instanceof WorkbenchError)||!['INPUT','MATH','IMAGE'].includes(error.code))throw error
      order.issues??={}
      order.issues[id]=error.message
    }
  }
  return {model,queued}
}
