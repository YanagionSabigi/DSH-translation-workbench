import React,{useRef,useState} from 'react'
import type {Reading,View} from '../../contracts/model.ts'
import {feedback,type Feedback} from '../../contracts/index.ts'
import type {Write} from '../Reader.tsx'
import {saveAs} from '../studio/transfer.ts'
import {readingPage} from './offline.ts'
import {selection} from './board.ts'

export function FeedbackArea({p,busy,write,review}:{
  p:View,busy:boolean,write:Write,review:(ids:string[])=>void
}){
  const input=useRef<HTMLInputElement>(null)
  const usable=p.segments.filter(s=>s.target_version>0&&s.target_state!=='stale')
  const [selectionIds,choose]=useState<string[]>()
  const ids=usable.filter(s=>!selectionIds||selectionIds.includes(s.segment_id)).map(s=>s.segment_id)
  const [incoming,read]=useState<Feedback>()
  const [problem,fail]=useState('')
  const [message,say]=useState('')
  const packets=(p.readings??[]).slice().reverse()
  const groups=Map.groupBy(p.annotations.filter(a=>a.feedback),a=>a.feedback!.submission_id)
  const selected=packets.find(r=>r.package_id===incoming?.package_id)
  const isOld=(r:Reading,id:string)=>r.rows.find(v=>v.segment_id===id)?.version!==p.segments.find(v=>v.segment_id===id)?.version
  const stale=selected?incoming?.entries.filter(e=>e.spans.some(x=>isOld(selected,x.segment_id))).length:0
  const repeat=incoming&&groups.has(incoming.submission_id)
  async function inspect(f:File){
    fail('');read(undefined);say('')
    try {
      if(f.size>800000){fail('反馈文件过大，请分成较少的条目。');return}
      const raw=JSON.parse((await f.text()).replace(/^\uFEFF/u,''))
      if(raw?.state==='draft'){fail('这是草稿。请在原离线阅读页中恢复，再下载正式反馈。');return}
      const file=feedback.parse(raw)
      const r=packets.find(r=>r.package_id===file.package_id)
      if(file.project_id!==p.project_id||file.document_id!==p.document_id||!r||
        file.material_hash!==r.material_hash||r.base_revision!==file.base_revision){
        fail('项目、阅读包或材料指纹不符。请打开导出此阅读页的项目。');return
      }
      read(file)
    }catch{fail('需要离线阅读页导出的正式反馈 JSON。请检查文件和选区。')}
  }
  function download(r:Reading){
    saveAs(new Blob([readingPage(r)],{type:'text/html;charset=utf-8'}),'离线阅读-v'+r.base_revision+'-'+r.package_id.slice(0,8)+'.html')
  }
  const fileLink=(r:Reading)=><div key={r.package_id} className="row spread wrapRow">
    <small>底稿 v{r.base_revision} · 第 {r.rows.map(x=>x.number).join('、')} 段 · {r.package_id.slice(0,8)}</small>
    <button onClick={()=>download(r)}>下载阅读页</button>
  </div>
  return <details className="read-packet">
    <summary>阅读反馈包　·　{packets.length} 份阅读页　{groups.size} 份回传</summary>
    <div className="stack">
      <div>
        <b>发给读者</b>
        <p>选择有译稿的段落。下载的 HTML 只包含选中的原译文和项目标题，读者用浏览器离线打开即可批注。</p>
        <div className="row wrapRow scope">
          {usable.map(s=><label key={s.segment_id}><input type="checkbox" checked={ids.includes(s.segment_id)}
            onChange={e=>choose(e.target.checked?[...ids,s.segment_id]:ids.filter(id=>id!==s.segment_id))}/>
            第 {p.segments.indexOf(s)+1} 段</label>)}
        </div>
        <button disabled={busy||!ids.length} onClick={async()=>{
          fail('');say('')
          if(await write({command:'create_reading',expected_revision:p.project_revision,segment_ids:ids}))
            say('已创建只读快照。请点“下载阅读页”保存 HTML。')
        }}>创建阅读包</button>
        {!usable.length&&<small>　请先采纳初稿或复核过期译文。</small>}
        {packets.length>0&&<div className="packet-files">{fileLink(packets[0])}
          {packets.length>1&&<details><summary>此前的阅读包</summary>{packets.slice(1).map(fileLink)}</details>}
        </div>}
      </div>
      <div>
        <b>接收阅读反馈</b><p>让读者交回“下载正式反馈”生成的文件。导入后可选择要送审的意见，正文保持不变。</p>
        <input type="file" hidden ref={input} aria-label="阅读反馈文件" accept=".json,application/json"
          onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void inspect(f)}}/>
        <button disabled={busy} onClick={()=>input.current?.click()}>导入反馈 JSON</button>
      </div>
      {problem&&<p role="alert">{problem}</p>}
      {message&&<div role="status" className="good">{message}</div>}
      {incoming&&<div className="packet-preview stack">
        <b>{incoming.reader} · {incoming.entries.length} 条 · 底稿 v{incoming.base_revision}</b>
        {incoming.entries.map(e=><div key={e.entry_id}>
          <blockquote>{e.spans.map(x=>x.exact).join(' … ')}</blockquote>
          <p>{e.body}</p>{e.suggestion&&<p>建议替换为　{e.suggestion}</p>}
        </div>)}
        {!!stale&&<p className="warn">{stale} 条与当前版本不同。将保留原选区，标记为待重新定位。</p>}
        {repeat&&<small>已收到此提交编号。再次提交会校验内容，不会重复添加。</small>}
        <div className="row wrapRow">
          <button className="primary" disabled={busy} onClick={async()=>{
            if(await write({command:'import_feedback',feedback:incoming})){
              say(repeat?'已核对同一份反馈，没有重复导入。':'已接收 '+incoming.entries.length+' 条反馈，尚未提交审校。')
              read(undefined)
            }
          }}>确认导入反馈</button>
          <button disabled={busy} onClick={()=>read(undefined)}>取消导入</button></div>
      </div>}
      {[...groups.entries()].reverse().map(([key,notes])=>{
        const valid=notes.filter(n=>n.status==='open'&&n.spans.every(x=>
          p.segments.some(s=>s.segment_id===x.segment_id&&s.target_state!=='stale')))
        const old=notes.filter(n=>n.status==='needs_reanchor')
        const r=packets.find(r=>r.package_id===notes[0].feedback!.package_id)
        return <div key={key} className="packet-batch">
          <div className="row spread wrapRow"><b>{notes[0].feedback!.reader} · {notes.length} 条</b>
            <button disabled={!valid.length||busy} onClick={()=>review(valid.map(a=>a.annotation_id))}>审校这份反馈</button></div>
          <small>提交 {key.slice(0,8)}　可审校 {valid.length}　待重新定位 {old.length}</small>
          {old.map(a=><details key={a.annotation_id}>
            <summary>版本已变，请对照后重新划线</summary>
            <blockquote>{selection(a)}</blockquote><p>{a.body}</p>
            {a.spans.map(x=>{
              const b=r?.rows.find(s=>s.segment_id===x.segment_id)
              const c=p.segments.find(s=>s.segment_id===x.segment_id)
              return <div key={x.segment_id}>
                <p>导出原文　{b?.source_text}</p><p>当前原文　{c?.source_text}</p>
                <p>导出译文　{b?.target_text}</p><p>当前译文　{c?.target_text}</p>
              </div>
            })}
          </details>)}
        </div>
      })}
    </div>
  </details>
}
