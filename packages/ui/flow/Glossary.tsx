import React,{useEffect,useState} from 'react'
import type {Action,Term,TermContext} from '../../contracts/flow.ts'
import {useBook,PageTitle,Pager,useOffset,usePage,useDirectory} from './shell.tsx'
import {Plan,RunStatus} from './Plan.tsx'
import {Launch} from './Overview.tsx'

const kinds={term:'术语',name:'人名'}
const decisions={pending:'推荐',approved:'已采用',ignored:'不采用'}
const filters={pending:'待确认',approved:'已采用',ignored:'不采用',missing:'暂无译名',alternative:'不同译法'}

function TermForm({entry,close}:{entry:TermContext,close:()=>void}){
  const {p,commit,dirty,saving}=useBook()
  const fresh=!entry.source
  const [term,change]=useState<Term>({id:entry.id,source:entry.source,kind:entry.kind,target:entry.target,
    state:entry.state==='pending'?(entry.target?'approved':'ignored'):entry.state})
  if(p.mode==='quick'&&p.locked&&p.ready<p.total)return <div className="stack q-detail">
    <div className="row spread"><h2>本次初翻词表</h2><button className="quiet" onClick={close}>返回列表</button></div>
    <b>{term.source}　·　{term.state==='ignored'?'不替换':term.target}</b>
    {entry.example&&<blockquote>{entry.example}</blockquote>}
    <small>初翻完成后可调整译名，用于校润。</small>
  </div>
  const set=(part:Partial<Term>)=>{change({...term,...part});dirty(true)}
  const save=async()=>{
    if(await commit({command:'saveTerm',term})){dirty(false);close()}
  }
  return <div className="stack q-detail">
    <div className="row spread"><h2>{fresh?'新增词条':'核对译名'}</h2>
      <button className="quiet" onClick={()=>{dirty(false);close()}}>取消</button></div>
    {fresh?<label>原词<input maxLength={96} value={term.source} onChange={e=>set({source:e.target.value})}/></label>:
      <div><strong className="q-word">{term.source}</strong>
        <p><small>{entry.reason&&entry.reason+'　·　'}出现于 {entry.count} 段{(p.sourceId||p.origin.startsWith('AiNiee'))&&entry.page?'　·　原页 '+entry.page:''}</small></p></div>}
    {entry.example&&<blockquote>{entry.example}</blockquote>}
    <label>译名<input aria-label="译名" value={term.target} maxLength={96}
      onChange={e=>set({target:e.target.value,state:e.target.value.trim()?'approved':'ignored'})}/></label>
    {!!entry.alternatives?.length&&<div className="flow-actions">
      <small>其他译法</small>{entry.alternatives.map(a=><button key={a} onClick={()=>set({target:a,state:'approved'})}>{a}</button>)}
    </div>}
    <label>分类<select value={term.kind} onChange={e=>set({kind:e.target.value as Term['kind']})}>
      <option value="term">术语</option><option value="name">人名</option></select></label>
    <div className="flow-actions">
      <button aria-pressed={term.state==='approved'&&term.target!==term.source} disabled={!term.target.trim()} onClick={()=>set({state:'approved'})}>采用译名</button>
      <button aria-pressed={term.state==='approved'&&term.target===term.source} onClick={()=>set({target:term.source,state:'approved'})}>保留原词</button>
      <button aria-pressed={term.state==='ignored'} onClick={()=>set({state:'ignored'})}>不采用</button>
    </div>
    <button className="primary" disabled={saving||!term.source.trim()||term.state==='approved'&&!term.target.trim()} onClick={()=>void save()}>
      {p.locked?'保存到新词表版本':'保存词条'}</button>
  </div>
}

export function Glossary(){
  const {p,commit,send,base,busy,go,editing}=useBook()
  const [chosen,select]=useState<TermContext>()
  const [chapter,setChapter]=useState('')
  const [filter,chooseFilter]=useState<Action<'vocabulary'>['filter']>()
  const [kind,setKind]=useState<Term['kind']>()
  const [query,search]=useState('')
  const [offset,turn]=useOffset()
  const page=usePage(()=>send({command:'vocabulary',...base,offset,query,filter,kind,chapter:chapter||undefined}),
    [p.revision,offset,query,filter,kind,chapter])
  const list=useDirectory(page,chosen,[offset,query,filter,kind,chapter])
  useEffect(()=>{if(page&&offset>=page.count&&offset)turn(-1)},[page?.count,offset])
  useEffect(()=>{select(undefined)},[kind,query,filter,chapter,offset])
  const {chat}=useBook()
  const quick=p.mode==='quick',locked=p.locked&&quick&&p.ready<p.total
  const summary=p.termSummary
  const both=[['', '全部',summary.total],['term','术语',summary.total-summary.names],['name','人名',summary.names]] as const
  const add=()=>select({id:crypto.randomUUID(),source:'',target:'',kind:kind??'term',state:'pending',hit:'',example:'',page:0,count:0})
  return <section className="stack q-vocab">
    <PageTitle action={<small>{p.locked?'已采用 '+summary.adopted+' 项':'全书将采用 '+summary.adopted+' / '+summary.total+' 项'}</small>}>
      术语与人名</PageTitle>
    {!chosen&&<div className="flow-actions">
      {quick&&chat?<button onClick={()=>go('overview')}>返回会话任务</button>:quick&&!p.locked?<Launch/>:p.locked?
        <button className="primary" onClick={()=>go(quick?'overview':'translate')}>{quick?'完成复核':'继续初翻'}</button>:
        <button className="primary" disabled={busy} onClick={()=>void commit({command:'acceptTerms',digest:summary.digest},'translate')}>确认词表并锁定</button>}
      {!locked&&<button disabled={busy} onClick={add}>新增词条</button>}
    </div>}
    {p.mode==='pro'&&!chosen&&<details><summary>补充提取</summary>
      <div className="flow-actions"><button disabled={busy} onClick={()=>void commit({command:'extract'})}>重新提取本地候选</button>
        <Plan role="extract"/></div></details>}
    {p.run?.scope.role==='extract'&&p.run.status!=='done'&&<RunStatus/>}
    <div className={'q-directory'+(chosen?' chosen':'')}>
      <fieldset className="q-filters" disabled={busy||editing}>
        <div className="q-kinds">{both.map(([k,label,n])=>
          <button key={k} aria-pressed={(kind??'')===k} onClick={()=>{setKind(k||undefined);turn(0)}}>{label}<span>{n}</span></button>)}</div>
        <select aria-label="按章节筛选词条" value={chapter} onChange={e=>{setChapter(e.target.value);turn(0)}}>
          <option value="">全书</option>{p.chapters.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <select aria-label="词条状态" value={filter??''} onChange={e=>{chooseFilter(e.target.value as typeof filter||undefined);turn(0)}}>
          <option value="">全部状态</option>{Object.entries(filters).map(([k,s])=><option key={k} value={k}>{s}</option>)}
        </select>
      </fieldset>
      <div className="q-list stack">
        <input aria-label="搜索词条" placeholder="搜索原词或译名" type="search" value={query}
          disabled={editing||busy} maxLength={96} onChange={e=>{search(e.target.value);turn(0)}}/>
        {page?<><Pager count={page.count} size={page.rows.length} offset={offset} turn={n=>{if(!editing)turn(n)}}/>
          <div className="q-rows" {...list}>{page.rows.map(t=><button key={t.id} className="q-term" aria-pressed={t.id===chosen?.id}
            disabled={busy||editing} onClick={()=>select(t)}>
            <span>{t.source}</span><b>{t.target||'—'}</b>
            <small>{t.alternatives?.length?'多译名':t.state==='pending'&&!t.target?'未选':decisions[t.state]} · {t.count} 段</small>
          </button>)}{!page.count&&<p>{summary.total?'没有匹配的词条。':'没有候选词，可直接继续。'}</p>}</div>
        </>:<small>正在读取词表…</small>}
      </div>
      {chosen?<TermForm key={chosen.id} entry={chosen} close={()=>select(undefined)}/>:
        <div className="q-placeholder"><b>词条详情</b><p>选择词条，查看原文和译法。</p></div>}
    </div>
  </section>
}
