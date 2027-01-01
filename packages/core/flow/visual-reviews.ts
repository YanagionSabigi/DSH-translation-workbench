import type {DatabaseSync} from 'node:sqlite'
import {join,posix} from 'node:path'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {needsTranslation,placeholderCaption,visualPlaceholder,type VisualCandidate,type VisualChoice,type VisualOperation,type VisualPublication,type VisualProgressChange,type VisualState} from '../../contracts/visual-review.ts'
import {fingerprint} from '../state.ts'
import {archivedVisuals} from './visual-archive.ts'
import {VisualProgressStore} from './visual-progress.ts'
import {archivedScreens,issueScreen,readScreen,type StoredScreen} from './visual-screen.ts'
import {prepareFirstPass,protectCaptionFormulas} from './visual-first-pass.ts'
import {digest} from '../files.ts'
import {describe,type Home,type ProjectMaterials} from './materials.ts'
import {evidence,visualInventory,visualSources,type Inventory} from './visual-inventory.ts'
import {candidateFile,compileMath,graphicOnly,issueVisual,placeholderDecision,publishVisual,receiveVisual,revealOutput,reviewedOutput,storedAnswerDigest,uploadVisual,visualAnswerDigest,visualSignal,type StoredRound,type Output} from './visual-files.ts'

type RecordState={number:number,choices:Record<string,VisualChoice>,model?:VisualState['model'],translations?:VisualState['translations'],current?:StoredRound,published?:VisualPublication,screen?:StoredScreen}
type RecordRow={revision:number,state:string,last_action:string}
type Action=Exclude<VisualOperation,{kind:'open'|'submit'}>
const expired='图文底稿、证据或审核记录已变化。请刷新后再操作。'
const pending='请先完成本轮复核，或撤回尚未返回的请求。'
const canRecover=(state:RecordState)=>!state.number&&!state.current&&!state.published&&
  !Object.keys(state.choices).length&&!Object.keys(state.model??{}).length&&!Object.keys(state.translations??{}).length
const effective=(state:RecordState)=>({...state.model,...state.choices})
const busyRound=({current,translations}:RecordState)=>
  current?.items.some(t=>!t.vote||t.vote==='redo'||needsTranslation(current,t,translations))
const recheck=new Set<Action['kind']>(['recover','screen','readScreen','recoverScreen','omitDecorations','publish','request','retry','receive','upload'])

function publishCopy(home:Home,book:Inventory,state:RecordState,firstPass=false){
  protectCaptionFormulas(book,state)
  return publishVisual(home,book,effective(state),state.translations,state.screen,firstPass)
}

function edit(home:Home,book:Inventory,state:RecordState,op:Action,library:ProjectMaterials,expectedSha:(requestId:string)=>string|undefined,answerSha?:string){
  const {current,choices,translations}=state
  const busy=busyRound(state)
  const row=(id:string)=>{
    const item=book.rows.find(r=>r.id===id)
    ensure(item,'STALE',expired)
    return item
  }
  // An explicit undo in the comparison keeps the candidate available for a new vote or reread.
  const undoVote=(task:StoredRound['items'][number])=>{
    delete task.vote
    delete task.feedback
    delete choices[task.id]
    delete state.published
  }
  if(op.kind==='translation'){
    const source=row(op.id)
    if(op.vote===null){
      ensure(translations?.[op.id],'STALE','此项没有可撤销的译文决定。')
      delete translations[op.id]
    }else{
      const task=current?.items.find(t=>t.id===op.id),proposal=task?.candidate?.translation
      ensure(current?.translationReview&&current.status==='compare'&&proposal&&task.vote!=='redo'&&
        proposal.current===source.current_translation&&proposal.previous===source.previous_translation,
        'STALE','此项没有可独立复核的译文建议。')
      ensure(!translations?.[op.id],'INPUT','本项译文已有决定，请先撤销再选择。')
      ensure(op.vote!=='approve'||!visualPlaceholder(proposal.proposal),'INPUT','旧建议含占位文字，请沿用现成译文或打回重做。')
      state.translations??={}
      state.translations[op.id]={...proposal,vote:op.vote,round:current.number}
    }
    delete state.published
    return
  }
  if(op.kind==='mark'){
    const r=row(op.id),choice=op.choice
    const task=current?.items.find(t=>t.id===op.id)
    // Reconsider one vote without dropping the rest of an unfinished batch.
    if(!choice&&busy&&task?.vote){undoVote(task);return}
    // A pre-upgrade redraw may contain a formula no longer safe to edit.
    // Let the reviewer resolve just that item, including an old redo.
    const legacy=r.editIssue&&current?.status==='compare'&&task
    if(legacy&&choice?.mode==='keep'){
      legacy.vote='keep'
      choices[r.id]=choice
      delete state.published
      return
    }
    ensure(!busy,'PENDING',pending)
    if(state.model)delete state.model[r.id]
    if(!choice)delete choices[r.id]
    else if(choice.mode==='edit'){
      ensure(r.kind==='formula','INPUT','请选择一条公式进行编辑。')
      if(r.editIssue)throw new WorkbenchError('MATH',r.editIssue)
      choices[r.id]={...choice,tex:compileMath(choice,r.display)}
    }else{
      ensure(choice.mode!=='omit'||r.kind==='image','INPUT','只可删除非正文图片。')
      choices[r.id]=choice
    }
    if(task)delete state.current
    delete state.published
    return
  }
  if(op.kind==='recover'){
    const order=archivedVisuals(home,book,op.key)[0]
    ensure(order,'STALE','旧工单、原件或底稿已变化，请刷新后检查。')
    state.current=order.round
    state.number=order.round.number
    return
  }
  if(op.kind==='recoverScreen'){
    ensure(!busy,'PENDING',pending)
    const match=archivedScreens(home,book,effective(state),state.screen,expectedSha,{key:op.key,requestId:op.requestId}).matches[0]
    ensure(match,'STALE','初筛工单、答复或未审范围已变化，请刷新后核对。')
    state.screen=match.order
    return
  }
  if(op.kind==='omitDecorations'){
    ensure(!busy,'PENDING',pending)
    ensure(!state.screen?.firstPass,'INPUT','已生成初筛结果，请在原清单中逐项改判。')
    const results=state.screen?.results
    const eligible=new Set(book.rows.filter(r=>r.kind==='image'&&!r.editIssue&&book.files.has(r.id)&&
      !choices[r.id]&&!state.model?.[r.id]&&results?.[r.id]?.kind==='decoration').map(r=>r.id))
    ensure(op.ids.every(id=>eligible.delete(id)),'STALE','所选项目须为初筛标出的未审页饰或污渍。')
    for(const id of op.ids)choices[id]={mode:'omit'}
    delete state.published
    return
  }
  if(op.kind==='screen'){
    ensure(!busy,'PENDING',pending)
    ensure(!state.screen||state.screen.results,'PENDING','请先完成或取消当前初筛。')
    state.screen=issueScreen(home,book,effective(state))
    return
  }
  if(op.kind==='readScreen'||op.kind==='cancelScreen'){
    ensure(state.screen,'STALE','当前没有进行中的图文初筛。')
    if(op.kind==='readScreen')readScreen(home,book,state.screen,op.reply)
    else{
      ensure(!state.screen.results,'STALE','本轮初筛已经完成。')
      delete state.screen
    }
    return
  }
  if(op.kind==='request'){
    ensure(!busy,'PENDING',pending)
    ensure(!op.items.some(t=>choices[t.id]||state.model?.[t.id]),'INPUT','所选条目已有决定，请先撤销再要求改写。')
    state.current=issueVisual(home,book,++state.number,op.items,undefined,op,translations)
    return
  }
  if(op.kind==='publish'){
    ensure(!busy||op.confirmedOnly&&book.render,'PENDING',pending)
    if(!state.published)return publishCopy(home,book,state)
    return
  }
  if(op.kind==='upload'){
    const r=row(op.id)
    ensure(r.kind==='image'&&r.original&&!r.editIssue,'INPUT','上传替代图只适用于有原图的图片。')
    ensure(!busy,'PENDING',pending)
    ensure(!choices[r.id]&&!state.model?.[r.id],'INPUT','该条目已有决定，请先撤销再上传。')
    state.current=uploadVisual(home,r,++state.number,library.proof(home,op.key))
    return
  }
  ensure(current,'STALE','当前没有待处理的图文任务。')
  if(op.kind==='cancel'){
    ensure(current.status==='waiting','PENDING','已读取本轮结果，请核对候选。')
    delete state.current
    return
  }
  if(op.kind==='receive'){
    ensure(current.status==='waiting'||current.status==='compare','STALE','当前没有待处理的图文任务。')
    if(current.status==='compare'){
      // Pre-upgrade rounds have unknown answer history. An explicit receive
      // establishes the current bytes as their baseline, not as a new candidate.
      if(current.answerSha===undefined){current.answerSha=answerSha;current.receipt='assets-v1';return}
      ensure(current.items.every(task=>!task.vote&&!choices[task.id]&&translations?.[task.id]?.round!==current.number),'CONFLICT',
        '图文答复已变化，但本轮已有人工决定。已保留原候选、投票和选择。如要换用新答复，请先撤销本轮的图文和译文决定，再重新读取。')
    }
    receiveVisual(home,book,current,answerSha)
    return
  }
  ensure(current.status==='compare','PENDING','请先读取本轮答复。')
  if(op.kind==='decide'){
    const task=current.items.find(t=>t.id===op.id)
    if(op.vote===null){
      ensure(task?.vote&&task.candidate,'STALE','本轮没有对应的图文决定，请刷新后再操作。')
      undoVote(task);return
    }
    ensure(task?.candidate&&!task.vote,'STALE','此项不在本轮待复核范围内。')
    const issue=row(task.id).editIssue
    if(issue&&op.vote!=='keep')throw new WorkbenchError('MATH',issue+'请沿用原式并结束此项。')
    if(op.vote==='approve'){
      const candidate=task.candidate
      ensure(!placeholderCaption(candidate),'INPUT','旧候选的图注含占位文字，请打回重做或沿用原图。')
      if(candidate.kind==='image'){
        try{candidateFile(home,candidate)}
        catch{throw new WorkbenchError('STALE','本轮图片或源码已变化或缺失，无法接受。请打回重做，下一轮会沿用原图。')}
      }else if(candidate.kind==='formula')ensure(compileMath(candidate,row(task.id).display)===candidate.tex,'STALE',expired)
      choices[task.id]={mode:'accepted',candidate:graphicOnly(candidate),round:current.number}
      delete state.published
    }else if(op.vote==='keep'){
      choices[task.id]={mode:'keep'}
      delete state.published
    }else{
      ensure(op.note?.trim(),'INPUT','请填写打回意见，说明需要重做的地方。')
      task.feedback=op.note!.trim()
    }
    task.vote=op.vote
    return
  }
  ensure(current.items.every(t=>t.vote&&!needsTranslation(current,t,translations)),'PENDING','请先完成本轮所有决定。')
  const again=current.items.filter(t=>t.vote==='redo').map(t=>({id:t.id,note:t.feedback!,mode:t.mode}))
  ensure(again.length,'INPUT','本轮没有打回的条目。')
  state.current=issueVisual(home,book,++state.number,again,current,current,translations)
}

/** Decisions and frozen answers belong to the exact project, edition and media.
 * JSON from the conversation describes proposals only. Human actions are kept
 * with their revision so a stale window cannot approve a newer candidate. */
export class VisualReviews{
  private readonly db:DatabaseSync
  private readonly progress:VisualProgressStore
  private last?:{identity:string,book:Inventory}
  constructor(db:DatabaseSync){
    this.db=db
    this.progress=new VisualProgressStore(db)
    db.exec('CREATE TABLE IF NOT EXISTS visual_reviews (scope TEXT PRIMARY KEY, revision INTEGER NOT NULL, state TEXT NOT NULL, last_action TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS visual_outputs (directory TEXT PRIMARY KEY, basis TEXT UNIQUE, data TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS visual_history (scope TEXT NOT NULL, revision INTEGER NOT NULL, recorded INTEGER NOT NULL, action TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(scope, revision))')
  }
  private origin(home:Home,key:string){
    const record=this.db.prepare('SELECT data FROM visual_outputs WHERE basis=?').get(key)
    if(!record)return
    const output:Output=JSON.parse(String(record.data))
    if(!output.origin)return
    ensure(output.publication.file?.key===key&&reviewedOutput(home,output),'STALE','修订稿或关联证据已变化，请重新核对。')
    return output.origin
  }
  list(home?:Home,diagnose?:string){
    if(!home)return {items:[],truncated:false}
    const {files,truncated,diagnosis}=visualSources(home,key=>!!this.origin(home,key),diagnose)
    return {items:files.map(f=>f.item),truncated,...(diagnosis?{diagnosis}:{})}
  }
  verifyDraft(home:Home,basis:string,path:string){
    // A file edited outside the workbench acquires a new key. Match the
    // original directory too so a changed copy cannot skip verification.
    const record=this.db.prepare('SELECT data FROM visual_outputs WHERE basis=? OR directory=?')
      .get(basis,fingerprint([home.dir,posix.dirname(path)]))
    if(!record)return
    const result:Output=JSON.parse(String(record.data))
    if(result.publication.file?.path!==path)return
    ensure(result.publication.file.key===basis&&reviewedOutput(home,result),'STALE','排版副本、关联图片或制图源码已变化，请重新核对并另存。')
    // The publisher copies source only for approved vector candidates.
    // Original SVGs also live under media/ but have no such paired source.
    const paths=new Set(result.checks.map(c=>c.path))
    for(const path of paths){
      const match=/^源码\/([^/]+)\.(?:html|tex)$/.exec(path)
      if(match&&paths.has('media/'+match[1]+'.svg'))return result.checks.find(c=>c.path==='图文决定.json')?.sha
    }
  }
  private workingBook(home:Home,key:string){
    const identity=fingerprint([home.dir,home.scope,home.input,key])
    const book=this.last?.identity===identity?this.last.book:visualInventory(home,key,this.origin(home,key))
    ensure(describe(home,join(home.root,book.source.path),book.source.group).item.key===key,'STALE',expired)
    return book
  }
  // Probe only the bound reply. Reading or importing a changed answer still
  // goes through the full evidence, ownership and revision checks in run().
  signal(home:Home,key:string,token:string,requestId:string){
    const book=this.workingBook(home,key)
    const saved=this.db.prepare("SELECT revision, json_extract(state,'$.current.requestId') AS id,"+
      " json_extract(state,'$.current.directory') AS directory, json_extract(state,'$.screen.requestId') AS screenId,"+
      " json_extract(state,'$.screen.directory') AS screenDir FROM visual_reviews WHERE scope=?").get(book.scope)
    ensure(saved&&token===fingerprint([book.scope,saved.revision]),'STALE',expired)
    if(saved.screenId===requestId)return visualSignal(home,String(saved.screenDir),'初筛答复.json')
    ensure(saved.id===requestId,'STALE',expired)
    return visualSignal(home,String(saved.directory),'图文答复.json')
  }
  save(home:Home,key:string,token:string,change:VisualProgressChange){
    const book=this.workingBook(home,key)
    this.db.exec('BEGIN IMMEDIATE')
    try{
      const saved=this.db.prepare('SELECT revision,state FROM visual_reviews WHERE scope=?').get(book.scope) as RecordRow|undefined
      ensure(fingerprint([book.scope,saved?.revision??0])===token,'STALE',expired)
      const result=this.progress.save(book,saved?JSON.parse(saved.state):{choices:{}},change)
      this.db.exec('COMMIT')
      return result
    }catch(error){this.db.exec('ROLLBACK');throw error}
  }
  run(home:Home,key:string,op:VisualOperation,library:ProjectMaterials):VisualState{
    // Do not reopen hundreds of unrelated scans for a single mark. Recheck
    // the manuscript and this occurrence. Round boundaries and publication
    // always rebuild the full inventory, including all dependent media.
    const identity=fingerprint([home.dir,home.scope,home.input,key])
    const single=op.kind==='mark'||op.kind==='decide'||op.kind==='translation'
    const cached=single&&this.last?.identity===identity?this.last.book:undefined
    const load=()=>visualInventory(home,key,this.origin(home,key))
    const book=cached??load()
    if(cached&&single){
      const path=join(home.root,book.source.path)
      ensure(describe(home,path,book.source.group).item.key===key&&digest(path,book.source.size)===book.sha,'STALE',expired)
      const media=book.files.get(op.id)
      if(media)ensure(evidence(home,media.path,media.sha).item.key===media.item.key,'STALE',expired)
      else if(book.rows.find(r=>r.id===op.id)?.missing)ensure(load().scope===book.scope,'STALE',expired)
    }
    const {scope,rows,coverage,source,skipped,badIndices,duplicateIds}=book
    const token=(revision:number)=>fingerprint([scope,revision])
    const get=()=>this.db.prepare('SELECT revision,state,last_action FROM visual_reviews WHERE scope=?').get(scope) as RecordRow|undefined
    const expectedSha=(requestId:string)=>{
      const prior=this.db.prepare("SELECT json_extract(result,'$.taskSha') AS sha FROM visual_history WHERE scope=? "+
        "AND json_extract(action,'$.kind') IN ('screen','recoverScreen') AND json_extract(result,'$.requestId')=? ORDER BY revision LIMIT 1")
        .get(scope,requestId)
      if(prior?.sha)return String(prior.sha)
    }
    const saved=get()
    let revision=saved?.revision??0
    const state:RecordState=saved?JSON.parse(saved.state):{number:0,choices:{}}
    ensure(op.kind!=='receive'||!state.current?.requestId?.startsWith('user-upload-'),'INPUT',
      '用户上传候选没有会话答复，不能重新读取。')
    const answerSha=op.kind==='receive'&&state.current?visualAnswerDigest(home,state.current):undefined
    const action=op.kind==='receive'?{...op,answerSha}:op.kind==='readScreen'&&op.reply!==undefined?
      {kind:op.kind,token:op.token,replySha:fingerprint(op.reply)}:op
    const actionFingerprint=fingerprint(action)
    if(state.published){
      const file=this.db.prepare('SELECT data FROM visual_outputs WHERE directory=?')
        .get(fingerprint([home.dir,state.published.directory]))
      const savedOutput:Output|undefined=file&&JSON.parse(String(file.data))
      if(!savedOutput||placeholderDecision(effective(state),state.translations)||!reviewedOutput(home,savedOutput))delete state.published
      else{
        revealOutput(home,savedOutput)
        // A legacy prompt could search the edited copy for pre-edit prose.
        // Keep its files and votes but require a fresh, bound handoff.
        if(savedOutput.translationReview!=='readback-v1'&&Object.values(state.translations??{}).some(t=>t.vote==='approve'))
          delete state.published
      }
    }
    if(op.kind!=='open'&&actionFingerprint!==saved?.last_action){
      const previousReceive=op.kind==='receive'&&state.current?.status==='compare'&&
        (this.db.prepare('SELECT action,result FROM visual_history WHERE scope=? AND action LIKE ?')
          .all(scope,'%"kind":"receive"%') as {action:string,result:string}[]).some(row=>{
            const action=JSON.parse(row.action),result=JSON.parse(row.result)
            return action.token===op.token&&result?.requestId===state.current?.requestId
          })
      ensure(op.token===token(revision)||previousReceive,'STALE',expired)
      const sameAnswer=op.kind==='receive'&&state.current?.status==='compare'&&storedAnswerDigest(state.current)===answerSha
      if(!sameAnswer){
        this.db.exec('BEGIN IMMEDIATE')
        let output:Output|undefined
        try{
          ensure((get()?.revision??0)===revision,'STALE',expired)
          if(op.kind==='recover')ensure(canRecover(state)&&!this.progress.read(scope)?.items.length,'STALE','此版已有审核记录或未提交的意见，不能覆盖。')
          const reuse=op.kind==='request'&&this.progress.reuseWithdrawn(scope,op)
          if(op.kind==='mark'||op.kind==='upload'){
            ensure(!this.progress.read(scope)?.items.some(t=>t.id===op.id),
              'STALE','本项已有未提交的意见，请刷新核对最新进度。')
          }
          if(op.kind==='omitDecorations'){
            const ids=new Set(op.ids)
            ensure(!this.progress.read(scope)?.items.some(t=>ids.has(t.id)),'STALE','部分页饰已有未提交的意见，请刷新后核对。')
          }
          const previous=state.current
          const mutation:Action=op.kind==='submit'?{kind:'request',token:op.token,...this.progress.forSubmission(scope,op.stamp)}:op
          output=edit(home,book,state,mutation,library,expectedSha,answerSha)
          if(op.kind==='screen'&&state.screen)state.screen.progressStamp=this.progress.beginScreen(scope,previous?.status==='compare')
          if(op.kind==='cancelScreen'){
            // Restore access to the last frozen reply, but never replay its
            // actions over subsequent human edits or pending annotations.
            const last=this.db.prepare("SELECT result FROM visual_history WHERE scope=? AND "+
              "json_extract(action,'$.kind') IN ('readScreen','recoverScreen') ORDER BY revision DESC LIMIT 1").get(scope)
            const completed:StoredScreen|undefined=last&&JSON.parse(String(last.result))
            if(completed?.results)state.screen=completed
          }
          if((op.kind==='readScreen'||op.kind==='recoverScreen')&&state.screen?.firstPass){
            const draft=this.progress.forScreen(scope,state.screen.ids)
            const {model,queued}=prepareFirstPass(book,state.screen,state,draft)
            state.model={...state.model,...model}
            const focus=!busyRound(state)&&draft?.stamp===state.screen.progressStamp
            this.progress.prefill(scope,draft,queued,focus)
            delete state.published
            try{output=publishCopy(home,book,state,true)}
            catch(error){
              // Keep the recoverable decisions even when a missing asset or
              // a complex caption blocks the copy. Never suppress a stale source.
              if(!(error instanceof WorkbenchError)||!['MATH','IMAGE','INPUT','BOOK','SIZE'].includes(error.code))throw error
              state.screen.problem=error.message
            }
          }
          if(op.kind==='submit'||reuse)this.progress.transfer(book,state.current!)
          if(mutation.kind==='cancel')this.progress.transfer(book,previous!,token(revision+1))
          if(recheck.has(mutation.kind))ensure(load().scope===scope,'STALE',expired)
          if(output){
            ensure(reviewedOutput(home,output),'STALE','保存时图文发生变化，请核对后重试。')
            state.published=output.publication
            if(state.screen)delete state.screen.problem
            this.db.prepare('INSERT INTO visual_outputs VALUES(?,?,?)')
              .run(fingerprint([home.dir,state.published.directory]),state.published.file?.key??null,JSON.stringify(output))
          }
          revision++
          this.db.prepare('INSERT OR REPLACE INTO visual_reviews VALUES(?,?,?,?)')
            .run(scope,revision,JSON.stringify(state),actionFingerprint)
          const result=op.kind==='screen'||op.kind==='readScreen'||op.kind==='cancelScreen'||op.kind==='recoverScreen'?state.screen:
            op.kind==='omitDecorations'?op.ids:op.kind==='publish'?state.published:op.kind==='translation'?state.translations?.[op.id]:op.kind==='mark'||op.kind==='decide'?
            state.choices[op.id]:state.current
          this.db.prepare('INSERT INTO visual_history VALUES(?,?,?,?,?)').run(scope,revision,Date.now(),JSON.stringify(action),JSON.stringify(result??null))
          this.db.exec('COMMIT')
        }catch(error){
          this.db.exec('ROLLBACK')
          if(error instanceof WorkbenchError)throw error
          throw new WorkbenchError('IO','图文文件不可用，请检查项目目录、候选和原图是否齐全。原稿未变。')
        }
        if(output)revealOutput(home,output)
      }
    }
    if(!cached){
      // Do not retain the parsed manuscript or any mutable export callbacks.
      this.last={identity,book:{...book,render:undefined,captionChecks:undefined}}
      const seen=new Set<string>()
      for(const file of book.files.values())if(!seen.has(file.item.key)){
        seen.add(file.item.key)
        library.registerProof(file)
      }
      const register=(candidate?:VisualCandidate)=>{
        if(candidate?.kind!=='image'||seen.has(candidate.image.key))return
        seen.add(candidate.image.key)
        try{library.registerProof(candidateFile(home,candidate))}catch{/* Changed bytes cannot be read or approved. */}
      }
      for(const choice of Object.values(state.choices))if(choice.mode==='accepted')register(choice.candidate)
      for(const task of state.current?.items??[])register(task.candidate)
    }
    const progress=this.progress.read(scope)
    const archives=canRecover(state)&&!progress?.items.length?archivedVisuals(home,book).map(item=>item.file):[]
    const archivePage=op.kind==='open'||op.kind==='screen'||op.kind==='cancelScreen'?
      archivedScreens(home,book,effective(state),state.screen,expectedSha,{from:op.kind==='open'?op.screenFrom:undefined}):undefined
    const screenArchives=archivePage?.matches.map(m=>m.file)
    return {source,coverage,rows,skipped,badIndices,duplicateIds,token:token(revision),...state,
      ...(archivePage?.screenFrom?{screenFrom:archivePage.screenFrom}:{}),...(screenArchives?.length?{screenArchives}:{}),
      ...(progress?{progress}:{}),...(archives.length?{archives}:{})}
  }
}
