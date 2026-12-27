import React,{useEffect,useState} from 'react'
import type {TrialPages} from '../../contracts/flow.ts'
import type {StudioJob} from '../../contracts/studio.ts'
import {retrieve} from '../studio/transfer.ts'
import {LayoutReceipt} from './LayoutReceipt.tsx'
import {useBook,explain} from './shell.tsx'

export const rangeLabel=({first,last}:TrialPages)=>'第 '+first+(first===last?'':'–'+last)+' 页'

export function ContinueBook({label='继续翻译全书',secondary=false}:{label?:string,secondary?:boolean}){
  const {p,busy,task,send,base,commit}=useBook()
  async function resume(){
    const scope={role:'translate' as const}
    const next=await task(()=>send({command:'preview',...base,scope}))
    if(next)await commit({command:'run',scope,hash:next.hash},'overview')
  }
  return <button className={secondary?'':'primary'} disabled={busy||!p.configured} onClick={()=>void resume()}>{label}</button>
}

export function TrialPicker(){
  const {p,commit,busy}=useBook()
  const bounds=p.pageRange
  const previous=p.trial?.pages??p.run?.scope.pages
  const suggested=previous??p.suggestedTrial
  const [start,from]=useState(String(suggested?.first??bounds?.first??1))
  const [end,to]=useState(String(suggested?.last??Math.min(bounds?.last??1,(bounds?.first??1)+2)))
  if(p.mode!=='quick'||p.ready===p.total||!p.live||p.pending)return null
  if(!bounds)return p.legacyPages?<details className="q-trial-select">
    <summary>选页试译</summary>
    <small>旧缓存缺少完整页码。选页请导入原始 book.json 与配套缓存，整书翻译可在此继续。</small>
  </details>:null
  const first=Number(start),last=Number(end)
  const valid=Number.isInteger(first)&&Number.isInteger(last)&&first>=bounds.first&&last>=first&&last<=bounds.last
  return <details className="q-trial-select">
    <summary>{previous?'换几页试译':'选页试译'}</summary>
    <div className="stack">
      <div className="row spread"><b>PDF 页码</b><small>{rangeLabel(bounds)}</small></div>
      <div className="q-range">
        <label>起始页<input type="number" min={bounds.first} max={bounds.last} inputMode="numeric"
          value={start} onChange={e=>from(e.target.value)}/></label>
        <label>结束页<input type="number" min={bounds.first} max={bounds.last} inputMode="numeric"
          value={end} onChange={e=>to(e.target.value)}/></label>
      </div>
      {p.unlocated&&<small>部分内容缺少原书页码，只在整书翻译时处理。</small>}
      {valid?<small>采用当前词表，试译后自动排版。继续全书时复用译文。</small>:
        <small role="alert">请输入范围内的页码，结束页不能早于起始页。</small>}
      <button className="primary" disabled={busy||!valid||!p.configured}
        onClick={()=>void commit({command:'launch',pages:{first,last},digest:p.termSummary.digest},'overview')}>试译并排版</button>
    </div>
  </details>
}

export function Trial({onComplete}:{onComplete:()=>void}){
  const {p,studio,task,busy,commit}=useBook()
  const {pages,job:id}=p.trial!
  const [job,set]=useState<StudioJob>()
  const [html,render]=useState('')
  const [issue,warn]=useState('')
  const [loading,retry]=useState(0)
  useEffect(()=>{
    if(!id)return
    const controller=new AbortController()
    const {signal}=controller
    let timer:ReturnType<typeof setTimeout>
    const poll=async()=>{
      try{
        const next=await studio({command:'get',id})
        if(signal.aborted)return
        set(next)
        if(next.state==='running')timer=setTimeout(poll,750)
        if(next.state==='done'&&next.result?.files.reader){
          const content=await retrieve(studio,next,'reader',signal,()=>{})
          if(!signal.aborted)render(content)
        }
      }catch(e){if(!signal.aborted)warn(explain(e))}
    }
    void poll()
    return ()=>{controller.abort();clearTimeout(timer)}
  },[id,studio,loading])
  const complete=job?.state==='done'&&job.result?.files.epub
  const waiting=id&&(!job||job.state==='running')
  const label=rangeLabel(pages)
  return <section className="stack q-trial">
    <div className="stack">
      <div className="row spread">
        <h2>{label}试译</h2>
        {complete&&<button disabled={busy} onClick={()=>void task(()=>retrieve(studio,job,'epub',new AbortController().signal,()=>{}))}>下载试译 EPUB</button>}
      </div>
      {issue&&<p role="alert">{issue} <button onClick={()=>{warn('');retry(n=>n+1)}}>刷新试读</button></p>}
      {waiting&&!issue&&<div className="row spread">
        <span role="status">{job?.stage==='layout'?'AI 正在排版'+(job.layoutProgress?' · '+Math.floor(100*job.layoutProgress.done/job.layoutProgress.total)+'%':''):'正在生成试读版…'}</span>
        <button disabled={busy} onClick={()=>void task(async()=>set(await studio({command:'cancel',id})))}>取消排版</button>
      </div>}
      {!waiting&&!complete&&<>
        <p role="alert">{job?.error||p.publicationError||'试译已保存，排版尚未完成。'}</p>
        {p.live&&<small>已保存的译文和排版结果会复用，重新请求模型可能再次计费。</small>}
        <button disabled={busy} onClick={()=>void commit({command:'launch',pages,digest:p.termSummary.digest})}>重试排版</button>
      </>}
      {complete&&(html?<iframe sandbox="" title="试译 EPUB 正文" className="q-trial-reader" srcDoc={html}/>:
        <small>{job.result?.files.reader&&!issue?'正在打开试读版…':'请下载 EPUB 阅读完整试译。'}</small>)}
    </div>
    {!waiting&&<>
      {p.ready<p.total&&(p.run?.unknown||p.run?.earlierUnknown)&&<small role="alert">此前有翻译请求未收到完整回执。继续翻译可能重新发送未完成的内容并再次计费。</small>}
      {p.ready<p.total?<ContinueBook/>:<button className="primary" onClick={onComplete}>整书输出</button>}
      {complete&&job.ai&&<LayoutReceipt ai={job.ai}/>}
      <TrialPicker/>
    </>}
  </section>
}
