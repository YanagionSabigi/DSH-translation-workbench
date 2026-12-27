import React,{useEffect,useRef,useState} from 'react'
import type {Flow,FlowView} from '../../contracts/flow.ts'
import {HomeButton} from '../HomeButton.tsx'
import {modes} from '../../contracts/flow.ts'
import type {AgentTrace,Studio} from '../../contracts/studio.ts'
import type {Publisher} from '../../contracts/publication.ts'
import {Publication} from '../Publication.tsx'
import {reopenForScan} from '../edition-file.ts'
import {Context,explain,labels,useBook,usePage,Pager,useOffset,type Change,type Stage} from './shell.tsx'
import {Start,type Entry} from './Start.tsx'
import {SourcePage,Translate} from './Manuscript.tsx'
import {Review} from './Review.tsx'
import {Glossary} from './Glossary.tsx'
import {Reading} from './Reading.tsx'
import {DesignPage} from './DesignPage.tsx'
import type {SessionAccess} from '../../contracts/session.ts'
import {ChatBook} from './ChatBook.tsx'
import {Overview} from './Overview.tsx'
import type {ToolClient} from '../../contracts/tools.ts'
import {Publish} from './Output.tsx'

type Props={chat?:SessionAccess,tools?:ToolClient,demo?:boolean,send:Flow,studio:Studio,publish:Publisher,entry:Entry,back:()=>void,full:boolean,widen:()=>void}
function nextPage(p:FlowView):Stage{
  if(p.mode!=='pro')return 'overview'
  if(!p.confirmed)return 'source'
  if(!p.locked)return 'terms'
  if(p.pending||p.ready!==p.total)return 'translate'
  if(p.proposals||p.notes.open||p.notes.unbound)return 'review'
  if(p.checked)return 'publish'
  return 'read'
}
function EventDetails({event,details}:{event:string,details:string}){
  if(event==='DSH Agent'){
    try{
      const t=JSON.parse(details) as AgentTrace
      if(typeof t.skill==='string'&&[t.reads,t.requests,t.lookups,t.corrections].every(Number.isSafeInteger))return <p>
        {t.skill} · {t.requests} 轮模型交互，读取技能 {t.reads} 次，查阅邻段 {t.lookups} 次，修正 {t.corrections} 次
      </p>
    }catch{/* Historical plain-text event. */}
  }
  return <p>{details}</p>
}
function History(){
  const {p,send,base}=useBook()
  const [offset,turn]=useOffset()
  const rows=usePage(()=>send({command:'history',...base,offset}),[p.revision,offset])
  return <section className="stack">
    <h2>任务记录</h2>
    {p.live&&p.run&&<div className="flow-hint">
      <b>最近的{{extract:'术语提取',translate:'初翻',propose_revision:'校润',check_rules:'规格检查',review_feedback:'反馈校对'}[p.run.scope.role]}</b>
      <p>{p.run.model} · 已完成 {p.run.completed} / {p.run.total} 批</p>
      {p.run.position&&<p>{p.run.position}</p>}
      {p.run.agent&&<small>DSH Agent · {p.run.agent.skill} · 上次提交经过 {p.run.agent.requests} 轮模型交互</small>}
    </div>}
    <div className="flow-hint"><b>项目文件</b><p>工作文件</p>
      <code>{p.cacheFolder}</code><p>{p.cache?'已保存 cache.json。':'快照暂不可用，主档仍在。请检查存储空间并重试保存。'}</p></div>
    {rows&&<>
      <Pager count={rows.count} offset={offset} size={rows.rows.length} turn={turn}/>
      {rows.rows.map((row,i)=><details className="ledger" key={i}>
        <summary>{row.event}　<small>{new Date(row.date).toLocaleString('zh-CN',{hour12:false})}</small></summary>
        <EventDetails event={row.event} details={row.details}/>{row.before!==undefined&&<p>原稿　{row.before||'空'}</p>}
        {row.after!==undefined&&<p>结果　{row.after||'空'}</p>}
      </details>)}
    </>}
  </section>
}
export function Desk({send,publish,studio,entry,back,full,widen,tools,demo,chat}:Props){
  const [p,set]=useState<FlowView>(),[tab,show]=useState<Stage>('source')
  const [scanId,scan]=useState<string>(),[returnToChecks,returning]=useState(false)
  const [busy,lock]=useState(false),[error,warn]=useState(''),[note,say]=useState('')
  const [unsaved,dirty]=useState(false),[session,refresh]=useState(0)
  const dialog=useRef<HTMLDialogElement>(null),pending=useRef<()=>void>(),hold=useRef(false)
  const running=p?.run?.status==='running',revision=p?.revision
  const area=useRef<HTMLDivElement>(null)
  function replace(fn:()=>void,force=false){
    if(!unsaved||force){dirty(false);fn();return}
    pending.current=fn;dialog.current?.showModal()
  }
  function go(s:Stage,force=false){replace(()=>{warn('');say('');show(s);area.current?.scrollTo(0,0)},force)}
  async function task<T,>(fn:()=>Promise<T>){
    if(hold.current)return
    hold.current=true;lock(true);warn('');say('')
    try{return await fn()}catch(e){warn(explain(e))}
    finally{hold.current=false;lock(false)}
  }
  const reload=async()=>{if(p)await task(async()=>{set(await send({command:'open',id:p.id}));refresh(n=>n+1);dirty(false)})}
  // Job updates do not change the book revision. Refresh their file bindings
  // without remounting the page, losing the selected text or clearing drafts.
  const syncFiles=async()=>{if(p)await task(async()=>{
    const next=await send({command:'open',id:p.id})
    set(old=>old?.id===next.id&&old.revision===next.revision?next:old)
  })}
  useEffect(()=>{
    if(!running||!p)return
    let live=true,t:ReturnType<typeof setTimeout>
    const poll=async()=>{
      if(!live)return
      try{
        if(!hold.current){
          const current=await send({command:'open',id:p.id})
          if(live)set(old=>!old||current.revision>old.revision?current:old)
        }
      }catch(e){if(live)warn(explain(e))}
      if(live)t=setTimeout(poll,1200)
    }
    t=setTimeout(poll,380)
    return ()=>{live=false;clearTimeout(t)}
  },[running,p?.id,revision,send])
  if(!p)return <Start {...{entry,send,publish,back,tools,demo,chat}} open={b=>{set(b);show(nextPage(b))}}/>
  if(scanId&&p.mode!=='pro')return <Publication key={scanId} send={publish} initialId={scanId}
    compact={p.mode} intent={p.mode} chat={chat} tools={tools} demo={demo}
    home={back} backLabel="返回原稿" back={()=>{returning(true);scan(undefined)}}
    openProject={async id=>{
      const next=await send({command:'open',id})
      returning(false);set(next);show(nextPage(next));scan(undefined)
    }}/>
  const source=p.sourceId,mode=p.mode
  const onRescan=source&&mode!=='pro'?()=>void task(async()=>{
    const job=await reopenForScan(publish,source,mode)
    scan(job.id)
  }):undefined
  const base={id:p.id,revision:p.revision}
  const commit=async(change:Change,next?:Stage)=>task(async()=>{
    if(chat&&p.mode!=='pro'&&(change.command==='run'||change.command==='prepare'))
      throw Error('请回到会话任务生成提示词，再从聊天框发送。')
    const action={...base,...change,op:crypto.randomUUID()}
    const current=await send(action)
    set(current);dirty(false)
    if(next)go(next,true)
    return current
  })
  const stages:Stage[]=['source','rules','terms','translate','read','review','layout','publish']
  const allowed=(s:Stage)=>{
    if(['history','layout','source','rules'].includes(s))return true
    if(!p.confirmed)return false
    if(s==='terms')return true
    if(!p.locked&&p.mode!=='reflow')return false
    return s==='translate'||s==='publish'||p.ready===p.total
  }
  const editing=unsaved&&!['rules','layout'].includes(tab)
  const saving=busy||!!running
  const value={p,send,studio,base,go,chat,commit,task,editing,saving,busy:saving||editing,problem:error,error:warn,notice:say,syncFiles,dirty}
  const inlineProgress=tab==='overview'&&p.mode==='quick'&&
    (p.run?.scope.role==='extract'||p.run?.scope.role==='translate')
  const pause=p.run&&running?<button disabled={busy} onClick={()=>void task(async()=>
    set(await send({command:'cancel',id:p.id,run:p.run!.id})))}>{p.mode==='quick'?'暂停':'取消任务'}</button>:null
  return <Context.Provider value={value}>
    <dialog className="s-leave" ref={dialog} aria-label="未保存的修改">
      <h2>修改还没有保存</h2><p>离开这一页会放弃本页尚未保存的内容。</p>
      <div className="row spread">
        <button className="primary" onClick={()=>dialog.current?.close()}>继续编辑</button>
        <button onClick={()=>{dialog.current?.close();dirty(false);pending.current?.()}}>放弃并离开</button>
      </div>
    </dialog>
    <header className="projectHead flow-top">
      <div className="row">
        <HomeButton disabled={busy} onClick={()=>replace(()=>{if(full)widen();back()})}/>
        <div className="headTitle"><h1 title={p.title}>{p.title}</h1><small>{modes[p.mode]}</small></div>
        <button className="quiet" title="查看工作台操作记录" aria-pressed={tab==='history'} disabled={busy} onClick={()=>go('history')}>记录</button>
        <button className="quiet flow-expand" title="切换宽屏" aria-label={full?'退出宽屏':'宽屏工作台'} onClick={widen}>{full?'收起':'宽屏'}</button>
      </div>
      {p.mode==='pro'?<nav aria-label="书稿步骤">
        {chat&&<button aria-pressed={tab==='overview'} onClick={()=>go('overview')} disabled={busy}>会话提示词</button>}
        {stages.map(s=><button key={s} aria-pressed={s===tab} onClick={()=>{if(s!==tab)go(s)}}
        disabled={!allowed(s)||busy} title={!allowed(s)?'先完成前面的步骤':labels[s]}>{labels[s]}</button>)}</nav>:
        tab!=='overview'&&<div className="row spread quick-crumb">
          <button className="quiet" aria-label={tab==='review'?'返回出书':'返回概览'} onClick={()=>go('overview')}>← {tab==='review'?'返回出书':'返回概览'}</button>
        </div>}
    </header>
    {error&&<div className="error row spread" role="alert"><span>{error}</span>
      <button onClick={()=>replace(()=>void reload())}>刷新</button><button className="quiet" onClick={()=>warn('')}>关闭</button></div>}
    {note&&<div role="status" className="flow-toast">{note}</div>}
    {p.run&&running&&!inlineProgress&&<div className="flow-toast row spread"><span role="status">{p.mode==='quick'?(p.run.position||'任务进行中'):<>{p.run.position&&p.run.position+'　·　'}{p.run.completed} / {p.run.total} 批</>}</span>
      {pause}</div>}
    {tab==='rules'||tab==='layout'?<DesignPage key={tab+session} kind={tab}/>:
      <div key={tab+session} ref={area} className="scroll flow"><div className="wrap">
        {tab==='overview'?chat&&!running?<ChatBook session={chat} checks={returnToChecks} onRescan={onRescan}/>:<Overview pause={inlineProgress?pause:null}/>: tab==='source'?<SourcePage/>:tab==='terms'?<Glossary/>:tab==='translate'?<Translate/>:
         tab==='read'?<Reading/>:tab==='review'?<Review/>:tab==='publish'?<Publish/>:<History/>}
      </div></div>}
  </Context.Provider>
}
