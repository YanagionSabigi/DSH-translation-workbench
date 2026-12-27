import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {verifiedBlob} from '../../packages/ui/verified-blob.ts'
import {doneEvent} from '../../packages/contracts/studio.ts'
import {blockBytes} from '../../packages/contracts/publication.ts'

test('stream a multi-chunk artifact, reject changes and accept manifests beyond 512 MiB',async()=>{
  const bytes=Buffer.alloc(blockBytes*2+123,99)
  const sha256=createHash('sha256').update(bytes).digest('hex')
  const meta={size:bytes.length,sha256}
  const read=async (offset:number)=>({size:bytes.length,offset,data:bytes.subarray(offset,offset+blockBytes).toString('base64')})
  const p:number[]=[]
  const signal=new AbortController().signal
  const result=await verifiedBlob(read,meta,signal,n=>p.push(n))
  assert.deepEqual(Buffer.from(await result.arrayBuffer()),bytes)
  assert.equal(p.length,3)
  assert.equal(p.at(-1),100)
  assert.ok(doneEvent.safeParse({status:'done',pages:1,issues:[],files:{epub:{size:700*1024*1024,sha256}}}).success)
  await assert.rejects(verifiedBlob(read,{...meta,sha256:'0'.repeat(64)},signal,()=>{}))
  await assert.rejects(verifiedBlob(read,{sha256},signal,()=>{},bytes.length-1))
  await assert.rejects(verifiedBlob(async offset=>({...await read(offset),offset:1}),meta,signal,()=>{}))
  await assert.rejects(verifiedBlob(async offset=>({...await read(offset),size:meta.size+offset}),meta,signal,()=>{}))
  const controller=new AbortController()
  await assert.rejects(verifiedBlob(read,meta,controller.signal,()=>controller.abort()),{name:'AbortError'})
})
