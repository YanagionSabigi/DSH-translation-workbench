import React from 'react'
import {fontList,palettes,quoteKinds,type LayoutReceipt as Receipt} from '../../contracts/studio.ts'

export function LayoutReceipt({ai}:{ai:Receipt}){
  const agents=ai.agents??(ai.agent?[ai.agent]:[])
  return <details className="q-receipt">
    <summary>AI 排版 · {ai.model}{ai.reused?' · 沿用上次方案':''}</summary>
    <p>{ai.reason}</p>
    <small>{fontList[ai.layout.font].label} · {ai.layout.size} pt · {ai.layout.leading} 倍行距 · {palettes[ai.layout.palette].label} · 引文{quoteKinds[ai.layout.quote]}</small>
    {agents.length>0&&<p><small>DSH Agent · pdf-to-epub · 读取技能 {agents.reduce((total,a)=>total+a.reads,0)} 次</small></p>}
    <p><small>{agents.length||ai.fullPass?'检查':'选读'} {ai.samples} 个内容块，调整 {ai.marks.length} 处结构，恢复 {ai.cuts?.length??0} 处换段。{ai.reused?'本次未重复调用模型。':''}</small></p>
  </details>
}
