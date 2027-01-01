import {BookComposer,type ComposerContext} from './flow/BookComposer.tsx'
import type {SessionAccess} from '../contracts/session.ts'
import {HomeButton} from './HomeButton.tsx'
/* Source and current action lead. File details and manual checks come next.
   Recent conversions are tertiary. DSH paper/ink/mute/line/accent and --round,
   12/14/16/20/24 type, 4/8/12/16/24/32 spacing. One primary action per state. */
import React,{useEffect,useRef,useState} from 'react'
import {useFileDrop} from './file-drop.ts'
import {LoadedTools} from './LoadedTools.tsx'
import type {ToolClient} from '../contracts/tools.ts'
import type {Edition,EditionOptions,Publisher,RecentEdition} from '../contracts/publication.ts'
import {fileSize,importPdf,reopenForScan,selectedPages} from './edition-file.ts'

const stageText={inspect:'检查页面',ocr:'本机识别',extract:'整理图文',package:'编排章节',verify:'校验提取稿'}
const stateText={uploading:'导入中',inspecting:'检查中',ready:'待提取',running:'提取中',done:'待核对',
  cancelled:'已取消',interrupted:'已中断',failed:'未完成'}
const message=(error:unknown)=>error instanceof Error ? error.message : '操作未完成，请重试。'
const working=(job?:Edition)=>job?.state==='running' || job?.state==='inspecting'

function FileMark() {
  return <svg viewBox="0 0 72 56" width="72" height="56" fill="none" aria-hidden="true" stroke="currentColor"
    strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    <path d="M6 8h21l9 9v28H6zM27 8v9h9M13 24h14M13 30h10"/>
    <path fill="var(--paper)" d="M29 19h34v29H29z"/>
    <path d="M27 18q10-3 19 2 9-5 19-2v30q-10-3-19 2-9-5-19-2zM46 20v30M33 28h7m-7 6h7m11-6h8m-8 6h8"/>
    <path fill="var(--gold)" stroke="none" d="M54 15h6v12l-3-2-3 2z"/>
  </svg>
}

type FormCopy=Pick<EditionOptions,'title'|'author'|'pages'|'mode'|'engine'|'apiPort'>&{keepEmpty:boolean,reuse:boolean}
type Compact={chat?:SessionAccess,compact?:'quick'|'reflow',tools?:ToolClient,demo?:boolean}
function EditionForm({job,start,returnToChecks,onRescan,reset,busy,refresh,preserved,compact,tools,demo,chat,context,onContextChange}:Compact&{
  refresh:(copy:FormCopy)=>void,preserved?:FormCopy,context?:ComposerContext,onContextChange?:(ctx:ComposerContext)=>void,
  returnToChecks:boolean,onRescan:()=>void,job:Edition,start:(options:EditionOptions)=>void,reset:()=>void,busy:boolean
}) {
  const info=job.inspection!
  const prior=preserved??job.priorOptions
  const [title,setTitle]=useState((prior?.title || info.title || job.name.slice(0,-4)).slice(0,160))
  const [author,setAuthor]=useState(prior?.author||'')
  const [range,setRange]=useState(prior?.pages && prior.pages!=='all'?prior.pages:'')
  const [mode,setMode]=useState<EditionOptions['mode']>(job.rescan?'ocr':prior?.mode??'auto')
  // A configured service can be offered, but using it locally or in a
  // portable prompt requires a choice for this document and port.
  const [engine,setEngine]=useState(()=>{
    if(preserved)return info.engines.find(e=>e.id===preserved.engine&&e.apiPort===preserved.apiPort)?.id??''
    if(job.rescan||info.engines.some(e=>e.id==='mineru-api'||e.apiPort))return ''
    const preferred=compact?info.engines.find(e=>e.id==='mineru'):undefined
    return (preferred??info.engines[0])?.id??''
  })
  const [reuse,setReuse]=useState(!job.rescan&&(preserved?.reuse??!!job.parent))
  const [keepEmpty,setKeepEmpty]=useState(preserved?.keepEmpty??(!!compact&&!job.rescan))
  const apiPort=info.engines.find(x=>x.id===engine)?.apiPort
  const selected=selectedPages(range,info.pages)
  const blanks=selected.filter(p=>info.routes[p-1]==='blank').length
  const scans=selected.filter(p=>info.routes[p-1]==='ocr').length
  const ocr=mode==='ocr' ? selected.length-blanks : scans
  const isMinerU=ocr>0 && mode!=='text' && ['mineru-api','mineru'].includes(engine)
  const invalid=!selected.length ? '页码范围无效，可输入 1-3,5，或留空选择全部。' :
    selected.length===blanks ? '所选页均为空白，请换一个范围。' :
    ocr && mode==='text' ? '选区包含需要识别的页面，请切换为自动提取或修改范围。' :
    ocr && !info.ocrAvailable ? '请在「设置与接口」配置本地 OCR，再刷新识别器。' :
    ocr && !engine ? '请选择本次使用的本地识别器。' : ''
  const [expanded,expand]=useState(!!invalid||!!preserved)
  useEffect(()=>{if(invalid)expand(true)},[invalid])
  const [localOpen,showLocal]=useState(!!preserved||!job.previouslyExtracted)
  const [ocrExpanded,expandOcr]=useState(!!invalid||!!preserved||!!job.rescan)
  useEffect(()=>{if(invalid||preserved||job.rescan)expandOcr(true)},[invalid,preserved,job.rescan])
  const submit=()=>start({title:title.trim(),author:author.trim(),pages:range.trim()||'all',mode,
    ...(ocr && engine ? {engine} : {}),...(ocr && apiPort ? {apiPort} : {}),
    ...(isMinerU && keepEmpty?{keepEmptyScans:true as const}:{}),
    ...(isMinerU && job.parent?{reuseBatches:reuse}:{})})
  const subpage=!!(chat&&compact&&context?.subpage)
  const file=subpage?<div className="ed-file ed-file-compact">
      <b className="q-file-name-compact" title={job.name}>{job.name}</b>
      <small>{info.pages} 页</small>
    </div>:<div className="ed-file">
      <div>{chat&&compact?<h1 className="q-file-name">{job.name}</h1>:<b>{job.name}</b>}<small>{fileSize(job.size)}　·　共 {info.pages} 页</small></div>
      {!job.rescan&&<button className="quiet" type="button" disabled={busy||!!(chat&&compact&&context?.editing)} onClick={reset}>更换</button>}
    </div>
  const picker=<div className="ed-discover">
    <div className="row spread wrapRow">
      <span>OCR 工具</span>
      <button type="button" className="quiet" disabled={busy} title="更新工具后重新检查本机识别器"
        onClick={()=>refresh({title,author,pages:range,mode,engine,apiPort,reuse,keepEmpty})}>刷新识别器</button>
    </div>
    {info.ocrAvailable?<select aria-label="本地识别器" title="OCR 工具" disabled={busy||mode==='text'} value={engine} onChange={e=>setEngine(e.target.value)}>
      {(!engine||job.rescan||info.engines.some(e=>e.apiPort))&&<option value="">请选择识别器</option>}
      {info.engines.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
    </select>:<small>尚未检测到工具。请在「设置与接口」配置后刷新。</small>}
  </div>
  const pickerDisclosure=chat&&compact?<details className="q-ocr-tools" open={!!invalid||!!job.rescan||ocrExpanded}
    onToggle={e=>{if(invalid||job.rescan)e.currentTarget.open=true;else expandOcr(e.currentTarget.open)}}><summary>OCR 工具</summary>{picker}</details>:picker
  const recognizers=<>
    {ocr>0&&mode!=='text'&&!(chat&&compact)&&picker}
    {ocr>0 && engine==='mineru-api' && mode!=='text' &&
      <small>启动后，工作台会把选中的 {ocr} 张页面图分批提交到 http://127.0.0.1:{apiPort}。请确保这是你启动的本机 MinerU 服务。</small>}
    {ocr>0 && mode!=='text' && (engine==='paddleocr'||engine==='tesseract') &&
      <small>按行识别文字并保留原图，请核对图表、公式和分栏。</small>}
  </>
  const settings=<>    <div className="ed-fields">
      <label>书名<input aria-label="书名" required value={title} maxLength={160} onChange={e=>setTitle(e.target.value)}/></label>
      <label>作者<input aria-label="作者" value={author} maxLength={160} placeholder="选填" onChange={e=>setAuthor(e.target.value)}/></label>
    </div>
    <label>页码范围<input aria-label="页码范围" placeholder={'全部 '+info.pages+' 页，也可填 1-3,5'}
        maxLength={500} value={range} onChange={e=>setRange(e.target.value)}/></label>
    <div className="row wrapRow">
      <button type="button" onClick={()=>setRange(info.pages===1?'1':'1-'+Math.min(3,info.pages))}>试做前 {Math.min(3,info.pages)} 页</button>
      <button type="button" onClick={()=>setRange('')}>选择全书</button>
      <small>按 PDF 物理页计数，含封面。</small>
    </div>
    {!job.rescan&&<label>提取方式<select aria-label="提取方式" value={mode} onChange={e=>setMode(e.target.value as EditionOptions['mode'])}>
      <option value="auto">自动识别</option>
      <option value="text">仅适用文本层</option>
      <option value="ocr">全部 OCR</option>
    </select></label>}
    {!compact&&recognizers}
    {isMinerU && <div className="ed-choices">
      {job.parent&&!job.rescan&&<label><input type="checkbox" checked={reuse} onChange={e=>setReuse(e.target.checked)}/>复用上次已完成且校验一致的识别批次</label>}
      <label><input type="checkbox" checked={keepEmpty} onChange={e=>setKeepEmpty(e.target.checked)}/>保留空白页原图</label>
    </div>}
</>
  if(compact){
    const action=compact==='quick'&&!demo&&!chat?'并生成词表':''
    const region=selected.length===info.pages?'全书':'所选页'
    if(job.rescan)return <section className="stack ed-rescan">
      {file}
      <div><h2>重新扫描原 PDF</h2>
        <p>所选非空页全部重新识别，跳过旧批次。结果另存，原件和旧稿保留。</p>
        {job.priorOptions?.engine&&<small>上次工具 · {info.engines.find(e=>e.id===job.priorOptions?.engine)?.label??job.priorOptions.engine}</small>}
      </div>
      {pickerDisclosure}
      {settings}
      {ocr>0&&engine==='mineru-api'&&<small>仅提交这 {ocr} 页到你启动的本机服务 http://127.0.0.1:{apiPort}。</small>}
      {(invalid||!title.trim())&&<p role="alert">{invalid||'请填写书名。'}</p>}
      <button type="button" className="primary" disabled={!!invalid||!title.trim()||busy} onClick={submit}>开始重扫{ocr?' · '+ocr+' 页':''}</button>
      {tools&&<LoadedTools send={tools}/>}
    </section>
    const local=<>
      <div className="quick-summary">
        <b>{ocr&&mode!=='text'?ocr+' 页需要识别':'使用现有文字层'}</b>
        {ocr>0&&mode!=='text'&&apiPort&&<p>127.0.0.1:{apiPort}</p>}
        {!chat&&<small>{compact==='reflow'?'先提取原文，选择输出格式后再交给 AI 排版。':demo?'演示环境只整理这份 PDF。':'选区文字将交给模型生成词表，可能产生费用。确认词表后才开始初翻。'}</small>}
      </div>
      {recognizers}
      {(invalid||!title.trim())&&<p role="alert">{invalid||'请填写书名。'}</p>}
      <button className="primary" disabled={!!invalid||!title.trim()||busy} onClick={submit}>
        {(ocr>0&&mode!=='text'?'识别':'提取')+region+action}</button>
      <details className="flow-box" open={expanded} onToggle={e=>expand(e.currentTarget.open)}><summary>书名、范围与识别设置</summary>
        <div className="stack">{settings}{tools&&ocr>0&&<LoadedTools send={tools}/>}</div>
      </details>
    </>
    const activeGroup=context?.group??(compact==='reflow'?'layout':'quick')
    const showLocalTools=!subpage&&(activeGroup==='quick'||activeGroup==='layout')
    return <div className="stack">
      {file}
      {chat?<>{showLocalTools&&<section className="ed-scan">
          <details className="q-local-tools" open={localOpen} onToggle={e=>showLocal(e.currentTarget.open)}>
            <summary>先在本机提取文字或 OCR</summary>
            <div className="stack">{local}</div>
          </details>
          {mode!=='text'&&pickerDisclosure}
          {!localOpen&&<small>{mode==='text'?'仅使用文字层。':ocr>0?ocr+' 页需 OCR。'+(engine?'直接读原 PDF 的提示词也采用所选工具。':'请选择本次工具。'):'当前选页可读取文字层。'}</small>}
        </section>}
        <BookComposer key={job.id} initial={returnToChecks?'checks':undefined} session={chat} mode={compact} source={{kind:'pdf',id:job.id}}
          range={{first:1,last:info.pages}} disabled={busy} onContextChange={onContextChange}
          onRescan={onRescan} scan={engine||mode==='text'?{mode,engine}:undefined}/></>:local}
    </div>
  }
  return <form className="stack" onSubmit={e=>{e.preventDefault();if (!invalid && title.trim() && !busy) submit()}}>
    {file}
    {settings}
    <div className="ed-count" aria-live="polite">
      {invalid ? <p role="alert">{invalid}</p> : <>
        <b>已选 {selected.length} 页</b>
        <p>文字提取 {selected.length-ocr-blanks} 页　·　OCR {ocr} 页{blanks>0 && '　·　空白 '+blanks+' 页'}</p>
        {ocr>0 && <small>{['mineru-api','mineru'].includes(engine)?'每批最多 8 页，共 '+Math.ceil(ocr/8)+' 批。':''}OCR 页附原图，请核对图表、公式与分栏。</small>}
      </>}
    </div>
    <button className="primary" disabled={!!invalid || !title.trim() || busy}>开始提取</button>
  </form>
}

function Progress({job,cancel}:{job?:Edition,cancel:()=>void}) {
  const p=job?.progress
  const upload=!job || job.state==='uploading'
  const label=upload ? job?'导入本地文件':'校验 PDF 文件' : p ? stageText[p.stage] : '准备处理'
  const value=upload ? job?.received : p?.done
  const total=upload ? job?.size : p?.total
  return <div className="stack">
    <b>{job?.name}</b>
    <div role="status" className="row spread">
      <span>{label}</span>
      {total && <small>{upload ? Math.round((value||0)*100/total)+'%' : (value||0)+' / '+total}</small>}
    </div>
    <progress aria-label={label} max={total || 1} value={value || undefined}/>
    {p?.stage==='ocr' && ['mineru-api','mineru'].includes(job?.options?.engine??'') &&
      <small>已完成 {Math.ceil(p.done/8)} / {Math.ceil(p.total/8)} 批 · 可从最近转换重新选页</small>}
    <p>{p?.stage==='ocr' ? '正在本机识别文字，复杂页面可能需要几分钟。' : '可返回主页查看进度。'}</p>
    <button onClick={cancel}>取消任务</button>
  </div>
}

function Completed({job,reset,styleBook,reopen,busy}:{reopen:()=>void,busy:boolean,styleBook?:(id:string)=>void,job:Edition,reset:()=>void}) {
  const r=job.result!
  return <div className="stack">
    <section className="ed-success">
      <FileMark/>
      <p role="status">提取完成 · 待核对</p>
      <h2>{job.options?.title}</h2>
      <p>{r.pages} 页　·　{r.chapters} 章</p>
      <p>这是提取稿。请先核对章节和文字，再生成阅读版或排版成品。</p>
      {styleBook&&job.bookHash&&<button className="primary" disabled={busy} onClick={()=>styleBook(job.id)}>核对书稿</button>}
      <button disabled={busy} onClick={reopen}>用这份 PDF 重新选页</button>
      <button className="quiet" disabled={busy} onClick={reset}>提取下一份</button>
    </section>
    <section className="env"><h2>提取记录</h2>
      <dl><dt>原始文件</dt><dd>{job.name}</dd>
        <dt>文字提取</dt><dd>{r.native} 页</dd>
        <dt>本地 OCR</dt><dd>{r.ocr} 页</dd>
        {r.proofs>0 && <><dt>原页对照</dt><dd>{r.proofs} 张 · 保存在作业目录</dd></>}
        {r.blank>0 && <><dt>空白页</dt><dd>{r.blank} 页</dd></>}
        <dt>插图与表格</dt><dd>{r.images} 图　·　{r.tables} 表</dd></dl>
      <small>{r.proofs?'请在核对书稿时查看原页。请校对专名、表格和识别顺序。':'自动重排可能改变分页与段落边界。请对照 PDF 校对原文。'}</small>
    </section>
    {!!r.preservedPages?.length && <section className="ed-summary">
      <h2>仅保留原图的页面（{r.preservedPages.length}）</h2>
      <p>下列 PDF 页未识别出内容，请对照原件核对。可重新选页单独识别。</p>
      <p className="ed-preserved">{r.preservedPages.join('、')}</p>
    </section>}
    {r.issueCount>0 && <details className="ed-summary"><summary>需要核对的内容（{r.issueCount}）</summary>
      <ul>{r.issues.map((v,i)=><li key={i}>{v}</li>)}</ul>
      {r.issueCount>r.issues.length && <small>仅列前 {r.issues.length} 项，完整记录在作业目录的 book.json。</small>}
    </details>}
    {r.preview && <details className="ed-summary"><summary>查看提取文字</summary><p>{r.preview}</p></details>}
  </div>
}

export function Publication({send,back,styleBook,home,initialFile,initialId,intent,backLabel='返回主页',compact,tools,demo,openProject,chat}:Compact&{initialId?:string,initialFile?:File,intent?:Edition['intent'],openProject?:(id:string)=>Promise<void>,send:Publisher,back:()=>void,home?:()=>void,backLabel?:string,styleBook?:(id:string)=>void|Promise<void>}) {
  const fileInput=useRef<HTMLInputElement>(null)
  const pending=useRef<AbortController|null>(null)
  const [job,setJob]=useState<Edition>()
  const form=useRef<{id:string,copy:FormCopy}>()
  const scanOrigin=useRef<string>()
  const [history,setHistory]=useState<RecentEdition[]>([])
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(!!initialId)
  const [importing,setImporting]=useState(false)
  const [composerCtx,setComposerCtx]=useState<ComposerContext>()
  const [confirmLeave,setConfirmLeave]=useState<'back'|'reset'>()
  const id=job?.id
  const state=job?.state
  useEffect(()=>{setComposerCtx(undefined);setConfirmLeave(undefined)},[id])
  const advancing=useRef<string>()
  useEffect(()=>{
    if(!id||id!==advancing.current||state!=='done'||!job?.project||job.rescan||job.next!==compact||!openProject||busy)return
    advancing.current=undefined
    setBusy(true)
    void openProject(job.project).catch(e=>setError(message(e))).finally(()=>setBusy(false))
  },[id,state,busy,job?.project,openProject])
  useEffect(()=>{
    if(!initialId)return
    let live=true
    advancing.current=initialId
    void send({command:'get',id:initialId}).then(async value=>{
      if(!live)return
      setJob(value)
      // Keep the saved paper available for retry if another PDF owns the local worker.
      if(value.paper&&!value.parent&&value.state==='uploading'&&value.received===value.size){
        const next=await send({command:'inspect',id:initialId})
        if(live)setJob(next)
      }
    }).catch(e=>{if(live)setError(message(e))}).finally(()=>{if(live)setBusy(false)})
    return ()=>{live=false}
  },[send,initialId])
  useEffect(()=>{
    if (id||busy) return
    let valid=true
    send({command:'list'}).then(rows=>{
      // A pending rescan belongs to its original mode. A completed one can
      // also supply a new project in the other mode without re-running OCR.
      if(valid)setHistory(rows.filter(row=>!row.rescan||row.state==='done'||row.intent===compact))
    })
      .catch(e=>{if (valid) setError(message(e))})
    return ()=>{valid=false}
  },[id,send,busy,compact])
  useEffect(()=>{
    if (!id || (!working(job)&&(state!=='uploading'||job?.paper)) || busy || importing) return
    let valid=true
    let handle:ReturnType<typeof setTimeout>
    const poll=async()=>{
      try {
        const next=await send({command:'get',id})
        if (!valid) return
        setJob(next)
        setError('')
        if (working(next)||next.state==='uploading') handle=setTimeout(poll,next.progress?.stage==='ocr'?1100:450)
      } catch(e) {
        if (!valid) return
        setError(message(e))
        handle=setTimeout(poll,3000)
      }
    }
    handle=setTimeout(poll,300)
    return ()=>{valid=false;clearTimeout(handle)}
  },[id,state,send,busy,importing])
  const run=async(action:()=>Promise<Edition>)=>{
    if (busy) return
    setBusy(true)
    setError('')
    try {setJob(await action())}
    catch(e) {setError(message(e))}
    finally {setBusy(false)}
  }
  async function enter(id:string){
    if(busy||!styleBook)return
    setBusy(true);setError('')
    try{await styleBook(id)}catch(e){setError(message(e))}
    finally{setBusy(false)}
  }
  const reset=()=>{setConfirmLeave(undefined);setComposerCtx(undefined);setJob(undefined);setError('')}
  async function pick(file?:File) {
    if (!file || pending.current || job || busy) return
    const controller=new AbortController()
    pending.current=controller
    setError('')
    setImporting(true)
    try {
      const next=await importPdf(send,file,controller.signal,next=>{if (!controller.signal.aborted) setJob(next)},intent)
      setJob(next)
    } catch(e) {
      setJob(undefined)
      if (!controller.signal.aborted) setError(message(e))
    } finally {
      setImporting(false)
      pending.current=null
    }
  }
  const drop=useFileDrop(file=>void pick(file),busy||importing)
  useEffect(()=>{
    if(initialFile)void pick(initialFile)
  },[initialFile])
  const cancel=()=>{
    if (importing) pending.current?.abort()
    else if (id) void run(()=>send({command:'cancel',id}))
  }
  const reopen=()=>id && run(()=>send({command:'reopen',id,newId:crypto.randomUUID(),intent:compact}))
  const rescan=()=>id&&run(async()=>{
    const copy=await reopenForScan(send,id,compact)
    if(!job?.rescan)scanOrigin.current=id
    return copy
  })
  const original=job?.rescan&&scanOrigin.current
  const empty=!job && !importing
  const chatFallback=!!(chat&&compact&&job&&!job.rescan&&job.received===job.size&&job.state!=='uploading'&&
    (job.state==='failed'||job.state==='cancelled'||job.state==='interrupted'))
  const inChatBook=!!(chat&&compact&&(job?.state==='ready'||chatFallback))
  const hideOuterBack=inChatBook&&!!composerCtx?.subpage
  const requestBack=()=>{
    if(original){void run(()=>send({command:'get',id:original}));return}
    if(inChatBook&&composerCtx?.hasContext)setConfirmLeave('back')
    else back()
  }
  const requestReset=()=>{if(inChatBook&&composerCtx?.hasContext)setConfirmLeave('reset');else reset()}
  return <div className="library scroll ed-view"><div className="wrap">
    <header className="row spread">
      <HomeButton disabled={busy||importing&&!job||!!(inChatBook&&composerCtx?.editing)} onClick={home??back}/>
      {home?!hideOuterBack&&<button className="quiet" disabled={busy||importing||!!(inChatBook&&composerCtx?.editing)} onClick={requestBack}>← {original?'返回原稿':backLabel}</button>:<small>本机处理</small>}
    </header>
    {confirmLeave&&inChatBook&&<div className="flow-hint stack q-leave-guard" role="alert">
      <b>{confirmLeave==='reset'?'确认更换当前 PDF？':'确认返回导入页？'}</b>
      <small>当前页面已选定的底稿、参考材料或未完成编辑将从本页清空（项目目录内已保存的文件不受影响）。</small>
      <div className="flow-actions">
        <button type="button" className="primary" onClick={()=>setConfirmLeave(undefined)}>继续留在当前页</button>
        <button type="button" disabled={composerCtx?.editing} onClick={()=>{
          const act=confirmLeave
          setConfirmLeave(undefined)
          if(act==='reset')reset()
          else back()
        }}>确认离开并清空当前页面选择</button>
      </div>
    </div>}
    {!(chat&&compact&&job?.state==='ready')&&<div className="ed-head">
      <h1>{job?.rescan?'重新扫描':'导入 PDF'}</h1>
      {!compact&&<p>提取文字层，或用已加载的识别器处理扫描页。</p>}
    </div>}
    {error && <p className="ed-error" role="alert">{error}</p>}
    {job?.paper&&!hideOuterBack&&<small className="ed-paper" role="status">
      {job.paper.notice??(job.paper.source?'PDF 和原始 TeX 已保存到「源文件」':'PDF 已保存到「源文件」')}
    </small>}
    {empty&&busy?<p role="status">正在打开项目…</p>:empty ? <>
      <div className={'ed-drop'+(drop.over?' dragging':'')} {...drop.events}>
        {drop.problem&&<small role="alert">{drop.problem}</small>}
        <input hidden type="file" accept=".pdf,application/pdf" ref={fileInput} aria-label="中文 PDF 文件"
          onChange={e=>{void pick(e.currentTarget.files?.[0]);e.currentTarget.value=''}}/>
        <FileMark/>
        <h2>将 PDF 拖到这里</h2>
        <p>支持文字版和扫描件，最大 1 GiB</p>
        <button className="primary" disabled={busy} onClick={()=>fileInput.current?.click()}>选择 PDF</button>
      </div>
      {!compact&&<div className="ed-help"><b>原件保持不变</b><p>本机保存原件副本和提取记录。</p></div>}
      {!!history.length && <section className="ed-recent">
        <h2>最近的提取</h2>
        {history.map(row=><button key={row.id} disabled={busy} onClick={()=>run(()=>send({command:'get',id:row.id}))}>
          <span>{row.title || row.name}<small>{new Date(row.updated).toLocaleString('zh-CN',{hour12:false})}</small></span>
          <small>{row.rescan?'重扫 · ':''}{compact&&row.state==='done'?'复用':stateText[row.state]}　›</small></button>)}
      </section>}
    </> : !importing&&job?.state==='uploading'&&job.received===job.size ? <div className="stack">
      <b>{job.name}</b>
      <button className="primary" disabled={busy} onClick={()=>void run(()=>send({command:'inspect',id:job.id}))}>继续检查 PDF</button>
      <button disabled={busy} onClick={cancel}>取消导入</button>
    </div> : importing || state==='uploading' || working(job) ? <Progress job={job} cancel={cancel}/> :
      job?.state==='ready' ? <EditionForm key={job.id} {...{compact,tools,demo,chat}} job={job} busy={busy} onRescan={rescan} returnToChecks={scanOrigin.current===job.id}
        context={composerCtx} onContextChange={setComposerCtx}
        preserved={form.current?.id===job.id?form.current.copy:undefined}
        refresh={copy=>void run(async()=>{
          const refreshed=await send({command:'refresh',id:job.id})
          form.current={id:job.id,copy}
          return refreshed
        })}
        start={options=>{advancing.current=job.id;return run(()=>send({command:'start',id:job.id,options,
          next:compact==='quick'&&demo&&!chat?undefined:compact}))}} reset={requestReset}/> :
      job?.state==='done'&&compact?<section className="stack">
        <h2>{job.options?.title}</h2>
        {job.rescan?<><b>重扫完成 · {job.result?.ocr} 页</b>
          <small>新提取稿已另存。原稿和译文未被替换。</small>
          {job.result?.preview&&<details className="ed-summary"><summary>查看提取文字</summary><p>{job.result.preview}</p></details>}
          {!!job.result?.preservedPages?.length&&<small>仅保留原图的页码 · {job.result.preservedPages.join('、')}</small>}
          {job.result?.issues.map((issue,i)=><small key={i}>{issue}</small>)}
        </>:<small>已提取 {job.result?.pages} 页　·　复用时无需再次识别</small>}
        {job.handoffError&&<p role="alert">{job.handoffError}</p>}
        {job.project&&job.next===compact&&openProject&&<button className="primary" disabled={busy}
          onClick={()=>void openProject(job.project!).catch(e=>setError(message(e)))}>{job.rescan?'打开新提取稿':compact==='quick'?'继续翻译':'继续排版'}</button>}
        {styleBook&&(!job.rescan||!job.project||job.next!==compact||!openProject)&&<button className={job.project&&job.next===compact?'':'primary'} disabled={busy} onClick={()=>void enter(job.id)}>
          {compact==='quick'?'使用提取稿':'使用原文排版'}</button>}
        {styleBook&&<button disabled={busy} onClick={reopen}>用这份 PDF 重新选页</button>}
      </section>:
      job?.state==='done' ? <Completed styleBook={styleBook?enter:undefined} reopen={reopen} busy={busy} job={job} reset={reset}/> :
      <div className="stack">
        <b>{job?.name}</b>
        <p role={job?.error?'alert':'status'}>{job?.error || (job?.state==='uploading'?'文件未导入完毕，请重新选择。':'已取消本次任务。')}</p>
        {chatFallback&&chat&&compact&&job&&
          <BookComposer key={job.id} initial={scanOrigin.current===job.id?'checks':undefined} session={chat} mode={compact} source={{kind:'pdf',id:job.id}} disabled={busy} onRescan={rescan} onContextChange={setComposerCtx}/>}
        {job && job.received===job.size && job.state!=='uploading' &&
          <button className="primary" disabled={busy||composerCtx?.editing} onClick={job.rescan?rescan:reopen}>{job.rescan?'重新选择工具和页码':'用这份 PDF 重新选页'}</button>}
        <button disabled={busy||composerCtx?.editing} onClick={job?.rescan?requestBack:reset}>{job?.rescan?'退出重扫':'重新选择'}</button>
      </div>}
  </div></div>
}
