import React,{useRef,useState} from 'react'
import type {Workbench} from '../contracts/model.ts'
import {Guide} from './home/Guide.tsx'
import {LoadedTools} from './LoadedTools.tsx'
import {PluginUpdates,useOpenBook} from './home/PluginUpdates.tsx'
import {ModePicker,type Entry} from './flow/Start.tsx'
import {workbenchSource} from '../contracts/portable.ts'
import {Desk} from './flow/Desk.tsx'

export function Emblem() {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M3 5.5c3-1 6.5-.4 9 1.4 2.5-1.8 6-2.4 9-1.4v13c-3-1-6.5-.4-9 1.4-2.5-1.8-6-2.4-9-1.4zM12 7v13M6 9h3m-3 3h3m6-3h3m-3 3h3" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>
}

export function Home({client,active,full,widen}:{client:Workbench,active:boolean,full:boolean,widen:()=>void}){
  const {flow,publication,studio,session,tools}=client
  const [entry,select]=useState<Entry>()
  const [installing,lock]=useState(false)
  const [guide,show]=useState(false)
  useOpenBook(!!entry||guide)
  const settings=useRef<HTMLDetailsElement>(null)
  const opener=useRef<HTMLButtonElement>(null)
  function closeGuide(){
    show(false)
    requestAnimationFrame(()=>opener.current?.focus({preventScroll:true}))
  }
  function openTools(){
    show(false)
    const panel=settings.current
    if(!panel)return
    panel.open=true
    requestAnimationFrame(()=>{
      panel.querySelector('summary')?.focus({preventScroll:true})
      panel.scrollIntoView({block:'start'})
    })
  }
  if(!flow||!publication||!studio)return <p role="alert">工作台服务尚未就绪，请重新打开侧栏。</p>
  if(entry)return <Desk send={flow} publish={publication} studio={studio} chat={session}
    entry={entry} demo={entry.demo} tools={tools} back={()=>select(undefined)} full={full} widen={widen}/>
  return <div className="library scroll">
    <div className="wrap">
      <header className="row spread">
        <div className="row brand"><Emblem/>翻译工作台</div>
        <button ref={opener} disabled={installing} className="quiet" aria-haspopup="dialog" onClick={()=>show(true)}>使用引导</button>
      </header>
      {guide&&<Guide session={session} close={closeGuide} settings={tools?openTools:undefined}/>}
      {installing?<p role="status">正在更新翻译工作台，请稍候…</p>:
        <ModePicker send={flow} session={session} publish={publication} open={select}/>}
      {tools&&<details className="flow-settings" ref={settings}>
        <summary>设置与接口</summary>
        {active&&client.updates&&<PluginUpdates send={client.updates} lock={lock}/>}
        <LoadedTools home send={tools} session={session}/>
        <small>© 2026 YanagionSabigi · AGPL-3.0-only · 不提供担保 ·{' '}
          <a href={workbenchSource} target="_blank" rel="noopener noreferrer">源码与许可</a>
        </small>
      </details>}
    </div>
  </div>
}
