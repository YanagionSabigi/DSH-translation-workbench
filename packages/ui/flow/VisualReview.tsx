import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import type {ChecklistDiagnosis,Material} from '../../contracts/book-material.ts'
import {textLimit} from '../../contracts/book-material.ts'
import {repairFindingsPrompt} from '../../contracts/round-instructions.ts'
import {needsTranslation,type ScreenChoice,type ScreenFinding,type VisualOperation,type VisualState,type VisualRow,type VisualChoice,type VisualTask} from '../../contracts/visual-review.ts'
import {DraftResult,useFillDraft,type Receipt} from './Draft.tsx'
import {AddFile,PagePicker,Pager} from './Materials.tsx'
import {editionName,fileDate,message,type Library} from './library.ts'
import {ReviewText,Speech} from './ReviewMarkup.tsx'
import {Comparison,evidenceText,FormulaEditor,Proof,SourceLine,Translation} from './VisualContent.tsx'
import {FirstPass,ScreenLabel,ScreenPanel,screenGroup} from './VisualScreen.tsx'
import {startView,useReadingPosition,useVisualProgress,useVisualReply,type Selection} from './visual-progress.ts'
import {saveAs} from '../studio/transfer.ts'
import {visualStyles} from './visual-style.ts'

type Props={library:Library,initial?:Material,basis?:Material,version:number,storageKey:string,select:(file:Material)=>void,prepare:(file?:Material)=>void,useBasis:(file:Material)=>void}
const titles={structure:'全书结构稿',markdown:'Markdown 图文',all:'全书清单',suspects:'仅含可疑项',unknown:'清单范围未确认'}
const labels={keep:'已接受',edit:'已手改',omit:'已排除',accepted:'已接受修改'}
const modelLabels={keep:'模型已接受',omit:'模型排除',restore:'模型还原'}
const pageSize=12
const name=(file:Material)=>editionName(file)+' / '+file.name+' · '+fileDate(file)
const sourceOrder=(file:Material)=>file.name==='book.json'||file.name==='cache.json'||file.group==='issues'?0:1
type Mutation=Exclude<VisualOperation,{kind:'open'}>
type Change<T>=T extends Mutation?Omit<T,'token'>:never
const activity:Record<Mutation['kind']|'layout',string>={
  layout:'保存进度',
  submit:'生成提示词',request:'生成提示词',retry:'生成返工提示词',receive:'核对答复',
  screen:'准备初筛',readScreen:'核对初筛结果',cancelScreen:'取消初筛',
  recoverScreen:'载入初筛答复',omitDecorations:'保存页饰决定',
  mark:'保存决定',decide:'保存决定',translation:'保存决定',upload:'核对替代图',
  cancel:'恢复选择',recover:'恢复旧工单',publish:'另存修订稿',
}
const defaultSelection=(row:VisualRow):Selection=>({note:'',mode:row.kind==='image'?'auto':'redraw'})
const rowEditable=(item:VisualRow,v?:VisualChoice)=>!v&&!item.editIssue&&(!!item.original||item.kind==='formula'&&!!item.quote.trim())

const flagged=(row:VisualRow,screen?:VisualState['screen'])=>row.suspect||!!screen?.issues?.[row.id]||screen?.results?.[row.id]?.action==='review'

export function VisualReview(props:Props){
  const {library:l,initial,select,version,prepare}=props
  const [files,list]=useState<Material[]>([]),[chosen,choose]=useState<Material>()
  const [state,set]=useState<VisualState>()
  const [problem,diagnose]=useState<ChecklistDiagnosis>()
  const [loading,load]=useState(true),[error,warn]=useState(''),[receipt,show]=useState<Receipt>()
  const fillDraft=useFillDraft(l.session,chosen?.key)
  const seq=useRef(0),picked=useRef(initial)
  async function open(preferred?:Material,refresh=false){
    const n=++seq.current
    load(true);warn('');show(undefined);diagnose(undefined)
    try{
      const catalog=refresh?await l.visualSources(preferred?.group==='issues'?preferred.key:undefined):undefined
      const items=catalog?catalog.items.sort((a,b)=>sourceOrder(a)-sourceOrder(b)||b.updated-a.updated):files
      if(seq.current!==n)return
      list(items)
      let last=''
      try{last=localStorage.getItem(props.storageKey)??''}catch{/* Only a file key, never book contents. */}
      // An explicit history entry must never open another edition, even at the same path.
      const file=preferred?items.find(f=>f.key===preferred.key):
        items.find(f=>f.key===props.basis?.key)??items.find(f=>f.key===last)??items[0]
      if(preferred&&!file){
        choose(preferred);set(undefined);picked.current=preferred
        if(items.some(f=>f.path===preferred.path))throw Error('这份底稿已更新，请重新选择版本。')
        const issues=catalog?.diagnosis
        if(issues?.key!==preferred.key)throw Error('无法读取这份底稿，文件可能已更新、移除或不含可审校的图文。请重新选择。')
        diagnose(issues)
        warn(issues.duplicateIds.length?'清单含重复编号，无法确认对应的图片或公式。请先修复清单。':'无法确认这份图文清单的格式，请检查文件内容或另存修复稿。')
        return
      }
      choose(file);picked.current=file
      if(!file){set(undefined);return}
      select(file)
      const next=await l.visual(file,{kind:'open'})
      if(seq.current===n){
        set(next)
        try{localStorage.setItem(props.storageKey,file.key)}catch{/* This session still remembers the selection. */}
      }
    }catch(e){if(seq.current===n){set(undefined);warn(message(e))}}
    finally{if(seq.current===n)load(false)}
  }
  useEffect(()=>{
    void open(picked.current,true)
    return ()=>{seq.current++}
  },[version,l.visualSources])
  const repair=(file:Material)=>fillDraft(repairFindingsPrompt(file.path,problem?.badIndices??state?.badIndices??[],problem?.duplicateIds??state?.duplicateIds??[]),show)
  return <div className="q-visual">
    <style>{visualStyles}</style>
    <div className="v-file">
      {(files.length>0||chosen)&&<label>图文底稿<select aria-label="图文底稿" disabled={loading||l.editing} value={chosen?.key??''}
        onChange={e=>void open(files.find(f=>f.key===e.target.value))}>
        {chosen&&!files.some(f=>f.key===chosen.key)&&<option value={chosen.key} disabled>{name(chosen)} · 无法打开</option>}
        {files.map(f=><option key={f.key} value={f.key}>{name(f)}</option>)}
      </select></label>}
      {chosen&&!error&&<button type="button" className="quiet" disabled={loading||l.editing} onClick={()=>prepare(chosen)}>生成全书清单</button>}
    </div>
    {loading?<small role="status">正在核对图片和公式…</small>:error?<div className="v-notice">
      <p role="alert">{error}</p>
      {chosen&&problem&&<button type="button" onClick={()=>repair(chosen)}>修复清单格式</button>}
    </div>:!state?<div className="v-empty">
      <h3>先找出书里的图片与公式</h3>
      <p>打开含有图片和公式的结构稿、工作台缓存或 Markdown 稿，即可直接审校。扫描 PDF 可先让会话逐页整理原图、图注和公式。</p>
      <button type="button" className="primary" onClick={()=>prepare()}>生成全书清单</button>
    </div>:<>
      {state.skipped>0&&<div className="v-notice">
        <p>有 {state.skipped} 项编号冲突或格式不完整，已跳过。其余条目沿用原始编号。</p>
        <button type="button" disabled={l.editing} onClick={()=>repair(state.source)}>修复清单格式</button>
      </div>}
      <VisualSheet key={state.source.key} initial={state} library={l} useBasis={props.useBasis}
        reload={()=>void open(state.source,true)} onCopy={copy=>list(files=>[copy,...files.filter(f=>f.key!==copy.key)])}/>
    </>}
    {receipt&&<DraftResult value={receipt} session={l.session}/>}
  </div>
}

type CardProps={suspect:boolean,task?:VisualTask,model?:ScreenChoice,issue?:string,finding?:ScreenFinding,decision?:NonNullable<VisualState['translations']>[string],undoTranslation:()=>void,library:Library,row:VisualRow,value?:VisualChoice,busy:boolean,selected?:Selection,
  select:(v?:Selection)=>void,edit:()=>void,mark:(choice:{mode:'keep'|'omit'}|null)=>void,upload:(key:string)=>void}
function Item({library,row,suspect,model,task,issue,finding,decision,undoTranslation,value,busy,selected,select,edit,mark,upload}:CardProps){
  const image=row.kind==='image'
  const [removing,askRemove]=useState(false)
  const active=selected!==undefined
  const available=!model&&rowEditable(row,value)
  const reason=evidenceText(row.reason),suggestion=evidenceText(row.suggestion)
  const changed=value?.mode==='edit'||value?.mode==='accepted'||model?.mode==='restore'
  const decisionMode=value?.mode??model?.mode
  const redo=task?.vote==='redo',requested=!decisionMode&&!!task&&!task.vote
  const status=decisionMode==='omit'?' is-omitted':redo?' is-redo':decisionMode?' is-decided':active||requested?' is-selected':''
  return <article className={'v-card v-item '+(image?'v-image':'v-math')+status} data-visual-id={row.id}>
    <div className="v-heading">
      <SourceLine row={row}/>
      <span className={'v-badge '+(decisionMode==='omit'||!decisionMode&&suspect?'v-suspect':decisionMode?'v-done':'')}>
        {redo?'已打回':value?labels[value.mode]:model?modelLabels[model.mode]:active||requested?'待修改':suspect?'可疑':'待审'}
      </span>
    </div>
    <Proof library={library} row={row} manual={value?.mode==='edit'?value:undefined} candidate={value?.mode==='accepted'?value.candidate:model?.mode==='restore'?model.candidate:undefined}/>
    {model?<div className="v-screen-label"><span><ReviewText text={evidenceText(model.reason)??''}/></span></div>:
      !value&&finding&&<ScreenLabel finding={finding} formula={!image}/>}
    {!value&&issue&&<p className="v-warn">{issue}</p>}
    <Translation {...{row,decision,busy}} translate={undoTranslation}/>
    {changed&&<details><summary>查看原始 OCR</summary><Proof library={library} row={row}/></details>}
    {value?.mode==='omit'?<p className="v-warn">已标记从副本删除。原图和清单编号保留，请复核图号与正文引用。</p>:
      !model&&(reason||suggestion)&&<div className="q-chat-group">
        {reason&&<Speech label="核对依据" text={reason}/>}
        {suggestion&&<Speech label="AI 建议" text={suggestion} reply/>}
      </div>}
    <div className="v-foot">
      {!value&&!model&&<label className="q-tick" title={row.editIssue??(!available?'缺少原图或公式，暂不能请求修改':undefined)}>
        <input type="checkbox" aria-label={'选择 '+row.id} checked={active} disabled={busy||!available}
          onChange={e=>{askRemove(false);select(e.target.checked?defaultSelection(row):undefined)}}/>修改说明
      </label>}
      <div className="v-actions">
        {model?<>{model.mode!=='keep'&&<button type="button" disabled={busy} onClick={()=>mark({mode:'keep'})}>恢复原图</button>}
          <button type="button" disabled={busy} onClick={()=>mark(null)}>改判</button>
        </>:value?<button type="button" disabled={busy} onClick={()=>mark(null)}>撤销决定</button>:!active&&<>
          <button type="button" className="v-accept" disabled={busy} title={image?'接受当前图片，不作修改':'接受当前公式，不作修改'}
            onClick={()=>{askRemove(false);mark({mode:'keep'})}}>接受</button>
          {image&&!removing&&<button type="button" className="v-delete" disabled={busy} onClick={()=>askRemove(true)}>从副本删除</button>}
        </>}
        {!image&&!active&&<button type="button" disabled={busy||!!row.editIssue} onClick={edit}>编辑公式</button>}
      </div>
    </div>
    {image&&!value&&!model&&!active&&(removing?<div className="v-response">
      <p className="v-warn">仅在新副本中删除此图{row.display?'及图注':''}。原图和清单编号保留，请复核图号与正文引用。</p>
      <div className="v-actions">
        <button type="button" disabled={busy} onClick={()=>askRemove(false)}>取消删除</button>
        <button type="button" disabled={busy} className="v-delete" onClick={()=>{askRemove(false);mark({mode:'omit'})}}>确认删除</button>
      </div>
    </div>:!busy&&available&&<AddFile library={library} type="visual" done={item=>upload(item.key)}/>)}
    {active&&image&&<div className="v-mode" role="group" aria-label={'任务模式 '+row.id}>
      <button type="button" aria-pressed={selected.mode==='auto'} disabled={busy}
        onClick={()=>select({...selected,mode:'auto'})}>按说明处理</button>
      <button type="button" aria-pressed={selected.mode==='redraw'} disabled={busy}
        onClick={()=>select({...selected,mode:'redraw'})}>重绘并翻译</button>
    </div>}
    {active&&<textarea aria-label={'修改说明 '+row.id} rows={2} maxLength={2000} disabled={busy} value={selected.note}
      placeholder={!image?'如修复上下标，保留公式编号':selected.mode==='redraw'?'如译出图例，保留刻度':
        row.display?'如这是表格，请还原为可编辑表格，不要重绘':'如这是误识别的字形，请还原为行内文字或公式'}
      onChange={e=>select({...selected,note:e.target.value})}/>}
  </article>
}

function VisualSheet({library:l,initial,useBasis,onCopy,reload}:{
  library:Library,initial:VisualState,useBasis:Props['useBasis'],onCopy:(copy:Material)=>void,reload:()=>void,
}){
  const [data,set]=useState(initial)
  const [receiptNote,notify]=useState('')
  const progress=useVisualProgress(l,initial)
  const [discard,askDiscard]=useState(false)
  const [failedScreen,failed]=useState<string>()
  function downloadNotes(){
    const file=JSON.stringify({sourceKey:initial.source.key,...progress.draft},null,2)
    saveAs(new Blob([file],{type:'application/json'}),'图文未存意见.json')
  }
  const {selected,imageNote,formulaNote,view}=progress.draft
  const {page:index,filter:kind,suspects,query,compare}=view
  const [pending,wait]=useState<Mutation['kind']|'layout'>(),[warning,warn]=useState(''),[receipt,show]=useState<Receipt>()
  const busy=!!pending
  const fillDraft=useFillDraft(l.session,initial.source.key)
  const [editor,edit]=useState<VisualRow>(),[reject,rejecting]=useState<string>(),[cancel,confirm]=useState(false)
  const top=useRef<HTMLDivElement>(null),flight=useRef(false),returnTo=useRef<string>()
  const {current,choices,model,rows,published,screen}=data
  const catalog=useMemo(()=>new Map(rows.map(r=>[r.id,r])),[rows])
  const tasks=useMemo(()=>new Map(current?.items.map(t=>[t.id,t])),[current])
  const needsOriginal=(t:VisualTask)=>!!catalog.get(t.id)?.editIssue&&t.vote!=='keep'
  const pendingTranslation=(task:VisualTask)=>needsTranslation(current,task,data.translations)
  const pendingItems=current?.items.filter(t=>!t.vote||needsOriginal(t)||pendingTranslation(t))??[]
  const count=Object.keys(selected).length,unresolved=pendingItems.length
  const returned=current?.items.filter(t=>t.vote==='redo'&&!needsOriginal(t)).length??0
  const blocked=!!(unresolved||returned),waiting=current?.status==='waiting',diff=current?.status==='compare'&&compare
  const locked=!!(editor||reject||busy||l.progress)
  const leaving=locked||progress.dirty
  function chooseItems(next:Record<string,Selection>,anchor?:string){
    const ids=Object.keys(next)
    progress.patch({selected:next,
      imageNote:ids.some(id=>catalog.get(id)?.kind==='image')?imageNote:'',
      formulaNote:ids.some(id=>catalog.get(id)?.kind==='formula')?formulaNote:'',
      view:{...view,anchor,...(!ids.length&&kind==='selected'?{filter:'all',page:0}:{})}})
  }
  useLayoutEffect(()=>{l.edit(leaving);return ()=>l.edit(false)},[leaving,l.edit])
  useReadingPosition(top,initial,progress,locked)
  useEffect(()=>{
    if(editor||!returnTo.current)return
    const id=returnTo.current
    top.current?.querySelector<HTMLElement>('[data-visual-id="'+id+'"]')?.scrollIntoView({block:'nearest'})
    returnTo.current=undefined
  },[editor,data.token])
  const backToTop=()=>top.current?.scrollIntoView({block:'start'})
  function toggle(next:boolean,filter:typeof kind='all'){
    progress.view({...startView,filter,compare:next,anchor:undefined});warn('');notify('');show(undefined)
  }
  function fill(text:string){void fillDraft(text,show)}
  useVisualReply(l,data,current,leaving,()=>act({kind:'receive'},true),warn)
  // A completed draft is frozen. Rereading a changed file must not undo
  // later corrections. Old label-only orders still accept corrected labels.
  const watchScreen=screen?.firstPass||screen?.results&&!screen.answerKey?undefined:screen
  useVisualReply(l,data,watchScreen,leaving,()=>act({kind:'readScreen'},true),warn)
  async function findScreens(from?:string){
    const next=await l.visual(data.source,{kind:'open',screenFrom:from})
    if(!top.current)return
    if(next.token!==data.token)throw Error('图文进度已变化，请刷新后查找初筛答复。')
    set(old=>({...old,screenFrom:next.screenFrom,screenArchives:from?
      [...(old.screenArchives??[]),...(next.screenArchives??[])]:next.screenArchives}))
  }
  async function moreScreens(){
    if(flight.current||!data.screenFrom)return
    flight.current=true;wait('recoverScreen')
    try{await findScreens(data.screenFrom)}
    catch(e){warn(message(e))}
    finally{flight.current=false;wait(undefined)}
  }
  async function loadFile(file:File){
    try{
      if(!file.size||file.size>textLimit)throw Error('请选择完整的初筛答复 JSON，最大 12 MiB。')
      const reply=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
      if(top.current)await act({kind:'readScreen',reply})
    }catch(e){warn(message(e))}
  }
  async function openLayout(file:Material){
    if(flight.current)return
    flight.current=true;wait('layout')
    try{
      // The page may unmount before the debounce timer fires.
      await progress.flush()
      if(top.current)useBasis(file)
    }catch(e){warn(message(e))}
    finally{flight.current=false;wait(undefined)}
  }
  async function act(op:Change<Mutation>|{kind:'submit'},automatic=false){
    if(flight.current)return
    flight.current=true;wait(op.kind)
    if(!automatic){warn('');notify('');show(undefined)}
    try{
      const stamp=await progress.flush()
      const result=await l.visual(data.source,op.kind==='submit'?{kind:'submit',token:data.token,stamp:stamp!}:{...op,token:data.token})
      if(!top.current)return
      progress.accept(result);set(result);confirm(false);rejecting(undefined);warn('')
      if(automatic)show(undefined)
      if(op.kind==='screen'){
        fill(result.screen!.prompt)
        return
      }
      if((op.kind==='readScreen'||op.kind==='recoverScreen')&&result.screen?.firstPass){
        if(result.published?.file)onCopy(result.published.file)
        if(result.published)await l.refresh({silent:true,afterSave:true})
        if(!automatic||result.progress?.view.filter==='screenPending')backToTop()
        return true
      }
      if(op.kind==='cancelScreen'||op.kind==='readScreen'||op.kind==='recoverScreen'||op.kind==='omitDecorations')return true
      if(op.kind==='receive'&&current?.status==='compare')
        notify(result.token===data.token?'已重新读取，本轮结果没有变化。':'已重新读取，请复核更新后的候选。')
      if(op.kind==='mark'||op.kind==='decide'||op.kind==='translation'){
        if(op.kind==='mark'&&!op.choice&&model?.[op.id]){
          const next=rows.filter(r=>!result.choices[r.id]&&!result.model?.[r.id])
          const page=Math.floor(next.findIndex(r=>r.id===op.id)/pageSize)
          returnTo.current=op.id
          progress.view({...startView,filter:'screenPending',page,anchor:op.id})
        }else progress.view({anchor:op.id})
        edit(undefined);return
      }
      if(op.kind==='submit'||op.kind==='request'||op.kind==='retry'){
        fill(result.current!.prompt)
      }else if(op.kind==='publish'){
        if(result.published?.file)onCopy(result.published.file)
        await l.refresh({silent:true,afterSave:true})
        if(top.current&&result.published?.prompt)fill(result.published.prompt)
      }
      if(op.kind==='upload'||op.kind==='receive'&&current?.status==='waiting')
        progress.view({...startView,compare:true,anchor:undefined})
      if(op.kind==='receive'&&current?.status==='compare')return true
      backToTop()
      return true
    }catch(e){
      warn(message(e))
      if(op.kind==='readScreen'){
        failed(screen?.requestId)
        // A previous job may have finished after this panel was opened.
        if(!automatic&&op.reply===undefined)try{
          await findScreens()
        }catch{/* Keep the original error and manual import available. */}
      }
      if(!automatic)backToTop()
      return false
    }
    finally{flight.current=false;wait(undefined)}
  }
  const searchText=query.trim().toLocaleLowerCase()
  const filtered=useMemo(()=>rows.filter(r=>
    (!suspects||flagged(r,screen))&&(kind==='all'||kind===r.kind||kind==='selected'&&r.id in selected||
      (kind==='unreviewed'||kind==='screenPending')&&!choices[r.id]&&!model?.[r.id]||
      kind==='model'&&model?.[r.id]||r.kind==='image'&&kind===screenGroup(screen?.results?.[r.id]))&&
    (!searchText||[r.id,r.caption,r.quote,r.location,r.reason,r.page,r.current_translation,r.previous_translation,
      model?.[r.id]?.reason,screen?.results?.[r.id]?.reason].join(' ').toLocaleLowerCase().includes(searchText))),
    [rows,suspects,kind,selected,searchText,choices,model,screen])
  const comparisons=kind==='unreviewed'?pendingItems:current?.items??[]
  const total=diff?comparisons.length:filtered.length
  const at=Math.max(0,Math.min(index,Math.ceil(total/pageSize)-1))
  function go(page:number){
    if(locked)return
    progress.view({page,anchor:undefined})
    backToTop()
  }
  const remaining=rows.filter(r=>!choices[r.id]&&!model?.[r.id]).length
  const hasModel=!!Object.keys(model??{}).length
  const slice=<T,>(items:T[])=>items.slice(at*pageSize,(at+1)*pageSize)
  const visible=slice(filtered)
  const approvedTranslations=Object.values(data.translations??{}).filter(t=>t.vote==='approve').length
  const graphics=[...Object.values(choices),...Object.values(model??{})].filter(c=>c.mode!=='keep').length
  const changed=approvedTranslations+graphics
  const images=rows.filter(r=>r.kind==='image').length
  const issueCount=rows.filter(r=>flagged(r,screen)).length
  const screenFormulas=useMemo(()=>screen?.ids.filter(id=>catalog.get(id)?.kind==='formula').length??0,[catalog,screen])
  const selectedImages=Object.keys(selected).filter(id=>catalog.get(id)?.kind==='image').length
  const outside=count-visible.filter(r=>r.id in selected).length
  const copy=data.coverage==='structure'||data.coverage==='markdown'
  const applyName=copy?'另存修订稿':'导出替换材料'
  const status=pending?'正在'+(pending==='publish'&&!copy?'导出替换材料':activity[pending])+'…':
    progress.dirty?'正在保存…':progress.confirmed?'进度已保存':progress.saved?'已自动保存':''
  const header=<div className="v-intro">
    {diff&&<label className="v-pending-only">
      <input type="checkbox" disabled={locked} checked={kind==='unreviewed'} onChange={e=>{
        toggle(true,e.target.checked?'unreviewed':'all');backToTop()
      }}/>仅看未审
    </label>}
    <PagePicker pages={Math.ceil(total/pageSize)} index={at} go={go} disabled={locked} label="跳至图文页"/>
    <div className="v-actions">
      {current?.status==='compare'&&<button type="button" disabled={busy||!!reject||!!l.progress} onClick={()=>toggle(!diff)}>{diff?'查看原清单':'前后对比'}</button>}
      {diff&&!blocked&&remaining>0&&<button type="button" disabled={locked} onClick={()=>{
        toggle(false,'unreviewed');backToTop()
      }}>继续审核 {remaining} 项</button>}
      {current?.status==='compare'&&current.requestId?.startsWith('user-upload-')!==true&&
        <button type="button" disabled={busy||!!reject||!!l.progress} onClick={()=>void act({kind:'receive'})}>重新读取本轮结果</button>}
      {!blocked&&(!screen||screen.results)&&rows.some(r=>!model?.[r.id]&&!choices[r.id]&&(r.kind==='formula'||rowEditable(r)))&&
        <button type="button" disabled={locked} onClick={()=>void act({kind:'screen'})}>{screen?'重新初筛':'模型初筛'}</button>}
      {rows.length>0&&<>
        {progress.error?<>
          <small role="alert" className="v-warn">{progress.error}</small>
          <button type="button" disabled={locked} onClick={downloadNotes}>下载未存意见</button>
          <button type="button" disabled={locked} onClick={()=>discard?reload():askDiscard(true)}>
            {discard?'放弃本窗口未存意见':'重新载入进度'}
          </button>
          {discard&&<button type="button" onClick={()=>askDiscard(false)}>取消</button>}
        </>:
          <small role="status">{status}</small>}
        <button type="button" disabled={locked} onClick={()=>void progress.flush(true)}>保存进度</button>
      </>}
      {(changed>0||screen?.firstPass)&&(copy||!blocked)&&!published&&<button type="button" className="primary" disabled={locked}
        onClick={()=>void act({kind:'publish',confirmedOnly:true})}>{applyName}</button>}
    </div>
  </div>
  return <div ref={top} className="v-sheet">
    {warning&&<p role="alert" className="v-warn">{warning}</p>}
    {editor?<FormulaEditor library={l} row={editor} choice={choices[editor.id]} busy={busy}
      close={()=>edit(undefined)} save={input=>void act({kind:'mark',id:editor.id,choice:{mode:'edit',...input}})}/>:<>
      {diff?<div className="v-review-head">
        <div className="v-title"><h3>前后对比</h3><small>第 {current.number} 轮</small></div>
        <div className="v-progress" role="status" aria-label="本轮进度" aria-atomic="true">
          <span>待复核 <b>{unresolved}</b></span>
          <span>已打回 <b>{returned}</b></span>
        </div>
      </div>:<div className="v-review-head">
        <div className="v-title"><h3>{titles[data.coverage]}</h3>
          <small>图片 {images}　公式 {rows.length-images}　可疑 {issueCount}</small>
        </div>
        <div className="v-progress" role="status" aria-label="全书进度" aria-atomic="true">
          <span>{hasModel?'已处理':'已审'} <strong><b>{rows.length-remaining}</b> / <b>{rows.length}</b></strong></span>
        </div>
      </div>}
      {header}
      {copy&&!!graphics&&!published&&(blocked||!!count)&&<small>{hasModel?'修订稿含初筛和人工决定，共 '+graphics+' 处图文改动。':'修订稿仅包含已确认的 '+graphics+' 处图文改动。'}</small>}
      {!count&&data.archives?.map(order=><div key={order.key} className="v-notice">
        <small>旧工单 · 第 {order.number} 轮 · {order.count} 项　{new Date(order.updated).toLocaleString('zh-CN')}</small>
        <button type="button" disabled={locked} onClick={()=>void act({kind:'recover',key:order.key})}>恢复旧工单</button>
      </div>)}
      {receiptNote&&<small role="status">{receiptNote}</small>}
      {diff&&count>0&&<small role="status">另有 {count} 项修改说明已保留，可在「查看原清单」中继续编辑。</small>}
      {!published&&screen?.problem&&<p role="alert" className="v-warn">初筛已保存，尚未生成正文副本。{screen.problem}</p>}
      {published&&<div className="v-notice">
        <div><b>{published.file?published.screen?'已生成初筛稿':'已另存修订稿':'已导出替换材料，尚未改动书稿'}</b>
          {published.screen?<details className="v-path"><summary>查看保存位置</summary><small>{published.file?.path??published.directory}</small></details>:
            <small>{published.file?.path??published.directory}</small>}</div>
        {approvedTranslations>0&&<small>已选的 {approvedTranslations} 处译文改动仍需用替换提示词另存。请核对新稿后再排版。</small>}
        {published.file&&<button type="button" className={approvedTranslations?'':'primary'} disabled={locked}
          onClick={()=>void openLayout(published.file!)}>{approvedTranslations?'仅用图文修订稿排版':published.screen?'用初筛稿排版':'用修订稿排版'}</button>}
        {published.prompt&&
          <button type="button" disabled={locked} onClick={()=>fill(published.prompt!)}>填入替换提示词</button>}
      </div>}
      {waiting&&<div className="v-notice v-round">
        <div><b>第 {current.number} 轮 · 等待 {current.items.length} 项结果</b>
          <small>{cancel?'撤回后保留选择和修改说明，旧答复不再自动读取。':'答复写入后自动读取'}</small>
          <details><summary>查看请求和输出位置</summary>
            <small>{current.directory}/图文答复.json</small>
            <ul>{current.items.map(t=><li key={t.id}>{t.id}　{t.note||evidenceText(catalog.get(t.id)?.caption)||evidenceText(catalog.get(t.id)?.quote)}</li>)}</ul>
          </details>
        </div>
        <div className="v-actions">
          <button type="button" className="quiet" disabled={busy} onClick={()=>cancel?void act({kind:'cancel'}):confirm(true)}>{cancel?'确认撤回':'撤回本轮'}</button>
          <button type="button" disabled={busy} onClick={()=>fill(current.prompt)}>重新填入提示词</button>
          <button type="button" className="primary" disabled={busy} onClick={()=>void act({kind:'receive'})}>读取本轮结果</button>
        </div>
      </div>}
      {receipt&&<DraftResult value={receipt} session={l.session}/>}
      {diff&&returned>0&&unresolved===0&&<div className="v-notice">
        <b>下一轮只处理打回的 {returned} 项</b>
        <button type="button" className="primary" disabled={busy||!!editor||!!reject||!!l.progress} onClick={()=>void act({kind:'retry'})}>生成返工提示词</button>
      </div>}
      {diff?<div className="v-comparisons">
        {!total&&<div className="v-empty"><b>本轮已全部复核</b>
          <button type="button" disabled={locked} onClick={()=>toggle(true)}>查看全部</button>
        </div>}
        {slice(comparisons).map(task=><Comparison key={task.id} row={catalog.get(task.id)!} library={l} task={task}
          decision={data.translations?.[task.id]} needsVote={pendingTranslation(task)}
          translate={vote=>void act({kind:'translation',id:task.id,vote})}
          keep={()=>void act({kind:'mark',id:task.id,choice:{mode:'keep'}})}
          busy={busy||!!reject&&reject!==task.id} editing={reject===task.id} setEditing={v=>rejecting(v?task.id:undefined)}
          decide={(vote,note)=>void act({kind:'decide',id:task.id,vote,note})}/>)}
      </div>:<>
        {blocked&&!waiting&&<small>当前仅供对照。请在「前后对比」中完成本轮决定。</small>}
        {screen?.firstPass&&<FirstPass order={screen} model={model} pending={remaining} disabled={locked}
          filter={kind} pick={filter=>{toggle(false,filter);backToTop()}}/>}
        <div className="v-filters">
          <div className="v-switch" role="group" aria-label="图文范围">
            <button type="button" aria-pressed={!suspects} disabled={busy} onClick={()=>progress.view({suspects:false,page:0,anchor:undefined})}>全部内容</button>
            <button type="button" aria-pressed={suspects} disabled={busy} onClick={()=>progress.view({suspects:true,page:0,anchor:undefined})}>可疑内容</button>
          </div>
          <select aria-label="图文类型" value={kind} disabled={busy} onChange={e=>{
            const filter=e.target.value as typeof kind
            progress.view({...filter==='selected'?startView:view,filter,page:0,anchor:undefined})
          }}>
            <option value="all">全部类型</option><option value="image">仅图片</option><option value="formula">仅公式</option>
            <option value="unreviewed">仅看未审</option>
            {(screen?.firstPass||kind==='screenPending')&&<option value="screenPending">待我处理</option>}
            {(hasModel||kind==='model')&&<option value="model">模型已处理</option>}
            {screen?.results&&screenFormulas<screen.ids.length&&<>
              <option value="mathImage">疑似公式</option><option value="restore">表格与文字</option>
              <option value="realImage">初筛为图片</option><option value="decoration">页饰与污渍</option>
              <option value="uncertain">待判断</option>
            </>}
            {(count>0||kind==='selected')&&<option value="selected">仅看已选</option>}
          </select>
          <input type="search" aria-label="查找图片与公式" placeholder="搜索图注、公式、章节或页码" value={query}
            maxLength={2000} disabled={busy} onChange={e=>progress.view({query:e.target.value,page:0,anchor:undefined})}/>
        </div>
        {!blocked&&data.screenArchives?.map(file=><div className="v-notice" key={file.key}>
          <small>同版初筛 · {file.count} 项 · {new Date(file.updated).toLocaleString('zh-CN')} · 请求 {file.requestId.slice(0,8)}</small>
          <button type="button" disabled={locked} onClick={()=>void act({kind:'recoverScreen',key:file.key,requestId:file.requestId})}>载入这份初筛答复</button>
        </div>)}
        {!blocked&&data.screenFrom&&<button type="button" disabled={locked}
          onClick={()=>void moreScreens()}>继续查找同版初筛答复</button>}
        {screen&&!screen.firstPass&&!blocked&&<ScreenPanel order={screen} formulas={screenFormulas} busy={locked} eligible={filtered.filter(r=>r.kind==='image'&&!model?.[r.id]&&rowEditable(r,choices[r.id]))}
          allowFile={failedScreen===screen.requestId} loadFile={loadFile} omit={ids=>void act({kind:'omitDecorations',ids})}
          selected={selected} select={chooseItems} fill={()=>fill(screen.prompt)}
          read={()=>void act({kind:'readScreen'})} cancel={()=>void act({kind:'cancelScreen'})}/>}
        {rows.length>0&&!blocked&&(!!count||kind!=='model'&&(kind!=='screenPending'||!!total))&&<div className="v-batch">
          <div className="v-actions">
            <small>{count?'已选图片 '+selectedImages+'、公式 '+(count-selectedImages):'勾选待修改项，可跨页选择'}</small>
            {outside>0&&kind!=='selected'&&<button type="button" className="quiet" disabled={busy} onClick={()=>progress.view({...startView,filter:'selected',anchor:undefined})}>另有 {outside} 项未显示 · 查看已选</button>}
            {!!count&&<button type="button" className="quiet" disabled={busy} onClick={()=>chooseItems({})}>清空已选</button>}
          </div>
          <div className="v-global-notes">
            {selectedImages>0&&<label>图片修改说明<textarea aria-label="图片修改说明" rows={2} maxLength={2000}
              disabled={busy} value={imageNote} placeholder="只用于本轮已选图片，不扩大选择范围" onChange={e=>progress.patch({imageNote:e.target.value})}/></label>}
            {count-selectedImages>0&&<label>公式修改说明<textarea aria-label="公式修改说明" rows={2} maxLength={2000}
              disabled={busy} value={formulaNote} placeholder="只用于本轮已选公式，不扩大选择范围" onChange={e=>progress.patch({formulaNote:e.target.value})}/></label>}
          </div>
          <button type="button" className="primary" disabled={!count||busy} onClick={()=>void act({kind:'submit'})}>生成修改提示词</button>
        </div>}
        {total?<div className="v-grid">
          {visible.map(row=><Item key={row.id} row={row} suspect={flagged(row,screen)} task={tasks.get(row.id)} library={l} finding={screen?.results?.[row.id]} value={choices[row.id]} selected={selected[row.id]}
            model={model?.[row.id]} issue={screen?.issues?.[row.id]}
            decision={data.translations?.[row.id]} undoTranslation={()=>void act({kind:'translation',id:row.id,vote:null})}
            busy={busy||blocked||!!l.progress} edit={()=>{returnTo.current=row.id;edit(row);backToTop()}}
            mark={choice=>void act({kind:'mark',id:row.id,choice})}
            upload={key=>void act({kind:'upload',id:row.id,key})}
            select={value=>{const next={...selected};if(value===undefined)delete next[row.id];else next[row.id]=value;chooseItems(next,row.id)}}/>)}
        </div>:<div className="v-empty"><b>{kind==='screenPending'&&!remaining?screen?.problem?'请核对未能写入副本的图文':'图文已全部处理':rows.length?'当前条件下没有匹配项':'此稿没有识别出图片或公式'}</b>
          {rows.length?<button type="button" onClick={()=>toggle(false)}>清除筛选</button>:
            <p>试试其他版本。若书中仍有图或公式，可用「生成全书清单」逐页核对。</p>}</div>}
      </>}
      <Pager total={total} index={at} pageSize={pageSize} go={go} disabled={locked} label="图文页码"/>
      {total>1&&<button type="button" className="quiet v-top" onClick={backToTop}>回到顶部 ↑</button>}
    </>}
  </div>
}
