import React,{useEffect,useState} from 'react'
import type {ReviewFilter,ReviewItem,Scope} from '../../contracts/flow.ts'
import {categories,defaults} from '../../contracts/agents.ts'
import {Diff,PageTitle,Pager,useBook,useOffset,usePage,useDirectory} from './shell.tsx'
import {BookComposer} from './BookComposer.tsx'
import {Plan,RunStatus} from './Plan.tsx'
import {UnitRow} from './Manuscript.tsx'
import {Discussion,ReviewText,ReviewSnippet} from './ReviewMarkup.tsx'
import {Notes} from './Notes.tsx'
import {Sheet} from './Sheet.tsx'

const states={pending:'待决定',manual:'需核实',applied:'已采用',rejected:'未采用',stale:'已过期',all:'全部'}
function Polish(){
  const {chat,p,base,busy}=useBook()
  if(chat&&p.mode!=='pro')return <BookComposer session={chat} initial="polish" mode={p.mode}
    source={{kind:'book',...base}} disabled={busy} range={p.pageRange} suggested={p.suggestedTrial}
    uncertain={!!(p.run?.unknown||p.run?.earlierUnknown)}/>
  return <LocalPolish/>
}
function LocalPolish(){
  const {p,send,base,task,commit,busy,saving,dirty,notice}=useBook()
  const run=p.run
  const paused=run?.scope.role==='propose_revision'&&run.status!=='done'&&run.status!=='running'
  const [chapter,select]=useState(paused?run.scope.chapter??'':'')
  const [prompt,edit]=useState(p.roles.propose_revision)
  const [restartFrom,restart]=useState<string>()
  const resume=paused&&!run.settingsChanged&&restartFrom!==run.id&&chapter===(run.scope.chapter??'')
  const repeat=!resume&&(run?.scope.role==='propose_revision'||p.proposals>0)
  const count=p.chapters.filter(c=>!chapter||c.id===chapter).reduce((sum,c)=>sum+(resume?c.resumePolish:c.polish),0)
  const changed=prompt!==p.roles.propose_revision
  const update=(text:string)=>{edit(text);dirty(text!==p.roles.propose_revision)}
  const save=async()=>{
    if(await commit({command:'configure',details:p.details,roles:{...p.roles,propose_revision:prompt.trim()}})){
      edit(prompt.trim());restart(run?.id);notice('已保存本书校润提示词。')
    }
  }
  async function start(){
    const scope:Scope={role:'propose_revision',chapter:chapter||undefined,
      ...(resume?{resume:run.id,instruction:run.scope.instruction}:{})}
    const plan=await task(()=>send({command:'preview',...base,scope}))
    if(plan)await commit({command:'run',scope,hash:plan.hash})
  }
  if(p.mode==='reflow')return null
  if(run?.status==='running')return <section className="q-polish stack">
    <b>{run.scope.role==='review_feedback'?'正在核对意见':'正在校润'}</b>
    <progress max={run.total} value={run.completed}/></section>
  if(p.mode==='pro')return <div className="q-polish stack">
    <label>校润范围<select aria-label="校润范围" value={chapter} onChange={e=>select(e.target.value)}>
      <option value="">全书</option>{p.chapters.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
    </select></label>
    <div className="flow-actions">
      {!!p.notes.open&&<Plan role="review_feedback" chapter={chapter}/>}
      <Plan role="propose_revision" chapter={chapter}/>
    </div>
  </div>
  return <section className="q-polish stack">
    {paused&&<RunStatus/>}
    {paused&&run.settingsChanged&&<small>校润设置已变化，本次将按新设置重新校读。</small>}
    <div className="row spread wrapRow">
      <b>{chapter?p.chapters.find(c=>c.id===chapter)?.title:'全书'} · 双语校润</b>
      {!changed&&<button className={p.proposals&&!resume?'':'primary'} disabled={busy||!p.configured||!count}
        onClick={()=>void start()}>{!count?'暂无可校润段落':resume?'继续未完成的校润（'+count+' 段）':
          repeat?'开始新一轮校润（'+count+' 段）':'开始校润'}</button>}
    </div>
    {repeat&&count>0&&<small>将重新校读所选范围，跳过仍有待决定建议的段落。</small>}
    <small>{!p.configured?'请从实机入口配置模型后再校润。':
      p.live?'模型将对照原文、当前稿和术语表，参考已关联的批注。调用可能产生费用。':'样书使用预置结果。'}</small>
    <details onToggle={e=>{if(changed)e.currentTarget.open=true}}>
      <summary>校润范围与提示词</summary>
      <div className="stack">
        <select aria-label="校润范围" value={chapter} disabled={saving} onChange={e=>select(e.target.value)}>
          <option value="">全书</option>{p.chapters.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        {resume&&<button disabled={busy} onClick={()=>restart(run.id)}>改为新一轮</button>}
        <textarea aria-label="校润提示词" disabled={saving} rows={8} value={prompt} maxLength={6000} onChange={e=>update(e.target.value)}/>
        {changed&&p.proposals>0&&<small>保存后，未决定的旧校润建议将转入已过期。现译保留。</small>}
        <div className="flow-actions">
          {changed&&<>
            <button className="primary" disabled={saving||!prompt.trim()} onClick={()=>void save()}>保存校润提示词</button>
            <button disabled={saving} onClick={()=>update(p.roles.propose_revision)}>取消</button></>}
          <button disabled={saving} onClick={()=>update(defaults.propose_revision)}>恢复默认</button>
          {p.importedRoles&&<button disabled={saving} onClick={()=>update(p.importedRoles!.propose_revision)}>载入缓存中的提示词</button>}
        </div>
      </div>
    </details>
  </section>
}

function Detail({item,close}:{item:ReviewItem,close:()=>void}){
  const {p,send,base,editing}=useBook()
  const data=usePage(async()=>{
    const record=await send({command:'reviewEntry',...base,proposal:item.proposal})
    const live=record.state==='proposed'?(await send({command:'find',...base,ids:[record.unit]})).rows[0]:undefined
    return {record,live}
  },[item.proposal,p.revision])
  const row=data?.record
  return <aside className="q-detail stack">
    <div className="row spread wrapRow">
      <b>{categories[item.category]}　·　{item.manual||states[item.state==='proposed'?'pending':item.state]}</b>
      <button className="quiet" disabled={editing} onClick={close}>返回列表</button>
    </div>
    {row&&data?.live?<UnitRow key={item.proposal} unit={{...data.live,comments:row.comments}} source={false}/>:
      row?<article className="stack">
        <div><small>原文 · 第 {row.no} 段</small><p className="copy"><ReviewText text={row.source}/></p></div>
        {row.current.initial&&<div><small>初译</small><p className="copy"><ReviewText text={row.current.initial}/></p></div>}
        <Diff before={row.suggestion.before} after={row.suggestion.after}/>
        <Discussion comments={row.comments} reason={row.suggestion.reason}/>
        {row.decision?.manual&&<p>手改稿　<ReviewText text={row.decision.after}/></p>}
        <div><small>当前稿</small><p className="copy"><ReviewText text={row.current.target}/></p></div>
      </article>:<small>正在读取…</small>}
  </aside>
}

function Suggestions(){
  const {p,base,busy,editing,send,commit,notice}=useBook()
  const [filter,change]=useState<ReviewFilter>({state:p.proposals?'pending':'all'})
  const [offset,turn]=useOffset(),[chosen,select]=useState<ReviewItem>()
  const page=usePage(()=>send({command:'reviewQueue',...base,filter,offset}),[p.revision,offset,filter])
  const list=useDirectory(page,chosen,[filter,offset])
  const set=(patch:Partial<ReviewFilter>)=>{change({...filter,...patch});turn(0);select(undefined)}
  useEffect(()=>select(undefined),[p.revision,offset])
  useEffect(()=>{if(page&&offset>=page.count&&offset)turn(-1)},[offset,page?.count])
  const apply=async()=>{
    if(page&&await commit({command:'applyReviews',filter,digest:page.digest}))
      notice('已采用 '+page.applicable+' 项。初译版仍可下载。')
  }
  const limited=filter.chapter||filter.query||filter.category
  return <div className="stack">
    {page&&page.applicable>0&&!chosen&&<div className="flow-actions">
      <button className="primary" disabled={busy} onClick={()=>void apply()}>
        {limited?'采用筛选结果':'采用全书建议'}（{page.applicable} 项）</button>
      {!!page.manual&&<small>{page.manual} 项需单独核实</small>}
    </div>}
    <div className={'q-directory'+(chosen?' chosen':'')}>
      <fieldset className="q-filters" disabled={busy}>
        <div className="q-kinds">
          {(Object.keys(states) as ReviewFilter['state'][]).map(key=>
            <button key={key} aria-pressed={key===filter.state} onClick={()=>set({state:key})}>
              {states[key]}<span>{key==='pending'?p.proposals:key==='manual'?page?.manual:''}</span>
            </button>)}
        </div>
        <select aria-label="按章节筛选建议" value={filter.chapter??''} onChange={e=>set({chapter:e.target.value||undefined})}>
          <option value="">全书</option>{p.chapters.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <select aria-label="问题类型" value={filter.category??''} onChange={e=>set({category:e.target.value as ReviewItem['category']||undefined})}>
          <option value="">全部类型</option>{Object.entries(categories).map(([k,s])=><option key={k} value={k}>{s}</option>)}
        </select>
      </fieldset>
      <div className="q-list stack">
        <input aria-label="搜索校润建议" type="search" placeholder="搜索原文、译稿、理由或批注" maxLength={96}
          value={filter.query??''} disabled={editing} onChange={e=>set({query:e.target.value})}/>
        {page&&<>
          <Pager count={page.count} size={page.rows.length} offset={offset} turn={turn}/>
          <div className="q-rows" {...list}>
            {page.rows.map(row=><button key={row.proposal} className={'q-item'+(row.manual?' is-selected':row.state==='applied'?' is-decided':row.state==='rejected'?' is-declined':'')} disabled={busy}
              aria-label={'查看第 '+row.no+' 段建议'} aria-pressed={chosen?.proposal===row.proposal} onClick={()=>select(row)}>
              <small>第 {row.no} 段　·　{categories[row.category]}　·　{row.manual||
                (row.state==='proposed'?row.changed?'建议改动':'建议不改':states[row.state])}</small>
              <b><ReviewSnippet text={row.excerpt}/></b>
            </button>)}
          </div>
        </>}
      </div>
      {chosen?<Detail item={chosen} close={()=>select(undefined)}/>:<div className="q-placeholder">选择一条建议，对照原文、初译和修改理由。</div>}
    </div>
  </div>
}

export function Review(){
  const {p,go,editing}=useBook()
  const [exporting,expand]=useState(false),[more,show]=useState(false)
  const hasNotes=p.notes.open+p.notes.unbound+p.notes.closed>0
  const [tab,choose]=useState<'proposals'|'notes'>(hasNotes&&!p.proposals?'notes':'proposals')
  const pro=p.mode==='pro',running=p.run?.status==='running'
  useEffect(()=>{if(p.proposals&&p.run?.status==='done')choose('proposals')},[p.run?.status])
  return <div className="stack q-vocab">
    <PageTitle action={<button className="quiet" onClick={()=>go('publish')}>{pro?'进入规格检查':'规格检查'}</button>}>
      校润与反馈</PageTitle>
    {!editing&&<div className="q-tabs">
      {p.mode!=='reflow'&&<button className="quiet" onClick={()=>go('terms')}>术语表</button>}
      <button className="quiet" onClick={()=>go('read')}>阅读批注</button>
      {p.sheetCount>0&&<button className="quiet" aria-expanded={exporting} onClick={()=>expand(!exporting)}>导出审校表</button>}
      {p.proposals>0&&p.mode==='quick'&&!running&&<button className="quiet" aria-expanded={more} onClick={()=>show(!more)}>校润选项</button>}
    </div>}
    {exporting&&<Sheet/>}
    {(!p.proposals||more||running||pro||p.run?.scope.role==='propose_revision'&&p.run.status!=='done')&&<Polish/>}
    {!running&&<>
      {pro&&p.run?.scope.role!=='translate'&&<RunStatus/>}
      {p.run?.scope.role==='propose_revision'&&p.run.status==='done'&&!p.proposals&&
        <p role="status">本轮校润完成，当前没有待决定的建议。</p>}
      {(hasNotes||!!p.sheetCount)&&<>
        {hasNotes&&<div className="q-tabs">
          {p.sheetCount>0&&<button disabled={editing} aria-pressed={tab==='proposals'} onClick={()=>choose('proposals')}>校润建议（{p.proposals}）</button>}
          {hasNotes&&<button disabled={editing} aria-pressed={tab==='notes'} onClick={()=>choose('notes')}>阅读意见</button>}
          {hasNotes&&<small>待核对 {p.notes.open}　·　待关联 {p.notes.unbound}　·　已处理 {p.notes.closed}</small>}
        </div>}
        {tab==='notes'&&hasNotes?<Notes/>:!!p.sheetCount&&<Suggestions/>}
      </>}
    </>}
  </div>
}
