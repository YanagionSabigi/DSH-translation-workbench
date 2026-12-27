import {suggestionOf} from '../contracts/model.ts'
import React, {useState, type SyntheticEvent} from 'react'
import {spanFromUtf16, type Intent, type Span} from '../contracts/index.ts'
import type {Annotation, Segment, View} from '../contracts/model.ts'
import {getLocal, setLocal} from './session-storage.ts'
import {highlight, states} from './reading.ts'

export type Write = (body:Intent) => Promise<boolean>
type TextLayer = 'source'|'target'
type Entry = {s:Segment, p:View, scope:string, write:Write, busy:boolean}
type Edit = {value:string, layer:TextLayer, version:number}

function Fragment({text, marks, select}: {text:string, marks:Span[], select:(from:number, to:number)=>void}) {
  function pick(event:SyntheticEvent<HTMLElement>) {
    const root = event.currentTarget
    const selection = root.ownerDocument.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed) return
    const range = selection.getRangeAt(0)
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return
    const prefix = range.cloneRange()
    prefix.selectNodeContents(root)
    prefix.setEnd(range.startContainer,range.startOffset)
    const from = prefix.toString().length
    select(from,from + range.toString().length)
  }
  return <p className="copy" tabIndex={0} onMouseUp={pick} onTouchEnd={pick} onKeyUp={pick}>
    {highlight(text,marks).map((part,i) => part.marked ? <mark key={i}>{part.value}</mark> : <React.Fragment key={i}>{part.value}</React.Fragment>)}
  </p>
}

function CommentForm({span, onClose, entry}: {span:Span, onClose:()=>void, entry:Entry}) {
  const {p, write, busy} = entry
  const key = ['note',entry.scope,p.project_id,span.segment_id,span.text_layer,span.source_version,span.layer_version,span.start,span.end].join('.')
  const [body,setBody] = useState(()=>getLocal(key) ?? '')
  const suggestionKey=key+'.suggestion'
  const [suggestion,suggest]=useState(()=>getLocal(suggestionKey)??'')
  const [persist,setPersist] = useState(!!getLocal(key))
  const [saved,setSaved]=useState(!suggestion||!!getLocal(suggestionKey))
  return <form className="composer" onSubmit={async e => {
    e.preventDefault()
    if (await write({command:'annotate',spans:[span],body,...(suggestion.trim()?{suggestion}:{})})) {
      if(getLocal(suggestionKey)===suggestion)setLocal(suggestionKey,'')
      if(getLocal(key)===body) setLocal(key,'')
      onClose()
    }
  }}>
    <div className="row spread"><strong>批注草稿</strong><button type="button" className="quiet" disabled={busy} onClick={onClose}>收起</button></div>
    <blockquote>{span.exact}</blockquote>
    <textarea aria-label="批注内容" disabled={busy} rows={3} maxLength={2000} value={body} autoFocus placeholder="描述问题、依据或建议改法"
      onChange={e=>{setBody(e.target.value);setPersist(setLocal(key,e.target.value))}}/>
    {span.text_layer==='target'&&<label>建议替换为（可选）
      <textarea aria-label="建议替换为" placeholder="只填写替换所选译文的文字，不会直接改稿" disabled={busy}
        rows={2} value={suggestion} maxLength={12000}
        onChange={e=>{suggest(e.target.value);setSaved(setLocal(suggestionKey,e.target.value))}}/>
    </label>}
    <div className="row spread wrapRow">
      <small>{body && persist && saved ? '已暂存到本标签页，尚未提交' : '提交后才会用于校润和反馈审校'}</small>
      <button className="primary" disabled={busy || !body.trim()}>提交批注</button>
    </div>
  </form>
}

function Note({note}:{note:Annotation}) {
  return <aside className="note">
    <div className="row spread"><strong>{note.status === 'open' ? '已提交批注' : note.status === 'resolved' ? '已解决' : '待重新定位'}</strong>
      <small>{note.feedback?note.feedback.reader+' · ':note.author_id==='sample'?'样例读者 · ':''}{note.spans[0].text_layer === 'target' ? '译文' : '原文'} · 版本 {note.spans[0].layer_version}</small></div>
    <blockquote>{note.spans.map(x=>x.exact).join(' … ')}</blockquote><p>{note.body}</p>
    {suggestionOf(note)&&<p>建议替换为　{suggestionOf(note)}</p>}
  </aside>
}

export function ReaderEntry({s,p,write,busy,scope}:Entry) {
  const [edit,setEdit] = useState<Edit>()
  const [span,setSpan] = useState<Span>()
  const [issue,setIssue] = useState('')
  const notes = p.annotations.filter(a=>a.spans.some(x=>x.segment_id===s.segment_id))
  const select = (layer:TextLayer, start:number, end:number) => {
    const source = layer === 'source'
    const value = source ? s.source_text : s.target_text
    try {
      setSpan({segment_id:s.segment_id,source_version:s.source_version,text_layer:layer,
        layer_version:source?s.source_version:s.target_version,...spanFromUtf16(value,start,end)})
      setIssue('')
    } catch {setIssue('请重新选择完整的字词。')}
  }
  const layerView = (layer:TextLayer) => {
    const original = layer === 'source'
    const value = original ? s.source_text : s.target_text
    const title = original ? '原文' : '译文'
    const marks = notes.filter(n=>n.status==='open').flatMap(n=>n.spans)
      .filter(x=>x.segment_id===s.segment_id && x.text_layer===layer)
    return <div className={'layer '+layer}>
      <div className="row spread"><span className="eyebrow">{title}　v{original?s.source_version:s.target_version}</span>
        <button className="quiet" disabled={busy || !!edit} onClick={()=>setEdit({value,layer,version:s.version})}>编辑{title}</button></div>
      {edit?.layer===layer ? <form onSubmit={async e=>{
        e.preventDefault()
        if(await write({command:'edit',layer,segment_id:s.segment_id,expected_version:edit.version,text:edit.value})) setEdit(undefined)
      }}>
        <textarea aria-label={'修改'+title} disabled={busy} autoFocus rows={5} value={edit.value} maxLength={12000} onChange={e=>setEdit({...edit,value:e.target.value})}/>
        <small>保存新版本会使相关旧批注和提案失效。请保留保护标记。</small>
        <div className="row end"><button type="button" onClick={()=>setEdit(undefined)}>取消</button>
          <button className="primary" disabled={busy||!edit.value.trim()||edit.value===value}>保存新版本</button></div>
      </form> : value ? <Fragment text={value} marks={marks} select={(start,end)=>select(layer,start,end)}/> :
        <p className="subtle">尚无译稿，可先批注原文。</p>}
    </div>
  }
  const selected = s.target_text ? 'target':'source'
  return <>
    <div className="layers">{layerView('source')}{layerView('target')}</div>
    {!span && <div className="row spread wrapRow">
      <small>{s.target_state==='stale' ? '源文已改动，请复核译稿。' : '划选原文或译文即可批注'}</small>
      <button disabled={busy} onClick={()=>select(selected,0,(s.target_text||s.source_text).length)}>整段批注</button>
    </div>}
    {issue && <p role="alert">{issue}</p>}
    {span && <CommentForm key={JSON.stringify(span)} span={span} entry={{s,p,write,busy,scope}} onClose={()=>setSpan(undefined)}/>}
    {notes.map(n=><Note note={n} key={n.annotation_id}/>)}
  </>
}

export function Paragraphs({p,write,busy,reading,scope}: Omit<Entry,'s'> & {reading:boolean}) {
  return <div>{p.segments.map((s,index) => {
    const candidate = p.candidates.findLast(c=>c.base.segment_id===s.segment_id && c.status==='pending')
    const title = candidate ? '待采纳' : states[s.target_state]
    return <article className="entry" key={s.segment_id} aria-label={'第 '+(index+1)+' 段'}>
      <div className="row spread">
        <span className="num">第 {String(index+1).padStart(2,'0')} 段</span>
        <span className={candidate || s.target_state === 'reviewed' ? 'good' : 'subtle'}>{title}</span>
      </div>
      {reading ? <ReaderEntry {...{p,s,write,busy,scope}}/> : <>
        <div className="layers">
          <p className="copy source" lang="en">{s.source_text}</p>
          {(s.target_text || candidate) && <div className="translation">
            <div className="eyebrow">{candidate ? '初译候选' : '当前译文'}</div>
            <p className="copy">{candidate?.text || s.target_text}</p>
          </div>}
        </div>
        {candidate && <div className="row end">
          <button disabled={busy} onClick={()=>write({command:'adopt',segment_id:s.segment_id,
            expected_version:s.version,candidate_id:candidate.candidate_id})}>采纳为初稿</button>
        </div>}
      </>}
    </article>
  })}</div>
}
