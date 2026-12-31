import React,{useEffect,useRef,useState} from 'react'
import {panelFileEvents} from './file-drop.ts'
import type {Workbench} from '../contracts/model.ts'
import {Home} from './Home.tsx'
import {styles} from './styles.ts'

type Props={client:Workbench,sessionId:string,active:boolean}

export function WorkbenchPanel({client,sessionId,active}:Props){
  return <SessionPanel key={sessionId} client={client} active={active}/>
}

// Workspace projects and session drafts are owned by the active DSH session.
function SessionPanel({client,active}:Pick<Props,'client'|'active'>){
  const root=useRef<HTMLDivElement>(null)
  const [full,setFull]=useState(false)
  const [error,warn]=useState('')
  useEffect(()=>{
    const sync=()=>setFull(document.fullscreenElement===root.current)
    document.addEventListener('fullscreenchange',sync)
    return ()=>document.removeEventListener('fullscreenchange',sync)
  },[])
  async function widen(){
    warn('')
    try{
      if(full)await document.exitFullscreen()
      else await root.current?.requestFullscreen()
    }catch{warn('当前浏览器限制全屏，可使用宿主右上角的全屏按钮。')}
  }
  return <div className="dwt" ref={root} lang="zh-CN" {...panelFileEvents}>
    <style>{styles}</style>
    {error&&<div className="error row spread" role="alert"><span>{error}</span>
      <button onClick={()=>warn('')}>关闭</button></div>}
    <Home client={client} active={active} full={full} widen={widen}/>
  </div>
}
