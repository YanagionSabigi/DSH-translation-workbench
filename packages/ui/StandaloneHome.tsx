/* Standalone reader and studio regression fixture. Never mounted by the session workbench. */
import React, {useState} from 'react'
import type {Catalog, View, Workbench} from '../contracts/model.ts'
import {Bookplate,Editions} from './BookArt.tsx'
import {Emblem} from './Home.tsx'
import {Guide} from './home/Guide.tsx'
import {getLocal,setLocal} from './session-storage.ts'
import {LoadedTools} from './LoadedTools.tsx'
import {ModePicker,type Entry} from './flow/Start.tsx'
import {Desk} from './flow/Desk.tsx'
import {Publication} from './Publication.tsx'
import type {Init} from '../contracts/index.ts'

const steps = [
  ['选择用途','PDF 可在本机转成原文 EPUB。若要翻译或批注，从下方的文本项目开始。'],
  ['创建项目','输入项目名，粘贴一至五段原文。项目单独存放，可随时重新打开。'],
  ['确认预设','demo-v1 保留人名、链接与公式标记，演示中文标点规则。'],
  ['试读样例','五段英文样例含数学公式、重复句、脚注和图位，独立于你的书稿。'],
  ['开始翻译','先预览任务，再执行。采纳初稿后可以划线、批注和审核提案。'],
]

const bookSteps = [
  ['选择模式','翻译在词表处停一次。排版可以沿用原文或现有译稿。'],
  ['导入书稿','文字 PDF 直接提取，扫描页可选本机 MinerU。可从主页继续上次的项目。'],
  ['采用词表','推荐译名已选好。可先查看术语和人名，或直接点「直接翻译」。'],
  ['选页试译','词表就绪后可选 PDF 页码试译，先看排版后的 EPUB。继续翻译全书时会复用已有译文。'],
  ['继续修改','可以直接下载整书，或调整版式、封面。校润会核对双语稿和术语，有整书批注时一起参考。'],
]

export type OpenProject = (start:() => Promise<View>) => void
export function Home({client, catalog, busy, open, studio,widen=()=>{},full=false}: {
  client: Workbench, catalog:Catalog, busy:boolean, open:OpenProject,full?:boolean,widen?:()=>void, studio?:(id?:string)=>void,
}) {
  const [entry,select]=useState<Entry>()
  const [step, setStep] = useState(() => client.flow||getLocal('guided') ? -1 : 0)
  const [publishing,setPublishing] = useState(false)
  const [create, setCreate] = useState(false)
  const [name, setName] = useState('')
  const [source, setSource] = useState('')
  const [newId] = useState(() => crypto.randomUUID())
  const paragraphs = source.trim().split(/\r?\n[ \t]*\r?\n+/).filter(s => s.trim())
  const {capabilities:c, projects} = catalog
  const unavailable = (catalog as Catalog & {unavailable?:string[]}).unavailable ?? []
  const demo = c.executor === 'fixture'
  const closeGuide = () => {setLocal('guided','yes'); setStep(-1)}
  const init = (input:Init) => {closeGuide(); open(() => client.init(input))}
  const flow=client.studio&&client.publication&&client.flow
  const tour=flow?bookSteps:steps
  const settings=React.useRef<HTMLDetailsElement>(null)
  function openTools(){
    closeGuide()
    const panel=settings.current
    if(!panel)return
    panel.open=true
    requestAnimationFrame(()=>{
      panel.querySelector('summary')?.focus({preventScroll:true})
      panel.scrollIntoView({block:'start'})
    })
  }
  if(entry&&flow&&client.studio&&client.publication)return <Desk send={flow} publish={client.publication} studio={client.studio}
    entry={entry} chat={client.session} demo={demo} tools={client.tools} back={()=>select(undefined)} {...{full,widen}}/>
  if (publishing && client.publication) return <Publication styleBook={studio} send={client.publication} back={()=>setPublishing(false)}/>
  const examples=<div className="stack">
      {create ? <form className="stack" onSubmit={e=>{e.preventDefault();init({kind:'text',project_id:newId,name,paragraphs})}}>
        <h2>新建文本项目</h2>
        <label>项目名称<input value={name} maxLength={80} autoFocus onChange={e=>setName(e.target.value)} placeholder="例如，代数学第一节"/></label>
        <label>英文原文<textarea rows={9} value={source} onChange={e=>setSource(e.target.value)} placeholder="段落之间留一空行"/></label>
        <small>当前 {paragraphs.length} 段 · 支持 1–5 段，每段最多 12,000 个字符。</small>
        <div className="row end"><button type="button" onClick={()=>setCreate(false)}>取消</button>
          <button className="primary" disabled={busy || !name.trim() || !paragraphs.length || paragraphs.length>5 || paragraphs.some(s=>s.length>12000)}>创建并打开</button>
        </div>
      </form> : <>
        {!flow&&client.publication &&
          <section className="book">
            <div className="bookText">
              <div className="eyebrow">原文转换　/　本机处理</div>
              <h1>制作电子书</h1>
              <p>文字版或扫描件 · 可先试做几页</p>
              <button className="primary" disabled={busy} onClick={()=>{closeGuide();setPublishing(true)}}>
                PDF 转 EPUB<span aria-hidden="true">→</span>
              </button>
            </div><Bookplate chinese/>
          </section>}
        <button className="agent-invite" disabled={busy} aria-label="打开审校样例"
          onClick={()=>init({kind:'demo',sample:'review'})}>
          <span><small>潮汐笔记　/　双语样例</small><strong>提示词与审校</strong>
            <span>四个角色 · 读者反馈 · 原译对照</span><b>打开审校样例　→</b></span>
          <svg aria-hidden="true" viewBox="0 0 150 115" fill="none">
            <g transform="rotate(9 95 58)"><rect x="56" y="10" width="74" height="94" rx="2" fill="#ccc7b4"/>
              <rect x="58" y="9" width="74" height="94" rx="2" fill="#fffdf8" stroke="#e0d7c2"/></g>
            <g transform="rotate(-7 60 55)"><rect x="26" y="8" width="78" height="98" rx="2" fill="#fffdf9" stroke="#dcd4bf"/>
              <path d="M38 23h34m-34 5h18" stroke="#274745" strokeWidth="2"/>
              <path d="M38 45h53m-53 9h47m-47 9h53m-53 9h39m-39 14h44" stroke="#9faaa6" strokeWidth="1.35"/>
              <path d="M47 45h35" stroke="#b05036" strokeWidth="5" opacity=".35"/><path d="M46 45h37" stroke="#a83923"/>
              <path d="M54 65h38" stroke="#14816d" strokeWidth="2"/></g>
            <circle cx="109" cy="80" r="16" fill="#186456"/><path d="m101 80 5 5 10-11" stroke="white" strokeWidth="2.5"/>
          </svg></button>
        {studio&&<button className="s-invite" aria-label="规则与排版" disabled={busy}
          onClick={()=>{closeGuide();studio()}}>
          <span className="s-invite-text"><small>试排工作区</small><strong>预设样书试排</strong>
            <span>人名 · 标点 · 封面 · TeX</span></span>
          <Editions/><span className="s-dir">→</span>
        </button>}
        {client.publication ? <>
          <div className="row spread wrapRow">
            <div><h2>群与交换性</h2><small>英译中　·　抽象代数样例</small></div>
            <button disabled={busy} onClick={()=>init({kind:'demo'})}>打开五段样例</button>
          </div>
        </> : <section className="book">
          <div className="bookText"><div className="eyebrow">内置样例　/　抽象代数</div>
            <h1>群与交换性</h1><p>英文 → 简体中文　·　5 段</p>
            <button className="primary" disabled={busy} onClick={()=>init({kind:'demo'})}>打开五段样例<span aria-hidden="true">→</span></button>
          </div><Bookplate/>
        </section>}
        <div className="row spread"><h2>文本项目</h2>
          <button onClick={()=>{closeGuide();setCreate(true)}} disabled={busy}><span aria-hidden="true">＋</span>新建文本项目</button></div>
        <div className="projectList">
          {projects.filter(p=>p.kind === 'text').map(p=><button key={p.project_id} disabled={busy} onClick={()=>open(()=>client.open(p.project_id))}>
            <Emblem/><span>{p.name}</span><small>›</small></button>)}
          {!projects.some(p=>p.kind === 'text') && <p>粘贴原文创建第一个项目，或先试读上方样例。</p>}
          {!!unavailable.length && <p role="alert">{unavailable.length} 个项目暂时无法打开。请核对本地文件后重新启动工作台。</p>}
        </div>
      </>}
        </div>
  return <div className="library scroll">
    <div className="wrap">
      <header className="row spread">
        <div className="row brand"><Emblem/>翻译工作台</div>
        <button className="quiet" aria-haspopup={flow&&client.session?'dialog':undefined} onClick={()=>{setCreate(false);setStep(0)}}>使用引导</button>
      </header>
      {step >= 0 && flow && client.session ? <Guide session={client.session} close={closeGuide} settings={client.tools?openTools:undefined}/> :
        step >= 0 && <section className="guide">
        <div className="row spread"><b>使用引导　{step + 1} / {tour.length}</b><button className="quiet" onClick={closeGuide}>跳过</button></div>
        <div className="steps">{tour.map(([label],i)=><button key={label} aria-label={label}
          className={i <= step ? 'on' : ''} onClick={()=>setStep(i)}/>)}</div>
        <h2>{tour[step][0]}</h2><p>{flow?tour[step][1]:studio&&step===0?
          '扫描书请先在「已加载工具」设置本机 MinerU，再选择 PDF。':
          studio&&step===2?'预设可以只套用规则或只套用版式。保存后，在初译或校润预览中选择本次翻译规则。':tour[step][1]}</p>
        <div className="row end">{step>0 && <button className="quiet" onClick={()=>setStep(step-1)}>上一步</button>}
          <button onClick={()=>step === tour.length-1 ? closeGuide() : setStep(step+1)}>{step === tour.length-1 ? '完成引导':'下一步'}</button>
        </div>
      </section>}
      {flow&&!create&&<ModePicker send={flow} session={client.session} publish={client.publication!} open={e=>{closeGuide();select(e)}}/>}
      {!flow&&examples}
      <details className="flow-settings" ref={settings} open={!flow||undefined}>
      <summary hidden={!flow}>设置与接口</summary>
      {client.tools && !create && <LoadedTools home={!!flow} send={client.tools} session={client.session}/>}
      {flow&&examples}
      </details>
    </div></div>
}
