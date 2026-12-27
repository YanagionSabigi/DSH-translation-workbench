import {verifiedBlob} from '../verified-blob.ts'
import {maxCover} from '../../contracts/studio.ts'
import {blockBytes} from '../../contracts/publication.ts'
import type {Studio,StudioJob,FileKind,Download} from '../../contracts/studio.ts'
import {decodeImage,type Photo} from './Cover.tsx'

const digest=async (bytes:Uint8Array<ArrayBuffer>)=>Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
const encode=(data:Uint8Array)=>{
  let str=''
  for(let k=0;k<data.length;k+=8192)str+=String.fromCharCode(...data.subarray(k,k+8192))
  return btoa(str)
}
type Progress=(pct:number)=>void
export async function uploadPhoto(send:Studio,photo:Photo,signal:AbortSignal,pct:Progress) {
  if(photo.id&&photo.sha256)return {id:photo.id,sha256:photo.sha256}
  const bytes=new Uint8Array(await photo.file.arrayBuffer())
  const id=crypto.randomUUID(),sha256=await digest(bytes)
  signal.throwIfAborted()
  let image=await send({command:'image',id,sha256,size:bytes.length})
  while(image.received<image.size){
    signal.throwIfAborted()
    const offset=image.received,part=bytes.subarray(offset,offset+blockBytes)
    image=await send({command:'upload',id,offset,data:encode(part)})
    if(image.received!==offset+part.length)throw Error('封面传输未完成。')
    pct(Math.round(image.received*100/image.size))
  }
  return {id,sha256}
}

export async function reopenPhoto(send:Studio,id:string,sha:string,signal:AbortSignal){
  const data=await verifiedBlob(offset=>send({command:'original',id,offset}),{sha256:sha},signal,()=>{},maxCover)
  const head=new Uint8Array(await data.slice(0,1).arrayBuffer())[0]
  const type=head===255?'image/jpeg':head===137?'image/png':'image/webp'
  const result=await decodeImage(new Blob([data],{type}))
  return {...result,id,sha256:sha}
}

export function saveAs(data:Blob,name:string) {
  const url=URL.createObjectURL(data)
  const a=document.createElement('a')
  a.href=url
  a.download=name.replace(/[\\/:*?"<>|]/g,'-').slice(0,225)
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
export async function retrieve(send:Studio,job:StudioJob,kind:FileKind,signal:AbortSignal,pct:Progress) {
  const meta=job.result?.files[kind]
  if(!meta)throw Error('该作业没有对应文件。')
  const bytes=await verifiedBlob(offset=>send({command:'download',id:job.id,file:kind,offset}),meta,signal,pct)
  if(kind==='reader')return bytes.text()
  if(kind.startsWith('preview'))return URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}))
  const spec={
    epub:['application/epub+zip','.epub'],pdf:['application/pdf','.pdf'],
    tex:['application/zip','-TeX.zip'],cover:['image/jpeg','-封面.jpg'],report:['application/json','-排版记录.json'],
  }[kind as Download]
  const src=job.input.source
  const mark=src.kind!=='flow'?'':src.purpose==='reading'?'-阅读版-v'+src.revision:
    src.purpose==='trial'?'-选页试译':src.purpose==='initial'?'-初译-v'+src.revision:src.purpose==='sample'?'-试读-'+src.section?.slice(-8):
      src.purpose==='direct'?'-'+({source:'原文',initial:'初译',current:'当前稿'})[src.copy??'current']+'-v'+src.revision:''
  saveAs(new Blob([bytes],{type:spec[0]}),job.input.title+mark+spec[1])
  return ''
}
