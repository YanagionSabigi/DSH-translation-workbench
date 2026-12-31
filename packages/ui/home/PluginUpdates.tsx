import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {UpdateAction,UpdateClient,UpdateStatus} from '../../contracts/updates.ts'
import {workbenchRepository,workbenchVersion} from '../../contracts/portable.ts'

// Better Sidebar can retain other sessions. A hot reload would also unmount
// those books, so keep the verified download pending until all are closed.
let openBooks=0
export function useOpenBook(open:boolean){
  useLayoutEffect(()=>{
    if(!open)return
    openBooks++
    return ()=>{openBooks--}
  },[open])
}

function feedback({phase,latest,message}:UpdateStatus){
  switch(phase){
    case 'checking':return '正在检查更新…'
    case 'current':return '已是最新版本'
    case 'downloading':return '正在下载并校验 '+latest+'…'
    case 'prepared':return '更新已就绪。所有工作台页签返回主页后安装。'
    case 'installing':return '正在安装 '+latest+'…'
    case 'restart':return '已安装 '+latest+'，请保存工作后重启 DSH。'
    case 'installed':return '已安装 '+latest+'，请重新打开工作台。'
    case 'error':return message
    case 'unavailable':return '当前环境不支持自动更新。'
  }
}

export function PluginUpdates({send,lock}:{send:UpdateClient,lock:(busy:boolean)=>void}){
  const [state,set]=useState<UpdateStatus>()
  const [waiting,wait]=useState<UpdateAction>()
  const sequence=useRef(0)
  const timer=useRef<number|undefined>(undefined)
  async function run(action:UpdateAction){
    const id=++sequence.current
    window.clearTimeout(timer.current)
    if(action.command!=='status')wait(action)
    try{
      const result=await send(action)
      if(id!==sequence.current)return
      set(result)
      if(result.phase==='prepared'&&result.latest){
        const version=result.latest
        const applyWhenHome=()=>{
          if(id!==sequence.current)return
          if(openBooks||document.hidden)timer.current=window.setTimeout(applyWhenHome,2000)
          else void run({command:'apply',version})
        }
        timer.current=window.setTimeout(applyWhenHome,0)
      }else if(['checking','downloading','installing'].includes(result.phase)){
        timer.current=window.setTimeout(()=>void run({command:'status'}),1000)
      }else if(result.enabled){
        timer.current=window.setTimeout(()=>void run({command:'visit'}),3600000)
      }
    }catch(e){
      if(id===sequence.current)set(prev=>({enabled:prev?.enabled??false,phase:'error',
        message:e instanceof Error?e.message:'无法读取更新状态，请重试。'}))
    }finally{if(id===sequence.current)wait(undefined)}
  }
  useLayoutEffect(()=>()=>{
    sequence.current++
    window.clearTimeout(timer.current)
  },[send])
  useEffect(()=>{
    void run({command:'visit'})
  },[send])
  const phase=state?.phase,version=state?.latest
  const installing=phase==='installing'||waiting?.command==='apply'
  useLayoutEffect(()=>{
    if(!installing)return
    lock(true)
    return ()=>lock(false)
  },[installing,lock])
  const unavailable=phase==='unavailable'
  const locked=!!waiting||!phase||['checking','downloading','prepared','installing','restart','installed'].includes(phase)
  const note=state&&feedback(state)
  return <div className="plugin-updates" role="region" aria-label="工作台更新">
    <div className="row spread">
      <b>翻译工作台 {workbenchVersion}</b>
      {unavailable?<a href={workbenchRepository+'/releases/latest'} target="_blank" rel="noopener noreferrer">查看正式版</a>:
        phase==='available'&&version?
          <button type="button" className="primary" disabled={!!waiting}
            onClick={()=>void run({command:'install',version})}>更新至 {version}</button>:
          <button type="button" className="quiet" disabled={locked}
            onClick={()=>void run({command:'check'})}>检查更新</button>}
    </div>
    {!unavailable&&<div className="row">
      <label><input type="checkbox" checked={waiting?.command==='automatic'?waiting.enabled:state?.enabled??false}
        disabled={!state||!!waiting||phase==='installing'}
        onChange={e=>void run({command:'automatic',enabled:e.target.checked})}/>自动更新</label>
      <small>每天在主页检查 GitHub，自动安装兼容的正式版。</small>
    </div>}
    {note&&<small role={phase==='error'?'alert':'status'}>{note}</small>}
  </div>
}
