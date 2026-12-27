import type {ReviewFilter,ReviewItem,ReviewQueue,SheetEntry,Note} from '../../contracts/flow.ts'
import type {Records,RecordState} from './record.ts'
import {fingerprint} from '../state.ts'

/** A mixed or incomplete set of reader opinions must never be auto-resolved. */
function manualReason(row:SheetEntry,open:Note[]){
  const s=row.suggestion
  if(row.state!=='proposed')return
  if(s.outcome==='clarify')return '需核实'
  if(open.some(n=>n.ids.length!==1))return '跨段意见'
  if(open.length!==s.feedback.length||open.some(n=>!s.feedback.includes(n.id)))return '意见已变动'
  if(open.length>1)return '多条意见'
  if(open.some(n=>n.uncertain))return '待核对划线'
  if(s.role==='propose_revision'&&s.before===s.after&&open.length)return '保留原译'
}
export type Selection={rows:{unit:string,proposal:string,hash:string}[],page:ReviewQueue}
export function reviewSelection(records:Records,p:RecordState,filter:ReviewFilter,offset=0):Selection{
  const notes=new Map<string,Note[]>()
  for(const n of p.notes)if(n.state==='open')for(const id of n.ids){
    const list=notes.get(id)??[]
    list.push(n);notes.set(id,list)
  }
  const query=filter.query?.toLowerCase().trim()
  const rows:Selection['rows']=[]
  const visible:ReviewItem[]=[]
  let count=0,manual=0
  for(const row of records.reviews(p)){
    const {suggestion:s,no,unit,state}=row
    const chapter=p.units[no-1].chapter
    const category=s.category??'style'
    if(filter.chapter&&chapter!==filter.chapter||filter.category&&category!==filter.category)continue
    if(query&&![row.source,s.before,s.after,s.reason,...row.comments.flatMap(c=>[c.body,c.quote,c.suggestion,c.reader])]
      .some(v=>v?.toLowerCase().includes(query)))continue
    const reason=manualReason(row,notes.get(unit)??[])
    if(reason)manual++
    if(filter.state==='manual'?!reason:filter.state==='pending'?state!=='proposed':filter.state!=='all'&&filter.state!==state)continue
    if(state==='proposed'&&!reason)rows.push({unit,proposal:s.id,hash:s.hash})
    if(count++<offset||visible.length>=32)continue
    const excerpt=(s.after||s.before||row.source).replace(/\s+/g,' ').slice(0,115).toWellFormed()
    visible.push({no,unit,chapter,proposal:s.id,state,category,manual:reason,excerpt,changed:s.before!==s.after})
  }
  const digest=fingerprint({id:p.id,revision:p.revision,filter,rows})
  return {rows,page:{digest,count,manual,applicable:rows.length,rows:visible}}
}
