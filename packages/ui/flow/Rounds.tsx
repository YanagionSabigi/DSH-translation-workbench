import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import type {Material} from '../../contracts/book-material.ts'
import {canAccept,decisionLabel,reviewDecisionLabel,resolved,wording,type Decision,type ReviewRow,type RoundOperation,type RoundState,type SavedDecision} from '../../contracts/review-round.ts'
import type {Sheet} from '../../contracts/round-sheet.ts'
import {compare} from '../reading.ts'
import {DraftResult,useFillDraft,type Receipt} from './Draft.tsx'
import {message,type Library} from './library.ts'
import {Mini,PagePicker} from './Materials.tsx'

export const filters={all:'全部',reply:'本轮答复',changed:'有改动',pending:'待选择',ask:'我的提问',done:'已选择'}
export type Filter=keyof typeof filters
type Op=Exclude<RoundOperation,{kind:'open'}>
type Buffer={mode?:'edit'|'ask',edit?:string,ask?:string}

const AUTO_NEXT_KEY='dwt:round:auto-next'
function loadAutoNext(){
  try{return sessionStorage.getItem(AUTO_NEXT_KEY)==='1'}catch{return false}
}
function saveAutoNext(on:boolean){
  try{
    if(on)sessionStorage.setItem(AUTO_NEXT_KEY,'1')
    else sessionStorage.removeItem(AUTO_NEXT_KEY)
  }catch{/* Optional session preference. */}
}

function defaultAskText(vote?:SavedDecision){
  return vote?.mode==='ask'?vote.comment:vote?.mode==='edit'?'我建议改为「'+vote.text+'」。':''
}
function isBufferDirty(row:ReviewRow|undefined,vote:SavedDecision|undefined,buf?:Buffer){
  if(!row||!buf?.mode)return false
  if(buf.mode==='edit')return buf.edit!==undefined&&buf.edit!==wording(row,vote)
  return buf.ask!==undefined&&buf.ask!==defaultAskText(vote)
}

export function useRound(l:Library,file:Material|undefined,sheet:Sheet,open:(item:Material)=>void,initial?:RoundState){
  const [state,set]=useState<RoundState|undefined>(initial)
  const [busy,lock]=useState(false),[error,warn]=useState(''),[receipt,ack]=useState<Receipt&{replyTicket?:string}>()
  const fillDraft=useFillDraft(l.session,file?.key)
  const [tailNote,setTailNote]=useState('')
  const [autoNext,setAutoNextState]=useState(loadAutoNext)
  const [filter,filterBy]=useState<Filter>(sheet.round>1&&sheet.rows.some(t=>t.question&&t.turn===sheet.round)?'reply':'all')
  const [buffers,cache]=useState<Record<string,Buffer>>({})
  const [pendingGuard,setPendingGuard]=useState<{id:string,run:()=>void,alternative?:string}>()
  const rowMap=useMemo(()=>new Map(sheet.rows.map(r=>[r.id,r])),[sheet.rows])
  const choices=state?.choices??{}

  const dirtyEntries=Object.entries(buffers).filter(([id,b])=>isBufferDirty(rowMap.get(id),choices[id],b))
  const dirty=dirtyEntries.length>0
  const dirtyId=dirtyEntries[0]?.[0]
  const locked=dirty||busy
  useEffect(()=>{
    if(!dirty)setPendingGuard(undefined)
  },[dirty])
  useLayoutEffect(()=>{
    l.edit(locked)
    return ()=>l.edit(false)
  },[locked,l.edit])
  const live=useRef(false),sending=useRef(false)
  const region=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    live.current=true
    let stopped=false
    if(file&&!initial)l.round(file,{kind:'open'}).then(v=>{if(!stopped)set(v)}).catch(e=>{if(!stopped)warn(message(e))})
    return ()=>{live.current=false;stopped=true}
  },[file?.key,l.round,initial])

  const waiting=state?.waiting,ticket=waiting?.ticket,version=state?.token
  // The default view follows the newest file. Once someone edits or asks,
  // keep that exact file selected, even when a refresh finds a newer sibling.
  useLayoutEffect(()=>{
    if(file&&(ticket||locked))open(file)
  },[file?.key,ticket,locked])
  useLayoutEffect(()=>{
    if(!file||!ticket||locked)return
    let generation=0
    const probe=()=>{
      if(sending.current)return
      const n=++generation
      l.round(file,{kind:'open'}).then(fresh=>{
        if(n!==generation||!live.current||sending.current||fresh.token!==version||fresh.waiting?.ticket!==ticket)return
        if(fresh.waiting.answer!==waiting?.answer||fresh.waiting.problem!==waiting?.problem||
           fresh.waiting.repairPrompt!==waiting?.repairPrompt)ack(old=>old?.replyTicket===ticket?undefined:old)
        // Only refresh availability for the same request. Never replace local votes or edits.
        set(prev=>prev?.token===version&&prev?.waiting?.ticket===ticket?{...prev,waiting:fresh.waiting}:prev)
      }).catch(()=>{/* Keep the manual refresh action when a background read fails. */})
    }
    l.checkReply.current=probe
    return ()=>{
      generation++
      if(l.checkReply.current===probe)l.checkReply.current=undefined
    }
  },[file?.key,version,ticket,waiting?.answer,waiting?.problem,waiting?.repairPrompt,locked,l.round,l.checkReply])

  async function selectVerified(candidate:Material,select:(item:Material)=>void){
    const report=state?.audit
    if(!file||!state||!report?.ok||candidate.key!==report.candidateKey||locked||sending.current)return
    sending.current=true;lock(true);warn('')
    try{
      // Files may change between the last render and this click.
      const fresh=await l.round(file,{kind:'open'})
      if(!live.current)return
      set(fresh)
      if(fresh.token!==state.token||!fresh.audit?.ok||fresh.audit.candidateKey!==candidate.key||
          fresh.audit.basisKey!==report.basisKey||fresh.published?.key!==state.published?.key){
        warn('核验已失效，请刷新并重新核验此稿。')
        return
      }
      select(candidate)
    }catch(e){
      if(live.current){
        set(prev=>prev&&{...prev,audit:undefined,auditExpired:true})
        warn(message(e))
      }
    }finally{sending.current=false;if(live.current)lock(false)}
  }
  async function send(op:Op):Promise<boolean>{
    if(!file||sending.current||!state||op.token!==state.token)return false
    sending.current=true;lock(true);warn('');ack(undefined);setTailNote('')
    try{
      const next=await l.round(file,op)
      if(!live.current)return false
      set(next)
      if(op.kind==='choose'){
        cache(prev=>{const copy={...prev};delete copy[op.id];return copy})
        setPendingGuard(undefined)
      }
      if(op.kind==='receive'&&next.next){
        open(next.next)
        await l.refresh()
        return true
      }
      if(op.kind==='publish'||op.kind==='apply_local'){
        await l.refresh({silent:true,afterSave:true})
      }
      if(next.prompt)showDraft(next.prompt,op.kind==='request'?next.waiting?.ticket:undefined)
      return true
    }catch(e){
      if(live.current){
        if(op.kind==='audit'||op.kind==='apply_local'||op.kind==='publish'){
          set(prev=>prev?.audit?{...prev,audit:undefined,auditExpired:true}:prev)
          const fresh=await l.round(file,{kind:'open'}).catch(()=>undefined)
          if(!live.current)return false
          if(fresh?.token===op.token&&fresh.expiredDecision){
            set(fresh)
            return false
          }
          if(op.kind==='audit')await l.refresh({silent:true,afterSave:true})
        }
        if(op.kind==='receive'&&ticket){
          // The file may have changed after the button became available. Re-read
          // its status but leave loading (and any later decisions) to the reader.
          const fresh=await l.round(file,{kind:'open'}).catch(()=>undefined)
          if(!live.current)return false
          if(fresh?.token===op.token&&fresh.waiting?.ticket===ticket&&fresh.waiting.answer!==op.answer){
            set(prev=>prev?.token===op.token&&prev.waiting?.ticket===ticket?{...prev,waiting:fresh.waiting}:prev)
            warn(fresh.waiting.answer?'答复已更新。本次未载入，请确认后再次载入。':'答复已更新，本次未载入。')
            return false
          }
        }
        warn(message(e))
      }
      return false
    }
    finally{sending.current=false;if(live.current)lock(false)}
  }

  const asked=Object.values(choices).filter(x=>x.mode==='ask').length
  const decided=Object.keys(choices).length-asked
  const remaining=sheet.rows.filter(r=>!choices[r.id]&&canAccept(r)).length
  function match(row:ReviewRow){
    const choice=choices[row.id]
    switch(filter){
      case 'reply':return !!row.question&&row.turn===sheet.round
      case 'changed':return wording(row,choice)!==row.before
      case 'pending':return !choice
      case 'ask':return choice?.mode==='ask'
      case 'done':return !!choice&&choice.mode!=='ask'
      default:return true
    }
  }
  async function choose(row:ReviewRow,choice:Decision|null,after?:()=>void){
    if(!state)return false
    const ok=await send({kind:'choose',id:row.id,token:state.token,choice})
    if(ok&&after)after()
    return ok
  }
  function input(id:string,patch:Buffer){
    setTailNote('')
    cache(prev=>({...prev,[id]:{...prev[id],...patch}}))
  }
  function discard(id?:string){
    setPendingGuard(undefined)
    if(!id){cache({});return}
    cache(prev=>{const copy={...prev};delete copy[id];return copy})
  }
  function guard(action:()=>void,alternative?:string){
    if(busy)return
    if(!dirty){
      // Close any untouched open drawer cleanly before navigating or choosing
      if(Object.keys(buffers).length)cache({})
      setTailNote('')
      action()
      return
    }
    if(dirtyId)setPendingGuard({id:dirtyId,run:action,alternative})
  }
  function setAutoNext(on:boolean){
    setAutoNextState(on)
    saveAutoNext(on)
    setTailNote('')
  }
  function draftDecisionFor(id:string):Decision|null{
    const row=rowMap.get(id),buf=buffers[id]
    if(!row||!buf?.mode)return null
    if(buf.mode==='edit'){
      const val=buf.edit??wording(row,choices[id])
      if(!val.trim())return null
      return {mode:'edit',text:sheet.profile==='terms'?val.trim():val}
    }
    const val=buf.ask??defaultAskText(choices[id])
    if(!val.trim())return null
    return {mode:'ask',comment:val}
  }
  async function saveDirtyAndContinue(){
    if(!pendingGuard)return
    const {id,run}=pendingGuard
    const row=rowMap.get(id),decision=draftDecisionFor(id)
    if(!row||!decision)return
    setPendingGuard(undefined)
    const ok=await choose(row,decision)
    // Changing a vote and saving the draft are alternatives, never chained writes.
    if(ok&&!pendingGuard.alternative)run()
  }
  function discardDirtyAndContinue(){
    if(!pendingGuard)return
    const {id,run}=pendingGuard
    // A replacement discards the buffer only after choose() has succeeded.
    if(!pendingGuard.alternative)discard(id)
    run()
  }
  function showDraft(text:string,replyTicket?:string){
    if(region.current?.isConnected&&region.current.getClientRects().length)
      void fillDraft(text,result=>ack({...result,replyTicket}))
    else ack({outcome:'blocked',text,replyTicket})
  }
  return {
    region,session:l.session,library:l,file,sheet,error,state,receipt,showDraft,busy,send,selectVerified,choices,asked,decided,remaining,
    match,filter,filterBy,choose,buffers,input,discard,guard,pendingGuard,draftDecisionFor,
    saveDirtyAndContinue,discardDirtyAndContinue,open,dirty,locked,autoNext,setAutoNext,tailNote,setTailNote,
  }
}
export type Round=ReturnType<typeof useRound>

export function RoundBar({ctx:c,reset,useFile}:{ctx:Round,reset:()=>void,useFile?:(file:Material)=>void}){
  const {sheet,state,asked,remaining,decided,busy}=c
  const [confirm,ask]=useState(false)
  const terms=sheet.profile==='terms'
  const wait=state?.waiting
  const token=state?.token??''
  const next=sheet.round+1
  if(!c.file)return null
  return <div className="q-round" ref={c.region}>
    <div className="q-round-status">
      <b>第 {sheet.round} 轮</b>
      <small aria-live="polite">{!state?c.error?'':'读取选择中…':busy?'保存中…':c.dirty?'请保存或取消编辑':c.tailNote?c.tailNote:
        decided||asked?'已选 '+decided+' · 提问 '+asked:terms?'':'展开对照并选择译文'}</small>
      <select disabled={c.locked} aria-label="按审阅状态筛选" value={c.filter} onChange={e=>{reset();c.filterBy(e.target.value as Filter)}}>
        {(Object.entries(filters) as [Filter,string][]).map(([key,name])=>
          (key!=='reply'||sheet.round>1)&&<option key={key} value={key}>{name}</option>)}
      </select>
    </div>
    {!terms&&<label className="q-tick q-auto-next">
      <input type="checkbox" checked={c.autoNext} onChange={e=>c.setAutoNext(e.target.checked)}/>
      <small>选后自动下一条</small>
    </label>}
    {c.error&&<p role="alert">{c.error}</p>}
    {state&&<fieldset disabled={c.locked} className="q-round-tools">
      {state.next?<button className="primary" onClick={()=>c.open(state.next!)}>查看第 {next} 轮对照<Mini name="arrow"/></button>:
        wait?.answer?<><small role="status" className="good">答复已校验完整，可以载入。</small>
          <button className="primary" onClick={()=>void c.send({kind:'receive',token,answer:wait.answer!})}>载入第 {next} 轮答复<Mini name="arrow"/></button></>:
        !!asked&&!wait?.problem&&<button className="primary" onClick={()=>void c.send({kind:'request',token})}>
          {wait?'重新填入':'生成'}第 {next} 轮提示词 · {asked} 项</button>}
      {wait&&!wait.answer&&<small className="q-waiting" title={wait.output}>
        {wait.problem||'等待会话写入 AI答复.json（切回侧栏自动检测，也可点右上角刷新）。'}</small>}
      {wait?.problem&&<div className="flow-actions">
        {wait.repairPrompt&&<button type="button" className="q-draft-replace" onClick={()=>c.showDraft(wait.repairPrompt!,wait.ticket)}>
          生成差量补全提示词</button>}
        <button type="button" onClick={()=>void c.send({kind:'request',token,renew:wait.ticket})}>
          重新生成第 {next} 轮提示词</button>
      </div>}
      {state.previousRequest&&!wait&&!state.next&&<small>意见已更新，上一份请求不会覆盖当前选择。</small>}
      {c.receipt&&<DraftResult value={c.receipt} session={c.session}/>}
      {state.expiredDecision&&<small role="alert">审校决定文件已变化。可用当前选择另存一份，原文件保留。</small>}
      <div className="q-round-bottom">
        {!!remaining&&!confirm&&<button type="button" className="q-pill-secondary" onClick={()=>ask(true)}>
          {terms?'采取余下全部条目（'+remaining+' 项）':'接受其余 '+remaining+' 项'}</button>}
        {!!decided&&(!terms||!state.published)&&<button type="button" className={asked?'':'primary'}
          onClick={()=>void c.send({kind:'publish',token,...(state.expiredDecision?{renew:state.expiredDecision}:{})})}>
          {terms?'另存修订词表':state.expiredDecision?'重新另存决定':state.published?'再填入应用提示词':'保存决定并生成应用提示词'}</button>}
        {!terms&&!state.expiredDecision&&!!decided&&!!sheet.basis&&!!sheet.basis_sha256&&/\.(?:md|txt|tex|json)$/i.test(sheet.basis)&&
          <button type="button" onClick={()=>void c.send({kind:'apply_local',token})}>
            {state.applied?'查看本机精确修订稿':'本机精确生成修订稿'}</button>}
        {state.published&&terms&&useFile&&<button type="button" className="primary" onClick={()=>useFile(state.published!)}>用修订词表继续翻译<Mini name="arrow"/></button>}
      </div>
      {confirm&&!!remaining&&<div className="q-bulk">
        <small>对整份{terms?'词表':'审校稿'}中尚未处理的 {remaining} 项{terms?'采用':'接受'}本轮建议。保留已有选择和提问。</small>
        <div className="flow-actions"><button onClick={()=>{ask(false);void c.send({kind:'rest',token})}}>{terms?'确认采用':'确认接受'}</button>
          <button className="quiet" onClick={()=>ask(false)}>取消</button></div>
      </div>}
      {state.published&&<small role="status">已另存 {state.published.name} · 仅 {decided} 项已确认</small>}
    </fieldset>}
  </div>
}

export function Comparison({before,after,first='上一版',last='本轮建议'}:{
  before:string,after:string|null,first?:string,last?:string
}){
  const parts=after!==null?compare(before,after):[]
  return <div className="q-compare">
    <div><small>{first}</small>
      <p>{after===null?before:parts.map((p,i)=>p.kind==='remove'?<del key={i}>{p.text}</del>:p.kind==='equal'?p.text:null)}</p></div>
    <div><small>{last}{after===before?' · 文字未改':''}</small>
      <p>{after===null?'暂未给出改法':parts.map((p,i)=>p.kind==='add'?<ins key={i}>{p.text}</ins>:p.kind==='equal'?p.text:null)}</p></div>
  </div>
}

export function Dialogue({row:r,includeContext=false}:{row:r_ReviewRow,includeContext?:boolean}){
  const hasRefs=Boolean((includeContext&&r.context)||r.evidence||(r.baseline&&r.baseline!==r.before))
  const hasChat=Boolean(r.comment||r.question||r.rationale)
  return <>
    {hasRefs&&<div className="q-ref-group">
      {includeContext&&r.context&&<div className="q-context"><small>上下文</small><blockquote>{r.context}</blockquote></div>}
      {r.evidence&&<div className="q-evidence"><small>原文依据</small><blockquote>{r.evidence}</blockquote></div>}
      {r.baseline&&r.baseline!==r.before&&<div className="q-speech"><small>最初底稿</small><p>{r.baseline}</p></div>}
    </div>}
    {hasChat&&<div className="q-chat-group">
      {r.comment&&<div className="q-speech"><small>读者意见</small><p>{r.comment}</p></div>}
      {r.question&&<div className="q-speech"><small>我的意见</small><p>{r.question}</p></div>}
      {r.rationale&&<div className="q-speech q-reply"><small>AI 答复与理由</small><p>{r.rationale}</p></div>}
    </div>}
  </>
}
type r_ReviewRow=ReviewRow

export function ChoiceFields({ctx:c,row:r,onNext}:{ctx:Round,row:ReviewRow,onNext?:(informEnd?:boolean)=>void}){
  if(!c.file)return null
  const term=c.sheet.profile==='terms'
  const vote=c.choices[r.id],local=c.buffers[r.id]??{}
  const current=wording(r,vote)
  const edit=local.edit??current
  const note=local.ask??defaultAskText(vote)
  const mode=local.mode,selected=mode??vote?.mode
  const name=term?'译名':'译文'
  const rowDirty=isBufferDirty(r,vote,local)
  const labels=term?decisionLabel:reviewDecisionLabel
  const keepLabel=term?'保留上一版':reviewDecisionLabel.keep
  const acceptLabel=term?(r.question?'采用本轮':'采用译名'):'接受'
  const pick=(key:'edit'|'ask')=>{
    if(mode===key){
      if(!rowDirty)c.discard(r.id)
      return
    }
    c.guard(()=>c.input(r.id,{mode:key}))
  }
  const quickPick=(decision:Decision)=>{
    c.guard(()=>void c.choose(r,decision,c.autoNext&&!term&&onNext?()=>onNext(true):undefined),
      decision.mode==='keep'?keepLabel:acceptLabel)
  }
  const pending=c.pendingGuard?.id===r.id?c.pendingGuard:undefined
  const guard=pending&&<div className="q-dirty-guard" role="alert">
    <small>{pending.alternative?'当前输入和新选择只能保留一项。':'当前输入尚未保存。'}</small>
    <div className="flow-actions">
      <button type="button" className="q-draft-replace" disabled={!c.draftDecisionFor(r.id)}
        onClick={()=>void c.saveDirtyAndContinue()}>
        {pending.alternative?(mode==='edit'?'保存当前手改':'仅保存意见'):'保存并继续'}</button>
      <button type="button" onClick={()=>c.discardDirtyAndContinue()}>
        {pending.alternative?'放弃输入并'+pending.alternative:'放弃未存输入'}</button>
    </div>
  </div>
  return <fieldset disabled={c.busy||!c.state} className="q-decide">
    <div className="q-options" role="group" aria-label="选择处理方式">
      {!!r.before&&(!term||!!r.question)&&<button type="button" aria-pressed={selected==='keep'}
        onClick={()=>quickPick({mode:'keep'})}>{keepLabel}</button>}
      <button type="button" className="q-opt-accept" aria-pressed={selected==='accept'} disabled={!canAccept(r)}
        onClick={()=>quickPick({mode:'accept'})}>{acceptLabel}</button>
      <button type="button" className="q-opt-drawer" aria-pressed={selected==='edit'} onClick={()=>pick('edit')}>手动改{name}</button>
      <button type="button" className="q-opt-drawer" aria-pressed={selected==='ask'} onClick={()=>pick('ask')}>提问或建议</button>
    </div>
    {mode==='edit'?<>
      <label>我的{name}<textarea rows={term?2:4} aria-label={'我的'+name} maxLength={4000} value={edit}
        onChange={e=>c.input(r.id,{edit:e.target.value})}/></label>
      <div className="flow-actions q-edit-actions">
        <button type="button" className="primary" disabled={!edit.trim()}
          onClick={()=>void c.choose(r,{mode:'edit',text:term?edit.trim():edit})}>保存{name}</button>
        {onNext&&<button type="button" disabled={!edit.trim()}
          onClick={()=>void c.choose(r,{mode:'edit',text:term?edit.trim():edit},()=>onNext(true))}>保存并下一条</button>}
        <button type="button" className="quiet" onClick={()=>c.discard(r.id)}>取消编辑</button>
      </div>
      {guard}
      {rowDirty&&edit.trim()&&<Comparison before={current} after={edit} first="当前文字" last={'我的'+name}/>}
    </>:mode==='ask'?<>
      {current&&<small>以此版追问　{current}</small>}
      <label>给 AI 的意见<textarea aria-label="给 AI 的意见" rows={3} maxLength={4000} value={note}
        placeholder={term?'例如，这里是地名，能否保留原名？':'写下疑问，或建议具体的改法。'} onChange={e=>c.input(r.id,{ask:e.target.value})}/></label>
      <div className="flow-actions q-edit-actions">
        <button type="button" className="primary" disabled={!note.trim()}
          onClick={()=>void c.choose(r,{mode:'ask',comment:note})}>保存意见</button>
        {onNext&&<button type="button" disabled={!note.trim()}
          onClick={()=>void c.choose(r,{mode:'ask',comment:note},()=>onNext(true))}>保存并下一条</button>}
        <button type="button" className="quiet" onClick={()=>c.discard(r.id)}>取消编辑</button>
      </div>
      {guard}
    </>:vote&&<div className="q-choice-note">
      <div className="row spread"><b>{labels[vote.mode]} · 已保存</b><button type="button" className="quiet" onClick={()=>void c.choose(r,null)}>{vote.mode==='ask'?'撤回提问':'撤销选择'}</button></div>
      {vote.mode==='ask'?<>{vote.prior&&<small>已选版本　{current}</small>}<p>{vote.comment}</p></>:<p>{resolved(r,vote)}</p>}
    </div>}
  </fieldset>
}

export function Move({at,total,go,close,busy,guard,jumpLabel}:{
  at:number,total:number,go:(i:number)=>void,close:()=>void,jumpLabel?:string,busy?:boolean,guard?:(fn:()=>void)=>void
}){
  const prevRef=useRef<HTMLButtonElement>(null)
  const backRef=useRef<HTMLButtonElement>(null)
  const nextRef=useRef<HTMLButtonElement>(null)
  const run=(fn:()=>void)=>guard?guard(fn):fn()
  return <div className="q-move">
    <button ref={prevRef} type="button" className="quiet" disabled={!!busy||!at} onClick={()=>run(()=>{
      const target=at-1
      go(target)
      queueMicrotask(()=>(target>0?prevRef.current:nextRef.current??backRef.current)?.focus({preventScroll:true}))
    })}><Mini name="back"/>上一条</button>
    {jumpLabel?(total===1?<small>1 / 1</small>:
      <PagePicker pages={total} index={at} go={n=>run(()=>go(n))} label={jumpLabel} disabled={busy}/>):
      <button ref={backRef} type="button" className="quiet" disabled={!!busy} onClick={()=>run(close)}>回列表 · {at+1} / {total}</button>}
    <button ref={nextRef} type="button" className="quiet" disabled={!!busy||at+1>=total} onClick={()=>run(()=>{
      const target=at+1
      go(target)
      queueMicrotask(()=>(target+1<total?nextRef.current:prevRef.current??backRef.current)?.focus({preventScroll:true}))
    })}>下一条<Mini name="arrow"/></button>
  </div>
}
