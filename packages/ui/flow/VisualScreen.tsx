import React,{useRef,useState} from 'react'
import type {ScreenFinding,VisualRow,VisualScreen} from '../../contracts/visual-review.ts'
import {evidenceText} from './VisualContent.tsx'
import type {Selection} from './visual-progress.ts'

const names:Record<ScreenFinding['kind'],string>={
  formula:'疑似公式',image:'图片',table:'疑似表格',text:'疑似文字',decoration:'页饰与污渍',uncertain:'待判断',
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
    case 'uncertain':case 'decoration':return finding.kind
  }
}

export function ScreenLabel({finding}:{finding:ScreenFinding}){
  const reason=evidenceText(finding.reason)
  return <div className="v-screen-label"><b>{names[finding.kind]}</b>{reason&&<span>{reason}</span>}</div>
}

type Props={
  order:VisualScreen,busy:boolean,selected:Record<string,Selection>,eligible:VisualRow[],
  fill:()=>void,read:()=>void,cancel:()=>void,select:(next:Record<string,Selection>)=>void,
  allowFile:boolean,loadFile:(file:File)=>void,omit:(ids:string[])=>void,
}

export function ScreenPanel({order,busy,eligible,selected,fill,read,cancel,select,allowFile,loadFile,omit}:Props){
  const picker=useRef<HTMLInputElement>(null)
  const [confirm,ask]=useState<string>()
  const {results}=order
  if(!results)return <div className="v-notice">
    <div><b>等待初筛 · {order.ids.length} 项</b><small>请求 {order.requestId.slice(0,8)}</small>
      <details><summary>查看输出位置</summary><small>{order.directory}/初筛答复.json</small></details>
    </div>
    <div className="v-actions">
      <button type="button" className="quiet" disabled={busy} onClick={cancel}>取消初筛</button>
      <button type="button" disabled={busy} onClick={fill}>重新填入初筛提示词</button>
      <button type="button" disabled={busy} onClick={read}>读取初筛结果</button>
      {allowFile&&<>
        <input ref={picker} type="file" hidden accept=".json,application/json" disabled={busy} aria-label="选择初筛答复文件"
          onChange={e=>{
            const file=e.target.files?.[0]
            e.target.value=''
            if(file)loadFile(file)
          }}/>
        <button type="button" disabled={busy} onClick={()=>picker.current?.click()}>选择答复文件</button>
      </>}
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
  const decorations=eligible.filter(r=>!selected[r.id]&&results[r.id]?.kind==='decoration').map(r=>r.id)
  const signature=order.requestId+':'+decorations.join(',')
  const findings=Object.values(results)
  const count=(kind:ScreenFinding['kind'])=>findings.filter(f=>f.kind===kind).length
  return <div className="v-screen">
    <small>初筛 {order.ids.length} 项　{(Object.keys(names) as ScreenFinding['kind'][]).filter(k=>count(k))
      .map(k=>names[k]+' '+count(k)).join(' · ')}</small>
    <div className="v-actions">
      {add('mathImage','疑似公式')}
      {add('restore','表格与文字')}
      {decorations.length>0&&(confirm===signature?<>
        <button type="button" disabled={busy} onClick={()=>ask(undefined)}>取消删除</button>
        <button type="button" disabled={busy} className="v-delete" onClick={()=>{
          ask(undefined);omit(decorations)
        }}>确认从副本删除 {decorations.length} 项</button>
      </>:<button type="button" className="v-delete" disabled={busy}
        onClick={()=>ask(signature)}>从副本删除页饰与污渍 {decorations.length} 项</button>)}
    </div>
  </div>
}
