import React from 'react'
import type {SheetEntry} from '../../contracts/flow.ts'
import {sheetPage,sheetPackage,type SheetRow} from '../agents/board.ts'
import {saveAs} from '../studio/transfer.ts'
import {useBook} from './shell.tsx'

export function forSheet(entries:SheetEntry[]):SheetRow[]{
  const jobs=new Map<string,number>()
  return entries.map(row=>{
    const {suggestion:s,current:u,decision:d}=row
    if(!jobs.has(s.run))jobs.set(s.run,jobs.size+1)
    const base={segment_id:row.unit,version:s.version,source_version:row.sourceVersion,target_version:row.targetVersion,
      source_text:row.source,target_text:s.before}
    const current={segment_id:row.unit,version:u.version,source_version:u.sourceVersion,target_version:u.targetVersion,
      source_text:u.source,target_text:u.target}
    const status=row.state==='proposed'&&s.outcome&&s.outcome!=='change'?s.outcome:row.state
    return {
      id:s.id,task:jobs.get(s.run)!,role:s.role,state:status,
      reason:s.reason,category:s.category||'style',manual:!!d?.manual,proposal:s.before!==s.after||!!d?.manual,
      notes:row.comments.map(n=>({...n,source:n.layer==='source'})),
      parts:[{base,current,number:row.no,after:d?.manual?d.after:s.after,original:s.after,quote:s.quote}],
    }
  })
}
export function Sheet(){
  const {p,send,base,busy,task}=useBook()
  async function download(html:boolean){
    const rows:SheetEntry[]=[]
    while(rows.length<p.sheetCount){
      const block=await send({command:'sheet',...base,offset:rows.length})
      if(!block.rows.length||block.count!==p.sheetCount)throw Error('审校表已有变化，请刷新。')
      rows.push(...block.rows)
    }
    const meta={name:p.title,project_revision:p.revision}
    const entries=forSheet(rows)
    const body=html?sheetPage(meta,entries):JSON.stringify(sheetPackage(meta,entries),null,2)
    saveAs(new Blob([body],{type:html?'text/html;charset=utf-8':'application/json'}),
      p.title+'-审校表-v'+p.revision+(html?'.html':'.json'))
  }
  return <section className="flow-box stack">
    <div className="row spread wrapRow"><h2>审校表</h2><small>共 {p.sheetCount} 项　·　{p.proposals} 项待决定</small></div>
    <p>包含原文依据、批注、改动对照和已处理记录。导出文件只供核对，批准请在工作台操作。</p>
    <div className="flow-actions">
      <button disabled={busy} onClick={()=>void task(()=>download(true))}>下载审校表 HTML</button>
      <button disabled={busy} onClick={()=>void task(()=>download(false))}>导出审校包 JSON</button>
    </div>
  </section>
}
