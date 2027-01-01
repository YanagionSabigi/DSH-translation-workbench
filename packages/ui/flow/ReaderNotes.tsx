import React,{useEffect,useRef,useState} from 'react'
import type {Material} from '../../contracts/book-material.ts'
import type {PdfNotes,ZoteroBook,ZoteroFile,ZoteroOperation,ZoteroResult} from '../../contracts/reader-sources.ts'
import {ReviewText} from './ReviewMarkup.tsx'
import {message,type Library} from './library.ts'

const pdfMarks:Record<string,string>={Highlight:'高亮',Underline:'下划线',StrikeOut:'删除线',Squiggly:'波浪线',
  Text:'便笺',FreeText:'文本框',Ink:'手写',Stamp:'图章',Square:'矩形',Circle:'圆形',Line:'线段'}

export function PdfPreview({library:l,file}:{library:Library,file:Material}){
  const [notes,show]=useState<PdfNotes>(),[busy,lock]=useState(false),[error,warn]=useState('')
  async function inspect(){
    lock(true);warn('')
    try{show(await l.pdfNotes(file))}catch(e){warn(message(e))}finally{lock(false)}
  }
  return <div className="q-reading-inbox">
    {!notes?<button type="button" disabled={busy} onClick={()=>void inspect()}>{busy?'正在读取…':'预览 PDF 批注'}</button>:
      <><b>共 {notes.pages} 页 · {notes.limited?'至少 ':''}{notes.total} 条嵌入批注</b>
        {notes.total?<details open>
          <summary>查看前 {notes.sample.length} 条</summary>
          {notes.sample.map((n,i)=><article key={i}>
            <small>第 {n.page} 页 · {pdfMarks[n.kind]??n.kind}{n.reply?' · 回复':''}</small>
            {n.quote&&<blockquote><ReviewText text={n.quote}/></blockquote>}
            <p><ReviewText text={n.comment||'仅标记，请对照原页。'}/></p>
          </article>)}
        </details>:<small>未检测到嵌入批注。请检查是否另存了带批注副本。压平的批注需由会话对照原页。</small>}
      </>}
    {error&&<small role="alert">{error}</small>}
  </div>
}

type Preview=Extract<ZoteroResult,{kind:'notes'}>
export function SavedZotero({library:l,file}:{library:Library,file:Material}){
  const [label,show]=useState('')
  useEffect(()=>{
    const ctl=new AbortController()
    l.text(file,ctl.signal).then(text=>{
      if(ctl.signal.aborted)return
      const snapshot=JSON.parse(text)
      if(snapshot?.source!=='Zotero'||typeof snapshot.book?.title!=='string'||typeof snapshot.attachment?.title!=='string'||
        !Array.isArray(snapshot.notes))throw Error()
      show([snapshot.book.title,snapshot.attachment.title,snapshot.notes.length+' 条',snapshot.filter==='comments'?'仅带评论':'全部批注'].join(' · '))
    }).catch(()=>{if(!ctl.signal.aborted)show('未能核对批注副本，请重新选择。')})
    return ()=>ctl.abort()
  },[file.key,l.text])
  return label?<small>{label}</small>:null
}

export function ZoteroPicker({library:l,choose,selected}:{library:Library,choose:(file?:Material)=>void,selected?:Material}){
  const [query,search]=useState(''),[books,list]=useState<ZoteroBook[]>(),[more,limit]=useState(false)
  const [book,pick]=useState(''),[files,attachments]=useState<ZoteroFile[]>(),[attachment,select]=useState('')
  const [mode,filter]=useState<'comments'|'all'>('comments')
  const [preview,show]=useState<Preview>(),[saved,done]=useState('')
  const [busy,lock]=useState(false),[error,warn]=useState('')
  const live=useRef(false),sending=useRef(false)
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  function clear(){
    warn('');show(undefined);done('')
    if(selected)choose()
  }
  async function run(operation:ZoteroOperation){
    if(sending.current)return
    sending.current=true
    lock(true);warn('')
    try{
      const response=await l.zotero(operation)
      if(!live.current)return
      switch(response.kind){
        case 'books':list(response.books);limit(response.more);break
        case 'files':attachments(response.files);break
        case 'notes':show(response);break
        case 'saved':
          done(response.file.key)
          choose(response.file)
          await l.refresh({silent:true})
      }
    }catch(e){
      if(live.current){warn(message(e));if(operation.kind==='save')show(undefined)}
    }finally{sending.current=false;if(live.current)lock(false)}
  }
  function find(){
    if(!query.trim())return
    clear();list(undefined);pick('');attachments(undefined);select('')
    void run({kind:'search',query})
  }
  const selection={book,attachment,filter:mode}
  return <fieldset className="q-reading-inbox" disabled={busy}>
    <small>仅在你操作时读取本机 Zotero 个人文库。请打开桌面端，并在高级设置允许本机应用通信。</small>
    <div className="row wrapRow">
      <input type="search" aria-label="Zotero 书名或作者" value={query} placeholder="书名或作者" maxLength={160}
        onChange={e=>{search(e.target.value);clear();list(undefined);pick('');attachments(undefined);select('')}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();find()}}}/>
      <button disabled={!query.trim()} type="button" onClick={find}>搜索本机文库</button>
    </div>
    {books&&(books.length?<label>书籍<select aria-label="Zotero 书籍" value={book} onChange={e=>{
      const id=e.target.value
      clear();pick(id);select('');attachments(undefined)
      if(id)void run({kind:'attachments',book:id})
    }}>
      <option value="">选择书籍与版次</option>
      {books.map(v=><option key={v.key} value={v.key}>{[v.title,v.author,v.date,v.key].filter(Boolean).join(' · ')}</option>)}
    </select>{more&&<small>结果较多，请缩小搜索范围。</small>}</label>:<small>未找到匹配的书籍。</small>)}
    {files&&(files.length?<label>阅读版<select aria-label="Zotero 附件" value={attachment}
      onChange={e=>{clear();select(e.target.value)}}>
      <option value="">选择 PDF 或 EPUB</option>
      {files.map(v=><option key={v.key} value={v.key}>{v.format} · {v.title} · {v.key}</option>)}
    </select></label>:<small>没有可读取的 PDF 或 EPUB 附件。</small>)}
    {attachment&&<div className="row wrapRow">
      <select aria-label="Zotero 批注范围" value={mode} onChange={e=>{clear();filter(e.target.value==='all'?'all':'comments')}}>
        <option value="comments">仅带评论</option><option value="all">全部批注</option>
      </select>
      <button type="button" onClick={()=>{clear();void run({kind:'inspect',...selection})}}>预览批注</button>
    </div>}
    {busy&&<small role="status">正在读取本机文库…</small>}
    {error&&<small role="alert">{error}</small>}
    {preview&&<>
      <b>共 {preview.total} 条 · 符合范围 {preview.count} 条</b>
      {preview.sample.map(note=><article key={note.key}>
        <small>{[note.location?'位置 '+note.location:'位置待核',...note.tags].join(' · ')}</small>
        {note.quote&&<blockquote><ReviewText text={note.quote}/></blockquote>}
        <p><ReviewText text={note.comment||'仅标记，待核对'}/></p>
      </article>)}
      {preview.count>preview.sample.length&&<small>仅预览前 {preview.sample.length} 条。导入包含全部符合范围的批注。</small>}
      {!!preview.count&&(saved&&selected?.key===saved?<small className="good" role="status">已导入 {preview.count} 条批注，可生成审校提示词。</small>:
        <button type="button" onClick={()=>void run({kind:'save',token:preview.token,...selection})}>导入 {preview.count} 条批注</button>)}
    </>}
  </fieldset>
}
