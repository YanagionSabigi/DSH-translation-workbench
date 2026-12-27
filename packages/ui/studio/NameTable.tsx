import React,{useMemo,useState} from 'react'
import type {RuleSet,Person} from '../../contracts/rules.ts'
import {resolveName} from '../../core/rules/format.ts'
import {readNames} from './names.ts'

export function NameTable({rules,change}:{rules:RuleSet,change:(people:Person[])=>void}) {
  const [open,show]=useState(false)
  const [text,edit]=useState('')
  const [mode,select]=useState<'append'|'replace'>('append')
  const [last,remember]=useState<{before:Person[],after:Person[]}>()
  const result=useMemo(()=>{
    if(!text.trim())return
    try{return readNames(text,rules,mode)}
    catch(e){return e instanceof Error?e.message:'请检查表格。'}
  },[text,rules,mode])
  const draft=result&&typeof result==='object'?result:undefined
  return <div className="s-clipboard">
    <div className="s-between">
      <button className="s-link" aria-expanded={open} onClick={()=>show(!open)}>{open?'收起表格':'粘贴表格'}</button>
      {last?.after===rules.people&&<button className="s-link" onClick={()=>{change(last.before);remember(undefined)}}>撤回导入</button>}
    </div>
    {open&&<div className="s-save">
      <label>从 Excel 或表格复制
        <textarea aria-label="粘贴人名表" rows={4} value={text}
          placeholder={'原名　中文译名　拉丁转写　姓名体系\nNewton　牛顿　Newton　拉丁'}
          onChange={e=>edit(e.target.value)}/>
      </label>
      <small>每人一行，列间用制表符。前两列为原名和中文译名，后两列可选。体系填汉字、拉丁、其他或待核实。</small>
      <label className="s-line">导入方式
        <select aria-label="导入方式" value={mode} onChange={e=>select(e.target.value as typeof mode)}>
          <option value="append">追加到人名表</option>
          <option value="replace">替换本次人名表</option>
        </select>
      </label>
      {typeof result==='string'&&<small className="s-low" role="alert">{result}</small>}
      {draft&&<div>
        {draft.people.slice(-draft.count).slice(0,4).map(p=>{
          const m=resolveName(p,rules.mode)
          return <small key={p.source}>{m.source} → {m.target}{m.missing?' · 待核实':''}</small>
        })}
        <small>本次导入 {draft.count} 人，应用后共 {draft.people.length} 人。</small>
      </div>}
      <button disabled={!draft} onClick={()=>{
        if(!draft)return
        remember({before:rules.people,after:draft.people})
        change(draft.people);edit('');show(false);select('append')
      }}>{mode==='append'?'确认追加':'确认替换'}</button>
    </div>}
  </div>
}
