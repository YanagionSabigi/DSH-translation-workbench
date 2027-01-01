import type {DatabaseSync} from 'node:sqlite'
import {writeFileSync} from 'node:fs'
import {basename,extname,join} from 'node:path'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {textLimit,type Material} from '../../contracts/book-material.ts'
import {anchoredProofs,localProofs} from '../../contracts/review-actions.ts'
import {approvedActions,answerContent,answerItem,bulkEligible,canAccept,hasStructure,type AnswerItem,reviewRowLimit,unwrapJsonText,wording,type AuditSummary,type Decisions,type Profile,type RoundOperation,type RoundState} from '../../contracts/review-round.ts'
import {applyPrompt,repairReplyPrompt,requestPrompt} from '../../contracts/round-instructions.ts'
import {readSheet,type Sheet} from '../../contracts/round-sheet.ts'
import {fingerprint,hash} from '../state.ts'
import {child} from './shelf.ts'
import {describe,checkedText,reviewSource,reviewManuscripts,stamp,type ProjectMaterials,type Home,type Local} from './materials.ts'
import {saveMemory} from './workshop.ts'
import {glossaryUpdate,issue,nextEdition,publish,reply,type Artifact,type Ticket} from './round-files.ts'
import {reviewEvidence} from './round-evidence.ts'
import {sourcePassages,applyDecisionsLocally,auditAppliedRevision,type PublishedDecisionFile} from './apply-audit.ts'

type AuditProof={basisSha:string,candidateSha:string,decisionKey:string,decisionSha:string}
type Outputs={request?:Ticket,next?:Artifact,published?:Artifact,applied?:Artifact,audit?:AuditSummary,proof?:AuditProof,answer?:string}
const changed='文件或选择已变化。请刷新后核对，原有版本已保留。'
const expiredDecision='审校决定文件已变化或无法读取。请刷新后重新另存决定，旧文件和人工选择会保留。'
const keyOf=(home:Home,item:Pick<Material,'key'>)=>fingerprint([home.dir,home.scope??'',item.key])

type ReplyDiagnosis={
  ok:true
  answers:Map<string,AnswerItem>
}|{
  ok:false
  code:'INPUT'|'STALE'
  message:string
  missingIds:string[]
  extraIds:string[]
  duplicateIds:string[]
  invalidIds:string[]
  validCount:number
  canDifferentialRepair:boolean
}

function formatIds(ids:string[]):string{
  const head=ids.slice(0,8).join('、')
  return ids.length>8?head+' 等 '+ids.length+' 项':head
}

export function diagnoseReply(rawText:string,expectedRequestId:string,choices:Decisions,profile:Profile='review'):ReplyDiagnosis{
  const requested=Object.keys(choices).filter(k=>choices[k].mode==='ask')
  const requestedSet=new Set(requested)
  let content:unknown
  try{content=JSON.parse(unwrapJsonText(rawText))}
  catch{
    return {
      ok:false,code:'INPUT',
      message:'答复 JSON 尚未写完或无法解析，请让会话补全后刷新。',
      missingIds:requested,extraIds:[],duplicateIds:[],invalidIds:[],validCount:0,canDifferentialRepair:false,
    }
  }
  if(!content||typeof content!=='object'||Array.isArray(content)){
    return {
      ok:false,code:'INPUT',
      message:'请让会话补全 request_id 及每项的 id、proposal 和 rationale，之后刷新。',
      missingIds:requested,extraIds:[],duplicateIds:[],invalidIds:[],validCount:0,canDifferentialRepair:false,
    }
  }
  const obj=content as {request_id?:unknown,items?:unknown}
  if(typeof obj.request_id!=='string'||!obj.request_id.trim()){
    return {
      ok:false,code:'INPUT',
      message:'AI答复.json 缺少 request_id，请让会话补全 request_id 及每项的 id、proposal 和 rationale，之后刷新。',
      missingIds:requested,extraIds:[],duplicateIds:[],invalidIds:[],validCount:0,canDifferentialRepair:false,
    }
  }
  if(obj.request_id!==expectedRequestId){
    return {
      ok:false,code:'STALE',
      message:'答复不属于这次提问（request_id 不匹配）。请让会话核对请求号，原版已保留。',
      missingIds:[],extraIds:[],duplicateIds:[],invalidIds:[],validCount:0,canDifferentialRepair:false,
    }
  }
  if(!Array.isArray(obj.items)){
    return {
      ok:false,code:'INPUT',
      message:'请让会话补全 request_id 及每项的 id、proposal 和 rationale，之后刷新。',
      missingIds:requested,extraIds:[],duplicateIds:[],invalidIds:[],validCount:0,canDifferentialRepair:false,
    }
  }

  if(obj.items.length>reviewRowLimit){
    return {
      ok:false,code:'INPUT',
      message:'答复超过 '+reviewRowLimit+' 项。请按本轮提问逐项核对，只保留每个提问的一条答复。',
      missingIds:[],extraIds:[],duplicateIds:[],invalidIds:[],validCount:0,canDifferentialRepair:false,
    }
  }

  // Match the full, validated ID used in the request. Presentation and
  // invalid-input diagnostics must never change which two answers compare equal.
  const seen=new Set<string>(),duplicates=new Set<string>(),invalid=new Set<string>()
  const invalidFields=new Set<string>()
  const validAnswers=new Map<string,AnswerItem>()
  for(const [idx,rawItem] of obj.items.entries()){
    const parsed=answerItem.safeParse(rawItem)
    const rawId=rawItem&&typeof rawItem==='object'?(rawItem as {id?:unknown}).id:undefined
    const id=parsed.success?parsed.data.id:answerItem.shape.id.safeParse(rawId).data
    if(!id){
      invalid.add('第 '+(idx+1)+' 项')
      invalidFields.add('id（1 至 96 个合法字符）')
      continue
    }
    if(seen.has(id))duplicates.add(id)
    seen.add(id)
    if(!parsed.success){
      invalid.add(id)
      for(const issue of parsed.error.issues)if(issue.path[0])invalidFields.add(String(issue.path[0]))
      continue
    }
    if(profile==='terms'&&(parsed.data.actions||parsed.data.proofs||parsed.data.passage)){
      invalid.add(id)
      invalidFields.add('术语答复不含结构修改 actions、proofs 或原文段落 passage')
      continue
    }
    validAnswers.set(id,parsed.data)
  }

  const missingIds=requested.filter(k=>!seen.has(k))
  const extraIds=[...seen].filter(k=>!requestedSet.has(k))
  const duplicateIds=[...duplicates].filter(k=>requestedSet.has(k))
  const invalidIds=[...invalid].filter(k=>!seen.has(k)||requestedSet.has(k)&&!duplicates.has(k))
  if(missingIds.length||extraIds.length||duplicateIds.length||invalidIds.length){
    const validCount=requested.filter(k=>validAnswers.has(k)&&!duplicates.has(k)).length
    const parts:string[]=[]
    if(invalidIds.length)parts.push('字段有误 '+formatIds(invalidIds)+'，请核对 '+[...invalidFields].join('、'))
    if(duplicateIds.length)parts.push('重复编号 '+formatIds(duplicateIds))
    if(missingIds.length)parts.push('漏项，缺少 '+missingIds.length+' 个提问条目 '+formatIds(missingIds))
    if(extraIds.length)parts.push('多出未提问编号 '+formatIds(extraIds))
    return {
      ok:false,code:'INPUT',
      message:'AI答复.json 需要补正（'+parts.join('。')+'）。其余 '+validCount+' 项正常。',
      missingIds,extraIds,duplicateIds,invalidIds,validCount,canDifferentialRepair:true,
    }
  }

  const full=answerContent.safeParse(content)
  if(!full.success){
    return {
      ok:false,code:'INPUT',
      message:'请让会话补全 request_id 及每项的 id、proposal 和 rationale，之后刷新。',
      missingIds:requested,extraIds:[],duplicateIds:[],invalidIds:[],validCount:0,canDifferentialRepair:false,
    }
  }

  return {ok:true,answers:validAnswers}
}

// The book store owns these tables. A JSON file may propose text, never a vote.
export class Rounds{
  private readonly db:DatabaseSync
  private readonly library?:ProjectMaterials
  constructor(db:DatabaseSync,library?:ProjectMaterials){
    this.library=library
    this.db=db
    db.exec('CREATE TABLE IF NOT EXISTS round_drafts (file TEXT PRIMARY KEY,sha TEXT,rev INTEGER,choices TEXT);'+
      'CREATE TABLE IF NOT EXISTS round_outputs (token TEXT PRIMARY KEY,file TEXT,data TEXT,published TEXT,sha TEXT);'+
      'CREATE TABLE IF NOT EXISTS round_editions (file TEXT PRIMARY KEY,sha TEXT);'+
      'CREATE INDEX IF NOT EXISTS round_file ON round_outputs(file);'+
      'CREATE INDEX IF NOT EXISTS round_pub ON round_outputs(published)')
  }

  private commit(fn:()=>void){
    this.db.exec('BEGIN IMMEDIATE')
    try{
      fn()
      this.db.exec('COMMIT')
    }catch(e){
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  approved(home:Home,file:string|Local){
    // A list already has a freshly scanned Local. A draft only has an untrusted key.
    const key=typeof file==='string'?file:file.item.key
    const identity=keyOf(home,{key})
    const output=this.db.prepare('SELECT sha FROM round_outputs WHERE published=?').get(identity)
    if(!output)return
    const {sha}=checkedText(home,typeof file==='string'?reviewSource(home,key,this.library):file)
    ensure(sha===output.sha,'STALE',changed)
    return sha
  }

  private buildWaiting(home:Home,profile:Profile,round:number,request:Ticket,choices:Decisions):NonNullable<RoundState['waiting']>{
    const waiting:NonNullable<RoundState['waiting']>={output:request.output,ticket:request.input.sha}
    try{
      const result=reply(home,request)
      if(result){
        const diag=diagnoseReply(result.text,request.id,choices,profile)
        if(diag.ok)waiting.answer=result.sha
        else waiting.problem=diag.message
        if(!diag.ok&&diag.canDifferentialRepair){
          waiting.repairPrompt=repairReplyPrompt({
            profile,round:round+1,input:request.input.item.path,output:request.output,
            inputSha:request.input.sha,requestId:request.id,
            missingIds:diag.missingIds,extraIds:diag.extraIds,duplicateIds:diag.duplicateIds,
            invalidIds:diag.invalidIds,validCount:diag.validCount,
          })
        }
      }
    }catch(e){
      waiting.problem=e instanceof WorkbenchError?e.message:'答复文件无法读取，请核对项目目录后刷新。'
    }
    return waiting
  }

  run(home:Home,key:string,op:RoundOperation):RoundState{
    const source=reviewSource(home,key,this.library)
    const {text,sha}=checkedText(home,source)
    const file=source.item
    const identity=keyOf(home,file)
    const draft=this.db.prepare('SELECT * FROM round_drafts WHERE file=?').get(identity)
    ensure(!draft||draft.sha===sha,'STALE',changed)
    let sheet:Sheet,legacyText=false
    try{sheet=readSheet(file.group==='terms'?'terms':'review',text,file.name)}
    catch(e){
      // An exact pre-upgrade text draft may have unrelated extension fields.
      // Never relax validation on a fresh file, a changed digest or a reply.
      const failure=new WorkbenchError('INPUT',e instanceof Error?e.message:'无法核对该版本。')
      if(!draft||file.group!=='review')throw failure
      try{sheet=readSheet('review',text,file.name,true);legacyText=true}catch{throw failure}
    }
    const long=sheet.terms?.terms.findIndex(t=>t.truncated)??-1
    ensure(long===-1,'SIZE','第 '+(long+1)+' 个词条的文字、编号或领域信息超过 4000 字符。这里只显示预览，请缩短该条并另存后刷新。')
    const externalProof=sheet.profile==='review'&&sheet.rows.some(row=>!localProofs(row.proofs))
    const priorActions=sheet.profile==='review'&&sheet.rows.some(row=>row.before_actions)
    if(priorActions||externalProof||sheet.profile==='review'&&sheet.rows.some(row=>row.baseline!==row.before)){
      const local=this.db.prepare('SELECT sha FROM round_editions WHERE file=?').get(file.key)
      ensure(local?.sha===sha,'STALE',priorActions?'无法核实上一版结构，请打开工作台保存的原轮次。':externalProof?'请使用本轮「证据」目录下的相对路径。':'无法核实这份审校文件的最初底稿。请让会话对照原句重建第一轮建议。')
    }
    const evidence=reviewEvidence(home,file.path,sheet.rows,draft?String(draft.choices):undefined)
    const {choices,stale}=evidence
    const version=(rev:number)=>fingerprint(evidence.stamp?[identity,sha,rev,evidence.stamp]:[identity,sha,rev])
    const rev=Number(draft?.rev??0)
    const token=version(rev)
    const old=this.db.prepare('SELECT data FROM round_outputs WHERE token=?').get(token)
    const out:Outputs=old?JSON.parse(String(old.data)):{}
    const state:RoundState={token,choices}
    if(legacyText)state.legacyText=true
    if(stale.size)state.changedProofs=[...stale]
    if(op.kind!=='open')ensure(op.token===token,'STALE',changed)
    const current=(saved:Artifact)=>{
      const local=describe(home,join(home.root,saved.item.path),saved.item.group)
      ensure(local.item.key===saved.item.key&&checkedText(home,local).sha===saved.sha,'STALE',changed)
      return local.item
    }
    const safeCurrent=(saved?:Artifact)=>{
      if(!saved)return undefined
      try{return current(saved)}catch{return undefined}
    }
    const restoreAudit=():Pick<RoundState,'audit'|'auditExpired'>=>{
      const {audit,proof,published}=out
      if(!audit)return {}
      // Legacy, unbound reports (including failures with text excerpts) are never replayed.
      if(proof&&audit.basisKey&&audit.candidateKey&&published&&published.item.key===proof.decisionKey&&
          published.sha===proof.decisionSha){
        try{
          const manuscripts=reviewManuscripts(home)
          const basis=manuscripts.basis(audit.basisPath)
          const candidate=manuscripts.candidate(audit.candidateKey,basis.item.path)
          if(basis.item.key===audit.basisKey&&basis.sha===proof.basisSha&&
              candidate.item.path===audit.candidatePath&&candidate.sha===proof.candidateSha)return {audit}
        }catch{/* The version is unavailable. Do not use its stored result. */}
      }
      return {auditExpired:true}
    }
    const publication=():Partial<RoundState>=>{
      if(!out.published)return out.audit?{auditExpired:true}:{}
      if(out.published.item.group==='record'&&!safeCurrent(out.published))
        return {expiredDecision:out.published.item.key,auditExpired:!!out.audit}
      return {published:out.published.item,applied:safeCurrent(out.applied),...restoreAudit()}
    }
    const store=(record=out,version=token)=>{
      this.db.prepare('INSERT OR REPLACE INTO round_outputs(token,file,data,published,sha) VALUES(?,?,?,?,?)')
        .run(version,identity,JSON.stringify(record),record.published?keyOf(home,record.published.item):null,record.published?.sha??null)
    }
    const saveEdition=(created:Artifact,carry:Decisions)=>this.commit(()=>{
      if(created.item.group==='review')this.db.prepare('INSERT INTO round_editions VALUES (?,?)')
        .run(created.item.key,created.sha)
      if(Object.keys(carry).length||created.item.group==='review'&&stale.size)this.db.prepare('INSERT INTO round_drafts VALUES (?,?,?,?)')
        .run(keyOf(home,created.item),created.sha,0,evidence.encode(carry))
      store()
    })
    if(op.kind==='open'){
      if(op.passages&&sheet.profile==='review'&&sheet.basis_sha256&&sheet.basis?.toLowerCase().endsWith('.json')&&
          sheet.rows.some(r=>!r.passage)){
        try{
          const basis=reviewManuscripts(home).basis(sheet.basis)
          if(basis.sha===sheet.basis_sha256)
            state.passages=sourcePassages(new TextDecoder('utf-8',{fatal:true}).decode(basis.bytes),sheet.rows)
        }catch{/* No trusted bilingual edition. Leave the supplied evidence visible. */}
      }
      if(out.request&&!out.next){
        state.waiting=this.buildWaiting(home,sheet.profile,sheet.round,out.request,choices)
      }
      if(!out.request)state.previousRequest=!!this.db.prepare('SELECT 1 FROM round_outputs WHERE file=? AND data LIKE ? LIMIT 1')
        .get(identity,'%"request":%')
      if(out.next)state.next=out.next.item
      return {...state,...publication()}
    }

    ensure(sheet.rows.length>0&&sheet.rows.length<=reviewRowLimit,'SIZE','本轮需有 1 至 20000 个条目。')
    if(op.kind==='choose'||op.kind==='rest'||op.kind==='accept_terms'){
      const changedQuestions=op.kind==='choose'&&(choices[op.id]?.mode==='ask'||op.choice?.mode==='ask')
      if(op.kind==='choose'){
        const row=sheet.rows.find(v=>v.id===op.id)
        ensure(row,'STALE',changed)
        if(op.choice?.mode==='edit'&&op.choice.actions)ensure(sheet.profile==='review','INPUT','术语表不支持结构修改。')
        if(op.choice?.mode==='keep')ensure(row.before,'EMPTY','上一版没有可保留的内容。')
        if(op.choice?.mode==='accept')ensure(canAccept(row),'EMPTY','本项没有可采用的建议。')
        if(op.choice)stale.delete(op.id)
        const previous=choices[op.id]
        const prior=previous?.mode==='ask'?previous.prior:previous
        if(op.choice?.mode==='ask'&&prior)choices[op.id]={...op.choice,prior}
        else if(op.choice?.mode==='accept'&&row.actions)choices[op.id]={mode:'accept',structure:true}
        else if(op.choice)choices[op.id]=op.choice
        else if(previous?.mode==='ask'&&prior)choices[op.id]=prior
        else delete choices[op.id]
      }else if(op.kind==='accept_terms'){
        ensure(sheet.profile==='terms','INPUT','批量通过仅适用于术语表。')
        const ids=new Set(op.ids)
        ensure(ids.size>0&&ids.size===op.ids.length,'INPUT','请选择不重复的词条。')
        const selected=sheet.rows.filter(row=>ids.has(row.id))
        ensure(selected.length===ids.size,'STALE',changed)
        ensure(selected.every(row=>!choices[row.id]&&canAccept(row)),'INPUT','只能批量通过尚未处理且有译名的词条。')
        for(const row of selected)choices[row.id]={mode:'accept'}
      }else{
        for(const r of sheet.rows)if(!choices[r.id]&&!stale.has(r.id)&&bulkEligible(r))choices[r.id]={mode:'accept'}
      }
      const data=evidence.encode(choices)
      if(data===(draft?.choices??'{}'))return this.run(home,key,{kind:'open'})
      ensure(Buffer.byteLength(data)<=8*1024*1024,'SIZE','本轮意见过多，请分批保存。')
      const updated=version(rev+1)
      const pending=out.request&&!out.next&&!changedQuestions?out.request:undefined
      this.commit(()=>{
        const written=this.db.prepare('INSERT INTO round_drafts VALUES (?,?,?,?) ON CONFLICT(file) DO UPDATE SET '+
          'rev=excluded.rev,choices=excluded.choices WHERE round_drafts.rev=? AND round_drafts.sha=excluded.sha')
          .run(identity,sha,rev+1,data,rev)
        ensure(written.changes===1,'STALE',changed)
        if(pending)store({request:pending},updated)
      })
      if(pending)return this.run(home,key,{kind:'open'})
      return {token:updated,choices,previousRequest:!!out.request,...(stale.size?{changedProofs:[...stale]}:{})}
    }

    if(op.kind==='request'){
      if(out.next)return {token,choices,next:current(out.next)}
      ensure(sheet.round<10000,'SIZE','已达到最大轮次，请另开一份。')
      if(op.renew)ensure(op.renew===out.request?.input.sha,'STALE',changed)
      if(!out.request||op.renew){
        out.request=issue(home,file,sha,sheet,choices)
        store()
      }
      const request=out.request
      // Throw if 我的意见.json was tampered with on disk instead of re-emitting a stale request prompt
      reply(home,request)
      const waiting=this.buildWaiting(home,sheet.profile,sheet.round,request,choices)
      return {...state,waiting,...publication(),
        prompt:requestPrompt(sheet.profile,sheet.round+1,request.input.item.path,request.output,request.input.sha)}
    }

    if(op.kind==='receive'){
      if(out.next){
        ensure(out.answer===op.answer,'STALE',changed)
        return {...state,next:current(out.next)}
      }
      const request=out.request
      ensure(request,'STALE','这份答复已过期，请按当前意见生成下一轮。')
      const sourceReply=reply(home,request)
      ensure(sourceReply&&op.answer===sourceReply.sha,'STALE','答复已更新，请刷新后再打开。')
      const answers=parseReply(sourceReply.text,request.id,choices,sheet.profile)
      const carry:Decisions={}
      const rows=sheet.rows.map(r=>{
        const vote=choices[r.id]
        if(vote?.mode!=='ask'){
          if(vote)carry[r.id]=vote
          return r.proofs?{...r,proofs:anchoredProofs(file.path,r.proofs)}:r
        }
        const answer=answers.get(r.id)!
        const proof=anchoredProofs(file.path,r.proofs)
        const nextProof=anchoredProofs(request.output,answer.proofs)
        const before=(vote.prior?.mode==='keep'?proof?.before:proof?.proposal??proof?.before)??nextProof?.before
        return {...r,before:wording(r,vote),before_actions:approvedActions(r,vote.prior),
          proposal:answer.proposal,actions:answer.actions,question:vote.comment,passage:r.passage??answer.passage,
          proofs:before||nextProof?.proposal?{before,proposal:nextProof?.proposal}:undefined,
          rationale:answer.rationale,evidence:answer.evidence.trim()?answer.evidence:r.evidence,turn:sheet.round+1}
      })
      const created=nextEdition(home,file,sheet,rows,carry)
      out.next=created;out.answer=sourceReply.sha
      saveEdition(created,carry)
      return {...state,next:created.item}
    }

    if(op.kind==='distill'){
      ensure(sheet.profile==='review'&&sheet.rows.every(r=>choices[r.id]&&choices[r.id].mode!=='ask'),
        'INPUT','请先完成本轮审校，处理完未审条目和提问。')
      ensure(op.memory||op.glossary,'INPUT','请选择保存工作记忆或更新术语表。')
      let update:{glossary:string,prompt:string}|undefined
      if(op.glossary){
        let from:{path:string,sha:string}|undefined
        if(op.glossary!=='new'){
          const term=reviewSource(home,op.glossary,this.library)
          ensure(term.item.group==='terms','INPUT','请选择本书的术语表。')
          from={path:term.item.path,sha:checkedText(home,term).sha}
        }
        if(!out.published){
          out.published=publish(home,file,sha,sheet,choices)
          saveEdition(out.published,{})
        }
        ensure(safeCurrent(out.published),'STALE',expiredDecision)
        update=glossaryUpdate(home,out.published,from)
      }
      const memory=op.memory?saveMemory(home.root,op.memory):undefined
      return {...state,...publication(),distilled:{memory,glossary:update?.glossary},prompt:update?.prompt}
    }

    if(op.kind==='audit'||op.kind==='apply_local'){
      ensure(sheet.profile==='review','INPUT','仅审校决定支持修订稿回读核验。')
      ensure(!hasStructure(sheet.rows,choices),'INPUT','本轮包含结构修改，请用应用提示词交给会话处理和核验。')
      if(op.kind==='apply_local'&&!out.published){
        out.published=publish(home,file,sha,sheet,choices)
        saveEdition(out.published,{})
      }
      ensure(out.published,'STATE','请先保存审校决定后再核验修订稿。')
      const published=out.published
      const decision=(()=>{
        try{
          const local=describe(home,join(home.root,published.item.path),'record')
          const checked=checkedText(home,local)
          ensure(local.item.key===published.item.key&&checked.sha===published.sha,'STALE',expiredDecision)
          return JSON.parse(checked.text) as PublishedDecisionFile
        }catch{throw new WorkbenchError('STALE',expiredDecision)}
      })()
      ensure(decision.basis,'INPUT','这份审校决定未记录底稿路径，请先确认底稿后再核验。')
      const manuscripts=reviewManuscripts(home)
      const basis=manuscripts.basis(decision.basis)
      const verify=(bytes:Buffer,path:string,name:string)=>auditAppliedRevision({
        basisRaw:basis.bytes,basisPath:basis.item.path,candidateRaw:bytes,candidatePath:path,
        candidateName:name,decisionPath:published.item.path,decision,
      })
      const finish=(candidate:Artifact,summary:AuditSummary)=>{
        // Check the complete dependency set again before publishing a result.
        current(published)
        current(basis)
        current(candidate)
        const audit={...summary,basisKey:basis.item.key,basisListed:basis.listed,candidateKey:candidate.item.key}
        out.audit=audit
        out.proof={basisSha:basis.sha,candidateSha:candidate.sha,decisionKey:published.item.key,decisionSha:published.sha}
        store()
        const base=out.request?this.run(home,key,{kind:'open'}):state
        return {...base,published:published.item,applied:safeCurrent(out.applied),audit}
      }
      if(op.kind==='audit'){
        const candidate=manuscripts.candidate(op.candidate,basis.item.path)
        return finish(candidate,verify(candidate.bytes,candidate.item.path,candidate.item.name))
      }
      ensure(decision.basis_sha256,'INPUT','当前审校缺少底稿摘要，请使用应用提示词由会话核实。')
      ensure(basis.sha===decision.basis_sha256,'STALE','原底稿已变化，请对照当前版本重新审校。')
      if(out.applied){
        // Never reuse the last report (it could belong to another candidate).
        const existing=manuscripts.candidate(out.applied.item.key,basis.item.path)
        ensure(existing.sha===out.applied.sha,'STALE','本机修订稿已变化。请刷新后选中现稿重新核验。')
        const audit=verify(existing.bytes,existing.item.path,existing.item.name)
        ensure(audit.ok,'STATE','已保存的本机修订稿未能通过回读核验，请刷新后核对。')
        return finish(existing,audit)
      }

      const basisName=basename(basis.path)
      const applied=applyDecisionsLocally({basisRaw:basis.bytes,basisName,decision})
      if(!applied.ok)throw new WorkbenchError('INPUT',applied.reason)
      const appliedBytes=Buffer.from(applied.content,'utf8')
      ensure(appliedBytes.byteLength<=textLimit,'SIZE','生成的修订稿超出大小上限。')
      const ext=extname(basisName)||'.txt'
      const stem=basisName.slice(0,basisName.length-ext.length)||'修订稿'
      const suffix=stamp()+'-'+fingerprint([published.item.key,String(Date.now())]).slice(0,6)
      const outName=stem+'-修订-'+suffix+ext
      const decisionFolder=join(home.root,published.item.path,'..')
      const pubDirRel=published.item.path.slice(0,published.item.path.lastIndexOf('/'))
      const preAudit=verify(appliedBytes,pubDirRel+'/修订稿/'+outName,outName)
      ensure(preAudit.ok,'STATE','本机生成的修订稿未通过回读自检，已中止采用。')
      current(published)
      current(basis)
      const outPath=join(child(decisionFolder,'修订稿',true),outName)
      writeFileSync(outPath,appliedBytes,{flag:'wx'})
      const saved=describe(home,outPath,'work')
      const written=checkedText(home,saved)
      ensure(written.sha===hash(applied.content),'STALE',changed)
      out.applied={item:saved.item,sha:written.sha}
      return finish(out.applied,{...preAudit,candidatePath:saved.item.path,candidateName:saved.item.name})
    }

    if(op.renew){
      // Only the exact stale export may be reissued. Rebuild from the
      // current, token-bound votes and keep all previous files on disk.
      ensure(sheet.profile==='review'&&out.published?.item.key===op.renew&&!safeCurrent(out.published),'STALE',changed)
      delete out.published
      delete out.applied
      delete out.audit
      delete out.proof
    }else if(sheet.profile==='review'&&out.published)ensure(safeCurrent(out.published),'STALE',expiredDecision)
    if(!out.published){
      out.published=publish(home,file,sha,sheet,choices)
      const carry:Decisions={}
      if(sheet.profile==='terms')for(const [id,vote] of Object.entries(choices)){
        if(vote.mode!=='ask')carry[id]={mode:'accept'}
      }
      saveEdition(out.published,carry)
    }
    const published=current(out.published)
    const output=published.path.slice(0,published.path.lastIndexOf('/'))+'/修订稿/'
    const updated=out.request?this.run(home,key,{kind:'open'}):state
    return {...updated,published,applied:safeCurrent(out.applied),...restoreAudit(),prompt:sheet.profile==='review'?
      applyPrompt(published.path,output,out.published.sha,!!sheet.basis&&!!sheet.basis_sha256,hasStructure(sheet.rows,choices),op.notePosition):undefined}
  }
}

function parseReply(text:string,id:string,choices:Decisions,profile:Profile){
  const diag=diagnoseReply(text,id,choices,profile)
  if(!diag.ok)throw new WorkbenchError(diag.code,diag.message)
  return diag.answers
}
