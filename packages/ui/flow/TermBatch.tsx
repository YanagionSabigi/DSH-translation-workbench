import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {canAccept,type ReviewRow} from '../../contracts/review-round.ts'
import {Pager} from './Materials.tsx'
import type {Round} from './Rounds.tsx'

export const termPageSize=20
type Item={r:ReviewRow,t:{source:string}}
type Approval={token:string,rows:Item[]}&(
  {scope:'checked',elsewhere:number}|{scope:'page',number:number,skipped:number}
)

// Checks belong to this view of one edition. They are never saved as decisions.
export function useTermBatch(ctx:Round,rows:Item[],visible:Item[],page:number){
  const [checked,setChecked]=useState<Set<string>>(()=>new Set())
  const [passed,report]=useState(0)
  const [pending,confirm]=useState<Approval>()
  const {state,choices,locked}=ctx
  const eligible=(r:ReviewRow)=>!choices[r.id]&&canAccept(r)
  const selected=checked.size?rows.filter(({r})=>checked.has(r.id)&&eligible(r)):[]
  const onPage=visible.filter(({r})=>eligible(r))
  const here=onPage.filter(({r})=>checked.has(r.id)).length
  const elsewhere=selected.length-here

  // A single explicit decision in the detail view retires its check, even
  // if the decision is later withdrawn.
  useEffect(()=>{
    if(!state)return
    setChecked(old=>old.size?new Set([...old].filter(id=>!state.choices[id])):old)
  },[state?.token])
  useEffect(()=>{report(0)},[page])
  function clear(){
    setChecked(new Set())
    report(0)
    confirm(undefined)
  }
  function toggle(ids:string[],on:boolean){
    report(0)
    setChecked(old=>{
      const next=new Set(old)
      for(const id of ids)if(on)next.add(id);else next.delete(id)
      return next
    })
  }
  async function approve(){
    if(!pending||locked)return
    const {token,rows}=pending
    report(0)
    const saved=await ctx.send({kind:'accept_terms',token,ids:rows.map(({r})=>r.id)})
    if(saved)report(rows.length)
    confirm(undefined)
  }
  const all=<label className="q-term-check q-check-all">
    <input type="checkbox" aria-label="全选本页" disabled={locked||!onPage.length}
      checked={!!onPage.length&&here===onPage.length}
      ref={el=>{if(el)el.indeterminate=here>0&&here<onPage.length}}
      onChange={e=>toggle(onPage.map(({r})=>r.id),e.target.checked)}/>
    <span>全选本页</span>
  </label>
  const controls=<div className="q-term-batch">
    <span role="status">{[passed?'已通过 '+passed+' 项':'',selected.length?'已勾选 '+selected.length+' 项':'',
      elsewhere?'其他页 '+elsewhere+' 项':''].filter(Boolean).join(' · ')}</span>
    {!!selected.length&&<button className="quiet" type="button" disabled={locked} onClick={clear}>清空勾选</button>}
    <button type="button" disabled={!state||locked||!onPage.length}
      onClick={()=>state&&confirm({scope:'page',number:page,token:state.token,rows:onPage,skipped:visible.length-onPage.length})}>
      批准本页{onPage.length?' '+onPage.length+' 项':''}
    </button>
    <button className="primary" type="button" disabled={!state||locked||!selected.length}
      onClick={()=>state&&confirm({scope:'checked',token:state.token,rows:selected,elsewhere})}>
      批量通过{selected.length?' '+selected.length+' 项':''}
    </button>
    {pending&&<ConfirmTerms batch={pending} busy={locked} dismiss={()=>confirm(undefined)} approve={approve}/>}
  </div>

  return {all,controls,clear,checked,eligible,toggle}
}

function ConfirmTerms({batch,busy,dismiss,approve}:{
  batch:Approval,busy:boolean,dismiss:()=>void,approve:()=>void
}){
  const ref=useRef<HTMLDialogElement>(null)
  const title=useId()
  const [part,turn]=useState(0)
  const start=part*termPageSize
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  const {rows}=batch
  return <dialog ref={ref} className="q-confirm-terms" aria-labelledby={title}
    onCancel={e=>{e.preventDefault();if(!busy)dismiss()}}>
    <h2 id={title}>{batch.scope==='page'?'批准第 '+batch.number+' 页的':'通过勾选的'} {rows.length} 项？</h2>
    {batch.scope==='page'?<p>采用当前页所有可通过的译名，包含未勾选项。其他页不变。
      {!!batch.skipped&&<>跳过 {batch.skipped} 项已有决定、待答或缺少译名的词条。</>}</p>:
      <p>本页 {rows.length-batch.elsewhere} 项，其他页 {batch.elsewhere} 项。只采用勾选词条的本轮译名。</p>}
    <ul key={part}>{rows.slice(start,start+termPageSize).map(({r,t})=><li key={r.id}>
      <span>{t.source}{r.source!==t.source&&<small> · {r.source}</small>}</span>
      <span aria-hidden="true">→</span><b>{r.proposal}</b>
    </li>)}</ul>
    <Pager total={rows.length} index={part} pageSize={termPageSize} go={turn}/>
    <p>选择将保存在本轮，修订词表需另存。</p>
    <div className="row end wrapRow">
      <button type="button" disabled={busy} onClick={dismiss}>取消</button>
      <button type="button" className="primary" disabled={busy} onClick={approve}>
        {busy?'保存中…':'确认通过 '+rows.length+' 项'}
      </button>
    </div>
  </dialog>
}
