import {randomUUID} from 'node:crypto'
import {ensure,feedback,spanFromUtf16,type Feedback} from '../../contracts/index.ts'
import type {Reading} from '../../contracts/model.ts'
import type {Action,Note,Scan,Unit} from '../../contracts/flow.ts'
import {fingerprint} from '../state.ts'
import {bookIndex} from './anchor.ts'
import {checkReady,evidence,findUnit,updateUnit,type RecordState,type Event,type Records} from './record.ts'
import {outputUnits,validateOutput,renderedUnits,validateReplacement} from './quality.ts'
import type {Capture} from './weread.ts'

export type Inspection={revision:number,project:string,reading:string,preview:Scan,entries:Note[],
  book?:string,submission?:{id:string,stamp:string}}
function matchesReading(now:Unit|undefined,was:Reading['rows'][number]){
  return !!now&&now.id===was.segment_id&&now.version===was.version&&
    now.source===was.source_text&&now.target===was.target_text&&
    now.sourceVersion===was.source_version&&now.targetVersion===was.target_version
}
export function freeze(p:RecordState,copy:'initial'|'current'='current'):Reading{
  checkReady(p)
  const units=outputUnits(p.units,copy)
  validateOutput(units)
  const rows=renderedUnits(p,units).map(u=>({segment_id:u.id,source_text:u.source,target_text:u.target,
    version:u.version,source_version:u.sourceVersion,target_version:u.targetVersion,number:u.no}))
  const meta={project_id:p.id,document_id:p.id,package_id:randomUUID(),base_revision:p.revision+1,
    title:p.details.title,rows}
  const data:Reading={schema:'dsh.reading.v1',...meta,material_hash:fingerprint({meta,details:p.details})}
  const differs=copy==='initial'&&renderedUnits(p).some((u,i)=>!matchesReading(u,rows[i]))
  p.readings.unshift({id:data.package_id,revision:data.base_revision,title:data.title,date:Date.now(),copy,differs})
  return data
}

function offline(data:Feedback,r:Reading){
  ensure(data.project_id===r.project_id&&data.document_id===r.document_id&&data.package_id===r.package_id&&
    data.material_hash===r.material_hash&&data.base_revision===r.base_revision,
    'STALE','请切换到与此反馈包一致的阅读版。')
  const map=new Map(r.rows.map(x=>[x.segment_id,x]))
  ensure(new Set(data.entries.map(e=>e.entry_id)).size===data.entries.length,'DUPLICATE','批注编号重复。')
  return data.entries.map(e=>{
    for(const span of e.spans){
      const s=map.get(span.segment_id)
      ensure(s,'TARGET','反馈包引用未知的段落。')
      const src=span.text_layer==='source'
      const text=src?s.source_text:s.target_text,chars=[...text]
      const known=spanFromUtf16(text,chars.slice(0,span.start).join('').length,chars.slice(0,span.end).join('').length)
      ensure(span.source_version===s.source_version&&span.layer_version===(src?s.source_version:s.target_version)
        &&span.end<=chars.length&&span.exact===known.exact&&span.prefix===known.prefix&&span.suffix===known.suffix,
        'STALE','反馈选区与冻结的文字不符。')
    }
    return note({source:'offline',layer:e.spans[0].text_layer,reader:data.reader,reading:r.package_id,quote:e.spans.map(x=>x.exact).join(' … '),
      key:fingerprint([r.package_id,data.reader,e.entry_id]),digest:fingerprint(e),chapter:'',
      body:e.body,suggestion:e.suggestion,ids:e.spans.map(s=>s.segment_id),candidates:[],
      spans:e.spans.map(s=>({id:s.segment_id,start:s.start,end:s.end}))})
  })
}
function note(data:Omit<Note,'id'|'revision'|'state'|'reason'|'before'|'versions'>):Note{
  return {...data,id:randomUUID(),revision:1,state:'open',reason:'',before:[],versions:[]}
}
function fromPhone(p:RecordState,r:Reading,scanned:Capture){
  const map=new Map(p.units.map(u=>[u.id,u.chapter]))
  const rows=new Map(r.rows.map(u=>[u.segment_id,u]))
  const titles=new Map<string,string>()
  for(const u of p.units)if(u.kind==='title'){
    const piece=rows.get(u.id)
    if(piece)titles.set(u.chapter,(titles.get(u.chapter)??'')+piece.target_text)
  }
  const match=bookIndex(r.rows.map(x=>({id:x.segment_id,chapter:map.get(x.segment_id)!,text:x.target_text})),titles)
  const find=(id:string)=>rows.get(id)!
  return scanned.items.map(x=>{
    const hits=match(x.quote,x.chapter,x.context),hit=hits.length===1?hits[0]:undefined
    const ids=hit?.ids??[],candidates=hit?[]:[...new Set(hits.flatMap(h=>h.ids))].slice(0,40)
    return note({source:'weread',reader:'微信读书',reading:r.package_id,
      digest:fingerprint(x),key:fingerprint([r.package_id,x.key]),chapter:x.chapter,
      quote:x.quote,body:x.body,ids,candidates,uncertain:x.uncertain,spans:hit?.ids.map((id,i)=>({id,
        start:i===0?hit.start:0,end:i===ids.length-1?hit.end:[...find(id).target_text].length}))})
  })
}
export function inspect(p:RecordState,r:Reading,records:Records,c?:Capture,file?:unknown):Inspection{
  const round=p.readings.find(x=>x.id===r.package_id)
  ensure(round,'READING','找不到阅读版。')
  if(c)ensure(!round.book||round.book===c.book,'WRONG_BOOK','此阅读版已绑定另一册微信读书图书，请先核对版本。')
  let entries:Note[],submission:Inspection['submission']
  if(c)entries=fromPhone(p,r,c)
  else{
    const parsed=feedback.safeParse(file)
    ensure(parsed.success,'FEEDBACK','请使用已正式提交的反馈 JSON。草稿需先在离线阅读页中提交。')
    entries=offline(parsed.data,r)
    submission={id:parsed.data.submission_id,stamp:fingerprint(parsed.data)}
    records.submitted(p.id,submission.id,submission.stamp)
  }
  const map=new Map(renderedUnits(p).map(u=>[u.id,u])),frozen=new Map(r.rows.map(x=>[x.segment_id,x]))
  const current=new Map(p.notes.map(n=>[n.key,n]))
  const same=new Set(p.notes.map(n=>n.key+'-'+n.digest))
  let duplicate=0,unique=0,ambiguous=0,missing=0
  entries=entries.filter(n=>{
    const old=current.get(n.key)
    if(same.has(n.key+'-'+n.digest)){duplicate++;return false}
    n.revision=(old?.revision||0)+1
    // Distinct selections of the same segment still form one review unit.
    n.ids=[...new Set(n.ids)]
    n.before=n.ids.map(id=>frozen.get(id)!.target_text)
    n.versions=n.ids.map(id=>frozen.get(id)!.version)
    const stale=n.ids.some(id=>!matchesReading(map.get(id),frozen.get(id)!))
    if(stale||!n.ids.length){
      n.state='unbound'
      if(stale){n.candidates=[...n.ids];n.reason='阅读版之后已经改稿';ambiguous++}
      else if(n.candidates.length){n.reason='多处文字相同，请指定位置';ambiguous++}
      else{n.reason='没有在阅读版中找到原句';missing++}
    }else unique++
    return true
  })
  return {revision:p.revision,project:p.id,reading:r.package_id,entries,submission,book:c?.book,
    preview:{id:randomUUID(),source:c?'weread':'offline',title:c?.title??r.title,
      total:c?.total??entries.length+duplicate,selected:entries.length,other:c?.other??0,
      uncertain:entries.filter(n=>n.uncertain).length,linked:c?.linked??0,unlinked:c?.unlinked??0,
      unavailable:c?.unavailable??0,more:c?.more??false,duplicate,unique,ambiguous,missing,
      examples:entries.slice(0,3).map(n=>({quote:n.quote.slice(0,160),body:n.body.slice(0,160),chapter:n.chapter}))}}
}
export function recheckPositions(p:RecordState,before:Unit[]){
  const after=new Map(renderedUnits(p).map(u=>[u.id,u.target]))
  const changed=new Set(before.filter(u=>u.target!==after.get(u.id)).map(u=>u.id))
  if(!changed.size)return
  for(const n of p.notes)if(n.reading&&n.state==='open'&&n.ids.some(id=>changed.has(id))){
    n.state='unbound';n.candidates=[...n.ids];n.reason='规则改变了阅读文字，请重新核对位置'
    for(const u of p.units)if(u.suggestion?.feedback.includes(n.id))delete u.suggestion
  }
}
export function applyScan(p:RecordState,s:Inspection,include:boolean,candidates:string[]=[],indexes:number[]=[]){
  ensure(s.project===p.id&&s.revision===p.revision,'STALE','请重新扫描当前阅读版。')
  ensure(!s.preview.more,'INCOMPLETE','想法分页不完整，请核对后重新扫描。')
  const pool=s.entries.filter(n=>n.uncertain)
  ensure(!(candidates.length&&indexes.length)&&indexes.every(i=>Number.isInteger(i)&&i>=0&&i<pool.length),
    'STALE','蓝色候选的位置不属于本次预览。')
  const idsToInclude=new Set(indexes.length?indexes.map(i=>pool[i].id):candidates)
  ensure(!(include&&idsToInclude.size)&&idsToInclude.size===candidates.length+indexes.length&&
    pool.filter(n=>idsToInclude.has(n.id)).length===idsToInclude.size,
    'STALE','请选择当前扫描结果中的蓝色候选，不能重复勾选。')
  const selected=s.entries.filter(n=>!n.uncertain||include||idsToInclude.has(n.id))
  ensure(selected.length,'EMPTY','没有已确认线型的批注。若接口未提供线型，请核对后勾选蓝色候选。')
  const keys=new Set(selected.map(n=>n.key)),superseded=new Set<string>()
  for(const n of p.notes)if(keys.has(n.key)&&n.state!=='superseded'){
    n.state='superseded';n.reason='已收到同一批注的新版本，保留此前记录。';superseded.add(n.id)
  }
  const ids=new Set(selected.flatMap(n=>n.ids))
  for(const u of p.units)if(u.suggestion&&(u.suggestion.feedback.some(k=>superseded.has(k))||
    ids.has(u.id)&&u.suggestion.role!=='translate'))delete u.suggestion
  for(const u of p.units)if(ids.has(u.id))delete u.polished
  if(s.book&&selected.length)p.readings.find(x=>x.id===s.reading)!.book=s.book
  p.notes.push(...selected)
  return {event:'导入阅读反馈',details:'新增 '+selected.length+' 条，跳过重复 '+s.preview.duplicate+
    ' 条。'+(s.preview.uncertain?'经核对选入 '+selected.filter(n=>n.uncertain).length+' 条线型未知的蓝色划线。':'')}
}
export function localNote(p:RecordState,req:Action<'annotate'>){
  const u=findUnit(p,req.unit)
  ensure(u.target,'EMPTY','请先完成该段译文。')
  const n=note({source:'local',reader:'本机读者',quote:u.target,body:req.body,
    suggestion:req.suggestion,chapter:'',key:req.op,digest:fingerprint(req),ids:[u.id],candidates:[]})
  n.before=[u.target];n.versions=[u.version]
  p.notes.push(n)
  if(u.suggestion&&u.suggestion.role!=='translate')delete u.suggestion
  delete u.polished
  return {event:'本地批注',details:'第 '+u.no+' 段',unit:u.id}
}
export function resolve(p:RecordState,req:Action<'resolve'>):Event{
  const n=p.notes.find(n=>n.id===req.note)
  ensure(n&&(n.state==='open'||n.state==='unbound'),'STALE','该批注已处理或已有更新。')
  if(req.action==='bind'){
    ensure(req.unit,'TARGET','请选择对应段落。')
    const u=findUnit(p,req.unit)
    ensure(u.target,'EMPTY','当前段落没有译稿。')
    const before=n.ids.join('、')
    n.ids=[u.id];n.versions=[u.version];n.before=[u.target];n.spans=undefined
    n.reason='人工核对位置';n.state='open';n.revision++
    delete u.polished
    for(const item of p.units)if(item.suggestion?.feedback.includes(n.id)||
      item===u&&item.suggestion&&item.suggestion.role!=='translate')delete item.suggestion
    return {event:'人工关联',unit:u.id,details:n.id+' · 第 '+u.no+' 段',before,after:u.id}
  }
  if(req.action==='edit'){
    ensure(n.state==='open'&&n.ids.length===1&&req.value,'STALE','请先确认单段位置和修改后的整段文字。')
    const u=findUnit(p,n.ids[0]),before=u.target
    ensure(!u.keep,'PROTECTED','请在「校对原文与公式」核对原文。')
    ensure(u.version===n.versions[0],'STALE','该段已变化，需要重新定位。')
    validateReplacement(u,req.value)
    const patch={id:randomUUID(),role:'review_feedback' as const,run:req.op,version:u.version,feedback:[n.id],
      before,after:req.value,quote:u.source,reason:'人工对照读者意见修订。'}
    const review=evidence(p,u,{...patch,hash:fingerprint(patch)})
    const decision={proposal:patch.id,hash:review.suggestion.hash,applied:true,manual:true,after:req.value}
    updateUnit(p,u,req.value,'target',[n.id])
    return {event:'批准手改并应用',details:n.id,unit:u.id,before,after:u.target,review,decision}
  }
  n.state='closed';n.reason='保留当前稿'
  for(const u of p.units)if(u.suggestion?.feedback.includes(n.id))delete u.suggestion
  return {event:'保留当前稿',details:n.id}
}
