import {z} from 'zod'
import {unwrapJsonText} from './review-round.ts'
import {visualId} from './visual-review.ts'

const issue=z.object({
  id:visualId,kind:z.enum(['formula','image']),
  page:z.int().positive().nullable().default(null),quote:z.string().max(10000).default(''),
  caption:z.string().max(4000).default(''),display:z.boolean().default(true),syntax:z.enum(['tex','typst']).default('tex'),
  location:z.string().max(500).default(''),
  reason:z.string().max(4000),suggestion:z.string().max(4000).default(''),suspect:z.boolean().default(true),
})
type Finding={row:z.infer<typeof issue>,n:number}

export function analyzeFindings(text:string){
  const data=JSON.parse(unwrapJsonText(text))
  const items:unknown[]=Array.isArray(data)?data:data?.items
  if(!Array.isArray(items)||items.length>100000)throw Error('无法读取清单')
  const rows:Finding[]=[],ids=new Set<string>(),duplicates=new Set<string>()
  const badIndices:number[]=[],duplicateIds:string[]=[]
  for(const [index,item] of items.entries()){
    const id=issue.shape.id.safeParse((item as {id?:unknown}|null)?.id)
    if(!id.success){badIndices.push(index+1);continue}
    const key=id.data.toLowerCase()
    if(ids.has(key)){
      if(!duplicates.has(key))duplicateIds.push(id.data)
      duplicates.add(key)
    }else ids.add(key)
    const parsed=issue.safeParse(item)
    if(parsed.success)rows.push({row:parsed.data,n:index+1})
    else badIndices.push(index+1)
  }
  const valid=rows.filter(({row})=>!duplicates.has(row.id.toLowerCase()))
  if(items.length&&!valid.length)throw Error('无法识别条目')
  const coverage:'all'|'suspects'|'unknown'=data?.inventory==='all'?'all':data?.inventory==='suspects'?'suspects':'unknown'
  return {coverage,rows:valid,skipped:items.length-valid.length,badIndices,duplicateIds}
}

// Never renumber or reassign decisions after filtering. Repeated evidence IDs are
// ambiguous, even for the first occurrence. Keep the other rows usable.
export function readFindings(text:string){
  const {rows,skipped}=analyzeFindings(text)
  return {rows,skipped}
}

export function diagnoseFindings(text:string){
  const {badIndices,duplicateIds}=analyzeFindings(text)
  return {badIndices,duplicateIds}
}
