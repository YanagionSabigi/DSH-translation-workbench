import {lookup} from 'node:dns/promises'
import {get} from 'node:https'
import {BlockList,isIP,isIPv4} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import {ensure,WorkbenchError} from '../../contracts/index.ts'

export type DownloadKind='pdf'|'metadata'|'source'
type Site='arxiv'|'openalex'
const maximum={pdf:96*1024**2,source:64*1024**2,metadata:2*1024**2}
const restricted=new BlockList()
for(const cidr of [
  '0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12',
  '192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15',
  '198.51.100.0/24','203.0.113.0/24','224.0.0.0/4','240.0.0.0/4',
]){
  const [base,bits]=cidr.split('/')
  restricted.addSubnet(base,Number(bits))
}
const blocked='下载地址不可用。请从论文官网取得 PDF 后导入。'
export const publicAddress=(ip:string)=>isIPv4(ip)&&!restricted.check(ip)

export function requestUrl(text:string,base?:string,site?:Site){
  const target=URL.parse(text,base)
  ensure(target&&text.length<=4096&&target.protocol==='https:'&&!target.username&&!target.password&&
    !target.port&&!isIP(target.hostname)&&/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(target.hostname)&&
    !/\.(local|internal|localhost|home|lan|onion)$/i.test(target.hostname),'PAPER_URL',blocked)
  if(site==='arxiv')ensure(['arxiv.org','www.arxiv.org','export.arxiv.org'].includes(target.hostname),'PAPER_URL',blocked)
  if(site==='openalex')ensure(target.hostname==='api.openalex.org','PAPER_URL',blocked)
  return target
}

const slow=()=>new WorkbenchError('PAPER_TIMEOUT','下载超时，请检查网络后重试。')
const tooLarge=(kind:DownloadKind)=>new WorkbenchError('PAPER_SIZE',
  (kind==='pdf'?'PDF':kind==='source'?'TeX 源文件':'论文信息')+' 超过在线导入上限（'+maximum[kind]/1024**2+' MiB）。请改为手动导入。')
async function retrieve(target:URL,signal:AbortSignal,kind:DownloadKind){
  signal.throwIfAborted()
  // Resolve once, connect to the verified address only. Host/SNI/certificate still use the DNS name.
  const answers=await lookup(target.hostname,{family:4,all:true})
  signal.throwIfAborted()
  ensure(answers.length>0&&answers.every(({address})=>publicAddress(address)),'PAPER_URL',blocked)
  const limit=maximum[kind]
  return new Promise<{status:number,body:Buffer,location?:string}>((resolve,reject)=>{
    const req=get(target,{
      agent:false,family:4,signal,servername:target.hostname,
      lookup:(_host,_options,done)=>done(null,answers[0].address,4),
      headers:{'User-Agent':'DSH-Translation-Workbench (single-paper import; +https://github.com/YanagionSabigi/DSH-translation-workbench)',
        Accept:kind==='metadata'?'application/json':kind==='pdf'?'application/pdf':'*/*','Accept-Encoding':'identity'},
    },res=>{
      const status=res.statusCode??0
      if(status!==200){
        resolve({status,body:Buffer.alloc(0),location:res.headers.location})
        res.destroy()
        return
      }
      let size=0
      const chunks:Buffer[]=[]
      res.on('error',reject)
      if(Number(res.headers['content-length'])>limit){res.destroy(tooLarge(kind));return}
      res.on('data',(chunk:Buffer)=>{
        size+=chunk.length
        if(size>limit){res.destroy(tooLarge(kind));return}
        chunks.push(chunk)
      })
      res.once('end',()=>resolve({status,body:Buffer.concat(chunks,size)}))
    })
    req.on('error',reject)
    req.setTimeout(20_000,()=>req.destroy(slow()))
  })
}

// Interactive, one document at a time. Even across workspaces do not fan requests out to arXiv.
let arxivTail=Promise.resolve()
let nextArxiv=0
async function singleArxiv(target:URL,signal:AbortSignal,kind:DownloadKind){
  const run=arxivTail.then(async()=>{
    if(nextArxiv>Date.now())await delay(nextArxiv-Date.now(),undefined,{signal})
    signal.throwIfAborted()
    nextArxiv=Date.now()+15_000
    return retrieve(target,signal,kind)
  })
  arxivTail=run.then(()=>{},()=>{})
  return run
}

export async function publicGet(url:string,kind:DownloadKind,signal:AbortSignal,site?:Site){
  let target=requestUrl(url,undefined,site)
  for(let i=0;i<=4;i++){
    signal.throwIfAborted()
    const response=await (/(^|\.)arxiv\.org$/i.test(target.hostname)?singleArxiv:retrieve)(target,signal,kind)
    if(![301,302,303,307,308].includes(response.status))return response
    ensure(response.location,'PAPER_URL',blocked)
    target=requestUrl(response.location,target.href,site)
  }
  throw new WorkbenchError('PAPER_REDIRECT','下载失败，页面重复跳转。请从论文官网取得 PDF 后导入。')
}
