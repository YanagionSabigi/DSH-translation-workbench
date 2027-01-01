// Shared by the reader and the host. Only the host resolves file identities.
import {reviewContent,unwrapJsonText,type ReviewRow,type Profile} from './review-round.ts'
import {sanitizeInline} from './round-instructions.ts'
import {vocabulary,type Terms} from './vocabulary.ts'

export {unwrapJsonText}
export type Sheet={profile:Profile,round:number,rows:ReviewRow[],terms?:Terms,basis?:string,basis_sha256?:string}
export function termSheet(terms:Terms):Sheet{
  const rows=terms.terms.map((term,i)=>{
    // The number is assigned once within a fixed source edition; follow-ups
    // keep the entire order and reply by ID, including homographs.
    const id='t'+(i+1),note=term.roundNote
    return {id,target_id:id,source:term.original||term.source,baseline:note?.baseline??term.target,
      before:note?.before??term.target,proposal:note?.noProposal?null:term.target||null,
      location:term.location,context:term.context,comment:'',question:note?.question??'',
      evidence:note?.evidence??'',rationale:note?.rationale??term.note,turn:note?.turn??1}
  })
  return {profile:'terms',rows,terms,round:terms.round}
}

export function readSheet(profile:Profile,text:string,name:string,legacyText=false):Sheet{
  if(profile==='terms')return termSheet(vocabulary(text,name))
  let data:unknown
  try{data=JSON.parse(unwrapJsonText(text))}
  catch{throw Error('审校建议文件尚未写完，或 JSON 格式有误。请等会话保存后刷新。')}
  const normalized=Array.isArray(data)?{items:data}:data
  // Only the host can enable this for a matching pre-upgrade draft.
  if(legacyText&&normalized&&typeof normalized==='object'&&'items' in normalized&&Array.isArray(normalized.items)){
    for(const row of normalized.items)if(row&&typeof row==='object'){
      for(const key of ['actions','proofs','before_actions','passage'])delete row[key]
    }
  }
  const parsed=reviewContent.safeParse(normalized)
  if(!parsed.success){
    const problem=parsed.error.issues[0],index=problem.path[1]
    const label:Record<string,string>={id:'唯一编号',location:'位置',before:'上一版文字',proposal:'本轮建议（无建议填 null）',
      rationale:'AI 答复与理由',context:'一句或一个自然段的上下文',target_id:'目标编号',comment:'读者意见',proofs:'本轮证据图路径',passage:'原文与前后段 passage'}
    const field=problem.path.includes('proofs')?'proofs':problem.path.includes('actions')?'结构修改 actions（请核对 kind 和非空 instruction）':String(problem.path.at(-1))
    const rawItems=normalized&&typeof normalized==='object'&&Array.isArray((normalized as {items?:unknown[]}).items)?(normalized as {items:unknown[]}).items:undefined
    const rawId=typeof index==='number'&&rawItems?.[index]&&typeof (rawItems[index] as {id?:unknown}).id==='string'?
      sanitizeInline(String((rawItems[index] as {id:string}).id)).slice(0,96):''
    const where=typeof index==='number'?'第 '+(index+1)+' 项'+(rawId?'（id '+rawId+'）':'')+'的':''
    throw Error('请让会话核对'+where+(Object.hasOwn(label,field)?label[field]:problem.path.includes('actions')?field:'审校建议格式')+'，另存后刷新。')
  }
  const ids=new Set<string>(),targets=new Set<string>()
  const dupIds:string[]=[]
  const rows=parsed.data.items.map(r=>{
    const id=r.id.toLowerCase(),target_id=r.target_id??r.id
    if(ids.has(id)||targets.has(target_id.toLowerCase()))dupIds.push(r.id)
    ids.add(id);targets.add(target_id.toLowerCase())
    return {...r,target_id,source:r.location,baseline:parsed.data.round===1?r.before:r.baseline??r.before,turn:r.turn??1}
  })
  if(dupIds.length){
    const list=Array.from(new Set(dupIds)).slice(0,8).join('、')
    throw Error('审校编号或修改位置重复（'+list+'）。请让会话合并同一位置的意见，保留各方原话，再刷新。')
  }
  return {profile,rows,round:parsed.data.round,basis:parsed.data.basis,basis_sha256:parsed.data.basis_sha256}
}
