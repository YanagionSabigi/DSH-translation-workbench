// Project pages use the existing DSH theme. Task first, file name second,
// timestamps last. Keep one main action and 8/12/16px gaps with --line and --soft.
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {Material} from '../../contracts/book-material.ts'
import {useFileDrop} from '../file-drop.ts'
import {message,type Library,type UploadType} from './library.ts'

const icons={
  visual:<><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.25"/><path d="m3 17 5-4 4 3 5-6 4 5"/></>,
  zoomOut:<><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6"/></>,
  zoomIn:<><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></>,
  history:<><path d="M3 11a9 9 0 1 1 2.5 7M3 5v6h6"/><path d="M12 7v5l3 2"/></>,
  glossary:<><path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14"/><path d="M5 9h4m6 0h4M5 13h3m7 0h3"/></>,
  back:<path d="m14 6-6 6 6 6"/>,arrow:<path d="m9 6 6 6-6 6"/>,
  refresh:<><path d="M20 11a8 8 0 1 0-1.3 5M20 5v6h-6"/></>,
  upload:<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>,
  download:<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>,
}
export function Mini({name}:{name:keyof typeof icons}){
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7">{icons[name]}</svg>
}

export function Refresh({library:l,label='刷新'}:{library:Library,label?:string}){
  return <button type="button" className="quiet" disabled={l.loading||l.editing||!!l.progress} onClick={()=>void l.refresh()}>
    <Mini name="refresh"/>{l.loading?'读取中…':label}</button>
}
export function FileState({library:l}:{library:Library}){
  return <>{l.progress&&<div className="row spread" role="status"><small>{l.progress}</small>
      <button className="quiet" onClick={l.cancel}>取消</button></div>}
    {l.error&&<div className="row spread"><small role="alert">{l.error}</small><Refresh library={l}/></div>}
    {l.truncated&&<small role="status">项目文件很多，只显示已读取的部分。完整文件请查看项目目录。</small>}
  </>
}
const accept={pdf:'.pdf',weread:'.json,.txt,.md',cover:'.jpg,.jpeg,.png,.webp,.svg',visual:'.jpg,.jpeg,.png,.svg'}
const titles={pdf:'上传批注 PDF',weread:'上传微信读书导出文件',cover:'上传封面图片',visual:'上传替代图'}
export function AddFile({library:l,type,done}:{library:Library,type:UploadType,done:(m:Material)=>void}){
  const file=useRef<HTMLInputElement>(null)
  function add(pick?:File){if(pick&&!l.progress)void l.attach(pick,type,done)}
  const drop=useFileDrop(add,!!l.progress)
  return <div className={'q-add-file'+(drop.over?' dragging':'')} {...drop.events}>
    {drop.problem&&<small role="alert">{drop.problem}</small>}
    <input hidden ref={file} disabled={!!l.progress} type="file" aria-label={titles[type]} accept={accept[type]}
      onChange={e=>{add(e.currentTarget.files?.[0]);e.currentTarget.value=''}}/>
    <button type="button" disabled={!!l.progress} onClick={()=>file.current?.click()}>
      <Mini name="upload"/>{titles[type]}</button>
    <small>{type==='cover'?'JPG、PNG、WebP · 上传 SVG 会转成 PNG':type==='visual'?'JPG、PNG · 上传 SVG 会转成 PNG':
      type==='pdf'?'也可拖入带批注的 PDF':'JSON、Markdown 或 TXT'}</small>
  </div>
}

export function Thumbnail({library,item,alt,onRendered}:{library:Library,item:Material,alt:string,
  onRendered?:(image:HTMLImageElement)=>void}){
  const [url,set]=useState(''),[error,warn]=useState('')
  const box=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const ctl=new AbortController()
    let link=''
    set('');warn('')
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting)||ctl.signal.aborted)return
      observer.disconnect()
      library.preview(item,ctl.signal).then(data=>{
        if(!ctl.signal.aborted){link=URL.createObjectURL(data);set(link)}
      }).catch(e=>{if(!ctl.signal.aborted)warn(message(e))})
    })
    if(box.current)observer.observe(box.current)
    return ()=>{observer.disconnect();ctl.abort();if(link)URL.revokeObjectURL(link)}
  },[library.preview,item.key])
  const fail=()=>{warn('图片无法显示');set('')}
  return <div className="q-thumb" ref={box}>
    {!url?<small title={error}>{error?'无法预览':'载入中…'}</small>:item.group==='proof'?
      <ZoomImage key={url} {...{url,alt,onRendered}} onError={fail}/>:
      <img src={url} alt={alt} onLoad={e=>onRendered?.(e.currentTarget)} onError={fail}/>}
  </div>
}

// Use the same center-preserving steps for proof images and typeset formulas.
export function ZoomImage({url,alt,displayWidth,onRendered,onError}:{url:string,alt:string,displayWidth?:number,
  onRendered?:(image:HTMLImageElement)=>void,onError?:()=>void}){
  const [level,zoom]=useState(0),[width,size]=useState(0)
  const viewport=useRef<HTMLSpanElement>(null),fit=useRef(1)
  const center=useRef<{x:number,y:number}>()
  function resize(action:'in'|'out'){
    const view=viewport.current,img=view?.querySelector('img')
    if(!view||!img||!width)return
    if(!level)fit.current=img.getBoundingClientRect().width/width
    const next=action==='in'?Math.min(3,(level||fit.current)*1.25):level/1.25
    center.current={x:(view.scrollLeft+view.clientWidth/2)/view.scrollWidth,
      y:(view.scrollTop+view.clientHeight/2)/view.scrollHeight}
    zoom(action==='out'&&next<=fit.current+1e-6?0:next)
  }
  useLayoutEffect(()=>{
    const view=viewport.current,point=center.current
    if(!view||!point||!level)return
    view.scrollLeft=point.x*view.scrollWidth-view.clientWidth/2
    view.scrollTop=point.y*view.scrollHeight-view.clientHeight/2
  },[level])
  const image=<img src={url} alt={alt} style={{width:level&&width?width*level:displayWidth}}
    onLoad={e=>{size(displayWidth??e.currentTarget.naturalWidth);onRendered?.(e.currentTarget)}} onError={onError}/>
  return <>
    <span className="q-zoom-tools" role="group" aria-label={(displayWidth?'公式缩放 ':'图片缩放 ')+alt}>
      <button className="quiet" type="button" title="缩小" aria-label={'缩小'+alt} disabled={!level}
        onClick={()=>resize('out')}><Mini name="zoomOut"/></button>
      <button className="quiet" type="button" aria-label={'适应窗口'+alt} disabled={!level} onClick={()=>zoom(0)}>适应窗口</button>
      <button className="quiet" type="button" title="放大" aria-label={'放大'+alt} disabled={!width||level===3}
        onClick={()=>resize('in')}><Mini name="zoomIn"/></button>
    </span>
    <span ref={viewport} className={'q-zoom'+(level?' is-zoomed':'')}>{image}</span>
  </>
}

type PageProps={total:number,index:number,pageSize:number,go:(i:number)=>void,disabled?:boolean}

export function PagePicker({pages,index,go,disabled,label}:Omit<PageProps,'total'|'pageSize'>&{pages:number,label:string}){
  const options=React.useMemo(()=>Array.from({length:pages},(_,i)=>
    <option key={i} value={i+1}>{i+1}</option>),[pages])
  if(pages<2)return null
  return <small className="q-page-picker">
    <select aria-label={label} value={index+1} disabled={disabled} onChange={e=>go(Number(e.target.value)-1)}>
      {options}
    </select> / {pages}
  </small>
}

export function Pager({total,index,pageSize,go,disabled,label}:PageProps&{label?:string}){
  if(total<=pageSize)return null
  const pages=Math.ceil(total/pageSize)
  return <div className="row spread q-pager">
    <button type="button" className="quiet" onClick={()=>go(index-1)} disabled={disabled||index<1}><Mini name="back"/>上一页</button>
    {label?<PagePicker {...{pages,index,go,disabled,label}}/>:<small>{index+1} / {pages}</small>}
    <button type="button" className="quiet" onClick={()=>go(index+1)} disabled={disabled||index+1>=pages}>下一页<Mini name="arrow"/></button>
  </div>
}
