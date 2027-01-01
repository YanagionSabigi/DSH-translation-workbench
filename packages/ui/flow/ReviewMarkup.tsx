import React,{useMemo,useState} from 'react'
import {formulaInput,type FormulaInput} from '../../math/formula-input.ts'
import type {Unit} from '../../contracts/flow.ts'
import {notation} from '../../math/notation.ts'
import {FormulaText} from '../studio/Formula.tsx'
import {compare,graphemes} from '../reading.ts'
import {ZoomImage} from './Materials.tsx'
import {message} from './library.ts'

export const formulaPreview=(input:FormulaInput,display:boolean)=>{
  try{
    const {tex,graphic}=formulaInput(input,display)
    return {tex,url:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(graphic.svg),width:Math.max(38,graphic.width*26)}
  }catch(e){return {error:message(e)}}
}

export function FormulaFigure({url,width,alt}:{url:string,width:number,alt:string}){
  return <span className="v-equation">
    <ZoomImage key={url} url={url} alt={alt} displayWidth={width}/>
  </span>
}

function ReviewFormula({source,expression,display}:{source:string,expression:string,display:boolean}){
  const [open,setOpen]=useState(false)
  const result=useMemo(()=>display||open?formulaPreview({syntax:'tex',expression},display):undefined,[expression,display,open])
  return <>
    {!display&&<button type="button" className="q-inline-math" title="查看公式" aria-expanded={open}
      onClick={()=>setOpen(!open)}><FormulaText text={source} proof/></button>}
    {result?.url?<FormulaFigure url={result.url} width={result.width} alt={expression}/>:
      result&&<code title={result.error}>{source}</code>}
  </>
}

const bareTex=/^\s*\\(?:ce|d?frac|sqrt|sum|int|lim|prod|begin|binom|text|mathrm|mathbf|operatorname)\b/
// Keep complete TeX expressions atomic when aligning the two editions.
const reviewUnits=(text:string)=>bareTex.test(text)?[text]:notation(text).flatMap(part=>
  'text' in part?graphemes(part.text):[part.source])

export function ReviewSnippet({text}:{text:string}){
  return <FormulaText text={bareTex.test(text)?'\\['+text+'\\]':text} proof/>
}

export const ReviewText=React.memo(function ReviewText({text,fragment=false}:{text:string,fragment?:boolean}){
  const parts=notation(text)
  if(parts.length===1&&'text' in parts[0]&&bareTex.test(text))
    return <ReviewFormula source={text} expression={text.trim()} display/>
  return <>{parts.map((part,i)=>'text' in part?part.text:
    <ReviewFormula key={i} {...part} display={part.display||!fragment&&parts.length===1}/>)}</>
})

export function reviewChanges(before:string,after:string|null){
  const parts=after!==null?compare(before,after,reviewUnits):[]
  const changes=(kind:'add'|'remove',whole:string)=>parts.map((p,i)=>{
    if(p.kind!=='equal'&&p.kind!==kind)return null
    const node=<ReviewText key={i} text={p.text} fragment={p.text!==whole}/>
    return p.kind==='remove'?<del key={i}>{node}</del>:p.kind==='add'?<ins key={i}>{node}</ins>:node
  })
  return changes
}

export function TextDiff({before,after,first='修改前',last='修改后'}:{before:string,after:string,first?:string,last?:string}){
  const changes=reviewChanges(before,after)
  return <div className="diff q-compare">
    <div><small>{first}</small><p className="copy">{changes('remove',before)}</p></div>
    <div><small>{last}</small><p className="copy">{changes('add',after)}</p></div>
  </div>
}

export function Discussion({comments,reason}:{comments?:Unit['comments'],reason:string}){
  return <div className="q-chat-group">
    {comments?.map(n=><div key={n.id} className="q-speech">
      <small>{n.reader}的批注{n.layer==='source'?' · 原文':''}</small>
      <blockquote className={n.reader==='微信读书'?'wave':''}><ReviewText text={n.quote}/></blockquote>
      {n.body&&<p className="copy"><ReviewText text={n.body}/></p>}
      {n.suggestion&&<p className="copy">建议　<ReviewText text={n.suggestion}/></p>}
    </div>)}
    {reason&&<Speech label="AI 答复与理由" text={reason} reply/>}
  </div>
}

export function ReviewProgress({decided,total}:{decided:number,total:number}){
  return <div className="q-review-progress">
    <div><span>已审 <b>{decided}</b></span><span>未审 <b>{total-decided}</b></span></div>
    <div role="progressbar" aria-label="本轮审校进度" aria-valuemin={0} aria-valuemax={total} aria-valuenow={decided}>
      <span style={{width:(total?decided/total*100:0)+'%'}}/>
    </div>
  </div>
}

export function Speech({label,text,reply=false}:{label:string,text:string,reply?:boolean}){
  return <div className={'q-speech'+(reply?' q-reply':'')}>
    <small>{label}</small><p><ReviewText text={text}/></p>
  </div>
}
