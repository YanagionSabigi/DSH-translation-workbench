import {z} from 'zod'
import {id,WorkbenchError} from './index.ts'

export type PaperId={kind:'arxiv'|'doi',code:string}
export type PaperInfo=PaperId&{notice?:string,source?:string,sourceHash?:string,sourceSize?:number,texCount?:number}
export type PaperState={state:'metadata'|'pdf'|'source'|'ready'|'saved'|'cancelled'}
const type=z.literal('paper.v1')
export const paperRequest=z.discriminatedUnion('command',[
  z.strictObject({type,command:z.literal('begin'),id,identifier:z.string().min(1).max(512)}),
  z.strictObject({type,command:z.literal('poll'),id}),
  z.strictObject({type,command:z.literal('save'),id}),
  z.strictObject({type,command:z.literal('cancel'),id}),
])
export type PaperRequest=z.infer<typeof paperRequest>
type Action<T>=T extends PaperRequest?Omit<T,'type'>:never
export type PaperAction=Action<PaperRequest>
export type PaperImport=(request:PaperAction)=>Promise<PaperState>

function invalid():never{
  throw new WorkbenchError('PAPER_ID','无法识别。请输入 arXiv 编号、DOI 或对应的论文链接。')
}
function arxiv(value:string):PaperId{
  const raw=value.replace(/\s*\[[a-zA-Z.-]+\]$/,'').trim().replace(/\.pdf$/i,'').toLowerCase()
  const modern=/^(\d{2})(0[1-9]|1[0-2])\.(\d{4,5})(v[1-9]\d{0,4})?$/.exec(raw)
  if(modern){
    const date=Number(modern[1]+modern[2])
    if(date<704||modern[3].length!==(date<1501?4:5)||!Number(modern[3]))invalid()
    return {kind:'arxiv',code:raw}
  }
  // In pre-2007 identifiers the optional subject class is not part of the archive name.
  const old=/^([a-z][a-z-]{0,35})(?:\.[a-z-]+)?\/(\d{2})(0[1-9]|1[0-2])(\d{3})(v[1-9]\d{0,4})?$/.exec(raw)
  if(old){
    const date=Number(old[2]+old[3])
    if((date>=9107||date<=703)&&Number(old[4]))return {kind:'arxiv',code:old[1]+'/'+raw.split('/')[1]}
  }
  return invalid()
}

// Interpret pasted links locally. Only the normalized identifier reaches the resolver.
export function paperId(input:string):PaperId{
  let value=input.trim()
  if(!value||value.length>512||!value.isWellFormed()||/[\p{Cc}\p{Cf}\\]/u.test(value))invalid()
  value=value.replace(/^(?:arxiv|doi)\s*[:：]\s*/i,'')
  if(/^(?:(?:www\.|export\.)?arxiv\.org|(?:dx\.|www\.)?doi\.org)\//i.test(value))value='https://'+value
  if(/^https?:\/\//i.test(value)){
    const link=URL.parse(value)
    if(!link||link.port||link.username||link.password)invalid()
    try{value=decodeURIComponent(link.pathname).replace(/^\/|\/$/g,'')}catch{invalid()}
    if(['arxiv.org','www.arxiv.org','export.arxiv.org'].includes(link.hostname)){
      const match=/^(?:abs|pdf|html|src|e-print)\/(.+)$/i.exec(value)
      if(!match)invalid()
      return arxiv(match[1])
    }
    if(!['doi.org','dx.doi.org','www.doi.org'].includes(link.hostname))invalid()
  }
  if(/^10\.48550\/arxiv\./i.test(value))return arxiv(value.slice('10.48550/arxiv.'.length))
  if(/^10\.\d{4,9}\/[-._;()/:+a-zA-Z0-9]+$/.test(value)){
    if(value.split('/').some(part=>!part||part==='.'||part==='..'))invalid()
    return {kind:'doi',code:value}
  }
  return arxiv(value)
}
