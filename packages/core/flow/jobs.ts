import {randomUUID} from 'node:crypto'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {isAudit} from '../../contracts/agents.ts'
import {editionDetails,type Action,type Scope,type Unit} from '../../contracts/flow.ts'
import {formatter} from '../rules/format.ts'
import {fingerprint} from '../state.ts'
import {freeze} from './feedback.ts'
import {agentContext,translationProcedure,type Procedure} from './skill.ts'
import {mergeTerms} from './terms.ts'
import {samplePairs,vocabulary} from './sample.ts'
import {busy,evidence,updateUnit,Records,type RecordState,type Event} from './record.ts'
import {jobName,batchPlan,shrink,validateTerms,validateDraft,type Task,type ModelTarget} from './tasks.ts'
export {jobName,batchPlan} from './tasks.ts'

export type BookModel=(request:{provider?:string,model_id:string,system:string,prompt:string},signal:AbortSignal,procedure?:Procedure)=>Promise<unknown>
export type Engine={live:boolean,target?:()=>ModelTarget|undefined,model?:BookModel,timeoutMs?:number}
function demo(p:RecordState,scope:Scope,rows:Unit[]){
  ensure(p.sample,'MODEL','本机演示仅提供内置样书的预置译文。其他书稿可手工填写，或明确选择实机模式。')
  if(scope.role==='extract')return {items:Object.entries(vocabulary)
    .filter(([s])=>rows.some(u=>u.source.includes(s))).map(([source,target])=>({source,target,kind:source==='Ada Chen'?'name':'term'}))}
  return {items:rows.map(u=>{
    const example=samplePairs.find(([src])=>src===u.source)
    ensure(example,'DEMO','样例源文已改变，未套用预置译文。')
    const feedback=p.notes.filter(n=>scope.role==='review_feedback'&&n.state==='open'&&n.ids.includes(u.id))
    const translated=example[1].replaceAll('陈艾达',()=>p.terms.find(t=>t.source==='Ada Chen'&&t.state==='approved')?.target||'陈艾达')
    const value=scope.role==='translate'?translated:scope.role==='check_rules'?formatter(editionDetails(p.details,p.terms).settings.rules)(u.target).text:
      u.target.replace('照看着','照管着').replace('依然在走','依然走着').replace('差数','时差')
    const change=value!==u.target
    return {segment_id:u.id,text:value,reason:'内置样书演示 · '+(change?'对照原文调整措辞。':'请结合意见人工核对。'),
      ...(scope.role!=='extract'&&isAudit(scope.role)?{review:{outcome:change?'change':'clarify',category:'style',source_quote:u.source.split(/(?<=\.) /)[0],
        feedback_ids:feedback.map(n=>n.id)}}:{})}
  })}
}
function receive(p:RecordState,scope:Scope,rows:Unit[],raw:unknown,run:string):Event[]{
  if(scope.role==='extract'){
    const {items,skipped}=validateTerms(rows,raw)
    const count=mergeTerms(p,items)
    for(const u of rows)u.extractedVersion=u.sourceVersion
    return [{event:'模型提取',details:'新增 '+count+' 条待审候选。'+(skipped?'未找到原词，跳过 '+skipped+' 条。':'')}]
  }
  const role=scope.role
  const approved=validateDraft(p,{...scope,role},rows,raw).map(entry=>{
    const patch={id:randomUUID(),run,...entry}
    return {...patch,hash:fingerprint(patch)}
  })
  // Mutation comes only after validation of the entire structured response.
  return approved.map((patch,i)=>{
    if(role==='translate'&&p.mode==='quick'){
      const u=rows[i]
      updateUnit(p,u,patch.after,'target')
      u.initial=patch.after
      u.initialGlossary=p.glossaryVersion
      return {event:'保存机器初译',details:patch.hash,unit:u.id,before:patch.before,after:patch.after}
    }
    if(role==='propose_revision'){
      rows[i].polished={round:p.run?.round??run,version:rows[i].version}
      if(!patch.feedback.length&&patch.before===patch.after&&patch.outcome!=='clarify')
        return {event:'校润无修改',details:patch.reason,unit:rows[i].id}
    }
    rows[i].suggestion=patch
    return {event:jobName(role)+'建议',review:role==='translate'?undefined:evidence(p,rows[i],patch),details:patch.hash+' · '+patch.reason,unit:rows[i].id,before:patch.before,after:patch.after}
  })
}
// Some providers do not settle their promises after cancellation. Stop
// waiting locally too, and never let a detached result reach the ledger.
export async function invoke(engine:Engine,task:Pick<Task,'model_id'|'provider'|'prompt'|'system'>,signal:AbortSignal,procedure?:Procedure){
  const stop=AbortSignal.any([signal,AbortSignal.timeout(engine.timeoutMs??180000)])
  stop.throwIfAborted()
  let rejectWait!:(error:Error)=>void
  const interrupted=new Promise<never>((_,reject)=>{rejectWait=reject})
  const cancel=()=>rejectWait(new WorkbenchError('TIMEOUT','模型未在时限内返回，已停止等待。请核对记录后再试。'))
  stop.addEventListener('abort',cancel,{once:true})
  try{
    const result=engine.model!({provider:task.provider,prompt:task.prompt,model_id:task.model_id,system:task.system},stop,procedure)
    const value=await Promise.race([result,interrupted])
    stop.throwIfAborted()
    return value
  }finally{stop.removeEventListener('abort',cancel)}
}
export class Jobs{
  private records:Records
  readonly engine:Engine
  private active=new Map<string,{id:string,controller:AbortController,done:Promise<void>}>()
  private readonly checkpoint:(p:RecordState)=>void
  private readonly deliver:(p:RecordState)=>void
  constructor(records:Records,engine:Engine,checkpoint:(p:RecordState)=>void,deliver:(p:RecordState)=>void){
    this.deliver=deliver
    this.records=records;this.engine=engine;this.checkpoint=checkpoint
  }
  start(p:RecordState,req:Action<'run'|'prepare'|'launch'>,events:Event[]=[]){
    const scope:Scope=req.command==='run'?req.scope:req.command==='prepare'?{role:'extract'}:{role:'translate',...req.pages?{pages:req.pages}:{}}
    ensure(!(scope.role==='extract'&&p.mode==='quick'&&p.locked),'FROZEN','初翻使用已选词表。')
    const {live,model}=this.engine
    ensure(live?!!model:p.sample,'MODEL',live?'未检测到模型，检查实机启动配置。':'演示模式仅运行内置样书，实机任务需明确连接模型。')
    const {tasks,preview,allowed}=batchPlan(p,scope,live,this.engine.target?.())
    const previous=this.active.get(p.id)
    ensure((req.command!=='run'||preview.hash===req.hash)&&(!previous||previous.controller.signal.aborted),'STALE','任务预览已变动，请重新预览。')
    const id=randomUUID(),controller=new AbortController()
    const round=scope.resume?(p.run?.round??p.run?.id):id
    const promptHash=fingerprint(preview.system)
    delete p.publicationError
    delete p.trial
    // A successful trial elsewhere is not a receipt for a lost book
    // request. Keep the warning until that range or the book completes.
    const old=p.run
    let earlierUnknown=old?.earlierUnknown
    if(p.mode==='quick'&&old?.scope.role==='translate'&&old.unknown){
      const pages=old.scope.pages
      earlierUnknown=!pages||earlierUnknown===true?true:earlierUnknown?
        {first:Math.min(earlierUnknown.first,pages.first),last:Math.max(earlierUnknown.last,pages.last)}:pages
    }
    p.run={id,round,promptHash,earlierUnknown,position:tasks[0].position,status:'running',scope,completed:0,total:tasks.length,message:'已选 '+preview.segments+' 段',model:preview.model,provider:preview.provider}
    this.records.save(p,[...events,{event:'提交'+jobName(scope.role),details:[preview.provider,preview.model].filter(Boolean).join(' / ')+' · '+preview.hash+
      ' · 提示词 '+promptHash+' · 词表 v'+p.glossaryVersion+' · '+tasks.length+' 批'}],req)
    const done=Promise.resolve().then(()=>this.execute(p.id,id,tasks,scope,controller.signal,allowed))
      .finally(()=>{if(this.active.get(p.id)?.id===id)this.active.delete(p.id)})
    this.active.set(p.id,{id,controller,done})
  }
  private async execute(project:string,id:string,tasks:Task[],scope:Scope,signal:AbortSignal,allowed?:Set<string>){
    let awaitingReply=false,info:ReturnType<typeof agentContext>|undefined
    try{
      for(let i=0;i<tasks.length;i++){
        const task=tasks[i]
        const p=this.records.get(project)
        if(signal.aborted||p.run?.id!==id||!busy(p))return
        const byId=new Map(p.units.map(u=>[u.id,u]))
        const rows=task.ids.map(key=>byId.get(key)!)
        const procedure=this.engine.live?translationProcedure(p,scope,rows,task,allowed,info??=agentContext(p)):undefined
        awaitingReply=this.engine.live
        let raw:unknown
        try{
          raw=this.engine.live?await invoke(this.engine,task,signal,procedure):demo(p,scope,rows)
        }catch(error){
          signal.throwIfAborted()
          if(!(error instanceof WorkbenchError))throw error
          if(['MAX_TOKENS','INVALID_RESULT','INVALID_REQUEST','ACCOUNT_SIGN_IN_REQUIRED','MISSING_CREDENTIAL','AGENT','LIMIT','TOOLS'].includes(error.code))awaitingReply=false
          if(error.code!=='MAX_TOKENS')throw error
          const current=this.records.get(project)
          if(current.run?.id!==id||!busy(current)||current.revision!==p.revision)return
          const smaller=shrink(p,scope,task,rows)
          ensure(smaller,'MAX_TOKENS','回复被截断。已保留完整译段，请在 DSH 提高输出额度或换用支持更长输出的模型后继续。')
          tasks.splice(i,1,...smaller)
          p.run.total=tasks.length
          p.run.position=tasks[i].position
          p.run.message='回复被截断，正在缩小翻译范围。'
          this.records.save(p,[{event:'缩小任务范围',details:task.position+' · '+rows.length+' 段，未写入截断结果。'}])
          i--
          continue
        }
        awaitingReply=false
        signal.throwIfAborted()
        const current=this.records.get(project)
        if(current.run?.id!==id||!busy(current)||current.revision!==p.revision)return
        const events=receive(p,scope,rows,raw,id)
        if(procedure?.trace){
          p.run.agent=procedure.trace
          events.push({event:'DSH Agent',details:JSON.stringify(procedure.trace)})
        }
        p.run.completed=i+1
        p.run.position=tasks[i+1]?.position
        if(p.run.completed===tasks.length)p.run.status='done'
        const draft=p.mode==='quick'&&scope.role==='translate'
        if(draft||scope.role==='extract')p.cache=false
        p.run.message='已收到 '+p.run.completed+' / '+tasks.length+(draft?' 批，初译已保存。':' 批，结果待审核。')
        delete p.check
        const trial=draft&&p.run.status==='done'&&scope.pages
        if(trial){
          p.trial={pages:trial,revision:p.revision+1}
          const risk=p.run.earlierUnknown
          if(risk&&risk!==true&&trial.first<=risk.first&&trial.last>=risk.last)delete p.run.earlierUnknown
        }
        const complete=draft&&!trial&&p.run.status==='done'&&p.units.every(u=>u.target&&!u.suggestion)
        let reading:ReturnType<typeof freeze>|undefined
        if(complete){
          delete p.run.earlierUnknown
          // Never discard a successful, billable final batch if a pre-existing
          // draft or local publication step fails to make a reading edition.
          // Publish human edits to a partial draft. Its original machine
          // translations remain independently available in the cache.
          const copy=p.units.every(u=>u.keep||u.initial===u.target)?'initial':'current'
          try{reading=freeze(p,copy)}
          catch(e){
            p.publicationError=e instanceof WorkbenchError?e.message:'初翻已保存，请核对书稿后重新生成。'
            events.push({event:'整书阅读版未生成',details:p.publicationError})
          }
        }
        if(reading){
          p.initialReading=reading.package_id
          events.push({event:p.readings[0].copy==='initial'?'保存整书初译版':'保存整书译稿',details:reading.material_hash})
        }
        this.records.save(p,[...events,{event:'模型回传',details:id+' · '+(i+1)+' · '+fingerprint(task)}],undefined,{reading})
        if((draft||scope.role==='extract')&&task.chapter!==tasks[i+1]?.chapter)this.checkpoint(p)
        if(reading||trial)this.deliver(p)
        if(p.run.status==='running')await new Promise(resolve=>setTimeout(resolve,10))
      }
    }catch(e){
      const p=this.records.get(project)
      if(p.run?.id!==id||!busy(p))return
      p.run.status=signal.aborted?'cancelled':'failed'
      p.run.unknown=awaitingReply
      p.run.message=(p.run.position?p.run.position+' · ':'')+(e instanceof WorkbenchError?e.message:'连接中断，已保存完成的批次。')
      this.records.save(p,[{event:'任务停止',details:p.run.message}])
      if(!p.cache)this.checkpoint(p)
    }
  }
  cancel(p:RecordState,id:string){
    ensure(p.run?.id===id,'STALE','任务已更换。')
    if(!busy(p))return
    p.run.unknown=this.engine.live
    p.run.status='cancelled';p.run.message='已取消。已完成的批次保留，晚到结果不会改稿。'
    this.records.save(p,[{event:'取消任务',details:id}])
    this.active.get(p.id)?.controller.abort()
    if(!p.cache)this.checkpoint(p)
  }
  get busy(){return this.active.size>0}
  async close(){
    for(const [key,t] of this.active)this.cancel(this.records.get(key),t.id)
    await Promise.all([...this.active.values()].map(t=>t.done))
  }
}
