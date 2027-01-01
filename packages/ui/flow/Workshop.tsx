import React,{useEffect,useRef,useState} from 'react'
import {domains,type Domain,type DraftSelection} from '../../contracts/book-draft.ts'
import type {SessionAccess} from '../../contracts/session.ts'
import type {Recipe,Resource,Workshop} from '../../contracts/workshop.ts'
import {useInstallationLock} from '../home/PluginUpdates.tsx'
import {HomeButton} from '../HomeButton.tsx'
import {message} from './library.ts'
import {Mini} from './Materials.tsx'
import {DraftResult,useFillDraft,type Receipt} from './Draft.tsx'

const empty:Workshop={memories:[],modules:[],ignored:0}
function distinguish(items:Resource[]){
  const seen=new Set<string>(),duplicates=new Set<string>()
  for(const item of items){
    if(seen.has(item.name))duplicates.add(item.name)
    seen.add(item.name)
  }
  return items.map(item=>duplicates.has(item.name)?{...item,name:item.name+' · '+item.key.slice(0,6)}:item)
}
function useWorkshop(session:SessionAccess){
  const [catalog,set]=useState(empty),[error,warn]=useState(''),[busy,wait]=useState(false)
  const [index,trigger]=useState(0)
  useEffect(()=>{
    if(!session.workshop)return
    let active=true
    wait(true)
    session.workshop({type:'workshop.v1',command:'list'}).then(result=>{
      if(active){set({...result,memories:distinguish(result.memories),modules:distinguish(result.modules)});warn('')}
    },e=>{if(active)warn(message(e))}).finally(()=>{if(active)wait(false)})
    return ()=>{active=false}
  },[session.workshop,index])
  const refresh=<button type="button" className="quiet" disabled={busy} aria-label="刷新模组与记忆"
    onClick={()=>trigger(n=>n+1)}><Mini name="refresh"/>刷新</button>
  const notice=error?<small role="alert">{error}</small>:catalog.ignored?
    <small role="status">有 {catalog.ignored} 份预设无法加载，请检查格式、大小和目录容量。</small>:null
  return {...catalog,refresh,notice,busy}
}

type Option=Pick<Resource,'key'|'name'>&Partial<Resource>
const builtins=Object.entries(domains).map(([key,name])=>({key,name}))
function Checklist({items,selected,change,max=16}:{items:Option[],selected:string[],change:(v:string[])=>void,max?:number}){
  const missing=selected.filter(key=>!items.some(item=>item.key===key))
  return <div className="q-library-checks">
    {items.map(({key,name,preview,path})=>{
      const checked=selected.includes(key)
      return <div key={key} className={checked?'is-picked':''}>
        <label title={path}><input type="checkbox" aria-label={name} checked={checked} disabled={!checked&&selected.length>=max}
          onChange={()=>change(checked?selected.filter(k=>k!==key):[...selected,key])}/>{name}</label>
        {checked&&preview&&<small>{preview}</small>}
      </div>
    })}
    {!!missing.length&&<button type="button" onClick={()=>change(selected.filter(k=>!missing.includes(k)))}>移除已变化的选择（{missing.length}）</button>}
  </div>
}

export type ResourceChoice=Pick<DraftSelection,'memories'|'customModule'>
export function ModulePicker({session,domain,choice,update}:{session:SessionAccess,domain:Domain,choice:ResourceChoice,
  update:(domain:Domain,choice:ResourceChoice)=>void}){
  const [expanded,toggle]=useState(false)
  const {modules,memories,busy,refresh,notice}=useWorkshop(session)
  const {customModule,memories:keys}=choice
  const selected=modules.find(m=>m.key===customModule)
  return <div className="q-module-picker">
    <div className="row spread">
      <label htmlFor="q-module-choice">翻译模组</label>
      {session.workshop&&<button aria-expanded={expanded} aria-label="加载工作记忆" title="加载工作记忆" className="quiet" type="button"
        onClick={()=>toggle(!expanded)}>{!!keys?.length&&<small>工作记忆 {keys.length}</small>}<Mini name="arrow"/></button>}
    </div>
    <select id="q-module-choice" aria-label="翻译模板" value={customModule??domain} onChange={e=>{
      const id=e.target.value,item=modules.find(m=>m.key===id)
      update(item?.base??id as Domain,{...choice,customModule:item?.key})
    }}>
      {builtins.map(({key,name})=><option key={key} value={key}>{name}</option>)}
      {customModule&&!selected&&<option value={customModule} disabled>{busy?'正在读取模组':'模组已变化，请重新选择'}</option>}
      {!!modules.length&&<optgroup label="自建模组">
        {modules.map(m=><option key={m.key} value={m.key}>{m.name}</option>)}
      </optgroup>}
    </select>
    {expanded&&<div className="q-memory-body stack">
      <div className="row spread"><b>加载工作记忆</b>{refresh}</div>
      {notice}
      {selected&&<small>当前模组　{selected.preview}</small>}
      {!busy&&!memories.length&&<small>完成审校后，点「沉淀」保存第一份工作记忆。</small>}
      {!busy&&<Checklist items={memories} selected={keys??[]} change={list=>update(domain,{...choice,memories:list.length?list:undefined})}/>}
    </div>}
  </div>
}

export function WorkshopEntry({open}:{open:()=>void}){
  return <button type="button" className="flow-mode q-workshop-entry" aria-label="创建模组" onClick={open}>
    <span><strong>创建模组 <b aria-hidden="true">→</b></strong><small>组合模组与工作记忆</small></span>
    <svg aria-hidden="true" viewBox="0 0 120 88" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path fill="currentColor" fillOpacity=".12" d="M16 54 56 39 104 54 63 75Z"/>
      <path fill="var(--paper)" d="M16 42 56 25 104 42 63 61Z"/>
      <path fill="currentColor" d="M16 29 56 12 104 29 63 47Z"/>
      <path stroke="var(--paper)" d="m42 27 20-8m-13 11 20-8m-13 11 20-8"/>
      <path fill="var(--paper)" d="m96 43 4 10 10 4-10 4-4 11-4-11-11-4 11-4Z"/>
    </svg>
  </button>
}

export function ModuleWorkshop({session,close}:{session:SessionAccess,close:()=>void}){
  useInstallationLock(true)
  const {modules,memories,refresh,notice,busy}=useWorkshop(session)
  const [form,set]=useState<Recipe>({name:'',instruction:'',builtins:[],modules:[],memories:[]})
  const [receipt,ack]=useState<Receipt>(),[error,warn]=useState(''),[working,wait]=useState(false)
  const fill=useFillDraft(session,form)
  const live=useRef(true)
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  const change=(next:Partial<Recipe>)=>{set({...form,...next});warn('');ack(undefined)}
  async function generate(){
    if(!session.workshop||working)return
    warn('');wait(true)
    try{
      const {prompt}=await session.workshop({type:'workshop.v1',command:'compose',recipe:form})
      if(prompt&&live.current)await fill(prompt,ack)
    }catch(e){if(live.current)warn(message(e))}
    finally{if(live.current)wait(false)}
  }
  return <section className="q-workshop stack">
    <div className="row spread"><HomeButton onClick={close}/><h2>创建模组</h2>{refresh}</div>
    {notice}
    <fieldset disabled={working} className="stack">
      <label>新模组名称<input aria-label="新模组名称" maxLength={60} value={form.name} placeholder="例如，自然观察"
        onChange={e=>change({name:e.target.value})}/></label>
      <div className="stack"><b>参考模组</b>
        <Checklist items={builtins} selected={form.builtins} change={list=>change({builtins:list as Domain[]})}/>
        {!!(modules.length||form.modules.length)&&<Checklist items={modules} selected={form.modules} change={list=>change({modules:list})}/>}
      </div>
      <label>创建要求<textarea aria-label="创建要求" rows={5} maxLength={4000} value={form.instruction}
        placeholder="希望沿用哪些译法、文风和例外？" onChange={e=>change({instruction:e.target.value})}/></label>
      <div className="stack"><b>工作记忆</b>
        {!busy&&!memories.length&&<small>暂无工作记忆，可以只用参考模组。</small>}
        <Checklist items={memories} selected={form.memories} change={list=>change({memories:list})}/>
      </div>
      {error&&<small role="alert">{error}</small>}
      <button type="button" className="primary" disabled={busy||!form.name.trim()||!form.instruction.trim()}
        onClick={()=>void generate()}>生成模组提示词</button>
    </fieldset>
    {receipt&&<><DraftResult session={session} value={receipt}/><small>会话写好后，刷新翻译模组即可选用。</small></>}
  </section>
}
