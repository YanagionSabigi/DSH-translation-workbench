import {join} from 'node:path'
import {lstatSync,writeFileSync} from 'node:fs'
import {z} from 'zod'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {textLimit} from '../../contracts/book-material.ts'
import type {ZoteroBook,ZoteroFile,ZoteroNote,ZoteroOperation,ZoteroResult} from '../../contracts/reader-sources.ts'
import {hash} from '../state.ts'
import {child} from './shelf.ts'
import {checkedText,describe,type Home} from './materials.ts'

const invalid='无法核对 Zotero 返回的批注或附件，请更新 Zotero，或导出带批注的 PDF。'
const item=z.object({
  key:z.string().regex(/^[A-Z0-9]{8}$/),data:z.object({
    itemType:z.string(),parentItem:z.string().optional(),title:z.string().optional(),
    filename:z.string().optional(),contentType:z.string().optional(),date:z.string().optional(),
    creators:z.array(z.object({name:z.string().optional(),lastName:z.string().optional(),firstName:z.string().optional()})).optional(),
    annotationType:z.string().optional(),annotationText:z.string().optional(),annotationComment:z.string().optional(),
    annotationPageLabel:z.string().optional(),annotationPosition:z.string().optional(),annotationColor:z.string().optional(),
    annotationSortIndex:z.string().optional(),
    tags:z.array(z.object({tag:z.string()})).optional(),
  }),
})
type Item=z.infer<typeof item>
const parse=(v:unknown)=>{
  const result=item.safeParse(v)
  ensure(result.success,'INPUT',invalid)
  return result.data
}

function reader(){
  let budget=24*1024*1024
  async function get(path:string,params:Record<string,string>={}){
    const url=new URL('http://127.0.0.1:23119/api/users/0/items'+path)
    url.search=new URLSearchParams({...params,format:'json'}).toString()
    try{
      const res=await fetch(url,{method:'GET',headers:{'Zotero-API-Version':'3'},redirect:'error',
        signal:AbortSignal.timeout(8000),credentials:'omit'})
      ensure(res.status!==403,'SETUP','请在 Zotero 设置 → 高级开启「允许此计算机上的其他应用程序与 Zotero 通信」。')
      ensure(res.status!==404,'SOURCE','Zotero 书籍或附件不存在，请重新搜索。')
      ensure(res.ok&&res.body,'INPUT',invalid)
      const stream=res.body.getReader(),parts:Uint8Array[]=[]
      try{
        while(true){
          const {done,value}=await stream.read()
          if(done)break
          budget-=value.length
          ensure(budget>=0,'SIZE','Zotero 返回的内容过多，请按附件导出。')
          parts.push(value)
        }
      }finally{await stream.cancel().catch(()=>{})}
      const data:unknown=JSON.parse(Buffer.concat(parts).toString('utf8'))
      const total=res.headers.get('Total-Results')
      return {data,total:total===null?undefined:Number(total),version:res.headers.get('Last-Modified-Version')}
    }catch(e){
      if(e instanceof WorkbenchError)throw e
      throw new WorkbenchError('SETUP','未能读取本机 Zotero。请打开桌面端并检查高级设置，或导出带批注 PDF。')
    }
  }
  async function one(key:string){
    const found=parse((await get('/'+key)).data)
    ensure(found.key===key,'SOURCE',invalid)
    return found
  }
  async function children(parent:string,type:'attachment'|'annotation'){
    const items:Item[]=[],seen=new Set<string>()
    let version:string|null=null
    for(let start=0;start<=10000;){
      const {data,total,version:current}=await get('/'+parent+'/children',{itemType:type,limit:'100',start:String(start)})
      ensure(!version||version===current,'STALE','Zotero 文库已变化，请重新预览。')
      version=current
      ensure(Array.isArray(data)&&data.length<=100,'INPUT',invalid)
      for(const raw of data){
        const row=parse(raw)
        ensure(row.data.parentItem===parent&&!seen.has(row.key),'STALE','Zotero 附件或批注归属变化，请重新选择。')
        seen.add(row.key)
        if(row.data.itemType===type)items.push(row)
      }
      start+=data.length
      if(total!==undefined?start===total:data.length<100)return items
      ensure(data.length>0,'INPUT',invalid)
    }
    throw new WorkbenchError('SIZE','批注超过读取范围，请拆分后重试。')
  }
  return {get,one,children}
}
function fileOf({key,data:d}:Item):ZoteroFile|undefined{
  if(d.itemType!=='attachment')return
  const format=d.contentType==='application/pdf'?'PDF':d.contentType==='application/epub+zip'?'EPUB':undefined
  if(format)return {key,title:d.filename||d.title||key,format}
}
function bookOf({key,data:d}:Item):ZoteroBook{
  return {key,title:d.title||d.filename||key,date:d.date??'',
    author:d.creators?.slice(0,3).map(c=>c.name||[c.firstName,c.lastName].filter(Boolean).join(' ')).join('、')??''}
}
function extract({key,data:d}:Item):ZoteroNote{
  return {key,kind:d.annotationType??'',quote:d.annotationText??'',comment:d.annotationComment??'',
    location:d.annotationPageLabel??'',position:d.annotationPosition??'',color:d.annotationColor??'',
    tags:d.tags?.map(tag=>tag.tag)??[]}
}

// Explicit user interaction only. No background library scan, write API, file redirects or database access.
export async function readZotero(op:ZoteroOperation,saveTo:()=>Home):Promise<ZoteroResult>{
  const api=reader()
  if(op.kind==='search'){
    const {data,total}=await api.get('/top',{q:op.query,qmode:'titleCreatorYear',limit:'25'})
    ensure(Array.isArray(data),'INPUT',invalid)
    const books=data.map(parse).filter(v=>!v.data.parentItem&&!['note','annotation'].includes(v.data.itemType)&&
      (v.data.itemType!=='attachment'||fileOf(v))).map(bookOf)
    return {kind:'books',books,more:total===undefined?data.length===25:total>data.length}
  }
  if(op.kind==='attachments'){
    const top=await api.one(op.book)
    ensure(!top.data.parentItem,'INPUT','请重新选择 Zotero 书籍。')
    const files=top.data.itemType==='attachment'?[top]:await api.children(op.book,'attachment')
    return {kind:'files',files:files.flatMap(v=>fileOf(v)??[])}
  }
  const selected=await api.one(op.attachment),file=fileOf(selected)
  ensure(file&&(selected.data.parentItem??selected.key)===op.book,'SOURCE','Zotero 书籍与附件不匹配，请重新选择。')
  const book=bookOf(op.book===selected.key?selected:await api.one(op.book))
  const order=new Intl.Collator('en',{numeric:true})
  const all=(await api.children(file.key,'annotation')).sort((a,b)=>{
    const first=a.data.annotationSortIndex,second=b.data.annotationSortIndex
    return (first&&second?order.compare(first,second):Number(!!second)-Number(!!first))||a.key.localeCompare(b.key)
  }).map(extract)
  const notes=all.filter(n=>op.filter==='all'||n.comment.trim())
  const text=JSON.stringify({source:'Zotero',book,attachment:file,filter:op.filter,notes},null,2)+'\n'
  ensure(Buffer.byteLength(text)<=textLimit,'SIZE','批注过长，请缩小所选范围。')
  const token=hash(text)
  if(op.kind==='inspect')return {kind:'notes',total:all.length,count:notes.length,token,sample:notes.slice(0,5)}
  ensure(notes.length&&token===op.token,'STALE','Zotero 批注已变化，请重新预览。')
  const home=saveTo()
  const folder=child(home.work!,'审校反馈',true)
  const path=join(folder,'Zotero批注-'+token+'.json')
  if(!lstatSync(path,{throwIfNoEntry:false}))writeFileSync(path,text,{flag:'wx'})
  const row=describe(home,path,'feedback')
  ensure(checkedText(home,row).sha===token,'STALE','已存批注副本被改动，请先核对该文件。')
  return {kind:'saved',file:row.item}
}
