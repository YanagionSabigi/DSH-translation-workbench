import React,{useEffect,useMemo,useRef,useState} from 'react'
import type {Material} from '../../contracts/book-material.ts'
import {repairFindingsPrompt} from '../../contracts/round-instructions.ts'
import {visualBatchLimit,type VisualOperation,type VisualState,type VisualRow,type VisualChoice,type VisualTask} from '../../contracts/visual-review.ts'
import {DraftResult,useFillDraft,type Receipt} from './Draft.tsx'
import {AddFile,Pager} from './Materials.tsx'
import {editionName,fileDate,message,type Library} from './library.ts'
import {Comparison,FormulaEditor,Proof,SourceLine} from './VisualContent.tsx'
import {visualStyles} from './visual-style.ts'

type Props={library:Library,initial?:Material,version:number,storageKey:string,select:(file:Material)=>void,prepare:(file?:Material)=>void,useBasis:(file:Material)=>void}
const titles={structure:'全书结构稿',markdown:'Markdown 图文',all:'全书清单',suspects:'仅含可疑项',unknown:'清单范围未确认'}
const labels={keep:'已保留',edit:'已手改',omit:'已排除',accepted:'已通过'}
const pageSize=12
const name=(file:Material)=>editionName(file)+' / '+file.name+' · '+fileDate(file)
const sourceOrder=(file:Material)=>file.name==='book.json'||file.name==='cache.json'||file.group==='issues'?0:1
type Mutation=Exclude<VisualOperation,{kind:'open'}>
type Change<T>=T extends Mutation?Omit<T,'token'>:never
type Selection={note:string,mode:'redraw'|'text'}
const rowEditable=(item:VisualRow,v?:VisualChoice)=>!v&&!item.editIssue&&(!!item.original||item.kind==='formula'&&!!item.quote.trim())

export function VisualReview(props:Props){
  const {library:l,initial,select,version,prepare}=props
  const [files,list]=useState<Material[]>([]),[chosen,choose]=useState<Material>()
  const [state,set]=useState<VisualState>()
  const [loading,load]=useState(true),[error,warn]=useState(''),[receipt,show]=useState<Receipt>()
  const fillDraft=useFillDraft(l.session,chosen?.key)
  const seq=useRef(0),picked=useRef(initial)
  async function open(preferred?:Material,refresh=false){
    const n=++seq.current
    load(true);warn('');show(undefined)
    try{
      const items=refresh?(await l.visualSources()).items.sort((a,b)=>sourceOrder(a)-sourceOrder(b)||b.updated-a.updated):files
      if(seq.current!==n)return
      list(items)
      let last=''
      try{last=localStorage.getItem(props.storageKey)??''}catch{/* Only a file key, never book contents. */}
      const file=items.find(f=>f.key===preferred?.key)??items.find(f=>f.path===preferred?.path)??items.find(f=>f.key===last)??items[0]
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
  const repair=(file:Material)=>fillDraft(repairFindingsPrompt(file.path,state?.badIndices??[],state?.duplicateIds??[]),show)
  return <div className="q-visual">
    <style>{visualStyles}</style>
    <div className="v-file">
      {files.length>0&&<label>图文底稿<select aria-label="图文底稿" disabled={loading||l.editing} value={chosen?.key??''}
        onChange={e=>void open(files.find(f=>f.key===e.target.value))}>
        {files.map(f=><option key={f.key} value={f.key}>{name(f)}</option>)}
      </select></label>}
      {chosen&&<button type="button" className="quiet" disabled={loading||l.editing} onClick={()=>prepare(chosen)}>生成全书清单</button>}
    </div>
    {loading?<small role="status">正在核对图片和公式…</small>:error?<div className="v-notice">
      <p role="alert">{error}</p>
      {chosen?.group==='issues'&&<button type="button" onClick={()=>repair(chosen)}>修复清单格式</button>}
    </div>:!state?<div className="v-empty">
      <h3>先找出书里的图片与公式</h3>
      <p>打开含有图片和公式的结构稿、工作台缓存或 Markdown 稿，即可直接审校。扫描 PDF 可先让会话逐页整理原图、图注和公式。</p>
      <button type="button" className="primary" onClick={()=>prepare()}>生成全书清单</button>
    </div>:<>
      {state.skipped>0&&<div className="v-notice">
        <p>有 {state.skipped} 项编号冲突或格式不完整，已跳过。其余条目沿用原始编号。</p>
        <button type="button" disabled={l.editing} onClick={()=>repair(state.source)}>修复清单格式</button>
      </div>}
      <VisualSheet key={state.source.key} initial={state} library={l} useBasis={props.useBasis}/>
    </>}
    {receipt&&<DraftResult value={receipt} session={l.session}/>}
  </div>
}

type CardProps={library:Library,row:VisualRow,value?:VisualChoice,busy:boolean,selected?:Selection,allow:boolean,
  select:(v?:Selection)=>void,edit:()=>void,mark:(choice:{mode:'keep'|'omit'}|null)=>void,upload:(key:string)=>void}
function Item({library,row,value,busy,allow,selected,select,edit,mark,upload}:CardProps){
  const image=row.kind==='image'
  const active=selected!==undefined
  const available=rowEditable(row,value)
  const changed=value?.mode==='edit'||value?.mode==='accepted'
  return <article className={'v-card v-item '+(image?'v-image':'v-math')+(active?' is-selected':'')+
    (value?.mode==='omit'?' is-omitted':'')} data-visual-id={row.id}>
    <div className="v-heading">
      <SourceLine row={row}/>
      <span className={'v-badge '+(value?.mode==='omit'||!value&&row.suspect?'v-suspect':value?'v-done':'')}>
        {value?labels[value.mode]:row.suspect?'可疑':'待审'}
      </span>
    </div>
    <Proof library={library} row={row} manual={value?.mode==='edit'?value:undefined} candidate={value?.mode==='accepted'?value.candidate:undefined}/>
    {changed&&<details><summary>查看原始 OCR</summary><Proof library={library} row={row}/></details>}
    {value?.mode==='omit'?<p className="v-warn">另存时移除这张图片和对应图注，原图保留。</p>:
      (row.reason||row.suggestion)&&<div className={row.suspect&&!changed?'v-reason':'v-detail'}>
        {row.reason&&<p>{row.reason}</p>}
        {row.suggestion&&<small>{row.suggestion}</small>}
      </div>}
    <div className="v-foot">
      {!value&&<label className="q-tick" title={row.editIssue??(!available?'缺少原图或公式，暂不能请求修改':undefined)}>
        <input type="checkbox" aria-label={'选择 '+row.id} checked={active} disabled={busy||!available||!allow&&!active}
          onChange={e=>select(e.target.checked?{note:'',mode:'redraw'}:undefined)}/>{image?'重绘并翻译':'让 AI 改写'}
      </label>}
      <div className="v-actions">
        {value?<button type="button" disabled={busy} onClick={()=>mark(null)}>撤销决定</button>:!active&&<>
          <button type="button" disabled={busy} onClick={()=>mark({mode:'keep'})}>保留</button>
          {image&&<button type="button" className="v-delete" disabled={busy} onClick={()=>mark({mode:'omit'})}>非正文图片，删除</button>}
        </>}
        {!image&&!active&&<button type="button" disabled={busy||!!row.editIssue} onClick={edit}>编辑公式</button>}
      </div>
    </div>
    {image&&!value&&!busy&&available&&<AddFile library={library} type="visual" done={item=>upload(item.key)}/>}
    {active&&image&&<div className="v-mode" role="group" aria-label={'任务模式 '+row.id}>
      <button type="button" aria-pressed={selected.mode==='redraw'} disabled={busy}
        onClick={()=>select({...selected,mode:'redraw'})}>重绘并翻译</button>
      {row.display&&<button type="button" aria-pressed={selected.mode==='text'} disabled={busy}
        onClick={()=>select({...selected,mode:'text'})}>非图片，建议修改</button>
      }
    </div>}
    {active&&<textarea aria-label={'修改要求 '+row.id} rows={2} maxLength={2000} disabled={busy} value={selected.note}
      placeholder={image?selected.mode==='text'?'补充要求（可选），如恢复中文表格或正文，不生成图片':'补充要求（可选），如用 TikZ 重画坐标轴、译出图例':'补充要求（可选），如改成分式、修复上下标'}
      onChange={e=>select({...selected,note:e.target.value})}/>}
  </article>
}

function VisualSheet({library:l,initial,useBasis}:{library:Library,initial:VisualState,useBasis:Props['useBasis']}){
  const [data,set]=useState(initial)
  const [selected,pick]=useState<Record<string,Selection>>({})
  const [imageNote,setImageNote]=useState(''),[formulaNote,setFormulaNote]=useState('')
  const [kind,filter]=useState('all'),[suspects,limit]=useState(false),[query,search]=useState(''),[index,page]=useState(0)
  const [busy,wait]=useState(false),[warning,warn]=useState(''),[receipt,show]=useState<Receipt>()
  const fillDraft=useFillDraft(l.session,initial.source.key)
  const [editor,edit]=useState<VisualRow>(),[reject,rejecting]=useState<string>(),[cancel,confirm]=useState(false)
  const [compare,switchTo]=useState(initial.current?.status==='compare')
  const top=useRef<HTMLDivElement>(null),flight=useRef(false),returnTo=useRef<string>()
  const {current,choices,rows,published}=data
  const catalog=useMemo(()=>new Map(rows.map(r=>[r.id,r])),[rows])
  const needsOriginal=(t:VisualTask)=>!!catalog.get(t.id)?.editIssue&&t.vote!=='keep'
  const count=Object.keys(selected).length,unresolved=current?.items.filter(t=>!t.vote||needsOriginal(t)).length??0
  const returned=current?.items.filter(t=>t.vote==='redo'&&!needsOriginal(t)).length??0
  const blocked=!!(unresolved||returned),waiting=current?.status==='waiting',diff=current?.status==='compare'&&compare
  const dirty=!!(count||editor||reject||imageNote||formulaNote),locked=dirty||busy
  useEffect(()=>{l.edit(locked);return ()=>l.edit(false)},[locked,l.edit])
  useEffect(()=>{
    if(editor||!returnTo.current)return
    const id=returnTo.current
    top.current?.querySelector<HTMLElement>('[data-visual-id="'+id+'"]')?.scrollIntoView({block:'nearest'})
    returnTo.current=undefined
  },[editor])
  const backToTop=()=>top.current?.scrollIntoView({block:'start'})
  function reset(){page(0);filter('all');search('');limit(false)}
  function toggle(next:boolean){reset();switchTo(next);warn('');show(undefined)}
  function fill(text:string){void fillDraft(text,show)}
  async function act(op:Change<Mutation>){
    if(flight.current)return
    flight.current=true;wait(true);warn('');show(undefined)
    try{
      const result=await l.visual(data.source,{...op,token:data.token})
      if(!top.current)return
      set(result);confirm(false);rejecting(undefined)
      if(op.kind==='mark'){edit(undefined);return}
      if(op.kind==='decide')return
      if(op.kind==='request'||op.kind==='retry'){
        pick({});setImageNote('');setFormulaNote('');fill(result.current!.prompt)
      }else if(op.kind==='upload'){
        pick({});setImageNote('');setFormulaNote('')
      }else if(op.kind==='publish'){
        await l.refresh({silent:true,afterSave:true})
        if(top.current&&result.published?.prompt)fill(result.published.prompt)
      }
      if(op.kind!=='publish'){reset();switchTo(result.current?.status==='compare')}
      backToTop()
    }catch(e){warn(message(e));backToTop()}
    finally{flight.current=false;wait(false)}
  }
  const searchText=query.trim().toLocaleLowerCase()
  const filtered=useMemo(()=>rows.filter(r=>
    (!suspects||r.suspect)&&(kind==='all'||kind===r.kind||kind==='selected'&&r.id in selected)&&
    (!searchText||[r.id,r.caption,r.quote,r.location,r.reason,r.page].join(' ').toLocaleLowerCase().includes(searchText))),
    [rows,suspects,kind,selected,searchText])
  const total=diff?current.items.length:filtered.length
  const at=Math.max(0,Math.min(index,Math.ceil(total/pageSize)-1))
  const slice=<T,>(items:T[])=>items.slice(at*pageSize,(at+1)*pageSize)
  const visible=slice(filtered)
  const eligible=visible.filter(r=>rowEditable(r,choices[r.id]))
  const all=!!eligible.length&&eligible.every(r=>r.id in selected)
  const changed=Object.values(choices).filter(c=>c.mode!=='keep').length
  const images=rows.filter(r=>r.kind==='image').length
  const issueCount=rows.filter(r=>r.suspect).length
  const selectedImages=Object.keys(selected).filter(id=>catalog.get(id)?.kind==='image').length
  const selectedTexts=Object.values(selected).filter(value=>value.mode==='text').length
  const outside=count-visible.filter(r=>r.id in selected).length
  const tooMuch=JSON.stringify(selected).length+imageNote.length+formulaNote.length>220000
  function batch(){
    const next={...selected}
    for(const r of eligible){
      if(all)delete next[r.id]
      else if(Object.keys(next).length<visualBatchLimit)next[r.id]??={note:'',mode:'redraw'}
    }
    pick(next)
  }
  const applyName=data.coverage==='structure'||data.coverage==='markdown'?'另存排版副本':'导出替换材料'
  const header=<div className="v-intro">
    <div className="v-title">
      <div><h3>{diff?'前后对比':titles[data.coverage]}</h3>
        {diff?<small>第 {current.number} 轮 · 仅显示上轮要求修改的 {current.items.length} 项</small>:
          <small>图片 {images}　公式 {rows.length-images}　可疑 {issueCount}　已审 {Object.keys(choices).length} / {rows.length}</small>}
      </div>
      {diff&&<small>待复核 {unresolved}　已打回 {returned}</small>}
    </div>
    <div className="v-actions">
      {current?.status==='compare'&&<button type="button" disabled={locked} onClick={()=>toggle(!diff)}>{diff?'查看原清单':'前后对比'}</button>}
      {current?.status==='compare'&&current.requestId?.startsWith('user-upload-')!==true&&
        <button type="button" disabled={locked} onClick={()=>void act({kind:'receive'})}>重新读取本轮结果</button>}
      {changed>0&&!blocked&&!published&&<button type="button" className="primary" disabled={locked} onClick={()=>void act({kind:'publish'})}>{applyName}</button>}
    </div>
  </div>
  return <div ref={top} className="v-sheet">
    {warning&&<p role="alert" className="v-warn">{warning}</p>}
    {editor?<FormulaEditor library={l} row={editor} choice={choices[editor.id]} busy={busy}
      close={()=>edit(undefined)} save={input=>void act({kind:'mark',id:editor.id,choice:{mode:'edit',...input}})}/>:<>
      {header}
      {published&&!blocked&&<div className="v-notice">
        <div><b>{published.file?'已另存排版副本':'已导出替换材料，尚未改动书稿'}</b>
          <small>{published.file?.path??published.directory}</small></div>
        {published.file?<button type="button" className="primary" disabled={locked} onClick={()=>useBasis(published.file!)}>用副本排版</button>:
          <button type="button" disabled={locked} onClick={()=>fill(published.prompt!)}>填入替换提示词</button>}
      </div>}
      {waiting&&<div className="v-notice v-round">
        <div><b>第 {current.number} 轮 · 等待 {current.items.length} 项结果</b>
          <p>把提示词发送到当前会话。完成后读取答复，再逐项比较。原书保持不变。</p>
          {current.drawing?<small>用 HTML 或 TeX 绘制静态 SVG，保留制图源码。</small>:
            current.items.some(t=>t.mode==='text')?<small>非图片项恢复为正文、表格或公式，非空图注改为普通段落。</small>:
              current.items.some(t=>catalog.get(t.id)?.kind==='image')&&<small>旧版请求只收 PNG。可撤回后改用矢量制图。</small>}
          <details><summary>查看请求和输出位置</summary>
            <small>{current.directory}/图文答复.json</small>
            <ul>{current.items.map(t=><li key={t.id}>{t.id}　{t.note||catalog.get(t.id)?.caption||catalog.get(t.id)?.quote}</li>)}</ul>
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
        <button type="button" className="primary" disabled={locked} onClick={()=>void act({kind:'retry'})}>生成返工提示词</button>
      </div>}
      {diff?<div className="v-comparisons">
        {slice(current.items).map(task=><Comparison key={task.id} row={catalog.get(task.id)!} library={l} task={task}
          keep={()=>void act({kind:'mark',id:task.id,choice:{mode:'keep'}})}
          busy={busy||!!reject&&reject!==task.id} editing={reject===task.id} setEditing={v=>rejecting(v?task.id:undefined)}
          decide={(vote,note)=>void act({kind:'decide',id:task.id,vote,note})}/>)}
      </div>:<>
        {blocked&&!waiting&&<small>当前仅供对照。请在「前后对比」中完成本轮决定。</small>}
        <div className="v-filters">
          <div className="v-switch" role="group" aria-label="图文范围">
            <button type="button" aria-pressed={!suspects} onClick={()=>{limit(false);page(0)}}>全部内容</button>
            <button type="button" aria-pressed={suspects} onClick={()=>{limit(true);page(0)}}>可疑内容</button>
          </div>
          <select aria-label="图文类型" value={kind} onChange={e=>{if(e.target.value==='selected')reset();filter(e.target.value);page(0)}}>
            <option value="all">全部类型</option><option value="image">仅图片</option><option value="formula">仅公式</option>
            {(count>0||kind==='selected')&&<option value="selected">仅看已选</option>}
          </select>
          <input type="search" aria-label="查找图片与公式" placeholder="搜索图注、公式、章节或页码" value={query}
            onChange={e=>{search(e.target.value);page(0)}}/>
        </div>
        {rows.length>0&&!blocked&&<div className="v-batch">
          <div className="v-actions">
            <button type="button" className="quiet" disabled={busy||!eligible.length||count===visualBatchLimit&&!all} onClick={batch}>{all?'取消本页':'选择本页'}</button>
            <small>{count?'已选图片 '+selectedImages+'、公式 '+(count-selectedImages):'勾选待修改项，可跨页选择'}</small>
            {outside>0&&kind!=='selected'&&<button type="button" className="quiet" onClick={()=>{reset();filter('selected')}}>另有 {outside} 项未显示 · 查看已选</button>}
            {!!count&&<button type="button" className="quiet" disabled={busy} onClick={()=>{pick({});if(kind==='selected')filter('all')}}>清空已选</button>}
          </div>
          <div className="v-global-notes">
            {selectedImages>0&&<label>图片全局补充提示词<textarea aria-label="图片全局补充提示词" rows={2} maxLength={2000}
              disabled={busy} value={imageNote} placeholder="只用于本轮已选图片，不扩大选择范围" onChange={e=>setImageNote(e.target.value)}/></label>}
            {count-selectedImages>0&&<label>公式全局补充提示词<textarea aria-label="公式全局补充提示词" rows={2} maxLength={2000}
              disabled={busy} value={formulaNote} placeholder="只用于本轮已选公式，不扩大选择范围" onChange={e=>setFormulaNote(e.target.value)}/></label>}
          </div>
          <button type="button" className="primary" disabled={!count||busy||tooMuch} onClick={()=>void act({kind:'request',
            ...(selectedImages?{imageNote}:{}),...(count-selectedImages?{formulaNote}:{}),
            items:Object.entries(selected).map(([id,value])=>({id,note:value.note,mode:value.mode}))})}>生成重绘与改写提示词</button>
        </div>}
        {!blocked&&selectedImages>0&&<small>{selectedTexts===selectedImages?'非图片项恢复为正文、表格或公式，原图保留。':
          selectedTexts?'重绘项用 HTML 内嵌 SVG 或 TeX / TikZ；非图片项恢复为正文、表格或公式。原图和制图源码保留。':
            '用 HTML 内嵌 SVG 或 TeX / TikZ 重绘。保留原图和制图源码。'}</small>}
        {count===visualBatchLimit&&<small>本轮最多选择 {visualBatchLimit} 项。</small>}
        {tooMuch&&<small role="alert">修改要求过长，请分成两轮提交，或缩短单项意见。</small>}
        {total?<div className="v-grid">
          {visible.map(row=><Item key={row.id} row={row} library={l} value={choices[row.id]} selected={selected[row.id]}
            allow={count<visualBatchLimit} busy={busy||blocked} edit={()=>{returnTo.current=row.id;edit(row);backToTop()}}
            mark={choice=>void act({kind:'mark',id:row.id,choice})}
            upload={key=>void act({kind:'upload',id:row.id,key})}
            select={value=>{const next={...selected};if(value===undefined)delete next[row.id];else next[row.id]=value;pick(next)}}/>)}
        </div>:<div className="v-empty"><b>{rows.length?'当前条件下没有匹配项':'此稿没有识别出图片或公式'}</b>
          {rows.length?<button type="button" onClick={reset}>清除筛选</button>:
            <p>试试其他版本。若书中仍有图或公式，可用「生成全书清单」逐页核对。</p>}</div>}
      </>}
      <Pager total={total} index={at} pageSize={pageSize} go={i=>{if(!reject){page(i);backToTop()}}}/>
      {total>1&&<button type="button" className="quiet v-top" onClick={backToTop}>回到顶部 ↑</button>}
    </>}
  </div>
}
