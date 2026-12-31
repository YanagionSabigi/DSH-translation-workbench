import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import type {RoundOperation} from '../../contracts/review-round.ts'
import type {ZoteroOperation} from '../../contracts/reader-sources.ts'
import type {VisualOperation,VisualProgressChange} from '../../contracts/visual-review.ts'
import type {SessionAccess} from '../../contracts/session.ts'
import type {BookSource,Domain} from '../../contracts/book-draft.ts'
import {fileLimit,textLimit,imageLimit,type UploadKind,type Material,type Catalog,type Materials} from '../../contracts/book-material.ts'
import {blockBytes} from '../../contracts/publication.ts'
import {builtins} from '../../contracts/studio.ts'
import {sourceDigest,encode} from '../edition-file.ts'
import {decodeImage} from '../studio/Cover.tsx'
import {saveAs} from '../studio/transfer.ts'

export const message=(error:unknown)=>error instanceof Error?error.message:'无法读取，请刷新后重试。'
export const formatDate=(value:number)=>new Date(value).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
export const editionName=(item:Material)=>item.path.split('/').at(-2)??''
export const versionLabel=(item:Material)=>{
  const parts=item.path.split('/').slice(2)
  for(const part of parts.reverse()){
    const found=/^(.+)-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-[0-9a-f]{6,8}(?:\.\w+)?$/.exec(part)
    if(found){
      const [,stage,year,month,day,hour,minute,second]=found
      const title=stage==='封面'?'设计封面':stage
      const date=(Number(year)===new Date(item.updated).getFullYear()?'':year+' 年 ')+Number(month)+'月'+Number(day)+'日'
      return {title,time:date+' '+hour+':'+minute+':'+second,generated:part===item.name}
    }
  }
}
export const displayName=(item:Material)=>{
  const version=versionLabel(item)
  if(!version?.generated)return item.name
  if(item.group==='terms')return version.title.endsWith('词表')?version.title:version.title+'词表'
  return version.title+' · '+item.name.split('.').at(-1)?.toUpperCase()
}
export const shortName=(item:Material)=>{
  const v=versionLabel(item)
  if(v?.title==='图文初筛稿')return '初筛稿 · '+item.name+' · '+v.time
  if(v?.title==='图文修订')return '图文修订稿 · '+item.name+' · '+v.time
  return v?displayName(item)+' · '+v.time:item.name
}
export const fileDate=(item:Material)=>{
  const v=versionLabel(item)
  return v?v.time:formatDate(item.updated)
}

async function read(send:Materials,source:BookSource,file:Material|Domain,signal:AbortSignal,max:number,pct?:(v:number)=>void){
  const parts:Uint8Array<ArrayBuffer>[]=[]
  let size=typeof file==='string'?0:file.size,at=0
  if(size>max)throw Error('文件过大，请在项目目录打开。')
  do{
    signal.throwIfAborted()
    const chunk=typeof file==='string'?await send(source,{command:'reference',domain:file,offset:at}):
      await send(source,{command:'read',key:file.key,offset:at})
    signal.throwIfAborted()
    if(!size)size=chunk.size
    const part=Uint8Array.from(atob(chunk.data),s=>s.charCodeAt(0))
    if(size>max||size!==chunk.size||part.length!==Math.min(blockBytes,size-at)||!part.length)throw Error('文件已变化或过大，请重新选择。')
    parts.push(part)
    at+=part.length
    pct?.(Math.round(100*at/size))
  }while(at<size)
  return new Blob(parts)
}
const mime:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',svg:'image/svg+xml'}
async function image(file:Blob,name:string){
  const ext=name.split('.').at(-1)!.toLowerCase()
  // SVGs are parsed by the static cover validator and flattened before display.
  const source=await decodeImage(file.slice(0,file.size,mime[ext]??''),{...builtins[0].settings.layout,paper:'reader',coverOutput:1280})
  source.bitmap.close()
  return source.file
}
export type UploadType='cover'|'pdf'|'weread'|'visual'
async function upload(send:Materials,source:BookSource,file:File,type:UploadType,signal:AbortSignal,show:(s:string)=>void){
  show('正在读取文件…')
  const ext=file.name.split('.').at(-1)!.toLowerCase()
  let kind:UploadKind
  if(type==='cover'||type==='visual'){
    if(type==='cover'?!Object.hasOwn(mime,ext):!['jpg','jpeg','png','svg'].includes(ext))
      throw Error(type==='cover'?'请选择 JPG、PNG、WebP 或静态 SVG。':'请选择 JPG、PNG 或静态 SVG。')
    const decoded=await image(file,file.name)
    if(type==='visual'&&ext!=='svg')kind=ext==='png'?'png':'jpg'
    else{
      kind=decoded.type==='image/png'?'png':decoded.type==='image/webp'?'webp':'jpg'
      file=new File([decoded],(type==='visual'?'替代图.':'封面.')+kind,{type:decoded.type})
    }
  }else if(type==='pdf'){
    if(ext!=='pdf')throw Error('请选择含批注的 PDF。')
    kind='pdf'
  }else{
    if(ext!=='json'&&ext!=='txt'&&ext!=='md')throw Error('请选择微信读书导出的 JSON、Markdown 或 TXT。')
    kind=ext
  }
  if(!file.size||file.size>fileLimit(kind))throw Error('请选择非空文件，最大 '+Math.round(fileLimit(kind)/1024**2)+' MiB。')
  const sha256=await sourceDigest(file,signal)
  signal.throwIfAborted()
  const {id}=await send(source,{command:'begin',kind,size:file.size,sha256,...(type==='visual'?{purpose:'visual' as const}:{})})
  try{
    for(let offset=0;offset<file.size;offset+=blockBytes){
      signal.throwIfAborted()
      const part=new Uint8Array(await file.slice(offset,offset+blockBytes).arrayBuffer())
      signal.throwIfAborted()
      const {received}=await send(source,{command:'append',id,offset,data:encode(part)})
      if(received!==offset+part.length)throw Error('文件上传中断，请重新选择。')
      show('正在保存 '+Math.floor(received/file.size*100)+'%')
    }
    signal.throwIfAborted()
    return await send(source,{command:'finish',id})
  }catch(error){
    await send(source,{command:'cancel',id}).catch(()=>{})
    throw error
  }
}

export function useLibrary(session:SessionAccess,source:BookSource){
  const send=session.materials
  const [editing,setEditing]=useState(false)
  const [catalog,set]=useState<Catalog>({items:[],truncated:false})
  const [loaded,setLoaded]=useState(false)
  const [loading,load]=useState(false),[error,warn]=useState(''),[progress,show]=useState('')
  const serial=useRef(0),job=useRef<AbortController>()
  const editingRef=useRef(false),loadingRef=useRef(false)
  const taskPanel=useRef<HTMLDivElement>(null),reviewPanel=useRef<HTMLElement>(null)
  const checkReply=useRef<()=>void>(),waitForTask=useRef(false),waitForRevision=useRef(false)
  const edit=useCallback((on:boolean)=>{
    editingRef.current=on
    setEditing(on)
  },[])
  loadingRef.current=loading
  const identity=JSON.stringify(source)
  const access=useMemo(()=>({
    visualSources:(diagnose?:string)=>send(source,{command:'visual_sources',...(diagnose?{diagnose}:{})}),
    visualSignal:(file:Material,token:string,requestId:string)=>send(source,{command:'visual_signal',key:file.key,token,requestId}),
    saveVisual:(file:Material,token:string,change:VisualProgressChange)=>send(source,{command:'visual_progress',key:file.key,token,change}),
    visual:(file:Material,operation:VisualOperation)=>send(source,{command:'visual',key:file.key,operation}),
    zotero:(operation:ZoteroOperation)=>send(source,{command:'zotero',operation}),
    pdfNotes:(file:Material)=>send(source,{command:'pdf_notes',key:file.key}),
    round:(file:Material,operation:RoundOperation)=>send(source,{command:'round',key:file.key,operation}),
    async text(file:Material|Domain,signal:AbortSignal){
      const blob=await read(send,source,file,signal,textLimit)
      try{return new TextDecoder('utf-8',{fatal:true}).decode(await blob.arrayBuffer())}
      catch{throw Error('请将文件另存为 UTF-8。')}
    },
    async preview(file:Material,signal:AbortSignal){
      const data=await read(send,source,file,signal,imageLimit)
      // Only the visual service registers checked proof SVGs. Keep the vector
      // bytes intact in an <img> Blob, isolated from the host document.
      if(file.group==='proof'&&/\.svg$/i.test(file.name))return data.slice(0,data.size,mime.svg)
      return image(data,file.name)
    },
  }),[send,identity])
  const refresh=useCallback(async(options?:{silent?:boolean,afterSave?:boolean})=>{
    const silent=!!options?.silent
    const skip=()=>silent&&((editingRef.current&&!options?.afterSave)||loadingRef.current||!!job.current)
    if(skip())return
    const n=++serial.current
    if(!silent){load(true);warn('')}
    try{
      const next=await send(source,{command:'list'})
      if(n===serial.current&&!skip()){
        set(prev=>JSON.stringify(prev)===JSON.stringify(next)?prev:next)
        setLoaded(true)
        if(silent)warn('')
      }
    }catch(e){if(!silent&&n===serial.current)warn(message(e))}
    finally{if(!silent&&n===serial.current)load(false)}
  },[send,identity])
  useEffect(()=>{
    // The chat and sidebar often share a document. Coalesce a pointer click, its
    // focusin and a possible window focus. A fast second return gets a trailing check.
    let inside=false,timer=0,last=0,scan=false
    const idle=()=>document.visibilityState!=='hidden'&&!editingRef.current&&!loadingRef.current&&!job.current
    const needsFiles=()=>waitForTask.current||waitForRevision.current
    const schedule=(catalog:boolean)=>{
      if(!idle()||!catalog&&!checkReply.current&&!needsFiles())return
      scan=scan||catalog
      window.clearTimeout(timer)
      timer=window.setTimeout(()=>{
        const update=scan
        scan=false
        if(!idle())return
        last=Date.now()
        if(update||needsFiles())void refresh({silent:true})
        checkReply.current?.()
      },Math.max(150,last+850-Date.now()))
    }
    const onFocus=()=>schedule(true)
    const onEntry=(event:Event)=>{
      const area=reviewPanel.current??taskPanel.current
      const next=!!area&&event.composedPath().includes(area)
      if(next&&!inside)schedule(false)
      inside=next
    }
    window.addEventListener('focus',onFocus)
    document.addEventListener('visibilitychange',onFocus)
    document.addEventListener('focusin',onEntry,true)
    document.addEventListener('pointerdown',onEntry,true)
    return ()=>{
      window.clearTimeout(timer)
      window.removeEventListener('focus',onFocus)
      document.removeEventListener('visibilitychange',onFocus)
      document.removeEventListener('focusin',onEntry,true)
      document.removeEventListener('pointerdown',onEntry,true)
    }
  },[refresh])
  useEffect(()=>{setLoaded(false);return ()=>{serial.current++;job.current?.abort()}},[identity])
  async function run(fn:(signal:AbortSignal)=>Promise<void>){
    if(job.current)return
    const ctl=new AbortController()
    job.current=ctl
    warn('')
    try{await fn(ctl.signal)}
    catch(e){if(!ctl.signal.aborted)warn(message(e))}
    finally{job.current=undefined;show('')}
  }
  return {...catalog,...access,session,refresh,loaded,loading,error,progress,editing,edit,
    taskPanel,reviewPanel,checkReply,waitForTask,waitForRevision,
    clear:()=>warn(''),cancel:()=>job.current?.abort(),
    attach:(file:File,type:UploadType,done:(m:Material)=>void)=>run(async signal=>{
      const item=await upload(send,source,file,type,signal,show)
      signal.throwIfAborted()
      done(item)
      await refresh()
    }),
    download:(item:Material)=>run(async signal=>{
      show('准备下载…')
      const data=await read(send,source,item,signal,1024**3,n=>show('正在下载 '+n+'%'))
      signal.throwIfAborted()
      saveAs(data,item.name)
    }),
  }
}
export type Library=ReturnType<typeof useLibrary>
