import React,{createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type DependencyList} from 'react'
import type {Flow,FlowView,FlowAction} from '../../contracts/flow.ts'
import type {Studio} from '../../contracts/studio.ts'
import {compare} from '../reading.ts'

export const labels={overview:'项目概览',source:'书稿',rules:'规则',terms:'术语与人名',translate:'初翻',read:'阅读批注',review:'反馈审校',layout:'排版',publish:'检查与导出',history:'记录'}
export type Stage=keyof typeof labels
type Mutation<T>=T extends {op:string}?Omit<T,'op'|'id'|'revision'>:never
export type Change=Mutation<FlowAction>
export type Control={
  chat?:import('../../contracts/session.ts').SessionAccess,
  p:FlowView,send:Flow,studio:Studio,base:{id:string,revision:number},go:(s:Stage,force?:boolean)=>void,
  commit:(input:Change,next?:Stage)=>Promise<FlowView|undefined>,task:<T>(fn:()=>Promise<T>)=>Promise<T|undefined>,
  busy:boolean,saving:boolean,editing:boolean,problem:string,error:(s:string)=>void,notice:(s:string)=>void,syncFiles:()=>Promise<void>,dirty:(v:boolean)=>void,
}
export const Context=createContext<Control|null>(null)
export function useBook(){return useContext(Context)!}
export const explain=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重新打开。'
export function usePage<T>(load:()=>Promise<T>,deps:DependencyList){
  const [result,set]=useState<{key:symbol,data:T}>()
  const {p,error}=useBook()
  const running=p.run?.status==='running'
  // A new cursor or revision must not render one frame of stale rows with
  // the new labels and actions while an effect is still waiting to run.
  const key=useMemo(()=>Symbol(),[running,...deps])
  useEffect(()=>{
    if(running)return
    let active=true
    void load().then(data=>{if(active)set({key,data})}).catch(e=>{if(active)error(explain(e))})
    return ()=>{active=false}
  },[key])
  return result?.key===key?result.data:undefined
}
// A revision refresh replaces the rows. Keep the scroll position only
// within the same search and page, also when mobile hides the whole list.
export function useDirectory(page:unknown,selected:unknown,keys:unknown[]){
  const ref=useRef<HTMLDivElement>(null)
  const position=useRef(0)
  const key=JSON.stringify(keys)
  useLayoutEffect(()=>{position.current=0},[key])
  useLayoutEffect(()=>{
    const list=ref.current
    if(list?.clientHeight)list.scrollTop=position.current
  },[key,page,selected])
  const remember=()=>{
    if(ref.current?.clientHeight)position.current=ref.current.scrollTop
  }
  return {ref,onScroll:remember,onClickCapture:remember}
}
// Pages are bounded by both record count and payload size. Remember real
// cursor positions when going back, including from a short final page.
export function useOffset(){
  const [history,store]=useState([0])
  function turn(next:number){
    store(p=>next<0?p.length>1?p.slice(0,-1):p:next===0?[0]:[...p,next])
  }
  return [history.at(-1)!,turn] as const
}
export function Pager({count,offset,size,turn}:{count:number,offset:number,size:number,turn:(n:number)=>void}){
  const {editing}=useBook()
  return <div className="row spread wrapRow flow-pager"><small>{count?offset+1+'–'+(offset+size)+' / '+count:'暂无记录'}</small>
    {(offset>0||size<count)&&<div className="row">
      <button disabled={editing||!offset} onClick={()=>turn(-1)}>上一页</button>
      <button disabled={editing||!size||offset+size>=count} onClick={()=>turn(offset+size)}>下一页</button>
    </div>}</div>
}
export function Diff({before,after}:{before:string,after:string}){
  const chunks=compare(before,after)
  return <div className="diff">
    <div><small>{before?'修改前':'尚无译稿'}</small><p className="copy">
      {chunks.map((c,i)=>c.kind==='remove'?<del key={i}>{c.text}</del>:c.kind==='equal'?c.text:null)}</p></div>
    <div><small>{before?'修改后':'初翻候选'}</small><p className="copy">
      {chunks.map((c,i)=>c.kind==='add'?<ins key={i}>{c.text}</ins>:c.kind==='equal'?c.text:null)}</p></div>
  </div>
}
export function PageTitle({children,action}:{children:React.ReactNode,action?:React.ReactNode}){
  return <div className="row spread wrapRow flow-title"><h2>{children}</h2>{action}</div>
}
