import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {DraftOutcome,DraftWhenExists,SessionAccess} from '../../contracts/session.ts'
import {forOtherAgent} from '../../contracts/portable.ts'

export type Receipt={outcome:DraftOutcome,text:string}
// A host check may still be pending when the user closes a view, picks a
// different source or asks for a different draft. Retire the previous action.
export function useFillDraft(session:SessionAccess|undefined,...source:unknown[]){
  const pending=useRef<AbortController>()
  useLayoutEffect(()=>()=>pending.current?.abort(),[session,...source])
  return async(text:string,receive:(value:Receipt)=>void,when:DraftWhenExists='keep')=>{
    pending.current?.abort()
    const request=new AbortController()
    pending.current=request
    let outcome:DraftOutcome
    try{outcome=await session?.draft(text,when,request.signal)??'blocked'}
    catch{outcome='blocked'}
    if(!request.signal.aborted)receive({outcome,text})
  }
}

export function DraftResult({value,session,portable=true,label='提示词',onApplied}:{value:Receipt,portable?:boolean,session?:SessionAccess,label?:string,onApplied?:()=>void}){
  const [copied,mark]=useState<'original'|'agent'>()
  const [failed,warn]=useState<'original'|'agent'>()
  const [override,setOverride]=useState<'checking'|'replaced'|'appended'|'blocked'>()
  const fillDraft=useFillDraft(session,value)
  const copying=useRef(0)
  useEffect(()=>{
    mark(undefined)
    warn(undefined)
    setOverride(undefined)
    return ()=>{copying.current++}
  },[value])
  const {text,outcome}=value
  const applied=outcome==='applied'||override==='replaced'||override==='appended'
  async function copy(kind:'original'|'agent'){
    const attempt=++copying.current
    try{
      await navigator.clipboard.writeText(kind==='agent'?forOtherAgent(text):text)
    }catch{
      if(attempt===copying.current){mark(undefined);warn(kind)}
      return
    }
    if(attempt!==copying.current)return
    mark(kind);warn(undefined)
  }
  const transfer=portable&&<>
    <button type="button" className="quiet q-copy-agent" onClick={()=>void copy('agent')}
      title="复制本次生成的提示词和技能名，不含之后在聊天框补写的内容">复制给其他 Agent</button>
    {copied==='agent'&&<small role="status">已复制生成的提示词。请粘贴到能访问同一工作区、已加载技能的 Agent 会话。</small>}
    {failed==='agent'&&<label>请手动复制给其他 Agent
      <textarea aria-label="跨 Agent 提示词" readOnly rows={6} onFocus={e=>e.target.select()} value={forOtherAgent(text)}/></label>}
  </>
  if(applied)return <div className="q-draft-ready">
    <small role="status" className="good">{override==='replaced'?'已替换当前会话草稿':override==='appended'?'已追加到当前会话草稿末尾':label+'已填入当前会话'}，可编辑后发送。</small>
    {transfer}
  </div>
  const canWrite=!!session&&outcome==='preserved'&&override!=='blocked'
  function apply(when:'replace'|'append'){
    setOverride('checking')
    void fillDraft(text,result=>{
      if(result.outcome==='applied')onApplied?.()
      setOverride(result.outcome!=='applied'?'blocked':when==='replace'?'replaced':'appended')
    },when)
  }
  return <div className="q-draft-result stack">
    <small role="status">{outcome==='preserved'&&override!=='blocked'?'已有草稿，已保留原内容。':'会话暂时无法填入草稿。请核对当前会话和工作区，重新打开工作台后再试。'}</small>
    <div className="flow-actions q-draft-actions">
      {canWrite&&<>
        <button type="button" className="q-draft-replace" disabled={override==='checking'} onClick={()=>apply('replace')}>替换聊天框草稿</button>
        <button type="button" disabled={override==='checking'} onClick={()=>apply('append')}>追加到末尾</button>
      </>}
      <button type="button" onClick={()=>void copy('original')}>{copied==='original'?'已复制':'复制'+label}</button>
      {transfer}
    </div>
    <details open={failed==='original'||undefined}><summary>查看{label}</summary>
      <textarea aria-label={label} readOnly rows={9} onFocus={e=>e.target.select()} value={text}/></details>
    {failed==='original'&&<small role="status">请选中上方文字，手动复制。</small>}
  </div>
}
