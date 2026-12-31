import React,{useMemo,useState} from 'react'
import {placeholderCaption,visualPlaceholder,type VisualRow,type VisualChoice,type VisualCandidate,type VisualTask,type VisualTranslationDecision} from '../../contracts/visual-review.ts'
import {formulaInput,type FormulaInput} from '../../math/formula-input.ts'
import {notation} from '../../math/notation.ts'
import {FormulaText} from '../studio/Formula.tsx'
import {message,type Library} from './library.ts'
import {Thumbnail} from './Materials.tsx'

const formulaPreview=(input:FormulaInput,display:boolean)=>{
  try{
    const {tex,graphic}=formulaInput(input,display)
    return {tex,url:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(graphic.svg),height:graphic.height}
  }catch(e){return {error:message(e)}}
}
function MathProof({input,display,alt,fold=false}:{input:FormulaInput,display:boolean,alt:string,fold?:boolean}){
  const result=useMemo(()=>formulaPreview(input,display),[input.syntax,input.expression,display])
  const source=input.expression&&<code className="v-code">{input.expression}</code>
  return <>
    {result.url?<div className="v-equation"><img alt={alt} src={result.url} style={{height:Math.max(32,result.height*27)+'px'}}/></div>:
      <div className="v-empty-proof">{input.expression?'暂时无法排版，请核对源码':'原稿没有可编辑的源码'}</div>}
    {fold&&result.url?<details><summary>公式源码</summary>{source}</details>:source}
  </>
}

// Older checklists can contain literal placeholders in addition to empty fields.
function present(value?:string){
  if(value?.trim()&&!visualPlaceholder(value))return value
}
export function evidenceText(value?:string){
  if(!value)return
  const parts=value.split(/\s+·\s+/),kept=parts.filter(present)
  return parts.length===kept.length?value:kept.join(' · ')
}

function RestoredText({value,id}:{value:string,id:string}){
  const parts=notation(value.trim())
  const only=parts[0]
  if(parts.length===1&&'expression' in only)
    return <MathProof input={{syntax:'tex',expression:only.expression}} display={only.display} alt={'还原公式 '+id} fold/>
  return <div className="v-text-content"><FormulaText text={value} proof/></div>
}

type ProofProps={library:Library,row:VisualRow,candidate?:VisualCandidate,manual?:FormulaInput,
  onRendered?:(image:HTMLImageElement)=>void}
export function Proof({library,row,candidate,manual,onRendered}:ProofProps){
  if(candidate?.kind==='text')return <div className="v-proof v-text-proof">
    {candidate.rows?<table className="v-text-table">
      {candidate.header&&<thead><tr>{candidate.rows[0].map((cell,i)=><th scope="col" key={i}><FormulaText text={cell} proof/></th>)}</tr></thead>}
      <tbody>{(candidate.header?candidate.rows.slice(1):candidate.rows).map((cells,r)=><tr key={r}>
        {cells.map((cell,i)=><td key={i}><FormulaText text={cell} proof/></td>)}
      </tr>)}</tbody>
    </table>:<RestoredText value={candidate.content} id={row.id}/>}
    {present(candidate.caption)&&<p className="v-text-caption"><FormulaText text={candidate.caption} proof/></p>}
  </div>
  const image=candidate?.kind==='image'?candidate.image:manual||candidate?undefined:row.original
  const caption=present(candidate?.kind==='image'?candidate.caption:row.caption)
  const uploaded=candidate?.kind==='image'&&candidate.origin==='user_upload'
  const alt=(uploaded?'用户上传':candidate?'本轮 AI':manual?'编辑后':'原始 OCR')+' '+row.id
  const math=candidate?.kind==='formula'?candidate:manual??{syntax:row.syntax??'tex',expression:row.quote}
  return <div className="v-proof">
    {image&&<Thumbnail library={library} item={image} alt={alt} onRendered={onRendered}/>}
    {row.kind==='image'?<>
      {!image&&<div className="v-empty-proof">未找到原图{row.quote&&<small>{row.quote}</small>}</div>}
      {caption&&<div className="v-caption"><b>图注</b><span><FormulaText text={caption} proof/></span></div>}
      {candidate?.kind==='image'&&candidate.drawing&&<small title={candidate.drawing.source.path}>
        SVG 矢量图 · {candidate.drawing.kind==='tex'?'TeX / TikZ':'HTML'} 源码　{candidate.drawing.source.name}
      </small>}
    </>:<>
      {(!image||math.expression)&&<MathProof input={math} display={row.display} alt={alt} fold={!!candidate}/>}
      {image&&!math.expression&&<small>目前只有公式截图</small>}
    </>}
  </div>
}

export function SourceLine({row}:{row:VisualRow}){
  return <div className="v-position">
    <b>{row.kind==='image'?'图片':row.display?'公式':'行内公式'} {String(row.n).padStart(2,'0')}</b>
    <span>{row.page?'第 '+row.page+' 页':'页码未知'}</span>
    {row.location&&<span title={row.location}>{row.location}</span>}
  </div>
}

export function FormulaEditor({library,row,choice,close,save,busy}:{library:Library,row:VisualRow,choice?:VisualChoice,
  close:()=>void,save:(input:FormulaInput)=>void,busy:boolean}){
  const baseline=choice?.mode==='edit'?choice:choice?.mode==='accepted'&&choice.candidate.kind==='formula'?choice.candidate:
    {syntax:row.syntax??'tex',expression:row.quote}
  const [syntax,choose]=useState<FormulaInput['syntax']>(baseline.syntax)
  const [values,change]=useState({tex:baseline.syntax==='tex'?baseline.expression:'',typst:baseline.syntax==='typst'?baseline.expression:''})
  const expression=values[syntax],example=syntax==='tex'?'T=2\\pi\\sqrt{\\frac{l}{g}}':'T = 2 pi sqrt(frac(l,g))'
  const result=useMemo(()=>formulaPreview({syntax,expression},row.display),[syntax,expression,row.display])
  return <section className="v-editor stack">
    <div className="row spread wrapRow">
      <h3>编辑公式</h3><SourceLine row={row}/>
    </div>
    <div className="v-sides">
      <div className="v-panel">
        <div className="v-editor-head"><h4>原始 OCR</h4></div>
        <Proof library={library} row={row}/>
        {row.reason&&<p className="v-warn">{row.reason}</p>}
        {row.suggestion&&<p>{row.suggestion}</p>}
      </div>
      <div className="v-panel">
        <div className="row spread wrapRow v-editor-head"><h4>修改后</h4>
          <select aria-label="公式语法" disabled={busy} value={syntax} onChange={e=>choose(e.target.value as FormulaInput['syntax'])}>
            <option value="tex">TeX</option><option value="typst">Typst 数学子集</option>
          </select>
        </div>
        {result.url?<><div className="v-equation"><img alt="编辑效果" src={result.url} style={{height:Math.max(36,result.height*28)+'px'}}/></div>
          {syntax==='typst'&&<code className="v-code">{result.tex}</code>}</>:
          <div className="v-empty-proof">{expression?<small role="alert">{result.error}</small>:'输入后预览排版效果'}</div>}
      </div>
    </div>
    <div className="v-panel">
      <div className="row spread wrapRow"><h4>公式源码</h4><small>示例　<code>{example}</code></small></div>
      <textarea key={syntax} autoFocus aria-label="公式源码" rows={3} spellCheck={false} maxLength={4096}
        value={expression} disabled={busy} placeholder={example} onChange={e=>change({...values,[syntax]:e.target.value})}/>
      <div className="v-decision">
        <small>{syntax==='tex'?'输入单个数学式即可，外层定界符可省略。':
          '支持分式、根式、上下标、求和、向量和矩阵等。保留 Typst 输入，排版副本使用预览中的 TeX。'}</small>
        <div className="v-actions">
          <button type="button" disabled={busy} onClick={close}>取消编辑</button>
          <button type="button" className="primary" disabled={!result.url||busy} onClick={()=>save({syntax,expression})}>保存公式</button>
        </div>
      </div>
    </div>
  </section>
}

// Geometry alone cannot tell whether clipping, transforms or paint leave a
// completely transparent result. Check the actual preview, never the source.
function hasInk(image:HTMLImageElement){
  try{
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,768/Math.max(image.naturalWidth,image.naturalHeight))
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
    const context=canvas.getContext('2d')
    if(!context)return false
    context.drawImage(image,0,0,canvas.width,canvas.height)
    const {data}=context.getImageData(0,0,canvas.width,canvas.height)
    for(let i=3;i<data.length;i+=4)if(data[i])return true
  }catch{/* A failed preview is not suitable for approval. */}
  return false
}

type TranslationProps={
  row:VisualRow,candidate?:VisualCandidate,decision?:VisualTranslationDecision,busy:boolean,
  needsVote?:boolean,translate:(vote:'approve'|'keep'|null)=>void,
}

export function Translation({row,candidate,decision,busy,needsVote,translate}:TranslationProps){
  const previous=present(decision?.previous??row.previous_translation)
  const current=present(decision?.current??row.current_translation)
  // Preserve old votes, but never offer a placeholder as a new change.
  const raw=decision?.proposal??candidate?.translation?.proposal,proposal=present(raw)
  const invalid=visualPlaceholder(raw)
  if(!current&&!previous&&!proposal&&!decision&&!needsVote)return null
  return <div className="v-detail v-translation">
    <b>译文对照</b>
    {previous&&<p><b>之前版本</b>　<span>{previous}</span></p>}
    {current&&<p><b>现成译文</b>　<span>{current}</span></p>}
    {proposal&&<p><b>{decision?'第 '+decision.round+' 轮建议':'本轮建议'}</b>　<span>{proposal}</span></p>}
    {invalid&&(needsVote||decision?.vote==='approve')&&<p className="v-warn">
      {decision?'旧建议含占位文字，请撤销该决定后重新核对。':'旧建议含占位文字，请沿用现成译文或打回重做。'}
    </p>}
    {decision?<div className="v-actions">
      <strong>{decision.vote==='approve'?'已接受译文建议':'已沿用现成译文'}</strong>
      <button type="button" disabled={busy} onClick={()=>translate(null)}>撤销译文决定</button>
    </div>:needsVote&&<div className="v-actions">
      <button type="button" disabled={busy} onClick={()=>translate('keep')}>沿用现成译文</button>
      {proposal&&<button type="button" disabled={busy} onClick={()=>translate('approve')}>接受译文建议</button>}
    </div>}
  </div>
}

export function Comparison({library,row,task,busy,decide,keep,editing,setEditing,decision,needsVote,translate}:TranslationProps&{
  library:Library,keep:()=>void,task:VisualTask,decide:(vote:'approve'|'redo'|'keep'|null,note?:string)=>void,
  editing:boolean,setEditing:(v:boolean)=>void}){
  const [note,write]=useState('')
  const candidate=task.candidate!,reason=evidenceText(candidate.reason)
  const [rendered,record]=useState<{key:string,visible:boolean}>()
  const key=candidate.kind==='image'?candidate.image.key:undefined
  const visible=!key||rendered?.key===key&&rendered.visible
  const invalid=placeholderCaption(candidate)
  const done=task.vote==='approve'||task.vote==='keep'
  const retained=row.kind==='image'?'沿用原图':'沿用原式'
  return <article className={'v-card v-compare'+(editing||task.vote==='redo'?' is-redo':done&&!needsVote?' is-decided':'')} data-visual-id={row.id}>
    <div className="v-heading">
      <SourceLine row={row}/>
      <span className={'v-badge '+(done?'v-done':task.vote?'v-suspect':'')}>{task.vote==='keep'?'已'+retained:task.vote==='approve'?'已接受':task.vote?'已打回':'待复核'}</span>
    </div>
    <div className="v-sides">
      <div className="v-panel"><h4>原始 OCR</h4><Proof library={library} row={row}/></div>
      <div className="v-panel v-proposed"><h4>{candidate.kind==='image'&&candidate.origin==='user_upload'?'用户上传':'本轮 AI'}</h4>
        <Proof library={library} row={row} candidate={candidate} onRendered={image=>key&&record({key,visible:hasInk(image)})}/>
        {candidate.kind==='image'&&candidate.origin==='user_upload'&&<small>用户上传替代图 · SHA-256 {candidate.sha}</small>}
        {invalid&&!task.vote&&<p role="alert" className="v-warn">旧候选的图注含占位文字，请打回重做或沿用原图。</p>}
        {!visible&&rendered?.key===key&&<p role="alert" className="v-warn">成图为空或无法核验，请打回重做。</p>}
      </div>
    </div>
    <Translation {...{row,candidate,decision,needsVote,translate}} busy={busy||editing}/>
    <div className="v-decision">
      <div>
        {task.note&&<p className="v-instructions"><b>修改说明</b>　{task.note}</p>}
        {reason&&<p><b>本轮说明</b>　<FormulaText text={reason} proof/></p>}
        {task.feedback&&<p className="v-warn"><b>打回意见</b>　{task.feedback}</p>}
      </div>
      {row.editIssue&&task.vote!=='keep'&&<div>
        <p className="v-warn">{row.editIssue}</p>
        <button type="button" disabled={busy} onClick={keep}>沿用原式并结束此项</button>
      </div>}
      {task.vote&&<button type="button" disabled={busy} onClick={()=>decide(null)}>撤销图文决定</button>}
      {!row.editIssue&&!task.vote&&!editing&&<div className="v-actions">
        <button type="button" disabled={busy} onClick={()=>decide('keep')}>{retained}</button>
        <button type="button" className="v-redo" disabled={busy} onClick={()=>setEditing(true)}>打回重做</button>
        <button type="button" className="primary" disabled={busy||!visible||invalid} onClick={()=>decide('approve')}>接受</button>
      </div>}
    </div>
    {editing&&<div className="v-response">
      <label>打回意见<textarea rows={3} autoFocus maxLength={2000} aria-label={'打回意见 '+row.id} value={note} disabled={busy}
        placeholder="具体说明还需修改的部分" onChange={e=>write(e.target.value)}/></label>
      <div className="v-actions">
        <button type="button" disabled={busy} onClick={()=>{write('');setEditing(false)}}>取消</button>
        <button type="button" className="primary v-redo" disabled={busy||!note.trim()} onClick={()=>decide('redo',note.trim())}>确认打回</button>
      </div>
    </div>}
  </article>
}
