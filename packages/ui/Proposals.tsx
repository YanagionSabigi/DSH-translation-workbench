import {suggestionOf} from '../contracts/model.ts'
import React, {useEffect,useMemo,useRef,useState} from 'react'
import {categories,labels} from '../contracts/agents.ts'
import {saveAs} from './studio/transfer.ts'
import {board,location,reader,reviewPackage,reviewPage,reviewStates,selection,type ReviewItem} from './agents/board.ts'
import type {Patch, Proposal, View} from '../contracts/model.ts'
import type {Write} from './Reader.tsx'
import {ReviewText,Speech,TextDiff} from './flow/ReviewMarkup.tsx'
import {notation} from '../math/notation.ts'
import {states, jobNotice} from './reading.ts'

export function Diff({patch,title='修改后'}: {patch:Pick<Patch,'before'|'after'>,title?:string}) {
  return <TextDiff before={patch.before} after={patch.after} last={title}/>
}

type Props = {p:View, write:Write, busy:boolean}
function Source({text,hint}:{text:string,hint?:string}){
  if(notation(text).some(p=>'expression' in p))return <p lang="en" className="copy"><ReviewText text={text}/></p>
  const pieces=hint?text.split(hint):[text]
  return <p lang="en" className="copy">{pieces.map((s,i)=><React.Fragment key={i}>{i>0&&<mark>{hint}</mark>}{s}</React.Fragment>)}</p>
}

function Evidence({item:r}:{item:ReviewItem}){
  return <>
    {r.notes.map(a=><div className="review-notes q-chat-group" key={a.annotation_id}>
      <div><b>阅读选区</b><span>{a.spans[0].text_layer==='target'?'译文':'原文'}</span>
        <p><ReviewText text={selection(a)}/></p></div>
      <div><b>阅读想法</b><span>{reader(a)}</span><p><ReviewText text={a.body}/></p>
        {suggestionOf(a)&&<p>读者建议　<ReviewText text={suggestionOf(a)!}/></p>}</div>
    </div>)}
    {r.parts.map(({base,current,number,after,original,finding})=>
      <div className="review-material" key={base.segment_id}>
        <div className="review-source">
          <div className="row spread wrapRow">
            <b>原文提示</b><small>第 {number} 段 · 原文 v{base.source_version} · 译文 v{base.target_version}</small>
          </div>
          <Source text={base.source_text} hint={finding?.review?.source_quote}/>
          {current.source_version!==base.source_version&&<>
            <small>当前原文 v{current.source_version}</small><Source text={current.source_text}/>
          </>}
        </div>
        {base.target_text===after&&!r.proposal?
          <div className="kept"><small>现译 · 无改动</small><p className="copy"><ReviewText text={after}/></p></div>:
          <Diff patch={{before:base.target_text,after}}
            title={r.manual?'修改后 · 人工定稿':!r.proposal?'返回文字 · 未成提案':'修改后'}/>}
        {r.manual&&<details><summary>查看原提案文字</summary><p className="copy"><ReviewText text={original}/></p></details>}
        {current.version!==base.version&&
          <div className="current-draft"><small>当前译稿 v{current.target_version}</small><p className="copy"><ReviewText text={current.target_text}/></p></div>}
      </div>)}
    <div className="reason q-chat-group"><Speech label={r.proposal?'修改理由':'审校理由'} text={r.reason} reply/></div>
    <details className="prompt-receipt"><summary>查看生成提示词与输入</summary>
      <small>{r.job.plan.executor==='fixture'?'本地演示':r.job.plan.model_id} · {labels[r.job.plan.request.operation]}
        {r.job.plan.agent&&' · '+(r.job.plan.agent.from==='once'?'临时设置':r.job.plan.agent.version?'项目 v'+r.job.plan.agent.version:'内置默认')}</small>
      <pre>{r.job.plan.system}{'\n'}{r.job.plan.prompt}</pre>
    </details>
  </>
}

function Decisions({p,q,write,busy}:Props&{q:Proposal}) {
  const [action,setAction]=useState<'edit'|'comment'>()
  const [input,setInput]=useState('')
  const decisions=p.decisions.filter(d=>d.proposal_id===q.proposal_id)
  const decision=decisions.at(-1)
  const base={command:'decide' as const,proposal_id:q.proposal_id,expected_version:q.version,
    patch_hash:q.patch_hash,display_material_hash:q.display_material_hash}
  return <>
    {decisions.filter(d=>d.action==='comment').map(d=><p key={d.decision_id}>补充意见　{d.comment}</p>)}
    {q.status==='proposed' && !action && <div className="row end wrapRow">
      <button className="quiet" disabled={busy} onClick={()=>{setInput('');setAction('comment')}}>补充意见</button>
      {q.patches.length===1 && <button className="quiet" disabled={busy} onClick={()=>{setInput(q.patches[0].after);setAction('edit')}}>手动修改</button>}
      <button disabled={busy} onClick={()=>write({...base,action:'keep'})}>拒绝</button>
      <button className="quiet" disabled={busy} onClick={()=>write({...base,action:'accept'})}>仅批准，稍后应用</button>
      <button className="primary" disabled={busy} onClick={()=>write({...base,action:'accept',apply_now:true})}>批准并应用</button>
    </div>}
    {q.status==='proposed' && action && <form className="composer" onSubmit={async e=>{
      e.preventDefault()
      const ok = await write(action==='edit'?{...base,action,final_content:input,apply_now:true}:{...base,action,body:input})
      if(ok) setAction(undefined)
    }}>
      <label>{action==='edit' ? '确认完整的最终文字' : '给下一轮校润的意见'}
        <textarea rows={4} disabled={busy} autoFocus value={input} onChange={e=>setInput(e.target.value)} maxLength={action==='edit'?12000:2000}/></label>
      {action==='edit'&&<Diff patch={{before:q.patches[0].before,after:input}} title="手改预览"/>}
      <div className="row end wrapRow"><button type="button" onClick={()=>setAction(undefined)}>取消</button>
        {action==='edit'&&<button type="button" className="quiet" disabled={busy||!input.trim()}
          onClick={()=>write({...base,action:'edit',final_content:input})}>仅批准，稍后应用</button>}
        <button className="primary" disabled={busy||!input.trim()}>{action==='edit'?'批准手改并应用':'提交意见'}</button></div>
    </form>}
    {q.status==='approved' && decision && <div className="row spread wrapRow">
      <small>批准内容已冻结，当前稿尚未改动。</small>
      <button disabled={busy} className="primary" onClick={()=>write({command:'apply',proposal_id:q.proposal_id,
        expected_version:q.version,decision_id:decision.decision_id, patch_hash:decision.patch_hash})}>应用已批准修改</button>
    </div>}
    {decision && <details className="receipt"><summary>审核记录</summary>
      <p>{new Date(decision.submitted_at).toLocaleString('zh-CN')} · 本机审核人</p>
      <small>决定编号</small><code>{decision.decision_id}</code>
      <small>修改指纹 SHA-256</small><code>{decision.patch_hash}</code>
    </details>}
  </>
}

function searchText(r:ReviewItem){
  return [location(r),r.reason,labels[r.job.plan.request.operation],categories[r.category],
    ...r.notes.flatMap(n=>[reader(n),selection(n),n.body,suggestionOf(n)]),
    ...r.parts.flatMap(s=>[s.base.source_text,s.base.target_text,s.after,s.original,s.current.target_text]),
  ].join('\n').toLocaleLowerCase()
}
export function Proposals({p,write,busy}:Props) {
  const all=useMemo(()=>board(p),[p])
  const [query,search]=useState('')
  const [scope,restrict]=useState('')
  const [state,filter]=useState('')
  const [category,group]=useState('')
  const [cursor,show]=useState('')
  const pages=useRef<HTMLDivElement>(null)
  const single=!!cursor
  useEffect(()=>{
    if(cursor&&pages.current){
      pages.current.focus({preventScroll:true})
      pages.current.scrollIntoView({block:'nearest'})
    }
  },[cursor])
  const q=query.trim().toLocaleLowerCase()
  const jobs=[...new Set(all.map(i=>i.job))]
  const picked=all.filter(r=>(!q||searchText(r).includes(q))&&(!scope||scope===r.job.job_id)&&
    (!state||state===r.state)&&(!category||category===r.category))
  const index=Math.max(0,picked.findIndex(r=>r.id===cursor))
  const move=(step:number)=>{
    const next=picked[index+step]
    if(next)show(next.id)
  }
  function skip(e:React.KeyboardEvent<HTMLDivElement>){
    if(!single||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.nativeEvent.isComposing||e.defaultPrevented)return
    const target=e.target as HTMLElement
    if(target.closest('input,textarea,select,summary,[contenteditable],[role="dialog"]'))return
    if(e.key===' '&&target.closest('button,a'))return
    if(!['ArrowLeft','ArrowRight',' '].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    move(e.key==='ArrowLeft'?-1:1)
  }
  if(!all.length)return null
  return <>
    <div className="review-tools stack">
      <div className="row spread wrapRow">
        <div className="row">
          <b>{picked.length} / {all.length} 项</b>
          <button className="quiet" disabled={!single&&!picked.length} onClick={()=>show(single?'':picked[0].id)}>
            {single?'连续阅读':'逐条审校'}
          </button>
        </div>
        <span className="subtle"><del>删除</del>　<ins>增加</ins>　<mark>原文依据</mark></span>
      </div>
      <div className="review-filters">
        <input type="search" placeholder="检索原文、译文、意见" aria-label="搜索审校表" value={query} onChange={e=>search(e.target.value)}/>
        <select aria-label="任务轮次" value={scope} onChange={e=>restrict(e.target.value)}>
          <option value="">全部任务</option>
          {jobs.map(j=><option key={j.job_id} value={j.job_id}>第 {p.jobs.indexOf(j)+1} 次 · {labels[j.plan.request.operation]}</option>)}
        </select>
        <select aria-label="审校分类" value={category} onChange={e=>group(e.target.value)}><option value="">全部分类</option>
          {[...new Set(all.map(r=>r.category))].map(k=><option key={k} value={k}>{categories[k]}</option>)}
        </select>
        <select aria-label="审校状态" value={state} onChange={e=>filter(e.target.value)}><option value="">全部状态</option>
          {[...new Set(all.map(r=>r.state).concat(state?[state as ReviewItem['state']]:[]))].map(k=>
            <option key={k} value={k}>{reviewStates[k]}</option>)}
        </select>
      </div>
      <div className="row spread wrapRow">
        <button className="quiet" disabled={!query&&!scope&&!state&&!category} onClick={()=>{search('');restrict('');filter('');group('')}}>清除筛选</button>
        <div className="row wrapRow">
          <button disabled={!picked.length} onClick={()=>saveAs(new Blob([reviewPage(p,picked)],{type:'text/html;charset=utf-8'}),'审校表.html')}>导出审校表</button>
          <button disabled={!picked.length} onClick={()=>saveAs(new Blob([JSON.stringify(reviewPackage(p,picked),null,2)],{type:'application/json'}),'审校材料.json')}>导出审核材料</button>
        </div>
      </div>
      <small>导出当前筛选结果。HTML 供对照阅读，JSON 供 review-workbench 准备审核包。文件含原译文和读者意见。</small>
    </div>
    {!picked.length&&<p className="empty">没有符合条件的项目。可清除筛选查看全部。</p>}
    <div className="review-pages" tabIndex={-1} ref={pages} onKeyDown={skip}>
      {single&&picked.length>0&&<div className="row spread wrapRow review-pager">
        <button disabled={!index} onClick={()=>move(-1)}>上一项</button>
        <small aria-live="polite">{index+1} / {picked.length}　<span>左右键切换，空格下一项</span></small>
        <button disabled={index+1>=picked.length} onClick={()=>move(1)}>下一项</button>
      </div>}
    {picked.map((r,i)=><article className="entry review-card" key={r.id} hidden={single&&i!==index} aria-label={location(r)+(r.proposal?'提案':'审校结果')}>
      <div className="row spread wrapRow">
        <div><small>{labels[r.job.plan.request.operation]}　/　{categories[r.category]}　/　第 {p.jobs.indexOf(r.job)+1} 次任务</small>
          <h2>{location(r)}</h2></div>
        <strong className={r.state==='stale'||r.state==='clarify'?'warn':'good'}>{reviewStates[r.state]}</strong>
      </div>
      {r.state==='stale'&&<p className="warn">原文、译稿或批注已变化。以下保留生成时的证据，请重新核对。</p>}
      <Evidence item={r}/>
      {r.proposal&&<Decisions {...{p,write,busy}} q={r.proposal}/>}
      {!r.proposal&&r.state==='clarify'&&<small>证据不足，未生成可批准的改动。可返回阅读批注补充依据。</small>}
    </article>)}
    </div>
  </>
}

const names: Record<string,string> = {save_prompts:'保存项目提示词',create_reading:'创建阅读包',import_feedback:'导入阅读反馈',execute:'提交任务',annotate:'提交批注',decide:'审核决定',apply:'应用批准稿',
  cancel:'请求取消',settle:'任务结束',recover:'恢复对账',receive:'接收结果',adopt:'采纳初译',edit:'人工修订'}
export function History({p}:{p:View}) {
  return <>
    {[...p.jobs].reverse().map(j=><article className="entry" key={j.job_id}>
      <div className="row spread"><b>{labels[j.plan.request.operation]} · {j.plan.base.length} 段</b>
        <strong>{states[j.state]}</strong></div>
      <p>{j.plan.executor==='fixture'?'本地演示':j.plan.model_id} · {new Date(j.created_at).toLocaleString('zh-CN')}</p>
      {!!j.error && <p className="warn">{jobNotice(j.error)} ({j.error})</p>}
      {j.conflicts.map(x=><div className="conflict" key={x.base.segment_id}>
        <strong>第 {p.segments.findIndex(s=>s.segment_id===x.base.segment_id)+1} 段冲突，已保留当前稿</strong>
        <p>任务原文　{x.base.source_text}</p><p>当前原文　{x.current.source_text}</p>
        <p>原译文　{x.base.target_text || '无'}</p><p>当前译文　{x.current.target_text || '无'}</p>
        <p>回传文字　{x.incoming.text}</p></div>)}
      <details><summary>任务标识与提示词</summary>
        <p>任务编号</p><code>{j.job_id}</code><p>请求编号</p><code>{j.request_id}</code>
        <p>代次 {j.epoch} · 输入指纹</p><code>{j.plan.input_hash}</code>
        {j.plan.agent&&<><p>子智能体提示词 · {j.plan.agent.from==='once'?'本次临时':j.plan.agent.version?'项目 v'+j.plan.agent.version:'默认'}</p>
          <code>{j.plan.agent.hash}</code></>}
        {j.plan.task_rules_hash&&<><p>本次试用规则指纹 · 人名 {j.plan.request.rules?.mode}</p><code>{j.plan.task_rules_hash}</code></>}
        <pre>{j.plan.system}{'\n'}{j.plan.prompt}</pre></details>
    </article>)}
    <h2>项目记录</h2>
    {!p.events.length && <p>项目创建完成，尚无修订。</p>}
    {[...p.events].reverse().map((e)=><details key={e.event_id} className="ledger">
      <summary>v{e.project_revision}　{e.action==='decide' && p.applications.some(a=>a.receipt_id===e.receipt_id)?'批准并应用':names[e.action]||e.action}　{new Date(e.time).toLocaleTimeString('zh-CN')}</summary>
      <p>回执 · {p.receipts.find(r=>r.receipt_id===e.receipt_id)?.status}</p><code>{e.receipt_id}</code>
    </details>)}
  </>
}
