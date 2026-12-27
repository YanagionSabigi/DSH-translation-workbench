import type {Flow} from '../../contracts/flow.ts'
import {blockBytes} from '../../contracts/publication.ts'
import {sourceDigest,encode} from '../edition-file.ts'

type Local={file:File,name:string}
function readable(file:File){
  if(!file.size)throw Error('无法读取「'+file.name+'」。请确认文件非空且已下载到本机。如果目录太深，请把完整项目复制到较短路径后重新选择。')
  if(file.size>96*1024*1024)throw Error('单个文件超过 96 MiB。')
}
export async function transmit(send:Flow,bundle:Local[],signal:AbortSignal,progress:(s:string)=>void){
  // A browser may report a zero-byte file for an inaccessible Windows path.
  // Reject the entire selection before transmitting even its first chunk.
  for(const {file} of bundle)readable(file)
  const id=crypto.randomUUID()
  for(const [i,entry] of bundle.entries()){
    const {name,file}=entry
    const key=crypto.randomUUID()
    progress('读取文件 '+(i+1)+' / '+bundle.length)
    const sha256=await sourceDigest(file,signal)
    signal.throwIfAborted()
    let data=await send({command:'file',id,file:key,name,sha256,size:file.size})
    while(data.received<file.size){
      signal.throwIfAborted()
      const offset=data.received
      const part=new Uint8Array(await file.slice(offset,offset+blockBytes).arrayBuffer())
      data=await send({command:'append',id,file:key,offset,data:encode(part)})
      if(data.received!==offset+part.length)throw Error('文件分块校验失败。')
      progress('导入 '+(i+1)+' / '+bundle.length+'　'+Math.floor(100*data.received/file.size)+'%')
    }
  }
  return id
}
export function folders(files:File[]){
  const paths=files.map(f=>f.webkitRelativePath||f.name)
  const find=(name:string)=>paths.filter(s=>s===name||s.endsWith('/'+name)).map(s=>s.slice(0,-name.length))
  const caches=find('cache.json')
  return caches.length?caches:find('book.json')
}
export async function selectWorkspace(files:File[],prefix:string){
  const paths=new Map(files.map(f=>[f.webkitRelativePath||f.name,f]))
  const chosen:Local[]=[]
  async function add(name:string){
    const file=paths.get(prefix+name)
    if(!file)throw Error('工作区缺少 '+name+'，请重新选择完整文件夹。')
    readable(file)
    chosen.push({name,file})
    if(!/\.json$/i.test(name))return
    try{return JSON.parse((await file.text()).replace(/^\uFEFF/,''))}
    catch{throw Error('无法读取 '+name+'，请检查 JSON 文件。')}
  }
  let cache=paths.has(prefix+'cache.json')?await add('cache.json'):undefined
  let book
  if(!prefix&&files.length===1&&!files[0].webkitRelativePath&&!cache&&!paths.has('book.json')&&/\.json$/i.test(files[0].name)){
    // Download managers rename repeated copies. Only normalize the upload name,
    // retaining the selected bytes and all service-side identity checks.
    const data=await add(files[0].name)
    if(data?.schema==='dsh.cache.v1'||data?.schema==='dsh.cache.v2'||data?.files){
      cache=data;chosen[0].name='cache.json'
    }else if(Array.isArray(data?.chapters)){
      book=data;chosen[0].name='book.json'
    }
  }
  const native=cache?.schema==='dsh.cache.v1'||cache?.schema==='dsh.cache.v2'
  if(native){
    book=cache.book
    // Only the old cache needs a companion. Its media and translations
    // remain authoritative even when the optional page proof is missing.
    const companion=paths.get(prefix+'book.json')
    if(book?.structure_rules?.page_spans!==1&&companion&&companion.size<=96*1024*1024)
      chosen.push({name:'book.json',file:companion})
  }else if(paths.has(prefix+'book.json'))book=await add('book.json')
  if(!book&&!cache)throw Error('未找到工作台的 cache.json 或 book.json。')
  if(native&&cache.cover?.name&&/^cover(?:-[a-f0-9]{64})?\.(jpg|png|webp)$/.test(cache.cover.name))
    await add(cache.cover.name)
  const needed=new Set<string>()
  function walk(value:unknown,depth=0){
    if(!value||typeof value!=='object')return
    if(depth>25)throw Error('工作区书稿嵌套过深。')
    if('asset' in value){
      const a=value.asset as {math_source?:string,candidate_tex?:string,path?:string}
      if(!a.math_source&&!a.candidate_tex&&a.path){
        const path=a.path.replaceAll('\\','/')
        if(!/^(media|mineru|images|assets)\/[\w./-]+\.(png|jpe?g)$/i.test(path)||path.split('/').some(p=>!p||p.startsWith('.')))
          throw Error('插图路径无效，无法复用这份工作区。')
        needed.add(path)
      }
    }
    for(const child of Object.values(value))walk(child,depth+1)
  }
  if(book){walk(book.chapters);walk(book.notes)}
  for(const name of needed)await add(name)
  return chosen
}
