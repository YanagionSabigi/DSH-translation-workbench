import {ChatBook} from './ChatBook.tsx'
import React,{useEffect,useRef,useState} from 'react'
import type {Design,Download,StudioJob} from '../../contracts/studio.ts'
import {retrieve,saveAs} from '../studio/transfer.ts'
import {Diff,Pager,useOffset,PageTitle,useBook,usePage,explain} from './shell.tsx'
import {Locate,UnitRow} from './Manuscript.tsx'
import {Plan} from './Plan.tsx'
import {editionDetails,type Unit} from '../../contracts/flow.ts'

const fileLabels:Record<Download,string>={epub:'下载 EPUB',pdf:'下载 PDF',tex:'下载 TeX 源码',cover:'下载封面',report:'下载排版记录'}
export function BookOutput({purpose,existing,canBuild}:{purpose:'reading'|'final',existing?:string,canBuild:boolean}){
  const {p,studio,task,error,busy,syncFiles}=useBook()
  const [job,store]=useState<StudioJob>()
  const [format,choose]=useState<Design['format']>('epub')
  const [status,say]=useState('')
  const reading=purpose==='reading'
  const needsAI=p.live&&p.mode!=='pro'
  const legacy=needsAI&&job?.result&&!job.ai
  const allowBuild=canBuild&&(!reading||p.mode==='pro'||!job?.result||legacy)
  const id=job?.id??existing
  useEffect(()=>{
    if(!id||job&&job.state!=='running')return
    let active=true,t:ReturnType<typeof setTimeout>
    const poll=async()=>{
      if(!active)return
      try{
        const data=await studio({command:'get',id})
        if(!active)return
        if(p.mode!=='pro'&&data.state==='done'&&(!p.live||data.ai)&&
          data.input.source.kind==='flow'&&data.input.source.revision===p.revision&&
          !Object.values(p.currentFiles??{}).includes(id))await syncFiles()
        if(active){store(data);if(data.state==='running')t=setTimeout(poll,800)}
      }catch(e){if(active)error(explain(e))}
    }
    void poll()
    return ()=>{active=false;clearTimeout(t)}
  },[id,job?.state,studio])
  const start=async()=>{
    const started=await task(async()=>{
      const input:Design={...editionDetails(p.details,p.terms),format:reading?'epub':format,source:{kind:'flow',id:p.id,revision:p.revision,purpose}}
      const current=await studio({command:'start',id:crypto.randomUUID(),input})
      store(current)
      return true
    })
    if(started&&p.mode!=='pro')await syncFiles()
  }
  const save=(file:Download)=>task(async()=>{
    if(!job)return
    try{await retrieve(studio,job,file,new AbortController().signal,n=>say('校验下载 '+n+'%'))}
    finally{say('')}
  })
  const locked=busy||job?.state==='running'
  return <div className="flow-box stack">
    <h2>{reading?'阅读 EPUB':'导出成品'}</h2>
    {allowBuild&&needsAI&&!locked&&<small>优先沿用本书的 AI 版式。需要新方案时会请求 {p.modelName||'DSH 会话模型'}，可能产生费用。</small>}
    {allowBuild&&<div className="flow-actions">
      {!reading&&<select value={format} disabled={locked} aria-label="输出格式"
        onChange={e=>choose(e.target.value as Design['format'])}>
        <option value="epub">仅 EPUB</option><option value="all">EPUB + PDF + TeX</option>
        <option value="pdf">PDF + TeX</option><option value="tex">仅 TeX 源码</option>
      </select>}
      <button className="primary" disabled={locked} onClick={()=>void start()}>{reading?'生成阅读 EPUB':'生成成品'}</button>
    </div>}
    {job?.state==='running'&&<div className="row spread"><span role="status">{job.stage==='layout'?'AI 正在设计版式 · '+job.layoutModel:'正在生成文件…'}</span>
      <button onClick={()=>void task(async()=>store(await studio({command:'cancel',id:job.id})))}>取消排版</button>
    </div>}
    {job?.error&&<p role="alert">{job.error}</p>}
    {!job&&!id&&!canBuild&&<small>该版未保留已生成文件，可使用下方双语 HTML，或固定新的阅读版。</small>}
    {!!status&&<span role="status">{status}</span>}
    {job?.result&&<>
      {legacy&&<small>历史文件 · 本地排版</small>}
      {job.ai&&<details className="q-receipt">
        <summary>AI 排版 · {job.ai.model}{job.ai.reused?' · 沿用上次方案':''}</summary>
        <p>{job.ai.reason}</p>
      </details>}
      <div className="flow-actions">
        {(Object.keys(fileLabels) as Download[]).map(k=>job.result?.files[k]&&
          <button key={k} disabled={locked} className={k==='epub'||k==='pdf'?'primary':''}
            onClick={()=>void save(k)}>{reading&&k==='epub'?'下载阅读 EPUB':fileLabels[k]}</button>)}
      </div>
      {job.result.pages>0&&<small>PDF 共 {job.result.pages} 页　·　{p.formats.scans?'未补录的 '+p.formats.scans+' 处公式保留原图':'原生 XeLaTeX 数学模式'}</small>}
      {job.result.issues.map((x,i)=><p className="warn" key={i}>{x}</p>)}
    </>}
  </div>
}
function Correct({id}:{id:string}){
  const {send,base,task,commit,busy,saving,dirty,problem}=useBook()
  const [u,show]=useState<Unit>(),[draft,write]=useState('')
  const box=useRef<HTMLDialogElement>(null)
  async function open(){
    const found=await task(()=>send({command:'find',...base,ids:[id]}))
    if(!found?.rows.length)return
    const current=found.rows[0]
    show(current);write(current.target);box.current?.showModal()
  }
  async function save(){
    if(u&&await commit({command:'edit',unit:u.id,layer:'target',value:draft}))box.current?.close()
  }
  return <>
    <button className="quiet" disabled={busy} onClick={()=>void open()}>核对整段</button>
    <dialog ref={box} className="s-leave" onClose={()=>dirty(false)} onCancel={e=>{if(u&&draft!==u.target)e.preventDefault()}}>
      {u&&<div className="stack">
        <h2>核对第 {u.no} 段</h2>
        <div><small>原文</small><blockquote>{u.source}</blockquote></div>
        {u.suggestion?<p>请先在审校表或初翻页处理此段候选。</p>:u.keep?<UnitRow unit={u} source/>:<>
          <label>修订稿<textarea value={draft} maxLength={12000} rows={5} onChange={e=>{write(e.target.value);dirty(true)}}/></label>
          {draft!==u.target&&<Diff before={u.target} after={draft}/>}
        </>}
        {problem&&<p role="alert" className="warn">{problem}</p>}
        <div className="flow-actions">
          {!u.keep&&!u.suggestion&&<button disabled={saving||!draft.trim()||u.target===draft} className="primary"
            onClick={()=>void save()}>保存并重新检查</button>}
          <button disabled={saving} onClick={()=>box.current?.close()}>{draft===u.target?'关闭':'放弃修改'}</button>
        </div>
      </div>}
    </dialog>
  </>
}
export function Publish(){
  const {chat,p}=useBook()
  const [local,open]=useState(false)
  if(!chat)return <LocalChecks/>
  if(p.mode!=='pro')return <ChatBook session={chat} checks/>
  return <div className="stack">
    <ChatBook session={chat} checks/>
    {!local&&p.checked&&p.lastJob&&
      <BookOutput key={p.revision} purpose="final" canBuild={false} existing={p.lastJob}/>}
    <details className="q-local-tools" onToggle={e=>open(e.currentTarget.open)}>
      <summary>旧版检查与本地导出</summary>
      {local&&<LocalChecks/>}
    </details>
  </div>
}
function LocalChecks(){
  const {p,base,send,commit,busy,go,task}=useBook()
  const [offset,turn]=useOffset()
  const get=(n:number)=>send({command:'checks',...base,offset:n})
  const report=usePage(()=>get(offset),[offset,p.revision])
  useEffect(()=>{if(offset&&report&&offset>=report.count)turn(0)},[offset,report?.count])
  const download=()=>task(async()=>{
    const list=await get(0)
    while(list.rows.length<list.count){
      const page=await get(list.rows.length)
      if(!page.rows.length||page.hash!==list.hash)throw Error('检查材料已变动，请刷新。')
      list.rows.push(...page.rows)
    }
    saveAs(new Blob([JSON.stringify({schema:'dsh.checks.v1',...base,...list},null,2)],{type:'application/json'}),p.title+'-检查表.json')
  })
  return <div className="stack">
    <PageTitle action={<button onClick={()=>go('layout')}>微调排版</button>}>规格检查</PageTitle>
    {!report?<p role="status">正在核对全稿…</p>:<>
      <div className="flow-hint stack">
        <b>正文覆盖　{report.covered} / {p.total} 个单元</b>
        <div className="flow-metrics">
          <span>{p.mode==='pro'?'阻断':'需处理'} <b className={report.totals.error?'warn':''}>{report.totals.error}</b></span>
          <span>提示 <b>{report.totals.warning}</b></span><span>排印调整 <b>{report.totals.change}</b></span>
        </div>
        {p.mode==='pro'&&<small>更改书稿、规则或版式后，需要重新检查。</small>}
        <div className="flow-actions">
          <button onClick={()=>void download()}>保存检查表</button>
          {p.mode!=='reflow'&&<button onClick={()=>go('rules')}>修改规则</button>}
          {p.ready===p.total&&<button onClick={()=>go('review')}>{p.mode==='pro'?'反馈审校':'校润与反馈'}</button>}
        </div>
      </div>
      {p.mode==='pro'&&<details><summary>用子智能体复核</summary><Plan role="check_rules"/>
        <small>返回的建议将进入反馈审校页。</small></details>}
      {p.mode==='pro'&&p.checked&&<BookOutput key={p.revision} purpose="final" canBuild existing={p.lastJob}/>}
      {report.count>0&&<>
        <Pager count={report.count} offset={offset} size={report.rows.length} turn={turn}/>
        {report.rows.map((row,i)=><div key={p.revision+'-'+i} className="flow-box">
          <small className={row.level==='error'?'warn':''}>{row.no?'第 '+row.no+' 段　·　':''}
            {({error:'阻断',warning:'提示',change:'排印调整'})[row.level]}</small>
          <p>{row.message}</p>
          {row.source&&row.source!==row.before&&<div><small>原文</small><p className="copy">{row.source}</p></div>}
          {row.before&&row.after?<Diff before={row.before} after={row.after}/>:row.before&&<blockquote>{row.before}</blockquote>}
          {row.page||row.formula?<Locate {...row}/>:row.unit?<Correct id={row.unit}/>:null}
        </div>)}
      </>}
      {p.mode==='pro'&&!p.checked&&<div className="flow-stick">
        {report.totals.error?<p role="alert">先解决阻断项，再生成成品。</p>:
        <button className="primary" disabled={busy} onClick={()=>void commit({command:'check',hash:report.hash})}>
          {report.totals.warning?'已核对提示，确认检查':'确认检查结果'}</button>}
      </div>}
    </>}
  </div>
}
