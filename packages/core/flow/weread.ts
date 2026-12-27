import {z} from 'zod'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {hash,fingerprint} from '../state.ts'

/** Read-only subset of Tencent/WeChatReading. No configurable URLs, key fields,
 * uploads, comments or requests made while enumerating local capabilities. */
const gateway='https://i.weread.qq.com/api/agent/gateway'
const version='1.0.6'
const externalId=z.union([z.int(),z.string().trim().min(1).max(160)]).transform(String)
const number=z.union([z.int(),z.string().regex(/^\d+$/).max(12)]).transform(Number)
const excerpt=z.string().max(24000).refine(t=>t.isWellFormed())
const volume=z.object({title:z.string().max(400),author:z.string().max(400).nullish(),bookId:externalId})
const shelf=z.object({books:z.array(z.unknown())})
const highlight=z.object({
  bookmarkId:externalId,bookId:externalId.optional(),chapterUid:externalId.optional(),
  chapterIdx:number.optional(),range:z.string().max(180).optional(),
  markText:excerpt,colorStyle:number.nullish(),type:number.optional(),style:number.nullish(),
})
const highlights=z.object({
  updated:z.array(highlight).max(30000),
  chapters:z.array(z.object({chapterUid:externalId,title:z.string().max(1000)})).optional(),
  book:z.object({bookId:externalId.optional(),title:z.string().max(400).optional()}).optional(),
})
const thought=z.object({reviewId:externalId,bookId:externalId.optional(),content:excerpt,
  range:z.string().max(180).nullish(),chapterUid:externalId.nullish(),abstract:excerpt.nullish(),contextAbstract:excerpt.nullish()})
const page=z.object({
  reviews:z.array(z.union([z.object({review:thought}).transform(x=>x.review),thought])).max(10000),
  hasMore:z.union([z.boolean(),z.literal(0),z.literal(1)]).optional(),
  totalCount:number.optional(),synckey:number.optional(),
})
const invalid='未识别微信读书返回格式，请核对原始 JSON 的划线、想法和书籍编号。'
export type ShelfBook={bookId:string,title:string,author:string}
export type Highlight={key:string,quote:string,body:string,chapter:string,uncertain:boolean,
  location:string,linked:number,context?:string}
export type Capture={book:string,title:string,items:Highlight[],total:number,other:number,
  noStyle:number,unlinked:number,linked:number,unavailable:number,more:boolean}
export type Gateway=(name:'/shelf/sync'|'/book/bookmarklist'|'/review/list/mine',
  request:Record<string,number|string>)=>Promise<unknown>
export const gatewayRequest:Gateway=async(name,request)=>{
  const token=process.env.WEREAD_API_KEY?.trim()
  ensure(token,'CREDENTIAL','未检测到 WEREAD_API_KEY，请设置后重启工作台，或改用本地 JSON。')
  try{
    const res=await fetch(gateway,{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({...request,api_name:name,skill_version:version})})
    ensure(res.ok&&res.body,'WEREAD','微信读书未接受请求，请检查网络和密钥状态。')
    const stream=res.body.getReader(),chunks:Uint8Array[]=[]
    let bytes=0
    try{
      while(true){
        const {done,value}=await stream.read()
        if(done)break
        bytes+=value.byteLength
        ensure(bytes<=24*1024*1024,'LARGE','微信读书回包过大，请分卷使用本地 JSON。')
        chunks.push(value)
      }
    }finally{await stream.cancel().catch(()=>{})}
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    ensure(data&&!Number(data.errcode),'WEREAD','微信读书暂时无法返回数据，请检查授权和所选版本。')
    return data
  }catch(e){
    if(e instanceof WorkbenchError)throw e
    throw new WorkbenchError('WEREAD','连接微信读书失败或超时。可稍后重试或导入本地 JSON。')
  }
}
export async function findBooks(query:string,request:Gateway=gatewayRequest):Promise<ShelfBook[]>{
  const name=compact(query).toLowerCase()
  ensure(name,'QUERY','请输入书架上的书名。')
  const data=shelf.safeParse(await request('/shelf/sync',{}))
  ensure(data.success,'WEREAD','微信读书没有返回书架数据。')
  return data.data.books.flatMap(item=>{
    const v=volume.safeParse(item)
    if(!v.success||!compact(v.data.title).toLowerCase().includes(name))return []
    return [{bookId:v.data.bookId,title:v.data.title,author:v.data.author||''}]
  }).slice(0,40)
}
export async function capture(book:ShelfBook,request:Gateway=gatewayRequest){
  const marks=await request('/book/bookmarklist',{bookId:book.bookId})
  const reviews:unknown[]=[],visited=new Set<string>()
  let cursor:number|string=0,received=0,count=300
  for(;;){
    ensure(!visited.has(String(cursor))&&visited.size<300,'WEREAD','想法分页没有正常结束，未导入不完整的批注。')
    visited.add(String(cursor))
    const raw=await request('/review/list/mine',{bookid:book.bookId,count,synckey:cursor})
    const p=page.safeParse(raw)
    ensure(p.success,'WEREAD',invalid)
    received+=p.data.reviews.length
    ensure(received<=30000,'LARGE','想法过多，请分卷使用本地 JSON。')
    reviews.push(raw)
    // Imported books can report hasMore=0 even if the first count only
    // returned a prefix. Ask once for the declared total, otherwise surface
    // incompleteness rather than silently dropping the remaining thoughts.
    const total=Number(p.data.totalCount||0)
    if(!p.data.hasMore&&reviews.length===1&&total>received&&total>count&&total<=10000){
      count=total;received=0;cursor=0;visited.clear();reviews.length=0;continue
    }
    if(!p.data.hasMore)break
    ensure(p.data.synckey!==undefined,'WEREAD','微信读书未返回下一页的位置。')
    cursor=p.data.synckey
  }
  return readSnapshot({schema:'weread-snapshot/1',book_id:book.bookId,title:book.title,
    responses:{highlights:marks,reviews}})
}
export function compact(s:string){
  // Quote identity must distinguish Co/CO, x2/x²/x₂ and named math alphabets.
  // Fold full-width ASCII and common typesetting ligatures only.
  return s.replace(/[！-～\ufb00-\ufb06]/gu,c=>c.normalize('NFKC')).replace(/[\s\u00ad\u200b-\u200f\ufeff]+/gu,'')
}
export function readSnapshot(input:unknown):Capture{
  const parsed=z.object({schema:z.string().optional(),book_id:externalId.optional(),
    title:z.string().max(400).optional(),responses:z.unknown().optional()}).safeParse(input)
  ensure(parsed.success&&(!parsed.data.schema||parsed.data.schema==='weread-snapshot/1'),'WEREAD',invalid)
  const raw=parsed.data.responses??input
  const outer=z.object({highlights:z.unknown().optional(),reviews:z.unknown().optional()}).parse(raw)
  const result=highlights.safeParse(outer.highlights??raw)
  ensure(result.success,'WEREAD',invalid)
  const {updated,chapters,book}=result.data
  const bookId=parsed.data.book_id??book?.bookId??updated[0]?.bookId
  ensure(bookId&&(!book?.bookId||bookId===book.bookId),'WEREAD','缺少书籍编号或版本不一致。')
  const pages=outer.reviews===undefined?[]:Array.isArray(outer.reviews)&&
    outer.reviews.every(p=>p&&Array.isArray(p.reviews))?outer.reviews:
    [Array.isArray(outer.reviews)?{reviews:outer.reviews}:outer.reviews]
  const labels=new Map(chapters?.map(c=>[c.chapterUid,c.title]))
  const grouped=new Map<string,typeof updated>()
  const ids=new Set<string>(),reviewIds=new Set<string>()
  const attached=new Map<string,string[]>(),contexts=new Map<string,string>()
  const key=(uid:string,s:string)=>fingerprint([uid,compact(s)])
  for(const m of updated){
    ensure((!m.bookId||m.bookId===bookId)&&!ids.has(m.bookmarkId),'WEREAD','划线来自不同版本，或存在重复编号。')
    ids.add(m.bookmarkId)
    if(m.chapterUid&&m.markText.trim()){
      const k=key(m.chapterUid,m.markText),arr=grouped.get(k)??[]
      arr.push(m);grouped.set(k,arr)
    }
  }
  let more=false,unlinked=0,expected=0
  for(const rawPage of pages){
    const pageData=page.safeParse(rawPage)
    ensure(pageData.success,'WEREAD',invalid)
    expected=Math.max(expected,Number(pageData.data.totalCount||0))
    more=!!pageData.data.hasMore
    for(const r of pageData.data.reviews){
      ensure((!r.bookId||r.bookId===bookId)&&!reviewIds.has(r.reviewId),'WEREAD','想法版本不符或分页返回了重复记录。')
      reviewIds.add(r.reviewId)
      const options=r.abstract&&r.chapterUid?grouped.get(key(r.chapterUid,r.abstract))??[]:[]
      const found=options.filter(m=>!r.range||!m.range||r.range===m.range)
      if(found.length!==1||!r.content.trim()){unlinked++;continue}
      const k=found[0].bookmarkId,arr=attached.get(k)??[]
      if(r.contextAbstract&&compact(r.contextAbstract).includes(compact(found[0].markText)))
        contexts.set(k,r.contextAbstract)
      arr.push(r.content.trim());attached.set(k,arr)
    }
  }
  const items:Highlight[]=[]
  let other=0,noStyle=0,unavailable=0,linked=0
  for(const m of updated){
    // type=1 means a highlight, not a wave. Keep missing style distinct.
    if((m.type!=null&&m.type!==1)||m.colorStyle!==3||(m.style!=null&&m.style!==2)){other++;continue}
    if(!compact(m.markText)){unavailable++;continue}
    const comments=attached.get(m.bookmarkId)??[]
    const uncertain=m.style==null
    if(uncertain)noStyle++
    linked+=comments.length
    items.push({key:fingerprint([bookId,m.bookmarkId]),quote:m.markText,
      chapter:labels.get(m.chapterUid||'')??(m.chapterIdx!=null?'第 '+m.chapterIdx+' 节':''),
      context:contexts.get(m.bookmarkId),location:[m.chapterUid,m.range].join('/'),body:comments.join('\n\n')||'仅划线，待核对原意。',uncertain,linked:comments.length})
  }
  return {book:hash(bookId),title:parsed.data.title||book?.title||'微信读书',items,total:updated.length,
    other,noStyle,unlinked,linked,unavailable,more:more||expected>reviewIds.size}
}
