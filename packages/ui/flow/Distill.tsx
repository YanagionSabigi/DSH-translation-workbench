import React,{useMemo,useState} from 'react'
import {approvedActions,resolved,type Decisions,type ReviewRow} from '../../contracts/review-round.ts'
import {actionLabels} from '../../contracts/review-actions.ts'
import {ruleLimit} from '../../contracts/workshop.ts'
import type {Round} from './Rounds.tsx'
import {fileDate} from './library.ts'

// Show the actual changes for curation, without copying whole paragraphs,
// reader comments, rejected suggestions or the project identity into a memory.
function excerpt(before:string,after:string){
  const a=Array.from(before),b=Array.from(after)
  let start=0,end=0
  const common=Math.min(a.length,b.length)
  while(start<common&&a[start]===b[start])start++
  while(start+end<common&&a[a.length-end-1]===b[b.length-end-1])end++
  const sample=(letters:string[])=>{
    if(letters.length<=32)return letters.join('')
    const left=Math.max(0,start-6),right=Math.min(letters.length,letters.length-end+6)
    if(right-left>90)return ''
    return (left?'…':'')+letters.slice(left,right).join('')+(right<letters.length?'…':'')
  }
  const old=sample(a),now=sample(b)
  return old&&now?'「'+old+'」 → 「'+now+'」':''
}
function examples(rows:ReviewRow[],choices:Decisions){
  const lines=new Set<string>()
  let size=0,skipped=0
  const add=(text:string)=>{
    if(lines.has(text))return
    if(!text||size+text.length+1>ruleLimit){skipped++;return}
    size+=text.length+1
    lines.add(text)
  }
  for(const r of rows){
    const vote=choices[r.id],final=resolved(r,vote)
    if(!vote||vote.mode==='keep'||final===null)continue
    if(final!==r.baseline)add(excerpt(r.baseline,final))
    for(const a of approvedActions(r,vote)??[])add(actionLabels[a.kind]+'　'+a.instruction)
  }
  return {text:[...lines].join('\n'),skipped}
}

export function Distill({ctx:c}:{ctx:Round}){
  const initial=useMemo(()=>examples(c.sheet.rows,c.choices),[c.sheet,c.choices])
  const [save,setSave]=useState(true),[update,setUpdate]=useState(false)
  const [name,title]=useState(''),[rules,edit]=useState(initial.text)
  const [choice,choose]=useState('')
  const terms=c.library.items.filter(item=>item.group==='terms')
  const valid=(!save||!!name.trim()&&!!rules.trim())&&(!update||choice==='new'||terms.some(item=>item.key===choice))
  async function submit(){
    if(!c.state||!valid||!save&&!update||c.busy)return
    const ok=await c.send({kind:'distill',token:c.state.token,
      memory:save?{name,rules}:undefined,glossary:update?choice:undefined})
    if(ok)c.setDistilling(false)
  }
  return <fieldset className="q-distill stack" disabled={c.busy}>
    <legend>沉淀本轮改动</legend>
    <label className="q-tick"><input type="checkbox" checked={save} onChange={e=>setSave(e.target.checked)}/>保存为工作记忆</label>
    {save&&<>
      <input aria-label="工作记忆名称" placeholder="工作记忆名称" maxLength={60} value={name} onChange={e=>title(e.target.value)}/>
      <label>可复用的规则与改例
        <textarea aria-label="工作记忆内容" rows={6} maxLength={ruleLimit} value={rules}
          placeholder="写下希望下本书沿用的译法或编辑习惯" onChange={e=>edit(e.target.value)}/>
      </label>
      <small>仅保存上框内容，供本工作区其他项目选用。请先删去不宜复用的原文、姓名或书中细节。</small>
      {!!initial.skipped&&<small role="status">有 {initial.skipped} 处改动过长，未自动摘录。可自行概括后补入。</small>}
    </>}
    <label className="q-tick"><input type="checkbox" checked={update} onChange={e=>setUpdate(e.target.checked)}/>更新术语表</label>
    {update&&<>
      <select aria-label="要更新的术语表" value={choice} onChange={e=>choose(e.target.value)}>
        <option value="">选择本书的术语表</option><option value="new">新建术语表</option>
        {terms.map(t=><option key={t.key} value={t.key}>{t.name} · {fileDate(t)}</option>)}
      </select>
      <small>由会话根据已确认的决定另存候选词表，原词表不变。</small>
    </>}
    <div className="flow-actions">
      <button type="button" className="primary" disabled={!valid||!save&&!update} onClick={()=>void submit()}>
        {update?save?'保存并生成更新提示词':'生成词表更新提示词':'保存工作记忆'}
      </button>
      <button type="button" className="quiet" onClick={()=>c.setDistilling(false)}>取消</button>
    </div>
  </fieldset>
}
