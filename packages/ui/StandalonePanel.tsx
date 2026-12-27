import {HomeButton} from './HomeButton.tsx'
import {panelFileEvents} from './file-drop.ts'
import React, {useEffect, useRef, useState} from 'react'
import type {Catalog, View, Workbench} from '../contracts/model.ts'
import {isAudit,labels,type Operation} from '../contracts/agents.ts'
import {FeedbackArea} from './agents/FeedbackArea.tsx'
import {Prompts} from './agents/Prompts.tsx'
import {PlanForm,feedbackNotes,scopeFor} from './agents/PlanForm.tsx'
import {Home,type OpenProject} from './StandaloneHome.tsx'
import {getLocal,setLocal} from './session-storage.ts'
import {Paragraphs, type Write} from './Reader.tsx'
import {History, Proposals} from './Proposals.tsx'
import {jobNotice, states} from './reading.ts'
import {submit} from './submission.ts'
import {proofCopy} from './studio/example.ts'
import {Studio} from './studio/Studio.tsx'
import type {Starter} from './studio/Forms.tsx'
import {styles} from './styles.ts'

const tabs = ['翻译','阅读批注','审校表','提示词','记录'] as const
type Tab = typeof tabs[number]
type Props = {client:Workbench,sessionId:string,active:boolean}
const explain = (error:unknown) => error instanceof Error ? error.message : '操作未完成，请刷新重试。'

export function WorkbenchPanel(props:Props) {
  return <SessionPanel key={props.sessionId} {...props}/>
}

function SessionPanel({client,sessionId,active}: Props) {
  const [catalog,setCatalog] = useState<Catalog>()
  const [studio,openStudio]=useState<Starter>()
  const [project,setProject] = useState<View>()
  const [tab,setTab] = useState<Tab>('翻译')
  const [preview,show] = useState<Operation>()
  const [noteIds,setNoteIds]=useState<string[]>()
  const [unsaved,mark]=useState(false)
  const [confirm,ask]=useState(false)
  const [error,setError] = useState('')
  const [saving,setBusy] = useState(false)
  const [needsRefresh,setNeedsRefresh] = useState(false)
  const busy = saving || needsRefresh
  const [full,setFull] = useState(false)
  const [reload,retry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const lock = useRef(false)
  const activeKey = (c:Catalog) => 'project:'+sessionId+':'+c.capabilities.executor

  useEffect(()=>{
    let current = true
    setError('')
    client.catalog().then(async c=>{
      if (!current) return
      const key = getLocal(activeKey(c)) || project?.project_id
      if(key && c.projects.some(p=>p.project_id===key)){
        const last = await client.open(key)
        if (current) setProject(last)
      }
      if (current) {setCatalog(c);setNeedsRefresh(false)}
    }).catch(e=>{if(current)setError(explain(e))})
    return ()=>{current=false}
  }, [client,sessionId,reload])
  useEffect(()=>{
    const sync = ()=>setFull(document.fullscreenElement===root.current)
    document.addEventListener('fullscreenchange',sync)
    return ()=>document.removeEventListener('fullscreenchange',sync)
  },[])
  const running = project?.jobs.find(j=>j.state==='running'||j.state==='cancelling')
  useEffect(()=>{
    if(!active || !project || needsRefresh) return
    let current = true
    const id = project.project_id
    const read = async ()=>{
      try {
        const next = await client.open(id)
        if(current) setProject(previous => previous?.project_id===id &&
          (next.project_revision>previous.project_revision || next.events.length>previous.events.length) ? next : previous)
      } catch(e) {if(current) setError(explain(e))}
    }
    void read()
    const timer = setInterval(read,running ? 900 : 8000)
    return ()=>{current=false;clearInterval(timer)}
  },[active,client,project?.project_id,!!running,needsRefresh])

  function navigate(to:Tab) {
    setTab(to)
    ask(false)
    setNoteIds(undefined)
    show(undefined)
    if(!needsRefresh) setError('')
    root.current?.querySelector('.scroll')?.scrollTo(0,0)
  }
  async function perform(fn:()=>Promise<void>) {
    if(lock.current || needsRefresh) return false
    lock.current = true
    setError('')
    setBusy(true)
    try {await fn();return true}
    catch (e) {setError(explain(e));return false}
    finally {lock.current=false;setBusy(false)}
  }
  const open:OpenProject = start => {void perform(async()=>{
    const view = await start()
    setLocal(activeKey(catalog!),view.project_id)
    setProject(view)
    navigate('翻译')
  })}
  const write: Write = intent => perform(async()=>{
    const project_id = project!.project_id
    const view = await submit(client,activeKey(catalog!),project_id,intent)
    if (intent.command==='execute') navigate(intent.request.operation==='translate'?'翻译':'审校表')
    if (view) {
      setProject(previous=>previous && previous.project_revision>view.project_revision ? previous : view)
    } else {
      setNeedsRefresh(true)
      setError('操作已提交，页面刷新失败。请重新加载并核对记录。')
    }
  })
  const home = () => perform(async()=>{
    const next = await client.catalog()
    setLocal(activeKey(next),'')
    setProject(undefined)
    mark(false)
    setCatalog(next)
    navigate('翻译')
  })

  const widen=async()=>{
    try {if(full)await document.exitFullscreen();else await root.current?.requestFullscreen()}
    catch {setError('当前浏览器限制全屏，可使用宿主右上角的全屏按钮。')}
  }
  const screen = (p: View,c:Catalog) => {
    const empty = p.segments.filter(s=>s.target_version===0 && !p.candidates.some(x=>x.base.segment_id===s.segment_id&&x.status==='pending'))
    const stale = p.segments.filter(s=>s.target_state==='stale').length
    const draft = p.segments.filter(s=>s.target_version>0).length
    const notes = p.annotations.filter(a=>a.status==='open')
    const inbound=feedbackNotes(p)
    const launch=(role:Operation,selected?:string[])=>{
      navigate(role==='translate'?'翻译':'阅读批注')
      setNoteIds(selected)
      show(role)
    }
    const available = c.capabilities.translation==='configured'||(c.capabilities.translation==='demo'&&p.kind==='demo')
    const proposals = p.proposals.filter(q=>['proposed','approved'].includes(q.status))
    const last = p.jobs.at(-1)
    const canRun=(role:Operation)=>!running&&scopeFor(p,role).length>0
    const parts = {p,busy,write}
    return <>
      <header className="projectHead">
        <div className="row">
          <HomeButton disabled={busy} onClick={()=>unsaved?ask(true):home()}/>
          <div className="headTitle"><h1>{p.name}</h1><small>{p.kind==='demo'?'样例 · ':''}{p.segments.length} 段</small></div>
          <span className="mode">{c.capabilities.executor==='fixture'?'本地演示':available?'DSH 实机':'未配置模型'}</span>
          <button className="quiet icon" title={full?'退出宽屏':'宽屏阅读'} aria-label={full?'退出宽屏':'宽屏阅读'}
            onClick={widen}>
            <svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round">
              <path d={full?'M1 6h5V1m8 0v5h5M1 14h5v5m8 0v-5h5':'M2 7V2h5m6 0h5v5M2 13v5h5m6 0h5v-5'}/>
            </svg>
          </button>
        </div>
        <nav aria-label="工作台导航">{tabs.map(label=><button key={label} aria-pressed={label===tab} disabled={busy} onClick={()=>navigate(label)}>
          {label}{label==='审校表' && proposals.length>0 && <span>{proposals.length}</span>}
        </button>)}</nav>
      </header>
      <div className="scroll"><div className="wrap">
        {confirm&&<div className="notice stack" role="alert">
          有尚未保存的项目提示词。返回首页将放弃本次编辑。
          <div className="row end wrapRow"><button onClick={()=>navigate('提示词')}>继续编辑</button>
            <button onClick={home}>放弃并返回</button></div></div>}
        {running && <section className="status row spread" role="status">
          <span>{labels[running.plan.request.operation]} · {states[running.state]}　{running.plan.base.length} 段</span>
          <button disabled={busy||running.state==='cancelling'} onClick={()=>write({command:'cancel',job_id:running.job_id,
            expected_version:running.version,epoch:running.epoch})}>取消任务</button>
        </section>}
        {!running && last && tab!=='记录' && last.state!=='succeeded' && <div className="notice">
          <b>{states[last.state]}</b>　{last.error ? jobNotice(last.error):last.state==='partial'?'已保留冲突段落的当前版本。':'旧结果不会写入当前稿。'}
          <button className="quiet" onClick={()=>navigate('记录')}>查看记录</button></div>}
        {preview&&unsaved&&<div className="notice row spread wrapRow">
          <span>本次使用已保存的提示词作为起点。尚未保存的修改不会发送。</span>
          <button className="quiet" onClick={()=>navigate('提示词')}>回到提示词</button>
        </div>}
        {preview && <PlanForm key={preview} {...parts} canExecute={available||c.capabilities.executor==='fixture'&&isAudit(preview)}
          client={client} operation={preview} noteIds={noteIds} close={()=>show(undefined)}/>}
        {(tab==='提示词'||unsaved)&&<div hidden={tab!=='提示词'}>
          <Prompts {...parts} mark={mark} launch={launch} canRun={canRun}/>
        </div>}
        {!preview && tab==='翻译' && <>
          <div className="row spread wrapRow toolbar"><div>
            <div className="eyebrow">英文 → 简体中文　·　{p.prompt_versions?.length?'提示词 v'+p.prompt_versions.length:'默认提示词'}</div>
            <h2>{stale?stale+' 段需复核':draft===p.segments.length?'初稿已就绪':empty.length?'初译':'核对初译候选'}</h2>
            <small>已有译稿 {draft} / {p.segments.length} 段</small>
          </div>
          {!running && (empty.length ? <button className="primary" disabled={(!available&&!client.studio)||busy} onClick={()=>launch('translate')}>预览初译任务</button> :
            draft===p.segments.length && <button className="primary" onClick={()=>navigate('阅读批注')}>阅读批注 →</button>)}
          </div>
          {!available && <p className="notice">{client.studio?'可预览规则和提示词，执行翻译需要配置模型。':'当前仅可阅读、批注和编辑。请在已配置模型的真实模式下翻译。'}</p>}
        </>}
        {!preview&&tab==='阅读批注'&&<>
          <div className="row spread wrapRow toolbar"><div><h2>原译对照</h2>
            <small>{notes.length} 条待处理批注 · {draft} 段已有译稿</small></div>
            <button disabled={!canRun('propose_revision')||busy||(!available&&!client.studio)} onClick={()=>launch('propose_revision')}>预览校润任务</button>
          </div>
          <div className="row wrapRow review-actions">
            <button disabled={!canRun('check_rules')||busy} onClick={()=>launch('check_rules')}>预览规格检查</button>
            <button className="primary" disabled={!inbound.length||busy||!!running} onClick={()=>launch('review_feedback')}>预览反馈审校</button>
          </div>
          <FeedbackArea {...parts} busy={busy||!!running} review={ids=>launch('review_feedback',ids)}/>
        </>}
        {client.studio&&!preview&&(tab==='翻译'||tab==='阅读批注')&&<div className="s-editionbar">
          <button disabled={busy} onClick={()=>openStudio({title:p.name,text:proofCopy(p.project_id,p.segments.map(s=>s.source_text).join('\n\n'))})}>试排原文</button>
          <button disabled={busy||stale>0||draft!==p.segments.length}
            onClick={()=>openStudio({title:p.name,text:proofCopy(p.project_id,p.segments.map(s=>s.target_text).join('\n\n'))})}>试排译稿</button>
        </div>}
        {(tab==='翻译'||tab==='阅读批注') && <Paragraphs {...parts} scope={activeKey(c)} reading={tab==='阅读批注'}/>}
        {tab==='审校表' && <>
          <div className="toolbar"><h2>审校表</h2><p>批准后需单独应用，拒绝会保留当前文字。</p></div>
          {!p.proposals.length && !p.jobs.some(j=>j.findings?.length) && !running && <div className="empty">
            <h2>暂无审校结果</h2><p>请到「阅读批注」选择校润、规格检查或反馈审校。</p>
            <button onClick={()=>navigate('阅读批注')}>去阅读批注</button>
          </div>}
          <Proposals {...parts}/>
        </>}
        {tab==='记录' && <History p={p}/>}
      </div></div>
    </>
  }
  return <div className="dwt" ref={root} lang="zh-CN" {...panelFileEvents}>
    <style>{styles}</style>
    {error && <div className="error row spread" role="alert"><span>{error}</span>
      <button onClick={()=>retry(reload+1)}>重新加载</button></div>}
    {studio&&client.studio&&<Studio initial={studio} send={client.studio} publish={client.publication}
      back={()=>openStudio(undefined)} full={full} widen={widen}/>}
    {catalog&&project&&<div style={{display:studio?'none':'contents'}}>{screen(project,catalog)}</div>}
    {catalog&&!project&&!studio&&<Home {...{client,catalog,busy,open,full,widen}}
      studio={client.studio?(edition)=>openStudio({edition}):undefined}/>}
    {!catalog&&!error&&<p className="loading">正在打开工作台…</p>}
  </div>
}
