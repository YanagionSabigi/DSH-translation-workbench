import {createHash} from 'node:crypto'
import {z} from 'zod'
import {bookSource} from '../../contracts/book-draft.ts'
import {blockBytes,textLimit} from '../../contracts/publication.ts'
import {ensure,sha,WorkbenchError} from '../../contracts/index.ts'
import {fingerprint} from '../../core/state.ts'

// Keep the host envelope limit intact. Never assemble arbitrary RPCs.
const chunk=z.strictObject({
  type:z.literal('visual-part.v1'),source:bookSource,key:sha,token:sha,
  kind:z.enum(['readScreen','omitDecorations']),sha256:sha,
  size:z.int().positive().max(textLimit),offset:z.int().min(0).max(textLimit),
  data:z.string().min(4).max(blockBytes*4/3),
})
export type VisualPart=z.infer<typeof chunk>
type Pending={data:Buffer,received:number,timer:NodeJS.Timeout}
const interrupted='图文传输中断，请回到原会话重新选择。'

export class VisualTransfers{
  private readonly pending=new Map<string,Pending>()

  close(){
    for(const {timer} of this.pending.values())clearTimeout(timer)
    this.pending.clear()
  }

  // The host revalidates the binding (including session and physical root) on each call.
  accept(binding:string,raw:unknown){
    const {offset,data,...meta}=chunk.parse(raw)
    const {source,key,token,kind,sha256,size}=meta
    const part=Buffer.from(data,'base64')
    ensure(part.toString('base64')===data&&offset%blockBytes===0&&
      part.length===Math.min(size-offset,blockBytes),'CHUNK',interrupted)
    const id=fingerprint([binding,meta])
    let entry=this.pending.get(id)
    if(!entry){
      ensure(offset===0,'CHUNK',interrupted)
      ensure(this.pending.size<4,'BUSY','图文文件正在传输，请稍后重试。')
      const timer=setTimeout(()=>this.pending.delete(id),60000).unref()
      entry={data:Buffer.alloc(size),received:0,timer}
      this.pending.set(id,entry)
    }
    if(offset<entry.received){
      ensure(entry.data.subarray(offset,offset+part.length).equals(part),'CONFLICT',interrupted)
    }else{
      ensure(offset===entry.received,'CHUNK',interrupted)
      part.copy(entry.data,offset)
      entry.received+=part.length
    }
    entry.timer.refresh()
    if(entry.received<size)return {received:offset+part.length}
    clearTimeout(entry.timer)
    this.pending.delete(id)
    ensure(createHash('sha256').update(entry.data).digest('hex')===sha256,'CHUNK',interrupted)
    try{
      const text=new TextDecoder('utf-8',{fatal:true}).decode(entry.data)
      const operation=kind==='readScreen'?{kind,token,reply:text}:{kind,token,ids:JSON.parse(text)}
      // Dispatch through the normal material schema, token and evidence checks.
      return {request:{type:'book-material.v1',source,action:{command:'visual',key,operation}}}
    }catch{throw new WorkbenchError('INPUT','请使用完整的 UTF-8 JSON。')}
  }
}
