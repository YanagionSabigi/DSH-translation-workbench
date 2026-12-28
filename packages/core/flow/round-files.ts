import {randomUUID} from 'node:crypto'
import {lstatSync,writeFileSync} from 'node:fs'
import {join,relative,sep} from 'node:path'
import {ensure} from '../../contracts/index.ts'
import {textLimit,type Material,type MaterialGroup} from '../../contracts/book-material.ts'
import type {Decisions,ReviewRow} from '../../contracts/review-round.ts'
import {resolved,wording} from '../../contracts/review-round.ts'
import type {Sheet} from '../../contracts/round-sheet.ts'
import {child} from './shelf.ts'
import {hash} from '../state.ts'
import {describe,checkedText,stamp,type Home} from './materials.ts'

export type Artifact={item:Material,sha:string}
export type Ticket={id:string,directory:string,input:Artifact,output:string}
export const label=(name:string)=>name+'-'+stamp()+'-'+randomUUID().slice(0,8)
const projectPath=(home:Home,path:string)=>relative(home.root,path).split(sep).join('/')

function folder(home:Home,name:string,create:boolean){
  // Listing an indexed external book never creates directories. Create
  // 工作文件 only on explicit export and never drop a private resume scope.
  ensure(home.work||!home.scope,'SOURCE','请先重新打开项目。')
  const work=home.work??child(home.dir,'工作文件',create)
  return child(child(work,'会话稿',create),name,create)
}
function glossaryPath(home:Home,name:string){
  if(home.scope)return join(folder(home,'词表',true),(/词表/.test(name)?name:'术语表-'+name)+'.json')
  return join(child(home.dir,'本项目术语表',true),name+'.json')
}

function save(home:Home,path:string,group:MaterialGroup,value:unknown):Artifact{
  const text=JSON.stringify(value,null,2)+'\n'
  ensure(Buffer.byteLength(text)<=textLimit,'SIZE','本轮文件太大，请按章拆分后核对。')
  writeFileSync(path,text,{flag:'wx'})
  const {item}=describe(home,path,group)
  return {item,sha:hash(text)}
}

export function issue(home:Home,file:Material,sha:string,sheet:Sheet,choices:Decisions):Ticket{
  const id=randomUUID(),directory=label(sheet.profile==='terms'?'译名复核':'审校复核')
  const items=sheet.rows.flatMap((r,i)=>{
    const mark=choices[r.id]
    if(mark?.mode!=='ask')return []
    const term=sheet.terms?.terms[i]
    return [{id:r.id,target_id:r.target_id,source:r.source,source_display:term?.source,location:r.location,context:r.context,
      ...term?.scope,module_ref:term?.module_ref,note:term?.note,
      baseline:r.baseline,before:wording(r,mark),comment:r.comment,evidence:r.evidence,
      previous_question:r.question,previous_proposal:r.proposal,previous_reply:r.rationale,question:mark.comment}]
  })
  ensure(items.length,'EMPTY','请先保存至少一条疑问或建议。')
  const dir=folder(home,directory,true)
  const output=projectPath(home,join(dir,'AI答复.json'))
  const input=save(home,join(dir,'我的意见.json'),'record',{request_id:id,profile:sheet.profile,
    round:sheet.round+1,source:file.path,source_sha256:sha,basis:sheet.basis,basis_sha256:sheet.basis_sha256,output,items})
  return {id,directory,input,output}
}

export function reply(home:Home,ticket:Ticket){
  const dir=folder(home,ticket.directory,false)
  const original=describe(home,join(dir,'我的意见.json'),'record')
  ensure(original.item.key===ticket.input.item.key&&checkedText(home,original).sha===ticket.input.sha,
    'STALE','我的意见文件已变化，请在原版核对意见后重新生成。')
  const path=join(dir,'AI答复.json')
  if(!lstatSync(path,{throwIfNoEntry:false}))return
  return checkedText(home,describe(home,path,'record'))
}

// Only normalized, bounded fields cross into a new immutable edition.
// Foreign id, display form, context, aliases and dispute links stay distinct.
function terms(sheet:Sheet,rows:ReviewRow[],previous:string,choices:Decisions,round=sheet.round){
  const {terms,divergences,skipped}=sheet.terms!
  const entries=rows.map((r,i)=>{
    const t=terms[i],answer=resolved(r,choices[r.id])
    const revision={noProposal:r.proposal===null,baseline:r.baseline,before:r.before,question:r.question,
      rationale:r.rationale,evidence:r.evidence,turn:r.turn}
    return {id:t.id,source:t.original||t.source,source_display:t.source,target:answer??r.proposal??r.before,
      kind:t.kind,...t.scope,module_ref:t.module_ref,aliases:t.aliases,location:r.location,context:r.context,note:t.note,priority:t.priority,confidence:t.confidence,
      count:t.count,divergence_id:t.divergenceId,state:answer===null?'candidate':'adopted',
      // A saved human wording starts a new baseline. Never present it as
      // the model's own suggestion when this edition is opened again.
      revision:answer===null?revision:undefined,
      history:answer===null?undefined:{...revision,proposal:r.proposal,decision:choices[r.id].mode}}
  })
  return {profile:'terms',round,previous,skipped,entries,
    divergences:divergences.map(d=>({...d,related_candidates:d.related}))}
}
export function nextEdition(home:Home,file:Material,sheet:Sheet,rows:ReviewRow[],carry:Decisions){
  const name=label('第'+(sheet.round+1)+'轮')
  if(sheet.profile==='terms')return save(home,glossaryPath(home,name),
    'terms',terms(sheet,rows,file.path,carry,sheet.round+1))
  return save(home,join(folder(home,'审校'+name,true),'审校建议.json'),'review',
    {profile:'review',previous:file.path,round:sheet.round+1,basis:sheet.basis,basis_sha256:sheet.basis_sha256,items:rows})
}
export function publish(home:Home,file:Material,sha:string,sheet:Sheet,choices:Decisions){
  const approved=sheet.rows.flatMap(row=>{
    const final=resolved(row,choices[row.id])
    return final===null?[]:[{...row,decision:choices[row.id].mode,final}]
  })
  ensure(approved.length,'EMPTY','请先选择需要保留或修改的条目。')
  if(sheet.profile==='terms'){
    const path=glossaryPath(home,label('修订词表'))
    return save(home,path,'terms',terms(sheet,sheet.rows,file.path,choices))
  }
  return save(home,join(folder(home,label('审校决定'),true),'审校决定.json'),'record',
    {profile:'review',round:sheet.round,basis:sheet.basis,basis_sha256:sheet.basis_sha256,source:file.path,source_sha256:sha,items:approved})
}
