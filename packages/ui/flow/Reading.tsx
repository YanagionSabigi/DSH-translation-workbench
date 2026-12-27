import React,{useState,useRef} from 'react'
import type {Answer,Scan} from '../../contracts/flow.ts'
import {readingPage} from '../agents/offline.ts'
import {saveAs} from '../studio/transfer.ts'
import {useBook,PageTitle,Pager,useOffset,usePage} from './shell.tsx'
import {transmit} from './files.ts'
import {BookOutput} from './Output.tsx'
import {Units} from './Manuscript.tsx'

function BlueCandidates({scan,picks,select}:{scan:string,picks:Set<number>,select:(ids:Set<number>)=>void}){
  const {send,base,busy}=useBook()
  const [offset,turn]=useOffset()
  const page=usePage(()=>send({command:'candidates',...base,scan,offset}),[scan,offset])
  if(!page)return <small role="status">正在读取候选…</small>
  const update=(id:number,on:boolean)=>{
    const next=new Set(picks)
    if(on)next.add(id);else next.delete(id)
    select(next)
  }
  return <div className="stack">
    <Pager count={page.count} offset={offset} size={page.rows.length} turn={turn}/>
    {page.rows.map((row,i)=><label key={row.id} className="flow-check flow-pick">
      <input type="checkbox" aria-label={'选取第 '+(offset+i+1)+' 条蓝色划线'} disabled={busy}
        checked={picks.has(offset+i)} onChange={e=>update(offset+i,e.target.checked)}/>
      <span><small>{offset+i+1}　{row.chapter}　{row.reason||'已定位'}</small>
        <span className="copy wave">{row.quote}</span><small>{row.body}</small></span>
    </label>)}
    <small>未选划线留在微信读书，下次扫描时仍可选取。</small>
  </div>
}
function ScanNotes({reading}:{reading:string}){
  const {send,p,base,task,commit,busy,notice}=useBook()
  const [q,query]=useState(p.title)
  const [books,list]=useState<Answer<{command:'shelf'}>>()
  const [scan,show]=useState<Scan>()
  const [include,select]=useState(false),[picks,pick]=useState(new Set<number>())
  const [individual,expand]=useState(false)
  const chosen=scan?scan.selected-scan.uncertain+(include?scan.uncertain:picks.size):0
  const input=useRef<HTMLInputElement>(null)
  const [status,message]=useState('')
  const request=async(source:{book:NonNullable<typeof books>[number]}|{upload:string})=>{
    show(undefined);select(false);pick(new Set());expand(false)
    const data=await send({command:'scan',...base,source,reading})
    show(data)
  }
  function load(f:File){
    void task(async()=>{
      try{await request({upload:await transmit(send,[{file:f,name:'notes.json'}],new AbortController().signal,message)})}
      finally{message('')}
    })
  }
  async function save(){
    if(!scan)return
    const result=await commit({command:'import',scan:scan.id,includeUncertain:include,
      ...(!include&&picks.size?{candidateRows:[...picks]}:{})},'review')
    if(result)notice('已收到 '+chosen+' 条批注。原稿未修改。')
  }
  return <section className="flow-box stack">
    <h2>扫描批注</h2>
    <div className="row spread wrapRow"><b>微信读书</b><small>{p.weread?'已检测到接口凭据':'尚未检测到 WEREAD_API_KEY'}</small></div>
    <p>在微信读书导入这份阅读版，用<span className="wave">淡蓝色波浪线</span>标出问题，可附想法。选择手机上的同一版本。优先按阅读版章名和引文定位，重句需要核对。</p>
    <form className="row" onSubmit={e=>{
      e.preventDefault()
      void task(async()=>{show(undefined);list(await send({command:'shelf',id:p.id,query:q}))})
    }}>
      <input aria-label="书架书名" value={q} maxLength={160} placeholder="在个人书架中找书" onChange={e=>{query(e.target.value);list(undefined)}}/>
      <button disabled={busy||!p.weread||!q.trim()}>查找书架</button>
    </form>
    {books?.length===0&&<p>书架中未找到匹配项，请改用较短的书名。</p>}
    {books&&<div className="flow-recents">{books.map(book=>
      <button key={book.bookId} disabled={busy} onClick={()=>void task(()=>request({book}))}>
        <span><b>{book.title}</b><small>{book.author} · 尾号 {book.bookId.slice(-6)}</small></span><span>扫描此书 →</span></button>)}</div>}
    <small>查询只访问腾讯微信读书，获取书架、所选书的个人划线和想法。不会上传书稿，也不会把意见直接发给模型。</small>
    <div className="flow-actions">
      <input ref={input} hidden type="file" aria-label="批注 JSON" accept=".json,application/json"
        onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)load(file)}}/>
      <button disabled={busy} onClick={()=>input.current?.click()}>导入批注 JSON</button>
      <small>{status||'微信读书快照或离线正式反馈'}</small>
    </div>
    {scan&&<div className="flow-hint stack">
      <b>{scan.title} · 待导入 {chosen} / {scan.selected} 条</b>
      {scan.source==='weread'&&<>
        <p>划线 {scan.total} 条，已排除其他样式 {scan.other} 条，内容缺失 {scan.unavailable} 条。匹配想法 {scan.linked} 条，另有 {scan.unlinked} 条未能对应。</p>
        {!!scan.uncertain&&<>
          <p>有 {scan.uncertain} 条蓝色候选。微信读书未返回线型，无法区分直线和波浪线。默认跳过，请在手机上核对。</p>
          <label className="flow-check"><input type="checkbox" checked={include} disabled={busy} onChange={e=>select(e.target.checked)}/>
            <span>已核对，包含全部 {scan.uncertain} 条蓝色候选</span></label>
          {!include&&<><button disabled={busy} aria-expanded={individual} onClick={()=>expand(!individual)}>
            {individual?'收起候选':'逐条选取蓝色划线'}　·　已选 {picks.size} 条</button>
            {individual&&<BlueCandidates scan={scan.id} picks={picks} select={pick}/>}</>}
        </>}
        {scan.more&&<p role="alert">想法尚未读全，请重新获取或使用完整快照。</p>}
      </>}
      <p>{!!scan.uncertain&&'全部候选中，'}唯一定位 {scan.unique}　·　待确认 {scan.ambiguous}　·　未找到 {scan.missing}　·　已导入 {scan.duplicate}</p>
      {(!individual||include)&&scan.examples.map((n,i)=><blockquote className={scan.source==='weread'?'wave':''} key={i}>{n.chapter}　{n.quote}<br/>{n.body}</blockquote>)}
      <button className="primary" disabled={busy||scan.more||!chosen} onClick={()=>void save()}>确认导入批注</button>
    </div>}
  </section>
}
export function Reading(){
  const {send,p,commit,busy,editing,go,task,chat}=useBook()
  const archive=!!chat&&p.mode!=='pro'
  const [chosen,choose]=useState(p.readings[0]?.id||'')
  const current=p.readings.find(r=>r.id===chosen)??p.readings[0]
  const currentText=current?.revision===p.revision&&!current?.differs
  const [local,toggle]=useState(false)
  async function exportPage(){
    if(!current)return
    const get=(offset:number)=>send({command:'reader',id:p.id,reading:current.id,offset})
    const {count,...r}=await get(0)
    while(r.rows.length<count){
      const next=await get(r.rows.length)
      if(!next.rows.length||next.material_hash!==r.material_hash)throw Error('阅读版内容发生变化。')
      r.rows.push(...next.rows)
    }
    saveAs(new Blob([readingPage(r)],{type:'text/html;charset=utf-8'}),r.title+'-阅读版-v'+r.base_revision+'.html')
  }
  return <div className="stack">
    <PageTitle action={archive?<button onClick={()=>go('overview')}>返回会话任务</button>:<button onClick={()=>go('layout')}>调整阅读版式</button>}>阅读批注</PageTitle>
    {archive?<small>这里保留工作台存档。会话中新排的文件请从项目的成品目录打开。</small>:currentText&&p.mode!=='pro'?<small>用这份整书 EPUB 的划线和想法核对译稿。</small>:
    <div className="flow-hint stack">
      <p>{current?.differs&&current.revision===p.revision?'当前稿有人工修订。若要对修订稿批注，请固定新阅读版。':
        '固定当前稿，再把阅读 EPUB 导入微信读书。也可用双语 HTML 离线批注。'}</p>
      <button className="primary" disabled={busy||!!p.proposals||!!p.pending||currentText}
        onClick={async()=>{const v=await commit({command:'freeze'});if(v)choose(v.readings[0].id)}}>
        {p.readings.length?'固定新阅读版':'固定当前阅读版'}</button>
      {!!p.proposals&&<small>请先处理反馈审校页里的全部建议。</small>}
    </div>}
    {current&&<>
      <label>对照版本<select aria-label="对照阅读版" value={current.id} onChange={e=>choose(e.target.value)}>
        {p.readings.map(r=><option key={r.id} value={r.id}>{r.title} · {r.copy==='initial'?'初译稿':r.revision===p.revision?'当前稿':'阅读版'}　{new Date(r.date).toLocaleString('zh-CN',{hour12:false})}</option>)}
      </select></label>
      {current.revision!==p.revision&&<small>正在对照历史阅读版。新版稿件中的改动不会自动写回这份文件。</small>}
      {(!archive||current.job)&&<BookOutput key={'edition-'+current.id} purpose="reading" existing={current.job} canBuild={!archive&&current.revision===p.revision}/>}
      <button disabled={busy} onClick={()=>void task(exportPage)}>下载双语阅读 HTML</button>
      <ScanNotes key={'scan-'+current.id} reading={current.id}/>
    </>}
    <div className="flow-actions">
      <button disabled={editing} onClick={()=>toggle(!local)}>{local?'收起本机正文':'在工作台批注'}</button>
      <button onClick={()=>go('review')}>{p.mode==='pro'?'进入反馈审校':'校润与反馈'}</button>
      <button className="quiet" onClick={()=>go('publish')}>{archive?'规格检查':'直接检查稿件'}</button>
    </div>
    {local&&<Units/>}
  </div>
}
