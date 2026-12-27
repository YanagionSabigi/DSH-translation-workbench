import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'
import {blockBytes,maxPdfBytes} from '../contracts/publication.ts'
import type {Edition,Publisher} from '../contracts/publication.ts'

export function reopenForScan(send:Publisher,id:string,intent:Edition['next']){
  return send({command:'reopen',id,newId:crypto.randomUUID(),intent,rescan:true})
}

// Keep large scans off the JS heap. The owner service checks this digest again at start.
export async function sourceDigest(file:File,signal:AbortSignal) {
  const hash=sha256.create()
  const chunk=4*1024*1024
  for (let offset=0;offset<file.size;offset+=chunk) {
    signal.throwIfAborted()
    hash.update(new Uint8Array(await file.slice(offset,offset+chunk).arrayBuffer()))
  }
  return bytesToHex(hash.digest())
}

export function encode(data:Uint8Array) {
  let text=''
  for(let i=0;i<data.length;i+=8192) text+=String.fromCharCode(...data.subarray(i,i+8192))
  return btoa(text)
}

export async function importPdf(send:Publisher,file:File,signal:AbortSignal,onJob:(job:Edition)=>void,intent?:Edition['intent']) {
  if (!/\.pdf$/i.test(file.name) || file.size<8) throw Error('请选择可读取的 PDF 文件。')
  if (file.size>maxPdfBytes) throw Error('这份 PDF 超过 1 GiB，请先拆分文件。')
  const id=crypto.randomUUID()
  const hash=await sourceDigest(file,signal)
  signal.throwIfAborted()
  let job=await send({command:'begin',id,intent,name:file.name,size:file.size,sha256:hash})
  try {
    onJob(job)
    while (job.received<file.size) {
      signal.throwIfAborted()
      const offset=job.received
      const chunk=new Uint8Array(await file.slice(offset,offset+blockBytes).arrayBuffer())
      signal.throwIfAborted()
      job=await send({command:'append',id,offset,data:encode(chunk)})
      if (job.received!==offset+chunk.length || job.state!=='uploading') throw Error('导入已中断，请重新选择。')
      onJob(job)
    }
    signal.throwIfAborted()
    const next=await send({command:'inspect',id})
    signal.throwIfAborted()
    return next
  } catch (error) {
    await send({command:'cancel',id}).catch(()=>{})
    throw error
  }
}

export {selectedPages} from '../contracts/publication.ts'

export function fileSize(size:number) {
  return size>=1048576 ? (size/1048576).toFixed(1)+' MiB' : Math.ceil(size/1024)+' KiB'
}
