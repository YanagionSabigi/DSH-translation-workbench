import React,{useState} from 'react'
import type {Answer,Scope} from '../../contracts/flow.ts'
import {labels} from '../../contracts/agents.ts'
import {useBook} from './shell.tsx'

export function Plan({role,trial=false,chapter}:{role:Scope['role'],trial?:boolean,chapter?:string}){
  const {p,send,base,commit,busy,task}=useBook()
  const [plan,show]=useState<{view:Answer<{command:'preview'}>,revision:number,scope:Scope}>()
  const [instruction,write]=useState('')
  const label=trial?'试译':role==='extract'?'AI 提取':labels[role]
  const scope={role,chapter:chapter||undefined,trial,instruction}
  const preview=async()=>{
    const view=await task(()=>send({command:'preview',...base,scope}))
    if(view)show({view,revision:p.revision,scope})
  }
  const current=plan&&plan.revision===p.revision&&JSON.stringify(plan.scope)===JSON.stringify(scope)
  return <div className="flow-plan">
    {p.mode==='pro'&&<details><summary>补充本次{label}要求</summary>
      <textarea aria-label={label+'要求'} rows={3} maxLength={1500} value={instruction} onChange={e=>write(e.target.value)}/>
    </details>}
    {!current?<button disabled={busy||trial&&!chapter} onClick={()=>void preview()}>预览{label}任务</button>:
      <div className="flow-box stack">
        <div><b>{label} · {plan.view.segments} 段 / {plan.view.total} 批</b>
          <p><small>{plan.view.model}</small></p></div>
        <details><summary>检查首批提示词和材料</summary>
          {plan.view.procedure?<><b>DSH Agent · {plan.view.procedure.name}</b>
            <pre>{plan.view.procedure.system}</pre><pre>{plan.view.procedure.guide}</pre>
            <pre>{plan.view.procedure.material}</pre></>:
            <><pre>{plan.view.system}</pre><pre>{plan.view.prompt}</pre></>}
        </details>
        {p.live?<p>执行会将所选范围、已确认词条与相关批注交给当前模型，可能产生费用。</p>:
          <p>{p.sample?'此样书使用预置结果，不调用模型。':'当前为离线模式，可手动录入译文。实机任务需通过模型入口启动。'}</p>}
        {!p.configured&&p.live&&<p role="alert">尚未配置翻译模型。请在宿主设置接口后重新启动。</p>}
        <div className="row wrapRow">
          <button className="primary" disabled={busy||!p.configured} onClick={()=>void commit({command:'run',scope:plan.scope,hash:plan.view.hash})}>
            执行{label}</button><button disabled={busy} onClick={()=>show(undefined)}>收起任务</button></div>
      </div>}
  </div>
}
export function RunStatus(){
  const {p}=useBook()
  const run=p.run
  if(!run||run.status==='running')return null
  return <div className="flow-hint" role={run.status==='failed'?'alert':'status'}>
    <p>{run.message}</p>
    {(run.unknown||run.earlierUnknown)&&<small>此前有请求未收到完整回执，继续可能再次计费。请先核对 DSH 记录。</small>}
  </div>
}
