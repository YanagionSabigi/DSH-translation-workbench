import React,{useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react'
import type {UpdateAction,UpdateClient,UpdateStatus} from '../../contracts/updates.ts'
import {workbenchRepository,workbenchVersion} from '../../contracts/portable.ts'

// Better Sidebar can retain other sessions. A hot reload would also unmount
// those books, so keep the verified download pending until all are closed.
let openBooks=0
// The DSH manager outlives a session switch. Keep the gate shared by all
// mounts in this window until a successful host response confirms completion.
let installing=false
let handoff:Promise<UpdateStatus>|undefined
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
function lock(value:boolean){
  if(installing===value)return
  installing=value
  for(const notify of listeners)notify()
}
function request(send:UpdateClient,action:UpdateAction){
  if(installing)return handoff??send({command:'status'})
  if(action.command!=='apply')return send(action)
  lock(true)
  handoff=send(action).finally(()=>{handoff=undefined})
  return handoff
}

export function useInstallationLock(open:boolean){
  useLayoutEffect(()=>{
    if(!open)return
    openBooks++
    return ()=>{openBooks--}
  },[open])
  return useSyncExternalStore(subscribe,()=>installing)
}

function feedback({phase,latest,message}:UpdateStatus){
  if(message)return message
  switch(phase){
    case 'checking':return '正在检查更新…'
    case 'current':return '已是最新版本'
    case 'downloading':return '正在下载并校验 '+latest+'…'
    case 'deferred':return '更新已就绪，后台任务结束后安装。'
    case 'prepared':return '更新已就绪。所有工作台页签返回主页后安装。'
    case 'installing':return latest?'正在安装 '+latest+'…':'正在确认安装状态…'
    case 'restart':return '已安装 '+latest+'，请保存工作后重启 DSH。'
    case 'installed':return '已安装 '+latest+'，请重新打开工作台。'
    case 'unavailable':return '当前环境不支持自动更新。'
  }
}

export function PluginUpdates({send}:{send:UpdateClient}){
  const [state,set]=useState<UpdateStatus>()
  const [waiting,wait]=useState<UpdateAction>()
  const sequence=useRef(0)
  const timer=useRef<number|undefined>(undefined)
  async function run(action:UpdateAction){
    const id=++sequence.current
    window.clearTimeout(timer.current)
    if(action.command!=='status')wait(action)
    try{
      const observing=installing||action.command==='apply'
      const result=await request(send,action)
      if(id!==sequence.current)return
      if(!observing&&installing){
        timer.current=window.setTimeout(()=>void run({command:'status'}),1000)
        return
      }
      lock(result.phase==='installing')
      set(result)
      if(result.phase==='prepared'&&result.latest){
        const version=result.latest
        const applyWhenHome=()=>{
          if(id!==sequence.current)return
          if(openBooks||document.hidden)timer.current=window.setTimeout(applyWhenHome,2000)
          else void run({command:'apply',version})
        }
        timer.current=window.setTimeout(applyWhenHome,0)
      }else if(['checking','downloading','deferred','installing'].includes(result.phase)){
        timer.current=window.setTimeout(()=>void run({command:'status'}),1000)
      }else if(result.enabled){
        timer.current=window.setTimeout(()=>void run({command:'visit'}),3600000)
      }
    }catch(e){
      if(id!==sequence.current)return
      if(installing||action.command==='status'){
        // Losing a reply does not stop the download, background task or installer.
        set(prev=>({enabled:prev?.enabled??false,latest:prev?.latest,
          phase:installing?'installing':prev?.phase??'checking',message:'连接中断，正在重新获取更新状态…'}))
        timer.current=window.setTimeout(()=>void run({command:'status'}),1500)
      }else set(prev=>({enabled:prev?.enabled??false,phase:'error',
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
  const unavailable=phase==='unavailable'
  const locked=!!waiting||!phase||['checking','downloading','deferred','prepared','installing','restart','installed'].includes(phase)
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
