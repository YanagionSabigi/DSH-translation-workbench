import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'
import {blockBytes} from '../contracts/publication.ts'

type Chunk={offset:number,size?:number,data:string}
type Result={size?:number,sha256:string}
/** Verify as chunks arrive. Never allocate a contiguous buffer for the entire book. */
export async function verifiedBlob(read:(offset:number)=>Promise<Chunk>,meta:Result,
  signal:AbortSignal,pct:(n:number)=>void,limit=Number.MAX_SAFE_INTEGER) {
  const hash=sha256.create()
  const chunks:Blob[]=[]
  let offset=0,size=meta.size
  do {
    signal.throwIfAborted()
    const part=await read(offset)
    signal.throwIfAborted()
    size??=part.size
    if(!size || !Number.isSafeInteger(size) || size<1 || size>limit)throw Error('文件大小超出范围。')
    if(part.offset!==offset||part.size!==undefined&&part.size!==size||part.data.length>blockBytes*4/3)
      throw Error('文件块与生成记录不一致，请重试。')
    const text=atob(part.data)
    if(!text.length || offset+text.length>size)throw Error('下载不完整，请重试。')
    const bytes=new Uint8Array(text.length)
    for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i)
    hash.update(bytes)
    chunks.push(new Blob([bytes]))
    offset+=bytes.length
    pct(Math.round(offset*100/size))
  }while(offset<size)
  if(bytesToHex(hash.digest())!==meta.sha256)throw Error('文件与生成记录不一致，已停止读取。')
  signal.throwIfAborted()
  return new Blob(chunks)
}
