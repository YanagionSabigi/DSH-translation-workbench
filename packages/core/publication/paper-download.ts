import {promisify} from 'node:util'
import {gunzip} from 'node:zlib'
import {unpackTar} from 'modern-tar'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {paperId,type PaperId,type PaperState} from '../../contracts/paper.ts'
import {publicGet,requestUrl} from './paper-http.ts'

export type Getter=typeof publicGet
export type SourceFiles={bytes:Buffer,partial?:boolean,extension:'.tar.gz'|'.tar'|'.tex'|'.tex.gz',texts:{name:string,data:Uint8Array}[]}
export type PaperFiles={pdf:Buffer,source?:SourceFiles,notice?:string}
type Progress=(stage:PaperState['state'])=>void
const offline='下载失败，请检查网络或稍后重试。也可以直接导入本地 PDF。'
const closed='未开放下载，未找到可直接读取的开放 PDF。可以导入你已有的文件。'
function failure(error:unknown){
  if(error instanceof WorkbenchError)return error
  if(error instanceof Error&&error.name==='TimeoutError')return new WorkbenchError('PAPER_TIMEOUT','下载超时，请稍后重试。')
  return new WorkbenchError('PAPER_NETWORK',offline)
}
function checked({status,body}:{status:number,body:Buffer}){
  if(status===404||status===410)throw new WorkbenchError('PAPER_MISSING','页面不存在，请核对论文编号和版本。')
  if(status===401||status===403||status===451)throw new WorkbenchError('PAPER_CLOSED',closed)
  if(status===429)throw new WorkbenchError('PAPER_LIMIT','请求过于频繁，请稍后再试。')
  ensure(status===200&&body.length,'PAPER_NETWORK',offline)
  return body
}

function validPdf(data:Buffer){
  ensure(/^\s*%PDF-\d\.\d/.test(data.subarray(0,64).toString('latin1'))&&data.subarray(-4096).includes('%%EOF'),
    'PAPER_FORMAT','下载失败，收到的内容不是完整的 PDF。网站可能需要登录，请手动导入。')
  return data
}
function safeTextPath(path:string){
  // Retain the untouched archive separately. Only inert TeX text gets a readable copy.
  const parts=path.split('/')
  return path.length<=128&&parts.length<=6&&/\.tex$/i.test(path)&&parts.every(part=>
    /^[\p{L}\p{N}_+()-][\p{L}\p{N}_+(). -]*$/u.test(part)&&!/[. ]$/.test(part)&&
    !/^(?:con|prn|aux|nul|(?:com|lpt)[\d¹²³])(?:\.|$)/i.test(part))
}
const noTex='这篇论文没有可用的 TeX 源文件。'
async function sourceFiles(bytes:Buffer):Promise<SourceFiles>{
  const gz=bytes[0]===31&&bytes[1]===139
  const data=gz?await promisify(gunzip)(bytes,{maxOutputLength:96*1024**2}):bytes
  const head=data.subarray(0,4096).toString('latin1').trimStart()
  ensure(!/^(?:%PDF-|<(!doctype|html|\?xml))/i.test(head),'PAPER_TEX',noTex)
  if(!data.includes(0)&&/\\(?:documentclass|begin\s*\{|documentstyle|input|def|magnification|section|bye)\b/i.test(data.toString('latin1'))){
    return {bytes,extension:gz?'.tex.gz':'.tex',texts:gz?[{name:'main.tex',data}]:[]}
  }
  const seen=new Set<string>()
  let count=0,characters=0,skipped=false
  const entries=await unpackTar(data,{strict:true,filter:header=>{
    ensure(++count<=4096,'PAPER_TEX','TeX 源文件包的条目过多。')
    const name=header.name.replace(/^(\.\/)+/,'')
    if(header.type!=='file'||!header.size||!/\.tex$/i.test(name))return false
    // The original archive and its optional readable copies have separate limits.
    if(!safeTextPath(name)||seen.has(name.toLowerCase())||seen.size>=512||characters+header.size>24*1024**2){
      skipped=true
      return false
    }
    seen.add(name.toLowerCase())
    characters+=header.size
    return true
  }})
  const texts=entries.flatMap(({header,data})=>data?.length&&!data.includes(0)
    ?[{name:header.name.replace(/^(\.\/)+/,''),data}]:[])
  ensure(texts.length||skipped,'PAPER_TEX',noTex)
  return {bytes,extension:gz?'.tar.gz':'.tar',texts,partial:skipped||texts.length!==seen.size}
}

function openLocations(bytes:Buffer,code:string){
  const record=JSON.parse(bytes.toString('utf8'))
  const matching=typeof record?.doi==='string'&&paperId(record.doi).code.toLowerCase()===code.toLowerCase()
  ensure(matching,'PAPER_DOI','下载失败，返回的 DOI 与输入不匹配。')
  const urls=new Map<string,{rank:number,label:string}>()
  for(const entry of [record.best_oa_location,...(Array.isArray(record.locations)?record.locations:[])]){
    if(entry?.is_oa!==true||typeof entry.pdf_url!=='string')continue
    const edition=entry.version==='publishedVersion'?{rank:0,label:'出版版'}:
      entry.version==='acceptedVersion'?{rank:1,label:'作者接受稿'}:
      entry.version==='submittedVersion'?{rank:2,label:'投稿版'}:{rank:3,label:'版本未标明'}
    try{
      const link=requestUrl(entry.pdf_url).href
      if((urls.get(link)?.rank??Infinity)>edition.rank)urls.set(link,edition)
    }catch{/* Ignore invalid metadata, never open the landing page. */}
  }
  ensure(urls.size,'PAPER_CLOSED',closed)
  return [...urls].sort((a,b)=>a[1].rank-b[1].rank).slice(0,3)
}

export async function downloadPaper(ref:PaperId,signal:AbortSignal,progress:Progress,get:Getter=publicGet):Promise<PaperFiles>{
  const {code}=ref
  try{
    if(ref.kind==='arxiv'){
      progress('pdf')
      const pdf=validPdf(checked(await get('https://arxiv.org/pdf/'+code,'pdf',signal,'arxiv')))
      progress('source')
      try{
        const reply=await get('https://arxiv.org/src/'+code,'source',signal,'arxiv')
        if([401,403,404,410,451].includes(reply.status))return {pdf,notice:'TeX 源文件未开放下载，已保留 PDF。'}
        const source=await sourceFiles(checked(reply))
        return source.partial?{pdf,source,notice:'已保留 PDF 和原始 TeX 源码包，部分文件未单独展开。'}:{pdf,source}
      }catch(error){
        if(signal.aborted){
          if(signal.reason?.name==='TimeoutError')return {pdf,notice:'TeX 下载超时，已保留 PDF。'}
          signal.throwIfAborted()
        }
        const cause=error instanceof WorkbenchError?error.message:'源文件无法读取。'
        return {pdf,notice:'TeX 下载失败，已保留 PDF。'+cause}
      }
    }
    progress('metadata')
    const path=code.split('/').map(encodeURIComponent).join('/')
    const meta=await get('https://api.openalex.org/works/doi:'+path+'?select=doi,best_oa_location,locations','metadata',signal,'openalex')
    if(meta.status===401||meta.status===403)throw new WorkbenchError('PAPER_DOI','查询服务暂不可用，请稍后重试或导入本地 PDF。')
    if(meta.status===404)throw new WorkbenchError('PAPER_DOI','页面不存在，或 OpenAlex 尚未收录这篇论文。请核对 DOI。')
    const choices=openLocations(checked(meta),code)
    let last:unknown
    progress('pdf')
    for(const [link,version] of choices){
      signal.throwIfAborted()
      try{
        const pdf=validPdf(checked(await get(link,'pdf',signal)))
        return {pdf,notice:'PDF 已保存到「源文件」 · '+version.label+'（OpenAlex）'}
      }catch(error){last=error}
    }
    throw last
  }catch(error){
    if(signal.aborted)throw failure(signal.reason)
    throw failure(error)
  }
}
