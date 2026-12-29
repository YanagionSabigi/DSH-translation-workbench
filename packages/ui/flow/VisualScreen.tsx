import React from 'react'
import type {ScreenFinding,VisualRow,VisualScreen} from '../../contracts/visual-review.ts'
import {evidenceText} from './VisualContent.tsx'
import type {Selection} from './visual-progress.ts'

const names:Record<ScreenFinding['kind'],string>={
  formula:'疑似公式',image:'图片',table:'疑似表格',text:'疑似文字',decoration:'疑似页饰',uncertain:'待判断',
}
const corrections={
  formula:'疑似公式。核对原页，还原为可排版的数学式，保留编号。',
  table:'疑似表格。核对原页，还原为可编辑的表格，保留单位和表头。',
  text:'疑似正文或字形。核对原页，还原为文字并保留上下文。',
}

export function screenGroup(finding?:ScreenFinding){
  switch(finding?.kind){
    case 'formula':return 'mathImage'
    case 'table':case 'text':return 'restore'
    case 'image':return 'realImage'
    case 'uncertain':case 'decoration':return 'uncertain'
  }
}

export function ScreenLabel({finding}:{finding:ScreenFinding}){
  const reason=evidenceText(finding.reason)
  return <div className="v-screen-label"><b>{names[finding.kind]}</b>{reason&&<span>{reason}</span>}</div>
}

type Props={
  order:VisualScreen,busy:boolean,selected:Record<string,Selection>,eligible:VisualRow[],
  fill:()=>void,read:()=>void,cancel:()=>void,select:(next:Record<string,Selection>)=>void,
}

export function ScreenPanel({order,busy,eligible,selected,fill,read,cancel,select}:Props){
  const {results}=order
  if(!results)return <div className="v-notice">
    <div><b>等待初筛 · {order.ids.length} 项</b>
      <details><summary>查看输出位置</summary><small>{order.directory}/初筛答复.json</small></details>
    </div>
    <div className="v-actions">
      <button type="button" className="quiet" disabled={busy} onClick={cancel}>取消初筛</button>
      <button type="button" disabled={busy} onClick={fill}>重新填入初筛提示词</button>
      <button type="button" disabled={busy} onClick={read}>读取初筛结果</button>
    </div>
  </div>
  function add(group:'mathImage'|'restore',name:string){
    const list=eligible.filter(row=>!selected[row.id]&&screenGroup(results?.[row.id])===group)
    if(!list.length)return null
    return <button type="button" disabled={busy} onClick={()=>{
      const next={...selected}
      for(const {id} of list){
        const kind=results![id].kind
        if(kind==='formula'||kind==='table'||kind==='text')next[id]={mode:'auto',note:corrections[kind]}
      }
      select(next)
    }}>选中{name} {list.length} 项</button>
  }
  const findings=Object.values(results)
  const count=(kind:ScreenFinding['kind'])=>findings.filter(f=>f.kind===kind).length
  return <div className="v-screen">
    <small>初筛 {order.ids.length} 项　{(Object.keys(names) as ScreenFinding['kind'][]).filter(k=>count(k))
      .map(k=>names[k]+' '+count(k)).join(' · ')}</small>
    <div className="v-actions">
      {add('mathImage','疑似公式')}
      {add('restore','表格与文字')}
    </div>
  </div>
}
