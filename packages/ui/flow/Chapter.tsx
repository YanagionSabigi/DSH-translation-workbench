import React,{useEffect,useRef,useState} from 'react'
import {editionDetails,type Answer,type SectionImage,type SectionInfo,type SectionInline,type SectionRow} from '../../contracts/flow.ts'
import {retrieve} from '../studio/transfer.ts'
import {FormulaText} from '../studio/Formula.tsx'
import {verifiedBlob} from '../verified-blob.ts'
import {Pager,useBook,useOffset,explain} from './shell.tsx'

function Illustration({asset}:{asset:SectionImage}){
  const {p,send}=useBook()
  const [src,show]=useState(''),[failure,warn]=useState('')
  const {id,sha256}=asset
  useEffect(()=>{
    const ctrl=new AbortController()
    let url=''
    async function load(){
      if(!id||!sha256)throw Error('缺少插图信息')
      const read=(offset:number)=>send({command:'artwork',id:p.id,asset:id,offset})
      const first=await read(0)
      const blob=await verifiedBlob(offset=>offset?read(offset):Promise.resolve(first),{size:first.size,sha256},
        ctrl.signal,()=>{},96*1024*1024)
      if(!ctrl.signal.aborted){url=URL.createObjectURL(new Blob([blob],{type:first.mime}));show(url)}
    }
    void load().catch(e=>{if(!ctrl.signal.aborted)warn(explain(e))})
    return ()=>{ctrl.abort();if(url)URL.revokeObjectURL(url)}
  },[id,p.id,sha256,send])
  return src?<img src={src} alt={asset.alt||'原书插图'}/>:<small>{failure||'载入插图…'}</small>
}
function Inline({items}:{items:SectionInline[]}){
  return <>{items.map((item,i)=>{
    if(item.asset)return <Illustration key={item.asset.id} asset={item.asset}/>
    if(item.note)return <sup key={i}>{item.label||'*'}</sup>
    let part:React.ReactNode=<FormulaText text={item.text??''}/>
    for(const k of item.styles??[])part=k==='code'?<code>{item.text}</code>:k==='sup'?<sup>{part}</sup>:
      k==='sub'?<sub>{part}</sub>:k==='italic'?<em>{part}</em>:k==='bold'?<strong>{part}</strong>:part
    return <React.Fragment key={i}>{part}</React.Fragment>
  })}</>
}
function Paragraph({row}:{row:SectionRow}){
  const body=<Inline items={row.inline}/>
  if(row.rows)return <div className="q-grid-scroll"><table><tbody>
    {row.rows.map((cells,j)=><tr key={j}>{cells.map((c,i)=>typeof c==='string'?<td key={i}>{c}</td>:
      <td key={i} rowSpan={c.rowspan} colSpan={c.colspan}><Inline items={c.inline}/></td>)}</tr>)}
  </tbody></table>{body}</div>
  if(row.asset)return <figure><Illustration asset={row.asset}/><figcaption>{body}</figcaption></figure>
  if(row.kind==='heading')return <h3>{body}</h3>
  if(row.kind==='quote')return <blockquote>{body}</blockquote>
  if(row.kind==='verse')return <pre>{row.inline.map(i=>i.text).join('')}</pre>
  return <p className={row.noteLabel!==undefined?'q-endnote':row.kind==='formula'?'q-equation':''}>
    {row.noteLabel&&<sup>{row.noteLabel}　</sup>}{body}
  </p>
}

function ChapterDownload({section}:{section:SectionInfo}){
  const {p,studio,error}=useBook()
  const [status,tell]=useState('')
  const current=useRef<AbortController>()
  useEffect(()=>()=>current.current?.abort(),[])
  async function download(){
    if(current.current||!section.stamp)return
    const ctrl=new AbortController()
    current.current=ctrl
    tell('生成本章…')
    try{
      let job=await studio({command:'start',id:crypto.randomUUID(),input:{
        ...editionDetails(p.details,p.terms),format:'epub',source:{kind:'flow',purpose:'sample',
          id:p.id,revision:p.revision,section:section.key,stamp:section.stamp}}})
      while(job.state==='running'){
        await new Promise(resolve=>setTimeout(resolve,450))
        ctrl.signal.throwIfAborted()
        job=await studio({command:'get',id:job.id})
      }
      if(job.state!=='done')throw Error(job.error||'本章未生成，请重试。')
      await retrieve(studio,{...job,input:{...job.input,title:p.title+'-'+section.title.slice(0,36)}},'epub',
        ctrl.signal,pct=>tell('下载 '+pct+'%'))
    }catch(e){if(!ctrl.signal.aborted)error(explain(e))}
    finally{current.current=undefined;if(!ctrl.signal.aborted)tell('')}
  }
  return <button onClick={()=>void download()} disabled={!!status}>{status||'下载本章 EPUB'}</button>
}

export function Chapter({section,back,next}:{section:SectionInfo,back:()=>void,next?:()=>void}){
  const {p,send,error}=useBook()
  const [offset,turn]=useOffset()
  const [page,view]=useState<Answer<{command:'section'}>>()
  const top=useRef<HTMLDivElement>(null)
  // The section fingerprint, not the whole-book revision, is the reading cursor.
  useEffect(()=>{
    if(!section.stamp)return
    let current=true
    view(undefined)
    void send({command:'section',id:p.id,key:section.key,stamp:section.stamp,offset}).then(data=>{
      if(current){view(data);top.current?.scrollIntoView({block:'start'})}
    }).catch(e=>{if(current)error(explain(e))})
    return ()=>{current=false}
  },[section.key,section.stamp,p.id,send,offset])
  return <div ref={top} className="q-reader stack">
    <div className="row spread wrapRow">
      <button className="quiet" onClick={back}>返回目录</button>
      <ChapterDownload section={section}/>
    </div>
    {page?<article>
      <h2>{page.title}</h2>
      {page.rows.map(row=><Paragraph key={row.id} row={row}/>)}
      {page.count>page.rows.length&&<Pager count={page.count} size={page.rows.length} offset={offset} turn={turn}/>}
      {next&&offset+page.rows.length>=page.count&&<button onClick={next}>读下一章 →</button>}
    </article>:<small role="status">正在打开本章…</small>}
  </div>
}
