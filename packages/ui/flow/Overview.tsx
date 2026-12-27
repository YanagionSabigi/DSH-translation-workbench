import React,{useState} from 'react'
import {useBook} from './shell.tsx'
import {Trial,TrialPicker,ContinueBook,rangeLabel} from './Trial.tsx'
import {Delivery} from './Delivery.tsx'
import {RunStatus} from './Plan.tsx'

export function Launch(){
  const {p,commit,busy}=useBook()
  return <button className="primary" disabled={busy||!p.configured&&p.ready!==p.total}
    title={p.live&&p.ready!==p.total?'采用当前词表，连续初翻并由 AI 排版。模型调用可能产生费用。':undefined}
    onClick={()=>void commit({command:'launch',digest:p.termSummary.digest},'overview')}>
    {p.ready===p.total?'查看译稿':'直接翻译'}</button>
}

type ProgressProps={pause?:React.ReactNode}
function Prepare({pause}:ProgressProps){
  const {p,commit,go,busy}=useBook()
  const terms=p.termSummary
  const reflow=p.mode==='reflow'
  const running=p.run?.status==='running'
  const stopped=p.run?.scope.role==='extract'&&p.run.status!=='done'&&!running
  if(running)return <div className="quick-summary">
    <div className="row spread"><h2>{p.live?'正在提取术语':'演示 · 提取术语'}</h2>{pause}</div>
    <progress aria-label="提取术语进度" value={p.run!.completed} max={p.run!.total}/>
    <small role="status">已找到 {terms.total} 项，含 {terms.names} 个人名</small>
  </div>
  if(!p.confirmed)return <div className="quick-summary stack">
    <h2>{p.chapters.length} 章　·　{p.total} 个单元</h2>
    <small>{reflow?'仅使用现有书稿。':p.live?(p.modelName||'会话模型')+' 将提取术语和人名，可能产生费用。':'演示环境仅内置样书能运行初翻。'}</small>
    {(p.configured||reflow)?<button className="primary" disabled={busy} onClick={()=>void commit({command:'prepare'})}>
      {reflow?'继续排版':'生成术语表'}</button>:
      <p role="alert">{p.live?'模型尚未配置。请在宿主设置模型后重新打开书稿。':'请从实机入口打开这份书稿。'}</p>}
    {!reflow&&p.live&&<button className="quiet" onClick={()=>go('rules')}>查看或修改提示词</button>}
  </div>
  return <div className="stack">
    {stopped&&<><RunStatus/><button disabled={busy} onClick={()=>void commit({command:'prepare'})}>继续生成词表</button></>}
    <div className="quick-summary stack">
      <div><h2>{stopped?'已提取部分术语':p.ready===p.total?'译稿已导入':'术语表已就绪'}</h2>
        <p>{terms.total-terms.names} 个术语　·　{terms.names} 个人名</p></div>
      <div className="flow-actions"><button onClick={()=>go('terms')}>审阅术语表</button><Launch/></div>
      <TrialPicker/>
    </div>
  </div>
}

function Translation({pause}:ProgressProps){
  const {p,go,commit,busy}=useBook()
  const running=p.run?.status==='running'
  const pages=p.run?.scope.role==='translate'?p.run.scope.pages:undefined
  const progress=p.translation??{ready:p.ready,total:p.total}
  return <div className="quick-summary stack">
    <div className="row spread"><h2>{pages?(running?'正在试译':'继续试译')+' · '+rangeLabel(pages):
        running?'正在初翻':p.pending?'已有初译候选':'继续整书初翻'}</h2>{pause}</div>
    <progress aria-label="初翻进度" max={progress.total||1} value={progress.ready}/>
    <small role="status">已译 {progress.ready} / {progress.total} 段</small>
    {!running&&<>
      <RunStatus/>
      {!!p.pending?<button className="primary" onClick={()=>go('translate')}>查看上个版本的初译候选</button>:
        pages?<button className="primary" disabled={busy||!p.configured}
          onClick={()=>void commit({command:'launch',pages,digest:p.termSummary.digest})}>继续试译并排版</button>:
        <ContinueBook label="继续未完成的初翻"/>}
      {pages&&<ContinueBook secondary/>}
      <TrialPicker/>
    </>}
  </div>
}

export function Overview({pause}:ProgressProps){
  const {p}=useBook()
  const [whole,show]=useState(false)
  const ready=p.confirmed&&(p.locked||p.mode==='reflow')
  const running=p.run?.status==='running'
  return <div className="stack quick">
    {!ready?<Prepare pause={pause}/>:p.trial&&!whole?<Trial key={p.revision} onComplete={()=>show(true)}/>:p.ready!==p.total?<Translation pause={pause}/>:running?
      <div className="quick-summary"><h2>正在校润</h2><progress max={p.run!.total} value={p.run!.completed}/></div>:<Delivery key={p.revision}/>}
  </div>
}
