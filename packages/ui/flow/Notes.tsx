import React,{useEffect,useState} from 'react'
import type {Note,Unit} from '../../contracts/flow.ts'
import {ReviewSnippet,ReviewText} from './ReviewMarkup.tsx'
import {Locate} from './Manuscript.tsx'
import {Diff,useBook,usePage,Pager,useOffset,useDirectory} from './shell.tsx'

function NoteCard({n}:{n:Note}){
  const {send,p,base,commit,busy,saving,dirty}=useBook()
  const waiting=n.state==='unbound',closed=n.state==='closed'||n.state==='superseded'
  const [q,search]=useState(''),[query,look]=useState(''),[offset,turn]=useOffset()
  const [editing,edit]=useState(false),[draft,write]=useState('')
  const [show,expand]=useState(false)
  const ids=waiting?n.candidates:n.ids
  const rows=usePage(async()=>{
    if(!show)return
    if(!waiting||!query){
      const chunk=ids.slice(offset,offset+5)
      if(!chunk.length)return {rows:[] as Unit[],count:0}
      const items=await send({command:'find',...base,ids:chunk})
      return {rows:items.rows,count:ids.length}
    }
    return send({command:'units',...base,offset,query})
  },[p.revision,n.id,show,query,offset])
  const single=rows?.rows[0]
  const style=waiting?'待关联':closed?n.state==='superseded'?'历史反馈':'已处理':'待核对'
  async function change(){
    if(await commit({command:'resolve',note:n.id,action:'edit',value:draft}))edit(false)
  }
  return <article className="flow-note">
    <div className="row spread wrapRow"><b>{n.reader}</b><small>{n.chapter}　{style}</small></div>
    <div className="q-chat-group"><div className="q-speech">
      <blockquote className={n.source==='weread'?'wave':''}><ReviewText text={n.quote}/></blockquote>
      {n.body&&<p className="copy"><ReviewText text={n.body}/></p>}
      {n.uncertain&&<small>蓝色候选 · 接口未返回线型</small>}
      {n.suggestion&&<p>读者建议　<ReviewText text={n.suggestion}/></p>}
      {n.reason&&<small><ReviewText text={n.reason}/></small>}
    </div></div>
    <div className="flow-actions">
      <button disabled={editing} onClick={()=>expand(!show)}>{show?'收起对照':waiting?'核对位置':'对照原文和译稿'}</button>
      {!closed&&!editing&&<button disabled={busy} onClick={()=>void commit({command:'resolve',note:n.id,action:'keep'})}>保留当前稿</button>}
    </div>
    {show&&<>
      {waiting&&<>
        {n.before.length>0&&<blockquote>阅读时的文字　<ReviewText text={n.before.join('\n')}/></blockquote>}
        <form className="row" onSubmit={e=>{e.preventDefault();turn(0);look(q.trim())}}>
          <input aria-label="定位关键词" value={q} maxLength={96} onChange={e=>search(e.target.value)} placeholder="输入片段查找位置"/>
          <button>查找对应段</button>
        </form>
      </>}
      {rows&&rows.count>rows.rows.length&&<Pager count={rows.count} offset={offset} size={rows.rows.length} turn={turn}/>}
      {rows?.rows.map(u=><section className="flow-box stack" key={u.id}>
        <div><small>第 {u.no} 段　·　原文提示</small><p className="copy"><ReviewText text={u.source}/></p></div>
        <div><small>当前稿</small><p className="copy"><ReviewText text={u.target}/></p></div>
        {waiting&&<button disabled={busy} onClick={()=>void commit({command:'resolve',note:n.id,action:'bind',unit:u.id})}>确认关联第 {u.no} 段</button>}
      </section>)}
      {!closed&&!waiting&&single?.keep&&<Locate unit={single.id} page={single.page} formula={single.kind==='formula'}/>}
      {!closed&&!waiting&&n.ids.length>1&&<p>这是跨段批注。请核对全部原文，逐段修订或生成审校提案。</p>}
      {!closed&&!waiting&&single&&!single.keep&&n.ids.length===1&&(editing?<>
        <textarea aria-label="批注修订稿" rows={5} value={draft} onChange={e=>write(e.target.value)} maxLength={12000}/>
        <Diff before={single.target} after={draft}/>
        <div className="flow-actions"><button className="primary" disabled={saving||!draft.trim()}
          onClick={()=>void change()}>批准手改并应用</button>
          <button onClick={()=>{edit(false);dirty(false)}}>取消</button></div>
      </>:<button disabled={busy} onClick={()=>{edit(true);dirty(true);write(single.target)}}>手动修订</button>)}
    </>}
  </article>
}
export function Notes(){
  const {p,base,send,editing,busy}=useBook()
  const filters={open:'待核对',unbound:'待关联',closed:'已处理',all:'全部'}
  const [filter,choose]=useState<keyof typeof filters>(p.notes.open?'open':p.notes.unbound?'unbound':'all')
  const [offset,turn]=useOffset()
  const [query,search]=useState(''),[chapter,select]=useState(''),[id,show]=useState('')
  const page=usePage(()=>send({command:'notes',...base,filter,offset,query,chapter:chapter||undefined}),
    [filter,offset,p.revision,query,chapter])
  useEffect(()=>{if(offset&&page&&offset>=page.count)turn(-1)},[page?.count,offset])
  useEffect(()=>show(''),[query,filter,chapter,offset,p.revision])
  const list=useDirectory(page,id,[filter,offset,query,chapter])
  const note=page?.rows.find(n=>n.id===id)
  return <div className={'q-directory'+(note?' chosen':'')}>
    <fieldset disabled={busy} className="q-filters">
      <div className="q-kinds">{Object.entries(filters).map(([k,s])=>
        <button key={k} aria-pressed={k===filter} onClick={()=>{choose(k as typeof filter);turn(0)}}>
          {s}<span>{k!=='all'?p.notes[k as keyof typeof p.notes]:''}</span></button>)}</div>
      <select aria-label="按章节筛选批注" value={chapter} onChange={e=>{select(e.target.value);turn(0)}}>
        <option value="">全书</option>{p.chapters.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
      </select>
    </fieldset>
    <div className="q-list stack">
      <input type="search" aria-label="搜索阅读意见" placeholder="搜索划线、意见或读者" maxLength={96}
        disabled={editing} value={query} onChange={e=>{search(e.target.value);turn(0)}}/>
      {page&&<>
        <Pager count={page.count} offset={offset} size={page.rows.length} turn={turn}/>
        <div className="q-rows" {...list}>
          {page.rows.map((n,i)=><button key={n.id} className="q-item" disabled={busy} aria-pressed={n.id===id}
            aria-label={'查看第 '+(offset+i+1)+' 条意见'} onClick={()=>show(n.id)}>
            <small>{n.reader} · {n.state==='superseded'?'历史意见':filters[n.state]}</small>
            <b><ReviewSnippet text={n.body||n.quote}/></b>{n.body&&<span><ReviewSnippet text={n.quote}/></span>}
          </button>)}
        </div>
      </>}
    </div>
    {note?<div className="q-detail stack">
      <div className="row spread"><h2>意见详情</h2>
        <button disabled={editing} className="quiet" onClick={()=>show('')}>返回列表</button></div>
      <NoteCard n={note} key={note.id+'-'+note.revision}/>
    </div>:<div className="q-placeholder">选中一条意见，查看原文与当前稿。</div>}
  </div>
}
