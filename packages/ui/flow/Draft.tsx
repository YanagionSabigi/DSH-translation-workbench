import React,{useEffect,useRef,useState} from 'react'
import type {DraftWhenExists,SessionAccess} from '../../contracts/session.ts'
import {forOtherAgent} from '../../contracts/portable.ts'

export type Receipt={outcome:ReturnType<SessionAccess['draft']>,text:string}
export function fillDraft(session:SessionAccess,text:string,whenExists:DraftWhenExists='keep'):Receipt{
  try{return {outcome:session.draft(text,whenExists),text}}
  catch{return {outcome:'blocked',text}}
}

export function DraftResult({value,session,portable=true,label='提示词',onApplied}:{value:Receipt,portable?:boolean,session?:SessionAccess,label?:string,onApplied?:()=>void}){
  const [copied,mark]=useState<'original'|'agent'>()
  const [failed,warn]=useState<'original'|'agent'>()
  const [override,setOverride]=useState<'replaced'|'appended'|'blocked'>()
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
  return <div className="q-draft-result stack">
    <small role="status">{outcome==='preserved'&&override!=='blocked'?'已有草稿，已保留原内容。':'会话暂时无法填入草稿。'}</small>
    <div className="flow-actions q-draft-actions">
      {canWrite&&<>
        <button type="button" className="q-draft-replace" onClick={()=>{
          const res=fillDraft(session,text,'replace')
          if(res.outcome==='applied')onApplied?.()
          setOverride(res.outcome==='applied'?'replaced':'blocked')
        }}>替换聊天框草稿</button>
        <button type="button" onClick={()=>{
          const res=fillDraft(session,text,'append')
          if(res.outcome==='applied')onApplied?.()
          setOverride(res.outcome==='applied'?'appended':'blocked')
        }}>追加到末尾</button>
      </>}
      <button type="button" onClick={()=>void copy('original')}>{copied==='original'?'已复制':'复制'+label}</button>
      {transfer}
    </div>
    <details open={failed==='original'||undefined}><summary>查看{label}</summary>
      <textarea aria-label={label} readOnly rows={9} onFocus={e=>e.target.select()} value={text}/></details>
    {failed==='original'&&<small role="status">请选中上方文字，手动复制。</small>}
  </div>
}
