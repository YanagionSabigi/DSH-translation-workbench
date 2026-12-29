import {z} from 'zod'
import {unwrapJsonText} from './review-round.ts'
import {visualId} from './visual-review.ts'

const issue=z.object({
  id:visualId,kind:z.enum(['formula','image']),
  page:z.int().positive().nullable().default(null),quote:z.string().max(10000).default(''),
  caption:z.string().max(4000).default(''),display:z.boolean().default(true),syntax:z.enum(['tex','typst']).default('tex'),
  location:z.string().max(500).default(''),
  reason:z.string().max(4000),suggestion:z.string().max(4000).default(''),suspect:z.boolean().default(true),
  current_translation:z.string().max(20000).optional(),previous_translation:z.string().max(20000).optional(),
})
type Finding={row:z.infer<typeof issue>,n:number}

function inspectFindings(text:string){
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
  const coverage:'all'|'suspects'|'unknown'=data?.inventory==='all'?'all':data?.inventory==='suspects'?'suspects':'unknown'
  return {coverage,rows:valid,skipped:items.length-valid.length,badIndices,duplicateIds}
}

export function analyzeFindings(text:string){
  const result=inspectFindings(text)
  if(result.skipped&&!result.rows.length)throw Error('无法识别条目')
  return result
}

// Never renumber or reassign decisions after filtering. Repeated evidence IDs are
// ambiguous, even for the first occurrence. Keep the other rows usable.
export function readFindings(text:string){
  const {rows,skipped}=analyzeFindings(text)
  return {rows,skipped}
}

export function diagnoseFindings(text:string){
  // An entirely duplicated or malformed list still has repairable positions.
  // It must not become an empty, apparently valid review.
  const {badIndices,duplicateIds}=inspectFindings(text)
  return {badIndices,duplicateIds}
}

// Source admission is intentionally stricter than the repair parser above.
// Never silently turn an unrelated JSON document or a damaged checklist into
// a partial visual review. Legacy arrays and missing/partial inventory remain
// valid; partial keeps the legacy public coverage value "unknown".
export function parseVisualChecklist(text:string){
  const data=JSON.parse(unwrapJsonText(text))
  const items:unknown[]=Array.isArray(data)?data:data?.items
  const envelope=Array.isArray(data)||data&&typeof data==='object'&&
    Object.keys(data).every(key=>key==='items'||key==='inventory')&&
    (data.inventory===undefined||['all','suspects','partial'].includes(data.inventory))
  if(!envelope||!Array.isArray(items)||items.length>100000)throw Error('无法读取清单')
  const rows:Finding[]=[],ids=new Set<string>()
  for(const [index,item] of items.entries()){
    const parsed=issue.safeParse(item)
    if(!parsed.success)throw Error('清单第 '+(index+1)+' 项格式不完整')
    const key=parsed.data.id.toLowerCase()
    if(ids.has(key))throw Error('清单包含重复编号')
    ids.add(key);rows.push({row:parsed.data,n:index+1})
  }
  const coverage:'all'|'suspects'|'unknown'=data?.inventory==='all'?'all':data?.inventory==='suspects'?'suspects':'unknown'
  return {coverage,rows,skipped:0,badIndices:[],duplicateIds:[]}
}
