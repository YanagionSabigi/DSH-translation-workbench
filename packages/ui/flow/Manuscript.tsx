import React,{useEffect,useMemo,useState} from 'react'
import {formulaPicture} from '../../contracts/flow.ts'
import type {Action,Unit} from '../../contracts/flow.ts'
import {labels} from '../../contracts/agents.ts'
import {renderFormula} from '../../math/renderer.ts'
import {displayExpression,notation} from '../../math/notation.ts'
import {textFormula} from '../../math/unicode.ts'
import {FormulaText} from '../studio/Formula.tsx'
import {verifiedBlob} from '../verified-blob.ts'
import {saveAs} from '../studio/transfer.ts'
import {Diff,PageTitle,Pager,useOffset,useBook,usePage} from './shell.tsx'
import {RunStatus,Plan} from './Plan.tsx'

export function ProofImage({page,save=false,unit}:{page:number,save?:boolean,unit?:string}){
  const {p,send,task}=useBook()
  const [src,show]=useState('')
  useEffect(()=>()=>{if(src)URL.revokeObjectURL(src)},[src])
  async function load(){
    const read=(offset:number)=>unit?send({command:'image',id:p.id,unit,offset}):send({command:'proof',id:p.id,page,offset})
    const meta=await read(0)
    const data=await verifiedBlob(offset=>offset?read(offset):Promise.resolve(meta),meta,new AbortController().signal,()=>{},16*1024*1024)
    const img=new Blob([data],{type:meta.mime})
    if(save)saveAs(img,p.title+'-原页'+page+(meta.mime==='image/png'?'.png':'.jpg'))
    else show(URL.createObjectURL(img))
  }
  return <div>
    <button onClick={()=>src?show(''):void task(load)}>{save?'保存原书首页作参考':src?'收起原图':unit?'查看公式原图':'查看原页 '+page}</button>
    {src&&<img src={src} className="flow-proof" alt={unit?'扫描公式原图':'第 '+page+' 页原图'}/>}
  </div>
}
const kinds:Record<string,string>={title:'章名',heading:'标题',formula:'公式',paragraph:'正文',table:'表格',quote:'引文',
  verse:'保留文字',image:'图注','table-image':'表注'}
export function UnitRow({unit:u,source}:{unit:Unit,source:boolean}){
  const {p,commit,busy,saving,dirty}=useBook()
  const [editing,edit]=useState(false),[value,write]=useState('')
  const [correction,correct]=useState(false)
  const [chemical,chooseChemical]=useState(false)
  const [note,annotate]=useState(false),[body,comment]=useState('')
  const s=source?undefined:u.suggestion
  const actions=s?{command:'decide' as const,unit:u.id,proposal:s.id,hash:s.hash}:null
  async function save(){
    const result=actions?await commit({...actions,action:'edit',value}):
      await commit({command:'edit',unit:u.id,layer:source?'source':'target',value:math?formulaInput:value,...(correction?{correction:true as const}:{})})
    if(result)edit(false)
  }
  const math=editing&&source&&u.kind==='formula'
  const formulaInput=chemical?'\\ce{'+value.trim()+'}':value
  const preview=useMemo(()=>{
    if(!math)return
    const expression=displayExpression(formulaInput)
    if(!expression)return
    const plain=textFormula(expression)
    if(!plain){
      if(expression.startsWith('\\ce{'))return
      try{renderFormula(expression,true)}catch{return}
    }
    return {source:'\\['+expression+'\\]',plain}
  },[math,formulaInput])
  const emptyFormula=!!u.hasPicture&&u.source===formulaPicture
  const start=(erratum=false)=>{
    correct(erratum)
    const copy=source?emptyFormula?'':u.source:s?.after||u.target
    const ce=source&&u.kind==='formula'?displayExpression(copy)?.match(/^\\ce\{([\s\S]*)\}$/):undefined
    chooseChemical(!!ce);write(ce?.[1]??copy);edit(true);dirty(true)
  }
  const formula=u.kind==='formula'||u.kind!=='verse'&&notation(u.source).some(c=>'expression' in c)
  const editable=source?!p.confirmed||formula||p.mode!=='pro':!u.keep&&!s
  return <article className="entry">
    <div className="row spread wrapRow">
      <span className="num">{String(u.no).padStart(3,'0')}　{kinds[u.kind]||u.kind}
        {p.sourceId||p.origin.startsWith('AiNiee')?'　·　原页 '+u.page:''}
        {u.noteLabel&&'　·　注释 '+u.noteLabel}
        {u.referencedNotes&&'　·　本段引注 '+u.referencedNotes.join('、')}
        {formula?'':u.keep?'　·　原样保留':u.sourceFallback?'　·　重排借用原文':''}</span>
      {s&&<b className="good">{labels[s.role]}候选</b>}
      {editable&&!editing&&!note&&<button className="quiet" disabled={busy} onClick={()=>start(source&&p.confirmed&&!formula)}>{source?emptyFormula?'补录公式':formula?'修正公式':'修正源文':u.target?'编辑译稿':'手动填译文'}</button>}
      {source&&p.confirmed&&p.mode!=='pro'&&formula&&u.kind!=='formula'&&!editing&&
        <button className="quiet" disabled={busy} onClick={()=>start(true)}>修正源文</button>}
    </div>
    <div className="flow-passage"><small>{s?'原文提示':'原文'}</small>
      <p className="copy">{u.kind==='verse'?u.source:<FormulaText text={u.source}/>}</p>
    </div>
    {source&&u.sourceChanged&&<p className="warn">已保留缓存译文，请对照修正后的原文核对。</p>}
    {u.priorDraft&&<div className="translation">
      <small>旧草稿 · 待译，未采用{p.mode==='reflow'?'，重排沿用源文':'，初翻只发送原文'}</small>
      <p className="copy">{u.priorDraft}</p>
      {!source&&!s&&!editing&&editable&&<button disabled={busy} onClick={()=>{
        write(u.priorDraft!);edit(true);dirty(true)
      }}>用旧草稿开始修订</button>}
    </div>}
    {source&&u.target&&u.source!==u.target&&<div className="translation"><small>当前译文</small><p className="copy"><FormulaText text={u.target}/></p></div>}
    {u.hasPicture&&<ProofImage page={u.page} unit={u.id}/>}
    {p.proofPages.includes(u.page)&&<ProofImage page={u.page}/>}
    {!source&&!s&&u.target&&<div className="translation">
      <div className="row spread"><small>{p.mode==='reflow'?'当前稿':'已采用译稿'}</small>
        {!editing&&!note&&<button className="quiet" disabled={busy} onClick={()=>{annotate(true);dirty(true)}}>添加批注</button>}</div>
      <p className="copy">{u.kind==='verse'?u.target:<FormulaText text={u.target}/>}</p></div>}
    {note&&<div className="composer">
      <textarea aria-label="批注内容" rows={3} value={body} onChange={e=>comment(e.target.value)}/>
      <div className="flow-actions"><button className="primary" disabled={!body.trim()||saving}
        onClick={async()=>{if(await commit({command:'annotate',unit:u.id,body})){annotate(false);comment('')}}}>保存批注</button>
        <button onClick={()=>{annotate(false);dirty(false)}}>取消</button></div></div>}
    {s&&actions&&<>
      {s.quote!==u.source&&<div><small>原文提示</small><blockquote>{s.quote}</blockquote></div>}
      {u.initial&&u.initial!==s.before&&<div><small>初译</small><p className="copy">{u.initial}</p></div>}
      {u.comments?.map(n=><div key={n.id} className="flow-hint stack">
        <small>{n.reader}的批注{n.layer==='source'?' · 原文':''}</small><blockquote className={n.reader==='微信读书'?'wave':''}>{n.quote}</blockquote>
        <p className="copy">{n.body}</p>{n.suggestion&&<p className="copy">建议　{n.suggestion}</p>}
      </div>)}
      <Diff before={s.before} after={editing?value:s.after}/>
      <p className="reason">{s.reason}</p>
      {!editing&&<div className="flow-actions">
        <button className="primary" disabled={busy} onClick={()=>void commit({...actions,action:'accept'})}>
          {s.role==='translate'?'采纳本段':s.before===s.after?'确认保留':'批准并应用'}</button>
        <button disabled={busy} onClick={()=>start()}>手动修订</button>
        <button disabled={busy} onClick={()=>void commit({...actions,action:'keep'})}>{s.feedback.length?'不采用，继续核对':'不采用'}</button>
      </div>}
    </>}
    {editing&&<div className="stack">
      {math&&<>
        <label className="flow-formula-kind">公式类型
          <select aria-label="公式类型" value={chemical?'chemistry':'math'} onChange={e=>chooseChemical(e.target.value==='chemistry')}>
            <option value="math">数学式（TeX）</option><option value="chemistry">化学式</option>
          </select>
        </label>
        <small>{chemical?'直接输入 H2O、SO4^2- 或 2H2 + O2 -> 2H2O。电荷用 ^ 标明。':'输入一条 TeX 数学式，可省略外层定界符。原图留在提取记录中。'}</small>
        {preview&&<><small>{preview.plain?(preview.plain.kind==='chemistry'?'化学式':'数学式')+' · EPUB 可选文字':'复杂数学式 · EPUB 公式图'}</small>
          <FormulaText text={preview.source}/></>}
      </>}
      {source&&!math&&formula&&p.confirmed&&<small>{correction?'只改文字，保留公式。':'只改公式，保留公式外的原文。'}</small>}
      {correction&&u.target&&!u.keep&&!u.sourceFallback&&<small>保留现译，不会重新提交模型。</small>}
      <textarea aria-label={math?chemical?'化学式内容':'TeX 数学式':'修改整段'} value={value} maxLength={12000} rows={5} onChange={e=>write(e.target.value)}/>
      {math&&!!value.trim()&&!preview&&<small className="warn" role="alert">{chemical?'化学式还不能排版，请核对元素、括号和电荷。复杂结构请切回数学式录入 TeX。':'公式还不能排版，请核对括号、定界符和命令。每次只填一条。'}</small>}
      <div className="flow-actions">
        <button className="primary" disabled={saving||!value.trim()||math&&!preview} onClick={()=>void save()}>{s?'批准手改并应用':source&&formula&&!correction?'保存公式':'保存整段'}</button>
        <button onClick={()=>{edit(false);dirty(false)}}>取消</button>
      </div>
    </div>}
  </article>
}

export function Units({source=false,onlyPending=false}:{source?:boolean,onlyPending?:boolean}){
  const {p,base,send,editing}=useBook()
  const [offset,turn]=useOffset(),[chapter,choose]=useState('')
  const [filter,narrow]=useState<Action<'units'>['filter']>(onlyPending?'pending':'all')
  const [query,queryText]=useState(''),[search,look]=useState('')
  const data=usePage(()=>send({command:'units',...base,offset,chapter:chapter||undefined,filter,query}),[p.revision,chapter,filter,query,offset])
  useEffect(()=>{if(data&&offset&&offset>=data.count)turn(0)},[data?.count,offset])
  return <section className="stack">
    <div className="flow-filters">
      <select disabled={editing} value={chapter} aria-label="浏览章节" onChange={e=>{choose(e.target.value);turn(0)}}>
        <option value="">全部章节</option>
        {p.chapters.map((c,i)=><option key={c.id} value={c.id}>{i+1}　{c.title}</option>)}
      </select>
      {!onlyPending&&<select disabled={editing} value={filter} aria-label="筛选段落"
        onChange={e=>{narrow(e.target.value as typeof filter);turn(0)}}>
        <option value="all">全部段落</option>
        {!source&&<><option value="pending">待审核</option><option value="empty">未翻译</option><option value="draft">已采纳</option></>}
        <option value="formula">全部公式</option>
      </select>}
    </div>
    <form className="row" onSubmit={e=>{e.preventDefault();if(editing)return;queryText(search);turn(0)}}>
      <input placeholder="查找原文或译文" aria-label="查找原文或译文" value={search} maxLength={96} onChange={e=>look(e.target.value)}/>
      <button disabled={editing}>查找</button>
    </form>
    {data&&<>
      <Pager count={data.count} size={data.rows.length} offset={offset} turn={turn}/>
      <div>{data.rows.map(u=><UnitRow key={u.id+'-'+u.version} unit={u} source={source}/>)}</div>
      {data.count>data.rows.length&&<Pager count={data.count} size={data.rows.length} offset={offset} turn={turn}/>}
    </>}
  </section>
}

export function Locate({unit,page,formula,target}:{unit?:string,page?:number,formula?:boolean,target?:boolean}){
  const {p,base,send,editing}=useBook()
  const [opened,toggle]=useState(false)
  const found=usePage(()=>opened&&unit?send({command:'find',...base,ids:[unit]}):Promise.resolve(undefined),
    [p.revision,opened,unit])
  const row=found?.rows[0]
  if(!unit)return page&&p.proofPages.includes(page)?<ProofImage page={page}/>:null
  return <div>
    <button disabled={editing} onClick={()=>toggle(!opened)}>{opened?'收起':target?'定位译稿':formula?'定位公式':'定位原文'}</button>
    {opened&&row&&<UnitRow key={row.id+'-'+row.version} unit={row} source={!target||!p.locked&&p.mode!=='reflow'}/>}
  </div>
}

function Notices(){
  const {p,base,send,editing}=useBook()
  const [offset,turn]=useOffset()
  const [number,change]=useState('')
  const page=Number(number)||undefined
  const data=usePage(()=>send({command:'notices',...base,page,offset}),[p.revision,page,offset])
  useEffect(()=>{if(data&&offset>=data.count&&offset)turn(0)},[data?.count,offset])
  return <div className="stack">
    <input type="number" aria-label="按原页查找" min={1} placeholder="输入原页页码" disabled={editing}
      value={number} onChange={e=>{if(/^\d{0,7}$/.test(e.target.value)){change(e.target.value);turn(0)}}}/>
    {data&&<>
      <Pager count={data.count} offset={offset} size={data.rows.length} turn={turn}/>
      {data.rows.map((n,i)=><div key={offset+i+'-'+n.message} className="flow-box stack">
        <p>{n.message}</p><Locate {...n}/>
      </div>)}
    </>}
  </div>
}

export function SourcePage(){
  const {p,commit,busy,go,editing}=useBook()
  const [view,select]=useState<'original'|'current'|'notices'>(p.noticeCount?'notices':'original')
  const f=p.formats,pro=p.mode==='pro'
  return <div className="stack">
    <PageTitle action={<small>{p.chapters.length} 章　·　{p.total} 个单元</small>}>{pro?p.confirmed?'工作源文':'核对书稿':'校对原文与公式'}</PageTitle>
    <small>{f.figures} 张图　·　{f.formulas} 处公式　·　{f.footnotes} 条注释</small>
    {!!f.scans&&view!=='notices'&&<small>{f.scans} 处公式沿用原图。可在「原文」筛选全部公式后补录。</small>}
    <div className="flow-actions">
      <button aria-pressed={view==='original'} disabled={editing} onClick={()=>select('original')}>原文</button>
      {!pro&&p.confirmed&&(p.translated>0||p.mode==='quick'&&p.locked)&&<button aria-pressed={view==='current'} disabled={editing} onClick={()=>select('current')}>译稿</button>}
      {(p.noticeCount>0||view==='notices')&&<button aria-pressed={view==='notices'} disabled={editing} onClick={()=>select('notices')}>核对提示（{p.noticeCount}）</button>}
      {pro&&<><button onClick={()=>go('rules')}>设置规则</button>
        <button onClick={()=>go('layout')}>调整版式</button></>}
    </div>
    {view==='notices'?<Notices/>:<Units key={view} source={view==='original'}/>}
    {pro&&<div className={editing?"flow-box":"flow-stick"}>
      {!p.confirmed?<><small>确认后固定源文，公式仍可勘误。</small>
        <button disabled={busy} className="primary" onClick={()=>void commit({command:'confirm'},'terms')}>确认源文并提取词表</button></>:
        <button onClick={()=>go('terms')} className="primary">查看术语与人名</button>}
    </div>}
  </div>
}
export function Translate(){
  const {p,commit,busy,go}=useBook()
  const [trial,choose]=useState(p.chapters.find(c=>c.trial&&c.empty)?.id||'')
  return <div className="stack">
    <PageTitle action={<button onClick={()=>go('layout')}>调整初翻版式</button>}>初翻</PageTitle>
    <div className="flow-hint">
      <b>当前稿　{p.ready} / {p.total} 个单元</b>
      <progress value={p.ready} max={p.total}/>
      <p>排版预览会随初翻候选更新。已采纳的段落和保留项不会重复翻译。</p>
    </div>
    <RunStatus/>
    {p.ready+p.pending<p.total&&<>
      <details className="flow-box">
        <summary>先做试译（可选）</summary>
        <label>选择序言或首章<select value={trial} aria-label="试译章节" onChange={e=>choose(e.target.value)}>
          <option value="">选择章节</option>
          {p.chapters.map((c,i)=><option key={c.id} value={c.id} disabled={!c.empty}>{i+1}　{c.title}</option>)}
        </select></label>
        <Plan role="translate" trial chapter={trial}/>
      </details>
      <Plan role="translate"/>
    </>}
    {!!p.pending&&<div className="flow-box stack">
      <b>{p.pending} 段待采纳</b><p>可在下方逐条查看或手改。批量采纳只包含当前版本的初翻候选。</p>
      <button disabled={busy} className="primary" onClick={()=>void commit({command:'adopt',digest:p.adoptHash})}>采纳全部初翻候选（{p.pending}）</button>
    </div>}
    {p.ready===p.total&&<div className="flow-actions">
      <button className="primary" onClick={()=>go('read')}>进入阅读批注</button>
      {p.mode==='pro'&&<button onClick={()=>go('review')}>提前校润</button>}
    </div>}
    <Units/>
  </div>
}
