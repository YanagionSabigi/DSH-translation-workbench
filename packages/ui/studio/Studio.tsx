import {HomeIcon} from '../HomeButton.tsx'
import React,{useEffect,useRef,useState} from 'react'
import {builtins,centered,design,profile,type Design,type Download,type Layout,type Peek,type Profile,type Studio as Send,
  type StudioJob,type StudioList} from '../../contracts/studio.ts'
import type {Publisher} from '../../contracts/publication.ts'
import {Publication} from '../Publication.tsx'
import {example} from './example.ts'
import {RuleControls,invalidRule} from './Rules.tsx'
import {CoverControls,decodeImage,invalidEdge,type Photo} from './Cover.tsx'
import {CoverPrompt} from './CoverPrompt.tsx'
import {LayoutControls} from './Layout.tsx'
import {Proof,type ProofTab} from './Proof.tsx'
import {Presets,Recents,Results,SourceControls,type Starter} from './Forms.tsx'
import {reopenPhoto,uploadPhoto,retrieve} from './transfer.ts'

const tabs=['稿件','规则','排版','封面'] as const
type Panel=typeof tabs[number]
const stages:Record<string,string>={prepare:'整理文字与封面',typeset:'编排章节',compile:'编译 XeLaTeX',
  package:'打包 EPUB',verify:'检查试样'}
const explain=(e:unknown)=>e instanceof Error?e.message:'未能完成操作，请重新试一次。'
const blank=(start:Starter={}):Design=>({title:start.title??'',author:'',series:'',subtitle:'',format:'all',
  settings:structuredClone(builtins[3].settings),source:{kind:'text',text:start.text??''}})
const empty:StudioList={jobs:[],presets:[],xelatex:false}
type Props={send:Send,publish?:Publisher,initial:Starter,back:()=>void,full:boolean,widen:()=>void}

export function Studio({send,publish,initial,back,full,widen}:Props){
  const [d,update]=useState<Design>(()=>initial.edition||initial.text?blank(initial):example())
  const [tab,page]=useState<Panel>('稿件')
  const [view,show]=useState<ProofTab>('内页')
  const [preview,flip]=useState(false)
  const [data,list]=useState<StudioList>(empty)
  const [ready,loaded]=useState(false)
  const [source,peek]=useState<Peek>()
  const [photo,selectPhoto]=useState<Photo>()
  const [crop,move]=useState(centered)
  const [job,setJob]=useState<StudioJob>()
  const [busy,step]=useState('')
  const [error,notify]=useState('')
  const [status,message]=useState('')
  const [history,recents]=useState(false)
  const [pdf,choosePdf]=useState(false)
  const [preset,label]=useState(initial.edition||initial.text?'base-3':'base-0')
  const [modified,mark]=useState(false)
  const [draft,dirty]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const pending=useRef<()=>void>()
  function replaceDraft(next:()=>void) {
    if(job||(!draft&&!modified)){next();return}
    pending.current=next
    dialog.current?.showModal()
  }
  const task=useRef<AbortController>()
  const renderId=job?.state==='running'?job.id:undefined
  const locked=!!busy||!!renderId
  const controls=useRef<HTMLDivElement>(null)
  const [revert,stage]=useState<{d:Design,p?:Peek}>()
  function reset() {
    notify('');message('');setJob(undefined)
    if(view==='印样')show('内页')
  }
  function change(patch:Partial<Design>) {
    reset()
    update(old=>({...old,...patch}))
    if(patch.settings)mark(true)
    else dirty(true)
  }
  function layout(part:Partial<Layout>) {
    if(part.cover==='none'&&invalidEdge(d.settings.layout))part.coverOutput=undefined
    change({settings:{...d.settings,layout:{...d.settings.layout,...part}}})
  }
  function section(next:Panel){
    page(next);show(next==='封面'?'封面':next==='规则'?'对照':'内页')
    flip(false);controls.current?.scrollTo(0,0)
  }
  function apply(settings:Profile,key:string,keep:boolean) {
    const next=structuredClone(settings)
    if(keep)next.rules.people=d.settings.rules.people
    change({settings:next})
    label(key);mark(false)
    show(tab==='封面'?'封面':tab==='规则'?'对照':'内页')
  }
  function refresh(){
    return send({command:'list'}).then(v=>{list(v);loaded(true)})
  }
  const execute=async(title:string,fn:(s:AbortSignal)=>Promise<void>)=>{
    if(task.current)return false
    const current=new AbortController()
    task.current=current
    step(title);notify('');message('')
    try{await fn(current.signal);return !current.signal.aborted}
    catch(e){if(!current.signal.aborted)notify(explain(e));return false}
    finally{if(task.current===current){task.current=undefined;step('')}}
  }
  async function edition(id:string,signal:AbortSignal) {
    const preview=await send({command:'peek',id})
    signal.throwIfAborted()
    peek(preview);selectPhoto(undefined);move(centered)
    change({title:preview.title,author:preview.author,series:'',subtitle:'',source:{kind:'edition',id},
      settings:structuredClone(builtins[3].settings)})
    label('base-3');mark(false);dirty(false);choosePdf(false);section('稿件');stage(undefined)
  }
  useEffect(()=>{
    const current=new AbortController()
    void send({command:'list'}).then(async v=>{
      if(current.signal.aborted)return
      list(v)
      if(initial.edition)await edition(initial.edition,current.signal)
      loaded(true)
    }).catch(e=>{if(!current.signal.aborted){notify(explain(e));loaded(true)}})
    return ()=>{current.abort();task.current?.abort()}
  },[send])
  useEffect(()=>()=>{photo?.bitmap.close()},[photo?.bitmap])
  useEffect(()=>{
    if(!renderId)return
    let timer:ReturnType<typeof setTimeout>,ok=true
    const poll=async()=>{
      try{
        const result=await send({command:'get',id:renderId})
        if(!ok)return
        setJob(result)
        if(result.state!=='running'){
          if(result.result?.files.preview1)show('印样')
          controls.current?.scrollTo(0,0)
          await refresh()
          return
        }
      }catch(e){if(ok)notify(explain(e))}
      if(ok)timer=setTimeout(poll,650)
    }
    timer=setTimeout(poll,250)
    return ()=>{ok=false;clearTimeout(timer)}
  },[send,renderId])
  async function restore(id:string){
    await execute('恢复试样',async s=>{
      const j=await send({command:'get',id})
      const doc=j.input
      const p=doc.source.kind==='edition'?await send({command:'peek',id:doc.source.id}):undefined
      const photo=doc.cover?await reopenPhoto(send,doc.cover.id,doc.cover.sha256,s):undefined
      if(s.aborted){photo?.bitmap.close();return}
      update(doc);selectPhoto(photo);move(doc.cover?.crop??centered)
      peek(p);section('稿件');recents(false);label('local');mark(false);dirty(false);setJob(j);stage(undefined)
      if(j.result?.files.preview1)show('印样')
    })
  }
  function openHistory() {
    if(history){recents(false);return}
    void execute('读取试排记录',async()=>{await refresh();recents(true);flip(false)})
  }
  function pick(file:File){
    void execute('读取图片',async s=>{
      const pic=await decodeImage(file,d.settings.layout)
      if(s.aborted){pic.bitmap.close();return}
      reset();dirty(true);selectPhoto(pic);move(centered);layout({cover:'photo'})
    })
  }
  function store(name:string) {
    return execute('保存预设',async()=>{
      const result=profile.safeParse(d.settings)
      if(!result.success)throw Error(invalidRule(d.settings.rules)||'请先检查排版参数。')
      const saved=await send({command:'save',id:crypto.randomUUID(),name,settings:result.data})
      await refresh();label(saved.id);mark(false)
      message('已保存 '+name+'，可在初译和校润中选择。')
    })
  }
  const start=()=>execute('准备试样',async s=>{
    const problem=invalidRule(d.settings.rules)
    if(problem){section('规则');throw Error(problem)}
    if(!d.title.trim()||d.source.kind==='text'&&!d.source.text.trim()){
      section('稿件');throw Error('请填写书名并添加正文。')
    }
    if(d.settings.layout.header==='custom'&&!d.settings.layout.customHeader.trim()){
      section('排版');throw Error('请填写自定义页眉，或改用书名、章节等选项。')
    }
    if(!Number.isInteger(d.settings.layout.start)||d.settings.layout.start<1||d.settings.layout.start>9999){
      section('排版');throw Error('起始页码需要填写 1 至 9999 的整数。')
    }
    if(invalidEdge(d.settings.layout)){section('封面');throw Error('封面长边必须是 640 至 4800 的整数。')}
    const input={...d,cover:undefined} as Design
    if(d.settings.layout.cover==='photo'){
      if(!photo){section('封面');throw Error('请先选择封面图。')}
      const stored=await uploadPhoto(send,photo,s,n=>step('保存原图 '+n+'%'))
      input.cover={...stored,crop}
      selectPhoto({...photo,...stored})
    }
    const check=design.safeParse(input)
    if(!check.success){
      const detail=check.error.issues[0]?.path[0]
      if(detail==='cover'){section('封面');throw Error('请重新检查封面取景。')}
      if(detail==='settings'){section('排版');throw Error('请检查字号、行距、页眉和页码。')}
      section('稿件');throw Error('请检查稿件长度及不可见控制字符。')
    }
    s.throwIfAborted()
    const next=await send({command:'start',id:crypto.randomUUID(),input:check.data})
    setJob(next);dirty(false);mark(false);flip(false);controls.current?.scrollTo(0,0)
  })
  function cancel(){
    if(renderId)void execute('取消排版',async()=>{
      const cancelled=await send({command:'cancel',id:renderId})
      setJob(cancelled)
    })
    else task.current?.abort()
  }
  function download(kind:Download){
    if(job)void execute('读取文件',async s=>{
      await retrieve(send,job,kind,s,n=>step('下载 '+n+'%'))
    })
  }
  if(pdf&&publish)return <Publication backLabel="返回试排" send={publish} back={()=>choosePdf(false)}
    styleBook={id=>{choosePdf(false);void execute('复用 PDF 提取结果',s=>edition(id,s))}}/>
  const info=source?.title?source.title+' · 共 '+source.chapters+' 章':undefined
  const completed=job&&job.state!=='running'
  return <div className={'studio'+(preview?' s-show-preview':'')}>
    <dialog ref={dialog} className="s-leave" aria-label="有未生成的改动"
      onClose={()=>{pending.current=undefined}}>
      <h2>有未生成的改动</h2>
      <p>继续操作将离开当前编辑。保存的预设不含正文和封面图片，生成试样后可从记录恢复。</p>
      <div className="s-between">
        <button className="primary" onClick={()=>dialog.current?.close()}>继续试排</button>
        <button onClick={()=>{const next=pending.current;dialog.current?.close();next?.()}}>放弃改动</button>
      </div>
    </dialog>
    <header className="s-head">
      <div className="s-title">
        <button className="quiet back-home" aria-label={initial.text?'返回项目':'返回主页'} disabled={!!busy}
          onClick={()=>replaceDraft(()=>{if(full&&!initial.text)widen();back()})}>
          {initial.text?<><span aria-hidden="true">←</span>返回项目</>:<HomeIcon/>}
        </button>
        <h1>规则与排版</h1>
      </div>
      <div className="s-tools">
        <button className="quiet s-history" aria-pressed={history} aria-label="试排记录" disabled={locked} onClick={openHistory}>
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M3 3v5h5M3.5 7A7 7 0 1 1 3 12M10 6v4l3 2"/></svg><span>试排记录</span>
        </button>
        <button className="quiet s-screen" aria-label={full?'退出宽屏':'宽屏排版'} onClick={widen}>
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d={full?'M2 7h5V2m6 0v5h5M2 13h5v5m6 0v-5h5':'M2 7V2h5m6 0h5v5M2 13v5h5m6 0h5v-5'}/></svg>
          <span>{full?'退出宽屏':'宽屏排版'}</span>
        </button>
        <button className="s-toggle" onClick={()=>{flip(!preview);recents(false)}}>{preview?'继续编辑':'看预览'}</button>
      </div>
    </header>
    {error&&<div className="s-bar" role="alert"><span>{error}</span>
      <button type="button" className="quiet" onClick={()=>notify('')}>关闭</button></div>}
    {status&&<div className="s-bar" role="status"><span>{status}</span>
      <button type="button" className="quiet" onClick={()=>message('')}>关闭</button></div>}
    <div className="s-work">
      <aside className="s-toolsheet">
        <div className="s-controls" ref={controls}>
          {!ready?<p>正在读取工作区…</p>:history?
            <Recents data={data} open={id=>replaceDraft(()=>{void restore(id)})} close={()=>recents(false)}
              demo={()=>replaceDraft(()=>{reset();update(example());dirty(false);label('base-0');mark(false);section('稿件')
                recents(false);peek(undefined);stage(undefined);selectPhoto(undefined);move(centered)})}/>:
            completed?<Results job={job} disabled={locked} edit={()=>{reset();label('local');mark(false)}} download={download}/>:
            <fieldset disabled={locked} className="s-edit">
              <Presets settings={d.settings} data={data} disabled={locked} label={preset} modified={modified}
                apply={apply} save={store} notify={notify}/>
              <div className="s-tabs" role="group" aria-label="编辑选项">
                {tabs.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>section(t)}>{t}</button>)}
              </div>
              {tab==='稿件'&&<>
                {revert&&<button className="s-link" onClick={()=>{update(revert.d);peek(revert.p);stage(undefined)}}>撤回新建空白稿</button>}
                <SourceControls value={d} change={change} clear={()=>{stage({d,p:source});peek(undefined)
                  change({source:{kind:'text',text:''},title:'',author:'',subtitle:'',series:''})}}
                  choose={publish?()=>replaceDraft(()=>choosePdf(true)):undefined} info={info}/></>}
              {tab==='规则'&&<RuleControls rules={d.settings.rules} change={rules=>change({settings:{...d.settings,rules}})}/>}
              {tab==='排版'&&<><button type="button" onClick={()=>section('封面')}>设置封面</button><LayoutControls layout={d.settings.layout} change={layout}/></>}
              {tab==='封面'&&<CoverControls d={d} layout={layout} photo={photo} crop={crop} setCrop={c=>{reset();dirty(true);move(c)}} pick={pick}/>}
              {tab==='封面'&&<CoverPrompt d={d} doc={source} pick={pick}/>}
            </fieldset>}
        </div>
        {ready&&!history&&(!completed||busy)&&<footer className="s-actions">
          {locked?<><span role="status">{busy||stages[job?.stage||'prepare']||'排版中'}…</span>
            <button onClick={cancel}>取消</button></>:<>
            <div className="s-export">
              <select aria-label="输出格式" value={d.format} onChange={e=>change({format:e.target.value as Design['format']})}>
                <option value="all">EPUB + PDF + TeX</option><option value="epub">仅 EPUB</option>
                <option value="pdf">PDF + TeX</option><option value="tex">仅 TeX 源码</option>
              </select>
              <button className="primary" onClick={start}>生成试样</button>
            </div>
            {!data.xelatex&&['all','pdf'].includes(d.format)&&<small>未检测到 XeLaTeX，只能提供源码和已选的 EPUB。</small>}
          </>}
        </footer>}
      </aside>
      <Proof d={d} send={send} photo={photo} crop={crop} source={source} view={view} show={show} job={job}/>
    </div>
  </div>
}
