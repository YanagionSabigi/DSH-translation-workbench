import {Bookplate,Editions} from '../BookArt.tsx'
import {ModuleWorkshop,WorkshopEntry} from './Workshop.tsx'
import {Session} from './Session.tsx'
import {BookComposer,type ComposerContext} from './BookComposer.tsx'
import type {DraftSelection} from '../../contracts/book-draft.ts'
import type {SessionAccess,SessionInfo,IndexedBook} from '../../contracts/session.ts'
import React,{useEffect,useRef,useState} from 'react'
import {modes,type Action,type Card,type Flow,type FlowView,type Mode,type Source} from '../../contracts/flow.ts'
import type {ToolClient} from '../../contracts/tools.ts'
import {paperId} from '../../contracts/paper.ts'
import type {Publisher,RecentEdition} from '../../contracts/publication.ts'
import {HomeButton} from '../HomeButton.tsx'
import {Publication} from '../Publication.tsx'
import {folders,selectWorkspace,transmit} from './files.ts'
import {useFileDrop} from '../file-drop.ts'

export type Entry={mode:Mode,id?:string,edition?:string,indexed?:IndexedBook,demo?:boolean,file?:File}
const sub={quick:'选页试译或整书翻译',reflow:'用原文或译稿出书'}
function Icon({mode}:{mode:Mode}){
  return mode==='reflow'?<Editions/>:<Bookplate/>
}
function ShareLink(){
  return <a className="q-share-initial" href="https://zh.fuckanthropic.ru/book-add" target="_blank" rel="noopener noreferrer"
    aria-label="做得满意？分享给更多人！" title="在新窗口打开 Z-Library 上传页">
    <span>做得满意？分享给更多人！</span>
    <span className="q-share-site">
      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
        strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 5v13q5 0 10 3 5-3 10-3V5M5 15q4 0 7 2 3-2 7-2"/>
        <path d="M8 3h8l-8 9h8" strokeWidth="2.5"/>
      </svg>Z-Library
    </span>
  </a>
}
type Item={key:string,title:string,updated:number,status:string,active?:boolean,sample?:boolean,share?:boolean,archived?:boolean,entry:Entry}
function pdfCard(e:RecentEdition):Item{
  const p=e.progress
  const progress=p?' · '+p.done+'/'+p.total:''
  const status={
    uploading:e.size&&e.received===e.size?'待检查':'上传中'+(e.size?' · '+Math.floor((e.received??0)*100/e.size)+'%':''),
    inspecting:'检查页面',running:(p?.stage==='ocr'||!p?'识别中':'整理中')+progress,
    ready:'待提取',done:'可复用',failed:'需要重试',interrupted:'已中断',cancelled:'已取消',
  }[e.state]
  return {key:'pdf-'+e.id,title:e.title||e.name,updated:e.updated,status:e.rescan?'重扫 · '+status:status,entry:{mode:e.next??e.intent??'quick',edition:e.id},
    archived:e.archived,share:e.initialComplete||e.hasProduct,active:['uploading','inspecting','running'].includes(e.state)}
}
const chatVersion=(v?:string)=>v==='工作文件/会话稿'||!!v?.startsWith('工作文件/会话稿/')
function variantLabel(item:IndexedBook){
  if(!item.variant)return ''
  return chatVersion(item.variant)?'会话稿':item.variant==='源文件'?'原文件':item.variant.startsWith('工作文件/续作-')?'续稿':item.variant==='.'?'项目根目录':item.kind==='cache'?'原缓存':'工作文件'
}
function projectList(books:Card[],pdfs:RecentEdition[],chat:boolean):Item[]{
  const linked=new Set(books.map(b=>b.sourceId))
  const present=new Set(books.map(b=>b.id))
  const rescanned=new Set(pdfs.filter(e=>e.rescan).map(e=>e.id))
  const replaced=new Set(pdfs.flatMap(e=>e.parent&&!e.rescan?[e.parent]:[]))
  const pending=pdfs.filter(e=>!replaced.has(e.id)&&!linked.has(e.id)&&(!e.project||!present.has(e.project)))
  return [...pending.map(pdfCard),...books.map(b=>({key:b.id,entry:b,title:b.title,updated:b.updated,active:b.active,sample:b.sample,archived:b.archived,share:!b.sample&&(b.initialComplete||b.hasProduct),
    status:(b.sourceId&&rescanned.has(b.sourceId)?'重扫稿 · ':'')+(chat&&!b.active&&b.mode!=='pro'?'打开':b.status??(b.mode==='reflow'?'排版':b.ready===b.total?'可阅读':'继续翻译'))}))]
    .sort((a,b)=>Number(!!b.active)-Number(!!a.active)||b.updated-a.updated)
}

function ProjectMode({mode}:{mode?:Mode}){
  // Indexed files have no mode until the reader chooses one.
  const label=(key:Mode)=><small className={'q-project-mode '+key}>{modes[key]}</small>
  return mode?label(mode==='pro'?'quick':mode):<span>{label('quick')} / {label('reflow')}</span>
}
const manuscript=/\.(txt|md|json|pdf)$/i
const fileHint='请拖入一份 PDF、TXT、Markdown 或 JSON 文件。'
function ImportMode({mode,open}:{mode:'quick'|'reflow',open:(entry:Entry)=>void}){
  const [error,warn]=useState('')
  const drop=useFileDrop(file=>{
    if(!manuscript.test(file.name)){warn(fileHint);return}
    open({mode,file})
  })
  return <button aria-label={modes[mode]} className={'flow-mode '+mode+(drop.over?' dragging':'')} onClick={()=>open({mode})} {...drop.events}>
    <span><strong>{modes[mode]} <b aria-hidden="true">→</b></strong><small>{drop.over?'松开以导入':sub[mode]}</small>
      {(drop.problem||error)&&<small role="alert">{drop.problem||error}</small>}</span><Icon mode={mode}/>
  </button>
}
export function ModePicker({send,publish,open:choose,session}:{send:Flow,publish:Publisher,session?:SessionAccess,open:(e:Entry)=>void}){
  const [rows,list]=useState<Item[]>([])
  const [info,set]=useState<SessionInfo>()
  const [building,build]=useState(false)
  const [source,pick]=useState<IndexedBook>()
  const [archived,showArchived]=useState(false),[saving,save]=useState(false)
  const [reload,refreshList]=useState(0),[archiveError,report]=useState('')
  const [error,warn]=useState('')
  useEffect(()=>{
    let ok=true,t:ReturnType<typeof setTimeout>
    async function load(){
      let refresh=5500
      try{
        const [books,pdfs,space]=await Promise.all([send({command:'list'}),publish({command:'list'}),session?.info()])
        if(!ok)return
        const next=projectList(books,pdfs,!!session)
        if(session)for(const r of next)if(!r.active&&r.entry.mode!=='pro'){
          if(r.status==='待提取')r.status='可开始'
        }
        list(next);set(space);warn('')
        if(next.some(r=>r.active))refresh=1200
      }catch(e){if(ok)warn(e instanceof Error?e.message:'项目暂时不可用。')}
      if(ok)t=setTimeout(load,refresh)
    }
    void load()
    return ()=>{ok=false;clearTimeout(t)}
  },[send,publish,session,reload])
  async function changeArchive(target:Action<'archive'>['target']){
    if(saving)return
    save(true);report('')
    try{
      await send({command:'archive',target,archived:!archived})
      refreshList(n=>n+1)
    }catch(e){report(e instanceof Error?e.message:'归档状态未保存。')}
    finally{save(false)}
  }
  const archiveButton=(target:Action<'archive'>['target'],title:string)=>
    <button className="quiet q-project-archive" title={(archived?'恢复':'归档')+'「'+title+'」'} disabled={saving}
      onClick={()=>void changeArchive(target)}>{archived?'恢复':'归档'}</button>
  const open=(entry:Entry)=>choose({...entry,demo:info?.live===false})
  const samples=rows.filter(r=>info?.live&&r.sample&&!r.active)
  const all=rows.filter(r=>!info?.live||!r.sample||r.active)
  const visible=(r:{archived?:boolean})=>!!r.archived===archived
  const projects=all.filter(visible),indexed=info?.books.filter(visible)??[]
  const count=projects.length+indexed.length
  const projectRow=(row:Item,projectList=false)=><div className="flow-recent" key={row.key}>
    <button onClick={()=>open(row.entry)}>
      <span><b>{row.title}</b><ProjectMode mode={row.entry.mode}/></span>
      <small className={row.active?'q-active':''}>{row.status}　›</small>
    </button>
    {projectList&&archiveButton(row.entry.edition?{kind:'pdf',id:row.entry.edition}:{kind:'book',id:row.key},row.title)}
    {row.share&&<ShareLink/>}
  </div>
  const recent=(items:Item[])=><div className="flow-recents">{items.map(row=>projectRow(row))}</div>
  if(building&&session?.workshop)return <ModuleWorkshop session={session} close={()=>build(false)}/>
  if(source)return <>
    <HomeButton onClick={()=>pick(undefined)}/>
    <h1>{source.title}</h1>
    {source.variant&&<small>{variantLabel(source)}</small>}
    {source.variant&&(source.kind==='cache'||source.kind==='structure')&&<small className="q-location">{(source.variant==='.'?'':source.variant+'/')+(source.kind==='cache'?'cache.json':'book.json')}</small>}
    <div className="flow-import">{(['quick','reflow'] as const).map(mode=>
      <button key={mode} className={mode==='quick'?'primary':''} onClick={()=>open({mode,indexed:source})}>{modes[mode]}</button>)}</div>
  </>
  return <>
    {info&&session&&<Session session={session} info={info}/>}
    {error&&<small role="alert">{error}</small>}
    <section className="flow-modes" aria-label="工作模式">
      {(['quick','reflow'] as const).map(mode=><ImportMode key={mode} mode={mode} open={open}/>)}
      {session?.workshop&&<WorkshopEntry open={()=>build(true)}/>}
    </section>
    {(all.length>0||!!info?.books.length)&&<section className="stack q-projects">
      <div className="row spread">
        <h2>{archived?'已归档项目':'项目列表'} <small>{count} 本</small></h2>
        <button className="quiet q-archive-view" disabled={saving} onClick={()=>{report('');showArchived(!archived)}}>
          {archived?'项目列表':'已归档项目'}
        </button>
      </div>
      {archiveError&&<small role="alert">{archiveError}</small>}
      {!count?<small>{archived?'暂无已归档项目':'暂无进行中的项目'}</small>:
        <div className="flow-recents" key={String(archived)}>
          {projects.map(row=>projectRow(row,true))}
          {indexed.map(b=><div className="flow-recent" key={b.key}>
            <button onClick={()=>pick(b)} title={b.variant}>
              <span><b>{b.title}</b><ProjectMode/></span>
              <small>{variantLabel(b)||'本地'+{pdf:'PDF',cache:'已有缓存',structure:'提取稿',text:'文字稿'}[b.kind]}　›</small>
            </button>
            {archiveButton({kind:'indexed',id:b.key},b.title)}
            {(b.initialComplete||b.hasProduct)&&<ShareLink/>}
          </div>)}
        </div>}
    </section>}
    {!!samples.length&&<details className="q-export">
      <summary>历史样书（{samples.length}）</summary>{recent(samples)}
    </details>}
  </>
}
export function Start({entry,send,publish,back,open,tools,demo,chat}:{entry:Entry,chat?:SessionAccess,tools?:ToolClient,demo?:boolean,send:Flow,publish:Publisher,back:()=>void,open:(b:FlowView)=>void}){
  const {mode}=entry
  const [pdf,choose]=useState(!!entry.edition||/\.pdf$/i.test(entry.file?.name??'')),[busy,status]=useState(''),[error,warn]=useState('')
  const [pdfFile,setPdfFile]=useState(entry.file?.name.toLowerCase().endsWith('.pdf')?entry.file:undefined)
  const [resume,toggle]=useState(false),[files,list]=useState<File[]>([])
  const [ready,extractions]=useState<RecentEdition[]>([])
  function importFile(f:File){
    if(!manuscript.test(f.name)){warn(fileHint);return}
    offer(undefined);warn('');select([])
    if(/\.pdf$/i.test(f.name)){setPdfFile(f);resumePdf(undefined);choose(true);return}
    if(/\.json$/i.test(f.name)){workspace([f],'');return}
    void enter(async signal=>({kind:'manuscript',title:f.name.replace(/\.[^.]+$/,'').slice(0,155),
      upload:await transmit(send,[{file:f,name:'source.txt'}],signal,status)}))
  }
  const drop=useFileDrop(importFile,!!busy)
  useEffect(()=>{
    if(!resume)return
    let active=true
    void publish({command:'list'}).then(items=>{
      if(active)extractions(items.filter(e=>e.state==='done'))
    }).catch(()=>{if(active)warn('提取记录暂时不可用，仍可直接导入文件。')})
    return ()=>{active=false}
  },[publish,resume])
  const [roots,select]=useState<string[]>([])
  const [loose,offer]=useState<File|IndexedBook>()
  const [context,trackEditor]=useState<ComposerContext>()
  const [external,setExternal]=useState<{title:string,source:DraftSelection['source']}>()
  const task=useRef<AbortController>()
  const [edition,resumePdf]=useState(entry.edition)
  const [requestId]=useState(()=>crypto.randomUUID())
  const dir=useRef<HTMLInputElement>(null),file=useRef<HTMLInputElement>(null)
  const [identifier,identify]=useState('')
  const [savingPaper,setSavingPaper]=useState(false)
  const paper=mode==='quick'?chat?.paper:undefined
  let kind:ReturnType<typeof paperId>['kind']|undefined
  if(identifier.trim())try{kind=paperId(identifier).kind}catch{/* Show validation only on submit. */}
  async function importPaper(){
    if(!paper||task.current)return
    offer(undefined);warn('')
    try{paperId(identifier)}catch(e){warn(e instanceof Error?e.message:'无法识别论文编号。');return}
    const id=crypto.randomUUID(),controller=new AbortController()
    const {signal}=controller
    task.current=controller
    let saved=false
    status('正在连接论文服务…')
    try{
      let result=await paper({command:'begin',id,identifier})
      while(result.state==='pdf'||result.state==='source'||result.state==='metadata'){
        signal.throwIfAborted()
        status({metadata:'正在查询开放版本…',pdf:'正在下载 PDF…',source:'正在获取 TeX 源文件…'}[result.state])
        await new Promise(resolve=>setTimeout(resolve,350))
        signal.throwIfAborted()
        result=await paper({command:'poll',id})
      }
      signal.throwIfAborted()
      setSavingPaper(true);status('正在保存到源文件…')
      if(result.state==='ready')result=await paper({command:'save',id})
      if(result.state!=='saved')throw Error('导入已取消，请重试。')
      saved=true
      signal.throwIfAborted()
      setPdfFile(undefined);resumePdf(id);choose(true)
    }catch(e){
      if(!signal.aborted)warn(e instanceof Error?e.message:'下载失败，请稍后重试。')
    }finally{
      if(!saved)await paper({command:'cancel',id}).catch(()=>{})
      if(task.current===controller){task.current=undefined;status('');setSavingPaper(false)}
    }
  }
  async function create(input:Source){
    const p=await send({command:'create',id:input.kind==='indexed'?requestId:crypto.randomUUID(),mode,input})
    if(!chat&&(mode==='reflow'||mode==='quick'&&(input.kind==='sample'&&!p.live||p.ready===p.total)))
      return send({command:'prepare',id:p.id,revision:p.revision,op:crypto.randomUUID()})
    return p
  }
  async function enter(load:(signal:AbortSignal)=>Promise<Source|string>,fallback?:File|IndexedBook){
    if(task.current)return
    const current=new AbortController();task.current=current
    status('正在打开…');warn('');offer(undefined)
    try{
      const input=await load(current.signal)
      current.signal.throwIfAborted()
      const v=typeof input==='string'?await send({command:'open',id:input}):
        await create(input)
      if(!current.signal.aborted)open(v)
    }catch(e){
      if(!current.signal.aborted){
        warn(e instanceof Error?e.message:'无法打开稿件。')
        if(chat&&mode!=='pro')offer(fallback)
      }
    }
    finally{if(task.current===current){task.current=undefined;status('')}}
  }
  async function openExternal(input:File|IndexedBook){
    if(!chat||task.current)return
    const controller=new AbortController();task.current=controller
    status('正在准备原件…');warn('')
    try{
      if('key' in input){
        setExternal({title:input.title,source:{kind:'indexed',id:input.key}})
      }else{
        const file=input.name.toLowerCase()==='book.json'?'book.json':'cache.json'
        const title=input.name.replace(/\.json$/i,'').slice(0,150).trim()||'导入项目'
        const id=await transmit(send,[{file:input,name:file}],controller.signal,status)
        controller.signal.throwIfAborted()
        const source={kind:'upload',id,file,title} as const
        await chat.prepare({source})
        if(!controller.signal.aborted)setExternal({source,title})
      }
    }catch(e){
      if(!controller.signal.aborted){offer(undefined);warn(e instanceof Error?e.message:'无法保存原件。')}
    }
    finally{if(task.current===controller){task.current=undefined;status('')}}
  }
  useEffect(()=>{
    let current=true
    if(entry.file&&!/\.pdf$/i.test(entry.file.name))importFile(entry.file)
    else if(entry.id)void enter(async()=>entry.id!)
    else if(entry.indexed?.kind==='pdf'){
      status('正在打开 PDF…')
      void publish({command:'indexed',key:entry.indexed.key,id:requestId,intent:mode}).then(job=>{
        if(current){resumePdf(job.id);choose(true)}
      }).catch(e=>{if(current)warn(e.message)}).finally(()=>{if(current)status('')})
    }else if(entry.indexed){
      const json=entry.indexed.kind==='cache'||entry.indexed.kind==='structure'
      if(json&&chat&&mode!=='pro'&&(chatVersion(entry.indexed.variant)||entry.indexed.variant==='源文件'))void openExternal(entry.indexed)
      else void enter(async()=>({kind:'indexed',key:entry.indexed!.key}),json?entry.indexed:undefined)
    }
    return ()=>{current=false;task.current?.abort();task.current=undefined}
  },[entry.id,entry.indexed,entry.file])
  function workspace(files:File[],prefix:string){
    void enter(async signal=>{
      const parts=await selectWorkspace(files,prefix)
      const upload=await transmit(send,parts,signal,status)
      return {kind:'folder',upload,title:prefix.split('/').filter(Boolean).at(-1)?.slice(0,150)||'导入项目'}
    },!prefix&&files.length===1&&!files[0].webkitRelativePath?files[0]:undefined)
  }
  if(chat&&external)return <div className="library scroll"><div className="wrap flow stack">
    <header className="row spread"><HomeButton onClick={back} disabled={context?.editing}/></header>
    <h1>{external.title}</h1>
    <small>按原文件交给会话，保留工作台存档。</small>
    <BookComposer mode={mode} session={chat} source={external.source} onContextChange={trackEditor}/>
  </div></div>
  if(pdf)return <Publication chat={chat} send={publish} initialId={edition} initialFile={pdfFile} intent={mode} home={back} back={()=>choose(false)} backLabel="返回导入"
    compact={mode==='pro'?undefined:mode} tools={tools} demo={demo}
    openProject={async id=>open(await send({command:'open',id}))}
    styleBook={async id=>open(await create({kind:'edition',id}))}/>
  return <div className="library scroll"><div className="wrap flow flow-entry">
    <header className="row spread"><HomeButton onClick={back}/></header>
    <div className="flow-title"><Icon mode={mode}/><h1>{modes[mode]}</h1></div>
    {error&&!loose&&<p role="alert">{error}</p>}
    {loose&&!busy&&<section className="flow-hint stack">
      <b>{'key' in loose?loose.title:loose.name}</b>
      <div>这份 JSON 未能还原为工作台项目。可将原件交给当前会话读取。</div>
      <button onClick={()=>void openExternal(loose)}>用原文件生成提示词</button>
      {error&&<details><summary>查看导入原因</summary><small>{error}</small></details>}
    </section>}
    {busy?<div className="row spread"><span role="status">{busy}</span>
      {!savingPaper&&<button onClick={()=>task.current?.abort()}>取消</button>}</div>:<>
      <div className={'flow-import'+(drop.over?' dragging':'')} {...drop.events}>
        {drop.problem&&<small role="alert">{drop.problem}</small>}
        <button className="primary" onClick={()=>{warn('');offer(undefined);setPdfFile(undefined);resumePdf(undefined);choose(true)}}>导入 PDF</button>
        <button aria-expanded={resume} onClick={()=>toggle(!resume)}>导入已有文件</button>
        <small className="q-drop-tip">{drop.over?'松开以导入':'也可直接拖入 PDF、TXT、Markdown 或 JSON'}</small>
        {paper&&<form className="flow-paper" onSubmit={e=>{e.preventDefault();void importPaper()}}>
          <input aria-label="arXiv 号或 DOI" placeholder="arXiv 号、DOI 或论文链接" value={identifier}
            autoComplete="off" spellCheck={false} onChange={e=>{identify(e.target.value);warn('')}}/>
          <button type="submit" disabled={!identifier.trim()}>导入论文</button>
          {kind&&<small>{kind==='arxiv'?'从 arXiv 下载 PDF 和 TeX 源文件':'通过 OpenAlex 查找开放下载的 PDF'}</small>}
        </form>}
        {resume&&<div className="flow-resume">
          <button onClick={()=>file.current?.click()}>文字或缓存文件 <small>TXT、Markdown、JSON</small></button>
          <button onClick={()=>dir.current?.click()}>项目文件夹 <small>带插图的缓存或提取稿</small></button>
          {!!ready.length&&<>
            <h2>已提取的 PDF</h2>
            <div className="flow-recents">{ready.map(r=>
              <button key={r.id} onClick={()=>void enter(async()=>({kind:'edition',id:r.id}))}>
                <span><b>{r.title||r.name}</b><small>{new Date(r.updated).toLocaleString('zh-CN',{hour12:false})}</small></span>
                <small>复用　›</small>
              </button>)}</div>
          </>}
        </div>}
        <input type="file" aria-label="文字稿或缓存文件" hidden ref={file} accept=".txt,.md,.json"
          onChange={e=>{
            const f=e.currentTarget.files?.[0];e.currentTarget.value=''
            if(f)importFile(f)
          }}/>
        <input type="file" aria-label="工作区文件夹" ref={dir} {...{webkitdirectory:''}} multiple hidden
          onChange={e=>{
            const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value=''
            if(!files.length)return
            offer(undefined)
            const paths=folders(files)
            warn(paths.length?'':'没有找到 cache.json 或 book.json，请选择项目文件夹。')
            if(paths.length===1){workspace(files,paths[0]);return}
            list(files);select(paths)
          }}/>
      </div>
      {roots.length>1&&<div className="stack"><b>请选择要复用的稿件</b>
        {roots.map(path=><button key={path} onClick={()=>workspace(files,path)}>{path}</button>)}</div>}
      {demo&&<button className="flow-sample" onClick={()=>void enter(async()=>({kind:'sample'}))}>
        <span><small>内置样书　/　序言与两章</small><b>两座钟的距离</b></span><span>载入样书 →</span></button>}
    </>}
  </div></div>
}
