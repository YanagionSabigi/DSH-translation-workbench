import React,{useEffect,useState} from 'react'
import {editionDetails} from '../../contracts/flow.ts'
import type {Design,Download,StudioJob} from '../../contracts/studio.ts'
import {LayoutReceipt} from './LayoutReceipt.tsx'
import {saveAs,retrieve} from '../studio/transfer.ts'
import {verifiedBlob} from '../verified-blob.ts'
import {useBook,explain} from './shell.tsx'

export function Cache(){
  const {p,base,send,task,busy,notice}=useBook()
  const [progress,show]=useState('')
  async function save(){
    const read=(offset:number)=>send({command:'cache',...base,offset})
    show('准备缓存…')
    try{
      const first=await read(0)
      const bytes=await verifiedBlob(offset=>offset?read(offset):Promise.resolve(first),first,new AbortController().signal,
        pct=>show('下载 '+pct+'%'),96*1024*1024)
      saveAs(new Blob([bytes],{type:'application/json'}),'cache.json')
    }finally{show('')}
  }
  const images=!!(p.formats.figures||p.details.cover)
  return <div className="stack q-cache">
    <div className="flow-actions">
      <button disabled={busy} onClick={()=>void task(save)}>{progress||'下载双语缓存'}</button>
      <button className="quiet" disabled={busy} onClick={()=>void task(async()=>{
        await navigator.clipboard.writeText(p.cacheFolder)
        notice('已复制工作文件夹路径，可粘贴到资源管理器。')
      })}>复制工作文件夹路径</button>
    </div>
    {images&&<small>这本书含图片。移到别处时请复制整个工作文件夹。</small>}
    {p.cacheIssue&&<small role="status">{p.cacheIssue}</small>}
    {!p.cache&&<small role="alert">缓存未更新，书稿仍在。可重新下载，或检查项目目录空间。</small>}
  </div>
}
const copies={current:'当前稿',initial:'初译稿',source:'原文'}
const formats={epub:'EPUB',pdf:'PDF',tex:'LaTeX'} as const
type Format=keyof typeof formats
function Options(){
  const {p,go}=useBook()
  return <div className="q-options">
    <h3>{p.mode==='quick'?'不满意？还可以……':'继续调整'}</h3>
    {p.mode==='quick'&&<>
      <button onClick={()=>go('terms')}>复核一下术语表<span aria-hidden="true">→</span></button>
      <button onClick={()=>go('review')}>再跑一轮润色<span aria-hidden="true">→</span></button>
    </>}
    <button onClick={()=>go('publish')}>检查一下规则<span aria-hidden="true">→</span></button>
    <button onClick={()=>go('layout')}>调整一下排版<span aria-hidden="true">→</span></button>
    <details>
      <summary>更多操作</summary>
      <button onClick={()=>go('source')}>校对原文与公式{p.noticeCount?'（'+p.noticeCount+'）':''}<span aria-hidden="true">→</span></button>
      {p.mode==='quick'&&<button onClick={()=>go('rules')}>规则与提示词<span aria-hidden="true">→</span></button>}
      <button onClick={()=>go('read')}>阅读批注<span aria-hidden="true">→</span></button>
    </details>
  </div>
}
export function Delivery(){
  const {p,base,studio,busy,task,error,go,syncFiles}=useBook()
  const initial=p.readings.find(r=>r.id===p.initialReading)
  const current=initial?.revision===p.revision
  const automatic=initial?.copy??'current'
  const reflow=p.mode==='reflow'
  // Previous releases sometimes froze the original even when the user had
  // edited a partial translation. Prefer those edits, including on re-open.
  const revised=current&&p.initialMissing===0&&(automatic==='current'||initial?.differs)
  const [copy,choose]=useState<keyof typeof copies>(reflow?p.lastEdition?.copy??'current':current&&!revised?automatic:'current')
  const [retained,retain]=useState(p.lastEpub)
  const [local,remember]=useState<Record<string,string>>({})
  const [result,set]=useState<StudioJob>()
  const [files,keep]=useState<Record<string,string>>(p.currentFiles??{})
  const [progress,tell]=useState('')
  const last=p.lastEdition?.copy===copy?p.lastJob:undefined
  const reading=p.readings.find(r=>r.revision===p.revision&&(r.copy??'current')===copy)
  const id=local[copy]||last||reading?.job||
    files[copy+'-epub']||files[copy+'-pdf']||files[copy+'-tex']
  const job=result?.id===id?result:undefined
  const loading=!!id&&(!job||job.state==='running')
  const conflict=copy==='current'&&p.sections.some(s=>s.conflict)
  const originalOnly=reflow&&p.borrowed>0&&p.translated===0
  const fallback=copy==='source'?0:copy==='initial'?p.initialMissing:p.borrowed
  const shown=files[copy+'-epub']
  useEffect(()=>{
    if(!id)return
    let active=true,t:ReturnType<typeof setTimeout>
    const poll=async()=>{
      try{
        const next=await studio({command:'get',id})
        if(!active)return
        set(next)
        if(next.state==='done'&&next.result){
          if(next.result.files.epub&&(!p.live||next.ai))retain(next.id)
          const source=next.input.source
          if(source.kind==='flow'&&source.id===p.id&&source.revision===p.revision&&(!p.live||next.ai)){
            const bound=source.purpose==='initial'||source.purpose==='reading'&&next.id===initial?.job?automatic:source.copy??'current'
            const added=Object.fromEntries(Object.keys(next.result.files).map(k=>[bound+'-'+k,next.id]))
            keep(old=>({...old,...added}))
            if(!Object.values(p.currentFiles??{}).includes(next.id))await syncFiles()
          }
        }
        if(next.state==='running')t=setTimeout(poll,700)
      }catch(e){if(active)error(explain(e))}
    }
    void poll()
    return ()=>{active=false;clearTimeout(t)}
  },[id,studio,p.revision,p.live,p.id,initial?.job,automatic])
  const publish=async(format:Format)=>{
    const started=await task(async()=>{
      const input:Design={...editionDetails(p.details,p.terms),format,source:{kind:'flow',...base,purpose:'direct',copy}}
      const next=await studio({command:'start',id:crypto.randomUUID(),input})
      set(next);remember(old=>({...old,[copy]:next.id}))
      return true
    })
    if(started)await syncFiles()
  }
  const save=(file:Download,jobId=id)=>task(async()=>{
    if(!jobId)return
    try{
      const currentJob=await studio({command:'get',id:jobId})
      if(!currentJob.result?.files[file])throw Error(currentJob.error||'该版尚未完成排版。')
      await retrieve(studio,currentJob,file,new AbortController().signal,n=>tell('下载 '+n+'%'))
    }finally{tell('')}
  })
  return <div className="stack q-complete">
    <section className="stack">
      <h2>{reflow?job?.state==='done'&&(!p.live||job.ai)?'排版完成':'排版':current&&automatic==='initial'?'整书初译已完成':'译稿已就绪'}</h2>
      {(reflow&&!originalOnly||!reflow&&revised)&&<label className="row q-copy">排版底稿
        <select aria-label="排版底稿" value={copy} disabled={loading||busy} onChange={e=>choose(e.target.value as keyof typeof copies)}>
          {Object.entries(copies).filter(([k])=>reflow?k!=='initial'||p.initialCount:k!=='source').map(([key,name])=>
            <option key={key} value={key}>{name}</option>)}
        </select></label>}
      {!originalOnly&&fallback>0&&<small>{fallback} 段缺少{copy==='initial'?'初译':'译文'}，暂用原文。</small>}
      {p.live&&!loading&&job?.ai&&!job.ai.fullPass&&!job.ai.agent&&!job.ai.agents?.length&&!conflict&&
        <small>优先沿用旧版方案。若无法复用，输出新格式会将全书交给模型，可能计费。</small>}
      {p.live&&!loading&&!job?.ai&&!conflict&&<small>{p.modelName||'DSH 会话模型'} 将分段审读全书，设计版式。可能产生费用。</small>}
      {conflict?<button className="primary" onClick={()=>go('source')}>核对译稿中的受保护内容</button>:
        <div className="q-formats">
          {(Object.keys(formats) as Format[]).map(k=>{
            const file=files[copy+'-'+k]
            return <button key={k} className={k==='epub'?'primary':''} disabled={busy||loading}
              onClick={()=>void (file?save(k,file):publish(k))}>{file?'下载 ':'输出为 '}{formats[k]}</button>
          })}
        </div>}
      {loading&&<div className="row spread">
        <span role="status">{job?.stage==='layout'?'AI 正在设计版式 · '+(job.layoutProgress?Math.floor(100*job.layoutProgress.done/job.layoutProgress.total)+'%':job.layoutModel):'正在生成文件…'}</span>{job&&<button disabled={busy} onClick={()=>void task(async()=>set(await studio({command:'cancel',id:job.id})))}>取消排版</button>}
      </div>}
      {job?.ai&&<LayoutReceipt ai={job.ai}/>}
      {job?.state==='done'&&job.input.format==='pdf'&&!job.result?.files.pdf&&
        <p role="alert">{job.result?.issues.find(s=>/LaTeX|编译|PDF/.test(s))||'PDF 未生成。可下载 LaTeX 源码，检查本机 XeLaTeX 后重试。'}</p>}
      {job?.result?.issues.filter(x=>x.includes('未能另存')).map(x=><small key={x}>{x}</small>)}
      {!!progress&&<small role="status">{progress}</small>}
      {(job?.error||!job&&p.publicationError)&&<p role="alert">{job?.error||p.publicationError}</p>}
    </section>
    <Options/>
    <details className="q-export">
      <summary>下载工作台文件</summary>
      <div className="stack">
        <small>{p.origin}</small>
        <Cache/>
        <div className="flow-actions">
          {initial?.job&&initial.job!==shown&&(!current||retained===initial.job)&&
            <button disabled={busy} onClick={()=>void save('epub',initial.job)}>{automatic==='initial'?'下载原初译版':'下载初翻完成时的稿件'}</button>}
          {retained&&retained!==shown&&retained!==initial?.job&&
            <button disabled={busy} onClick={()=>void save('epub',retained)}>下载上一版 EPUB</button>}
          {job?.result?.files.cover&&<button disabled={busy} onClick={()=>void save('cover')}>下载封面</button>}
          {job?.result?.files.report&&<button className="quiet" disabled={busy} onClick={()=>void save('report')}>排版记录</button>}
        </div>
        {job?.result?.issues.map((x,i)=><small key={i}>{x}</small>)}
      </div>
    </details>
  </div>
}
