import {randomUUID} from 'node:crypto'
import {ensure, type Feedback, type HumanCommand} from '../contracts/index.ts'
import type {Annotation,Project,Reading,ReadingRow} from '../contracts/model.ts'
import {fingerprint,segment} from './state.ts'

/** The export itself never contains other paragraphs, internal jobs, user prompts or decisions. */
export function createReading(p:Project,c:Extract<HumanCommand,{command:'create_reading'}>) {
  ensure(c.expected_revision===p.project_revision,'STALE','项目已有变化，请重新选择阅读范围。')
  const ids=new Set(c.segment_ids)
  const rows:ReadingRow[]=[]
  p.segments.forEach((s,i)=>{
    if(!ids.has(s.segment_id))return
    ensure(s.target_version&&s.target_state!=='stale','NO_TARGET','请先准备未过期的译稿。')
    const {segment_id,version,source_version,target_version,source_text,target_text}=s
    rows.push({number:i+1,segment_id,version,source_version,target_version,source_text,target_text})
  })
  ensure(rows.length===c.segment_ids.length,'INVALID_SCOPE','阅读范围不属于项目或包含重复段落。')
  const data:Omit<Reading,'material_hash'>={
    schema:'dsh.reading.v1',package_id:randomUUID(),project_id:p.project_id,document_id:p.document_id,
    title:p.name,base_revision:p.project_revision,rows,
  }
  ;(p.readings??=[]).push({...data,material_hash:fingerprint(data)})
  return {ids:[data.package_id]}
}

export function importFeedback(p:Project,f:Feedback){
  ensure(JSON.stringify(f).length<=180000,'INVALID_FEEDBACK','反馈文件过大，请分批提交。')
  const reading=p.readings?.find(r=>r.package_id===f.package_id)
  ensure(reading&&f.project_id===p.project_id&&f.document_id===p.document_id&&
    reading.base_revision===f.base_revision,'INVALID_FEEDBACK','找不到本项目对应的阅读包或基线。')
  const {material_hash,...snapshot}=reading
  ensure(f.material_hash===material_hash&&fingerprint(snapshot)===material_hash,'INVALID_FEEDBACK','阅读材料指纹与此项目不符。')
  ensure(new Set(f.entries.map(e=>e.entry_id)).size===f.entries.length,'DUPLICATE_ID','反馈条目重复。')
  const additions=f.entries.map(({entry_id,spans,body,suggestion}):Annotation=>{
    let last=-1,stale=false
    for (const x of spans){
      const s=reading.rows.find(r=>r.segment_id===x.segment_id)
      ensure(s&&s.number>last,'INVALID_RANGE','选区必须按顺序落在阅读包内。')
      last=s.number
      const src=x.text_layer==='source'
      const chars=[...(src?s.source_text:s.target_text)]
      ensure(x.source_version===s.source_version&&x.layer_version===(src?s.source_version:s.target_version)&&
        x.start<x.end&&x.end<=chars.length&&chars.slice(x.start,x.end).join('')===x.exact&&
        x.prefix.isWellFormed()&&x.suffix.isWellFormed()&&chars.slice(0,x.start).join('').endsWith(x.prefix)&&
        chars.slice(x.end).join('').startsWith(x.suffix),'INVALID_RANGE','划线、上下文或版本与导出内容不一致。')
      if(segment(p,x.segment_id).version!==s.version)stale=true
    }
    ensure(!suggestion||spans.length===1&&spans[0].text_layer==='target','INVALID_RANGE','替换建议只适用于单段译文选区。')
    return {annotation_id:randomUUID(),project_id:p.project_id,document_id:p.document_id,version:1,
      base_revision:f.base_revision,author_id:'reader:'+f.submission_id,body,spans,
      status:stale?'needs_reanchor':'open',
      feedback:{package_id:f.package_id,submission_id:f.submission_id,entry_id,reader:f.reader,
        ...(suggestion?{suggestion}:{})}}
  })
  p.annotations.push(...additions)
  return {ids:additions.map(a=>a.annotation_id)}
}
