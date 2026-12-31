import type {Originals,ProjectShelf} from './shelf.ts'
import {ProjectList} from './projects.ts'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {lstatSync} from 'node:fs'
import {printBook} from './pagination.ts'
import {polishable} from './tasks.ts'
import {agentContext,translationProcedure} from './skill.ts'
import {sections,sectionText,sectionBook,findImage,pageRange,trialBook,trialSelection} from './sections.ts'
import type {DatabaseSync} from 'node:sqlite'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {flowRequest,type Action,type Unit,type FlowView,type Page} from '../../contracts/flow.ts'
import {aiStyle,design,type Design} from '../../contracts/studio.ts'
import {nameTarget} from '../../contracts/rules.ts'
import {excerpt} from '../rules/book.ts'
import {fingerprint} from '../state.ts'
import type {StudioService} from '../studio.ts'
import {projectBook,slots,mediaUpload} from './document.ts'
import {editionDetails,formulaPicture} from '../../contracts/flow.ts'
import {blockBytes,maxPages,selectedPages} from '../../contracts/publication.ts'
import {readPart,digest} from '../files.ts'
import {displayExpression,notation} from '../../math/notation.ts'
import {textFormula} from '../../math/unicode.ts'
import {loadWorkspace,snapshot,recoverPages} from './workspace.ts'
import {Imports,type Uploaded} from './uploads.ts'
import {Records,initial,card,findUnit,stale,busy,draftHash,verifyPatch,updateUnit,checkReady,
  clearSuggestions,invalidatePolish,type RecordState,type Event} from './record.ts'
import {contexts,extract,decideTerms,termSummary,recommended,vocabularyPage} from './terms.ts'
import {reviewSelection} from './reviews.ts'
import {Jobs,batchPlan,type Engine} from './jobs.ts'
import {freeze,localNote,inspect,applyScan,recheckPositions,resolve,type Inspection} from './feedback.ts'
import {findBooks,capture,readSnapshot,type Gateway} from './weread.ts'
import {notices,checks,renderedUnits,validateReplacement,protectedMatch,outputUnits,validateOutput} from './quality.ts'

function page<T>(all:T[],offset:number,size=15):Page<T>{
  let bytes=0
  const rows:T[]=[]
  for(const item of all.slice(offset,offset+size)){
    bytes+=JSON.stringify(item).length
    if(rows.length&&bytes>125000)break
    rows.push(item)
  }
  return {rows,count:all.length}
}
function configure(p:RecordState,req:Action<'configure'>){
  const {details}=req
  ensure(design.safeParse({...details,format:'epub',source:{kind:'text',text:'稿'}}).success,
    'PROFILE','请检查书名、页眉、封面图片和排版参数。')
  const rules=details.settings.rules
  const previous=p.details.settings.rules
  const changed=fingerprint(previous)!==fingerprint(rules)
  if(p.mode==='reflow')ensure(!changed&&!req.roles&&!req.extractPrompt,'MODE','仅排版不更改模型任务。')
  if(p.mode==='quick'&&p.locked&&p.units.some(u=>!u.target))ensure(!changed&&
    (!req.roles||req.roles.translate===p.roles.translate),'FROZEN','初翻中沿用原先词表和翻译规则。')
  if(changed){
    clearSuggestions(p)
    for(const term of p.terms){
      const person=rules.people.find(x=>x.source===term.source)
      if(person&&term.state==='approved'&&term.target!==term.source&&term.target!==nameTarget(person,rules.mode)){
        ensure(p.mode!=='quick','CONFLICT','请先在术语表调整「'+term.source+'」的译名。')
        p.locked=false;term.state='pending'
      }
    }
  }
  if(req.roles){
    if(req.roles.propose_revision!==p.roles.propose_revision)invalidatePolish(p)
    for(const u of p.units)if(u.suggestion&&req.roles[u.suggestion.role]!==p.roles[u.suggestion.role])delete u.suggestion
    p.roles=req.roles
  }
  if(req.extractPrompt)p.extractPrompt=req.extractPrompt
  if(req.layoutPrompt)p.layoutPrompt=req.layoutPrompt
  if(req.resetLayout)delete p.manual
  for(const field of aiStyle.keyof().options){
    const next=details.settings.layout[field]
    if(req.adjustedLayout?req.adjustedLayout.includes(field):next!==p.details.settings.layout[field])p.manual={...p.manual,[field]:next}
  }
  p.details=details
  return {event:'保存设置',details:fingerprint({details,roles:p.roles,extract:p.extractPrompt,layout:p.layoutPrompt})}
}
function decide(p:RecordState,req:Action<'decide'>):Event{
  const u=findUnit(p,req.unit),s=u.suggestion
  ensure(s&&req.proposal===s.id&&s.hash===req.hash,'STALE','所见的建议已变化。')
  verifyPatch(p,u,s)
  const before=u.target
  if(req.action==='keep'){
    delete u.suggestion
    for(const key of s.feedback){
      const n=p.notes.find(a=>a.id===key)!
      if(n.ids.length===1)n.reason='未采纳建议，请继续核对或选择保留当前稿'
    }
  }else{
    const value=req.action==='edit'?req.value:s.after
    ensure(value,'EMPTY','请填写修改后的完整段落。')
    validateReplacement(u,value)
    const reviewed=s.role==='propose_revision'&&u.polished?.version===u.version?u.polished:undefined
    updateUnit(p,u,value,'target',s.feedback)
    // A decision concludes this pass. A later independent edit has its own version.
    if(reviewed)reviewed.version=u.version
    if(s.role==='translate'){u.initial=s.after;u.initialGlossary=p.glossaryVersion}
  }
  return {event:({edit:'批准手改并应用',keep:'不采用建议',accept:'批准并应用'})[req.action],
    details:s.hash,unit:u.id,before,after:u.target,decision:s.role==='translate'?undefined:{
      proposal:s.id,hash:s.hash,applied:req.action!=='keep',manual:req.action==='edit',after:u.target}}
}
function adopt(p:RecordState,hash:string):Event[]{
  const units=p.units.filter(u=>u.suggestion?.role==='translate')
  ensure(units.length&&draftHash(p)===hash,'STALE','待采纳译稿已有变化，请重新核对。')
  for(const u of units){
    ensure(!u.target,'STALE','译稿已经存在。')
    verifyPatch(p,u,u.suggestion!)
    validateReplacement(u,u.suggestion!.after)
  }
  return units.map(u=>{
    const s=u.suggestion!
    updateUnit(p,u,s.after,'target')
    u.initial=s.after;u.initialGlossary=p.glossaryVersion
    return {event:'采纳初翻',details:s.hash,unit:u.id,before:s.before,after:s.after}
  })
}
export class BookService{
  readonly projects:ProjectList
  private shelf?:ProjectShelf
  private records:Records
  private imports:Imports
  private studio:StudioService
  private jobs:Jobs
  private gateway?:Gateway
  private pending=new Map<string,Inspection>()
  constructor(db:DatabaseSync,root:string,studio:StudioService,engine:Engine,gateway?:Gateway,shelf?:ProjectShelf){
    this.shelf=shelf
    this.projects=new ProjectList(db,shelf)
    this.records=new Records(db,root);this.imports=new Imports(db,root);this.studio=studio
    if(shelf)this.records.recover=p=>{
      const paired=p.origin==='AiNiee 译稿与结构'
      if(!paired&&p.origin!=='工作台提取记录')return
      try{
        const upload=shelf.originalUpload(p.id,paired)
        if(upload)return recoverPages(p.book,this.imports.bundle(upload),paired)
      }catch{/* Unavailable or modified originals cannot prove page boundaries. */}
    }
    this.jobs=new Jobs(this.records,engine,p=>this.refreshCache(p),p=>this.deliver(p));this.gateway=gateway
    this.studio.resolveFlow=input=>this.publish(input)
    this.studio.layoutOptions=(id,revision,verifyOnly)=>{
      const p=this.records.get(id)
      stale(p,revision)
      const {hidden,hideTitle}=verifyOnly||p.mode==='pro'?{hidden:undefined,hideTitle:false}:agentContext(p)
      return {hidden,hideTitle,prompt:p.layoutPrompt,manual:p.manual,professional:p.mode==='pro'}
    }
  }
  private view(p:RecordState):FlowView{
    const {live,model}=this.jobs.engine
    const target=live?this.jobs.engine.target?.():undefined
    const {book,units,details,roles,confirmed,locked,glossaryVersion,origin,sample,cache,formats,sourceId}=p
    const groups=new Map<string,Unit[]>()
    for(const u of units){
      const all=groups.get(u.chapter)??[]
      all.push(u);groups.set(u.chapter,all)
    }
    const chapters=book.chapters.map((c,i)=>{
      const rows=groups.get(c.id)||[]
      const heading=rows.find(u=>u.kind==='title')
      const title=heading?.target||heading?.source||c.title
      return {id:c.id,title,units:rows.length,empty:rows.filter(u=>!u.target).length,
        polish:rows.filter(u=>polishable(u)).length,
        resumePolish:rows.filter(u=>polishable(u,p.run?.round??p.run?.id)).length,
        trial:i===0||/^(序|前言|引言|第一章|第1章|preface|foreword|introduction|chapter (1\b|one))/i.test(c.title)}
    })
    const warnings=notices(p)
    const conflicts=new Set(warnings.flatMap(n=>n.unit&&n.target?[n.unit]:[]))
    const samples=excerpt(projectBook(book,outputUnits(units),u=>u.target||u.source),36)
    const overview:string[]=[]
    const count=Math.min(chapters.length,12)
    for(let k=0;k<count;k++){
      const c=chapters[Math.round(k*(chapters.length-1)/Math.max(1,count-1))]
      const prose=groups.get(c.id)?.find(u=>u.kind==='paragraph'&&!u.keep)
      const fragment=prose?.target||prose?.source
      overview.push(c.title.slice(0,64).toWellFormed()+(fragment?'　'+fragment.slice(0,125).toWellFormed():''))
    }
    const notes={open:0,closed:0,unbound:0}
    for(const n of p.notes)if(n.state!=='superseded')notes[n.state]++
    const outputs=this.records.db.prepare("SELECT id,json_extract(payload,'$.input.source.revision') AS rev,"+
      "json_extract(payload,'$.input.source.purpose') AS purpose,json_extract(payload,'$.input.source.copy') AS copy,"+
      "json_extract(payload,'$.input.format') AS format,state,json_type(payload,'$.result.files.epub') AS epub,"+
      "json_extract(payload,'$.snapshot') AS snapshot,json_extract(payload,'$.error') AS problem,json_type(payload,'$.result.files.pdf') AS pdf,json_type(payload,'$.result.files.tex') AS tex,"+
      "json_extract(payload,'$.ai.layout') AS style FROM design_jobs WHERE "+
      "json_extract(payload,'$.input.source.kind')='flow' AND json_extract(payload,'$.input.source.id')=? ORDER BY updated DESC,rowid DESC").all(p.id)
    const needsAI=live&&p.mode!=='pro'
    const selected=p.trial?.revision===p.revision?p.trial.pages:undefined
    const trialJob=selected?outputs.find(o=>o.purpose==='trial'&&o.rev===p.revision):undefined
    const trialDownload=selected?outputs.find(o=>o.purpose==='trial'&&o.rev===p.revision&&o.state==='done'&&o.epub):undefined
    const measuring=p.run?.scope.role==='translate'&&p.run.status!=='done'?p.run.scope.pages:undefined
    const translated=(measuring?trialSelection(p,measuring,'progress').units:units).filter(u=>!u.keep)
    const latest=outputs.find(o=>o.purpose!=='sample'&&o.purpose!=='trial'&&o.state==='done'&&o.epub&&(!needsAI||o.style))
    const readings=p.readings.map(r=>{
      const job=outputs.find(o=>(o.purpose==='reading'||o.purpose==='initial')&&o.rev===r.revision)
      return {...r,job:job?String(job.id):undefined}
    })
    const final=outputs.find(o=>(o.purpose==='final'||o.purpose==='direct')&&o.rev===p.revision)
    const failed=outputs.find(o=>o.rev===p.revision&&o.purpose!=='sample')
    const problem=failed?.state==='failed'&&typeof failed.problem==='string'&&
      (failed.purpose!=='trial'||selected)?failed.problem:''
    const failedCopy=failed?.purpose==='initial'||failed?.purpose==='reading'?
      readings.find(r=>r.job===failed.id)?.copy:failed?.copy
    const formulaFailure:FlowView['formulaFailure']=/公式无法排版|独立公式格式有误|数学式含未支持/.test(problem)?{
      chapter:Number(/第 (\d+) 章/.exec(problem)?.[1])||undefined,
      page:Number(/第 (\d+) 页/.exec(problem)?.[1])||undefined,
      block:Number(/第 (\d+) 个正文块/.exec(problem)?.[1])||undefined,
      copy:failedCopy==='source'||failedCopy==='initial'?failedCopy:'current',
      format:failed?.format==='pdf'||failed?.format==='tex'||failed?.format==='all'?failed.format:'epub',
      trial:failed?.purpose==='trial'?selected:undefined,
    }:undefined
    if(failed&&formulaFailure?.block&&!formulaFailure.chapter&&!formulaFailure.page){
      const hint=this.studio.taggedLocation(String(failed.id),failed.snapshot,formulaFailure.block)
      if(hint)Object.assign(formulaFailure,hint)
    }
    const currentFiles:Record<string,string>={}
    let currentStyle:FlowView['currentStyle']
    for(const file of outputs){
      if(file.rev!==p.revision||file.state!=='done'||needsAI&&!file.style||file.purpose==='sample'||file.purpose==='trial')continue
      const copy=file.purpose==='initial'||file.purpose==='reading'?
        p.readings.find(r=>r.revision===file.rev)?.copy??'current':String(file.copy??'current')
      for(const key of ['epub','pdf','tex'])if(file[key])currentFiles[copy+'-'+key]??=String(file.id)
      if(!currentStyle&&file.style)currentStyle=aiStyle.parse(JSON.parse(String(file.style)))
    }
    let cacheIssue=p.cacheIssue??undefined,workspace:string|undefined
    if(cache&&!cacheIssue)try{workspace=this.shelf?.location(p.id)}
    catch{cacheIssue='工作区目录已移动。可下载最新缓存。'}
    const range=pageRange(p)
    const first=range&&book.chapters.find(c=>/^(?:第\s*[一1１]\s*章|chapter\s+(?:one|1|i)\b)/i.test(c.title.trim())&&!c.page_unknown&&c.first_page>=range.first&&c.first_page<=range.last)
    const suggestedTrial=first&&first.blocks.length?{first:first.first_page,
      last:first.blocks.reduce((n,b)=>b.page_unknown?n:Math.max(n,b.last_ref_page??b.page),first.last_ref_page??first.first_page)}:undefined
    const unlocated=range&&book.chapters.some(c=>c.page_unknown&&!!c.title.trim()||c.blocks.some(b=>b.page_unknown))
    const legacyPages=p.mode==='quick'&&book.structure_rules.page_spans!==1&&
      (origin.startsWith('AiNiee')||origin==='工作台缓存'||origin==='工作台提取记录')
    return {...card(p),legacyPages,unlocated,folioCount:p.folios?.length,pageRange:range,suggestedTrial,trial:selected?{pages:selected,job:trialJob?String(trialJob.id):undefined,download:trialDownload?String(trialDownload.id):undefined}:undefined,
      translation:{ready:translated.filter(u=>u.target&&!u.sourceFallback).length,total:translated.length},
      currentFiles,currentStyle,cacheIssue,modelName:target?.model,provider:target?.provider,layoutPrompt:p.layoutPrompt,importedLayoutPrompt:p.importedLayoutPrompt,proofPages:p.proofPages??[],origin,sample,cache,details,roles,confirmed,locked,glossaryVersion,formats,
      initialMissing:units.filter(u=>!u.keep&&!u.initial).length,lastEpub:latest?String(latest.id):undefined,
      lastEdition:final?{format:final.format as Design['format'],copy:final.copy==='source'||final.copy==='initial'?final.copy:'current'}:undefined,
      extractPrompt:p.extractPrompt,importedRoles:p.importedRoles,importedExtract:p.importedExtract,
      formulaFailure,translated:units.filter(u=>u.target&&!u.keep&&!u.sourceFallback).length,cacheFolder:workspace||join(this.records.root,p.id),noticeCount:warnings.length,borrowed:units.filter(u=>u.sourceFallback).length,initialCount:units.filter(u=>u.initial).length,
      initialReading:p.initialReading,publicationError:p.publicationError,sections:sections(p,conflicts),sourceId,run:p.run,chapters,notes,readings,checked:!!p.check,lastJob:final?String(final.id):undefined,
      prepared:p.prepared,termSummary:termSummary(p),terms:contexts(p,p.terms.length<=128?p.terms:
        p.terms.filter(t=>details.settings.rules.people.some(person=>person.source===t.source))),issues:book.issues.slice(0,32),live,configured:live?!!model:sample,
      weread:!!this.gateway||!!process.env.WEREAD_API_KEY?.trim(),adoptHash:draftHash(p),
      pending:units.filter(u=>u.suggestion?.role==='translate').length,
      sheetCount:this.records.sheetCount(p.id),proposals:units.filter(u=>u.suggestion&&u.suggestion.role!=='translate').length,
      peek:{title:details.title,author:details.author,samples,overview,chapters:chapters.length}}
  }
  private publish(input:Design){
    const src=input.source
    ensure(src.kind==='flow','SOURCE','未指定工作稿。')
    const p=this.records.get(src.id)
    const {source,format,...details}=input
    ensure(fingerprint(details)===fingerprint(editionDetails(p.details,p.terms)),'STALE','排版设置已变化，请先保存并重新确认。')
    if(src.purpose==='sample'){
      ensure(format==='epub'&&src.section&&src.stamp,'SOURCE','单章仅供 EPUB 试读。')
      const {book}=sectionBook(p,src.section,src.stamp)
      book.structure_rules={purpose:'sample',section:src.section,stamp:src.stamp}
      return {book,dir:this.records.directory(p.id)}
    }
    stale(p,src.revision)
    if(src.purpose==='trial'){
      ensure(format==='epub'&&p.trial?.revision===src.revision&&p.mode==='quick'&&p.locked&&!busy(p),'TRIAL','试译范围已有变化，请重新选页。')
      return {book:trialBook(p,p.trial.pages),dir:this.records.directory(p.id)}
    }
    if(src.purpose==='direct'){
      ensure(p.mode!=='pro'&&p.confirmed&&!busy(p)&&(p.mode==='reflow'||p.locked&&p.units.every(u=>u.target)),
        'SOURCE','请等待书稿就绪。')
      const units=outputUnits(p.units,src.copy)
      validateOutput(units)
      const book=printBook(p,projectBook(p.book,units,u=>u.target))
      this.attachLegacy(p)
      book.structure_rules={flow_version:p.revision,glossary_version:p.glossaryVersion,purpose:src.purpose,copy:src.copy??'current'}
      return {book,dir:this.records.directory(p.id)}
    }
    checkReady(p)
    if(src.purpose==='reading'||src.purpose==='initial'){
      ensure(src.purpose!=='initial'||p.initialReading===p.readings[0]?.id,'READING','初译阅读版已经变化。')
      ensure(format==='epub'&&p.readings[0]?.revision===src.revision,'READING','请先生成当前稿的阅读版。')
    }else{
      const result=checks(p)
      ensure(!result.totals.error&&p.check===result.hash,'CHECK','请完成当前版的规格检查。')
    }
    const copy=src.purpose==='final'?'current':p.readings[0]?.copy??'current'
    const units=outputUnits(p.units,copy)
    validateOutput(units)
    const book=printBook(p,projectBook(p.book,units,u=>u.target))
    this.attachLegacy(p)
    book.structure_rules={flow_version:p.revision,glossary_version:p.glossaryVersion,copy,
      check:p.check,purpose:src.purpose}
    return {book,dir:this.records.directory(p.id)}
  }
  private deliver(p:RecordState){
    try{
      this.studio.dispatch({type:'studio.v1',command:'start',id:randomUUID(),
        input:{...editionDetails(p.details,p.terms),format:'epub',source:{kind:'flow',id:p.id,revision:p.revision,purpose:p.trial?.revision===p.revision?'trial':'initial'}}})
    }catch(e){
      p.publicationError=e instanceof WorkbenchError?e.message:'整书初译已保存，未能自动排版。请检查工作区后重新生成。'
      if(p.trial)p.trial.revision=p.revision+1
      this.records.save(p,[{event:'初译排版未启动',details:p.publicationError}])
    }
  }
  // An explicit export, never browsing or polling, attaches an older book
  // to its session. The original owner database and the OCR job stay in place.
  private attachLegacy(p:RecordState){
    if(!this.shelf||this.shelf.bound(p.id))return
    const source:Originals={}
    if(p.sourceId){
      try{
        const {job,dir}=this.studio.extracted(p.sourceId)
        source.pdf={name:job.name,path:join(dir,'input.pdf')}
      }catch{/* An independently saved manuscript is still exportable. */}
    }
    this.shelf.bind(p.id,p.details.title,p.sourceId,undefined,source)
    this.refreshCache(p)
  }
  draftUpload(id:string,file:'cache.json'|'book.json'){
    const attachment=this.imports.bundle(id).read(file)
    ensure(attachment,'SOURCE','请选择完整的 JSON 文件。')
    return attachment
  }
  draftSource(id:string,revision:number,pages?:import('../../contracts/flow.ts').TrialPages){
    const p=this.records.get(id)
    stale(p,revision)
    ensure(!busy(p),'RUNNING','原任务仍在进行，请先暂停，避免同时处理一份稿件。')
    if(pages)trialSelection(p,pages)
    this.attachLegacy(p)
    if(!p.cache)this.refreshCache(p)
    ensure(p.cache&&!p.cacheIssue,'CACHE',p.cacheIssue||'工作区副本缺失，请从历史版本下载缓存后导入。')
    return p.sourceId
  }
  private refreshCache(p:RecordState){
    delete p.cacheIssue
    try{
      const dir=this.records.directory(p.id)
      const cover=this.studio.copyCover(p.details.cover,dir)
      snapshot(dir,projectBook(p.book,p.units,u=>u.source),p.units,editionDetails(p.details,p.terms),p.terms,p.revision,cover,p.glossaryVersion,
        p.mode==='reflow'&&p.importedRoles?p.importedRoles:p.roles,p.extractPrompt??p.importedExtract,p.layoutPrompt??p.importedLayoutPrompt,p.manual)
      p.cache=true
      try{this.shelf?.sync(p.id,dir,p.terms)}
      catch(e){p.cacheIssue=(e instanceof WorkbenchError?e.message:'工作区副本未更新。')+'可下载最新缓存。'}
    }catch{p.cache=false}
    this.records.db.prepare("UPDATE flow_projects SET payload=json_set(payload,'$.cache',json(?),'$.cacheIssue',?) WHERE id=? AND revision=?")
      .run(JSON.stringify(p.cache),p.cacheIssue??null,p.id,p.revision)
  }
  private create(req:Action<'create'>){
    const old=this.records.load(req.id)
    if(old){
      ensure(old.creation===fingerprint(req),'REUSE','该项目编号已经使用。')
      return this.view(old)
    }
    const src=req.input,dir=this.records.directory(req.id)
    const indexed=src.kind==='indexed'?this.shelf?.manuscript(src.key):undefined
    ensure(indexed||src.kind!=='indexed','SOURCE','当前会话中没有对应的项目。')
    const input=src.kind==='indexed'?{kind:indexed!.item.kind==='text'?'manuscript' as const:'folder' as const,
      title:indexed!.item.title.slice(0,156),upload:req.id}:src
    const source:Originals={}
    let files=indexed?.bundle
    if(this.shelf&&src.kind==='folder'){
      source.files=new Map<string,Uploaded>()
      files=this.imports.bundle(src.upload,source.files)
    }
    const data=loadWorkspace(req.mode,input,dir,files?{bundle:()=>files!}:this.imports,id=>{
      const extracted=this.studio.extracted(id)
      source.pdf={name:extracted.job.name,path:join(extracted.dir,'input.pdf')}
      return extracted
    },upload=>this.studio.reusePicture(upload))
    const p=initial(req,data)
    if(this.shelf){
      if(src.kind==='manuscript')source.text=this.imports.bundle(src.upload).read('source.txt')
      if(src.kind==='text')source.text=src.text
      this.shelf.bind(p.id,p.details.title,p.sourceId,indexed?.item.title,source)
    }
    this.records.save(p,[{event:'新建书稿',details:p.origin+' · '+p.units.length+' 个单元'}])
    this.refreshCache(p)
    return this.view(p)
  }
  private async scan(p:RecordState,req:Action<'scan'>){
    const r=this.records.reading(p.id,req.reading)
    let s:Inspection
    if('book' in req.source)s=inspect(p,r,this.records,await capture(req.source.book,this.gateway))
    else{
      const raw=this.imports.bundle(req.source.upload).json('notes.json')
      s=(raw as {schema?:string})?.schema==='dsh.feedback.v1'?
        inspect(p,r,this.records,undefined,raw):inspect(p,r,this.records,readSnapshot(raw))
    }
    stale(this.records.get(p.id),req.revision)
    this.pending.delete(p.id)
    if(this.pending.size>=3)this.pending.delete(this.pending.keys().next().value!)
    this.pending.set(p.id,s)
    return s.preview
  }
  private fullExtraction(id:string){
    const pdf=this.records.db.prepare("SELECT json_extract(payload,'$.options.pages') AS spec,"+
      "json_extract(payload,'$.inspection.pages') AS pages FROM editions WHERE id=?").get(id)
    const total=Number(pdf?.pages)
    if(pdf?.spec==='all')return true
    if(typeof pdf?.spec==='string'&&Number.isInteger(total)&&total>0&&total<=maxPages)
      return selectedPages(pdf.spec,total).length===total
    return undefined
  }
  async dispatch(raw:unknown){
    const parsed=flowRequest.safeParse(raw)
    ensure(parsed.success,'INVALID_INPUT','书稿请求无效，请检查内容、版本与输入范围。')
    const req=parsed.data
    const records=this.records
    if(req.command==='list'){
      const cards=this.projects.mark('book',records.list(this.jobs.engine.live))
      for(const c of cards){
        if(!c.initialComplete&&!c.sample&&c.mode!=='reflow'&&this.shelf?.hasInitial(c.id))c.initialComplete=true
        if((c.initialComplete||c.hasProduct)&&c.sourceId){
          const whole=this.fullExtraction(c.sourceId)
          if(!whole)c.initialComplete=false
          // Missing legacy metadata is not proof of a partial extraction.
          if(whole===false)delete c.hasProduct
        }
      }
      return cards
    }
    if(req.command==='archive')return this.projects.archive(req.target,req.archived)
    if(req.command==='create')return this.create(req)
    if(req.command==='file')return this.imports.begin(req)
    if(req.command==='append')return this.imports.append(req)
    const p=records.get(req.id)
    if('op' in req&&records.repeat(req))return this.view(p)
    if('revision' in req)stale(p,req.revision)
    switch(req.command){
      case 'open':
        if(!busy(p)&&!p.cache)this.refreshCache(p)
        return this.view(p)
      case 'section':{
        const {title,rows}=sectionText(p,req.key,req.stamp)
        return {title,...page(rows,req.offset,48)}
      }
      case 'artwork':{
        const a=findImage(p,req.asset)
        const file=a.path&&mediaUpload(records.directory(p.id),a.path)
        ensure(file&&file.sha256===a.sha256&&req.offset<file.size,'CHANGED','插图缺失或已变化。')
        const data=readPart(file.path,req.offset,Math.min(blockBytes,file.size-req.offset)).toString('base64')
        return {offset:req.offset,data,size:file.size,sha256:file.sha256,mime:a.path!.endsWith('.png')?'image/png':'image/jpeg'}
      }
      case 'image':{
        const u=findUnit(p,req.unit),s=slots(p.book)[u.no-1]
        ensure(u.hasPicture&&s.picture?.path,'MISSING','未保存此公式原图。')
        const file=mediaUpload(records.directory(p.id),s.picture.path)
        ensure(file&&file.sha256===s.picture.sha256&&req.offset<file.size,'CHANGED','公式图片缺失或已变化。')
        const data=readPart(file.path,req.offset,Math.min(blockBytes,file.size-req.offset)).toString('base64')
        return {offset:req.offset,data,size:file.size,sha256:file.sha256,
          mime:s.picture.path.endsWith('.png')?'image/png':'image/jpeg'}
      }
      case 'proof':{
        ensure(p.sourceId&&p.proofPages?.includes(req.page),'PROOF','此书未保存该页原图。')
        return this.studio.proof(p.sourceId,req.page,req.offset)
      }
      case 'find':return {rows:req.ids.map(id=>findUnit(p,id)),count:req.ids.length}
      case 'units':{
        const {chapter,filter,query}=req
        const q=query?.toLowerCase().trim()
        const visible=p.units.filter(u=>(!chapter||u.chapter===chapter)&&
          (!q||u.source.toLowerCase().includes(q)||u.target.toLowerCase().includes(q))&&
          (!filter||filter==='all'||filter==='pending'&&!!u.suggestion||
            filter==='draft'&&!!u.target||filter==='empty'&&!u.target||
            filter==='formula'&&(u.kind==='formula'||u.kind!=='verse'&&notation(u.source).some(c=>'expression' in c))))
        const refs=new Map(p.notes.map(n=>[n.id,n]))
        const pageUnits=visible.slice(req.offset,req.offset+15).map(u=>{
          if(!u.suggestion?.feedback.length)return u
          const comments=u.suggestion.feedback.map(id=>{
            const {reader,quote,body,suggestion,layer}=refs.get(id)!
            return {id,reader,quote,body,suggestion,layer}
          })
          return {...u,comments}
        })
        return {...page(pageUnits,0),count:visible.length}
      }
      case 'vocabulary':return vocabularyPage(p,req)
      case 'candidates':{
        const s=this.pending.get(p.id)
        ensure(s&&s.preview.id===req.scan&&s.revision===req.revision,'STALE','预览已过期，请重新扫描。')
        return page(s.entries.filter(n=>n.uncertain).map(({id,chapter,quote,body,reason})=>
          ({id,chapter,quote,body,reason})),req.offset,10)
      }
      case 'notes':{
        const q=req.query?.toLowerCase().trim()
        const ids=req.chapter?new Set(p.units.filter(u=>u.chapter===req.chapter).map(u=>u.id)):undefined
        return page(p.notes.filter(n=>(req.filter==='all'||n.state===req.filter)&&
          (!ids||n.ids.some(i=>ids.has(i))||n.candidates.some(i=>ids.has(i)))&&
          (!q||[n.reader,n.quote,n.body,n.suggestion,n.chapter].some(t=>t?.toLowerCase().includes(q)))),req.offset,24)
      }
      case 'reviewQueue':return reviewSelection(records,p,req.filter,req.offset).page
      case 'reviewEntry':return records.reviewEntry(p,req.proposal)
      case 'reader':{
        const r=records.reading(req.id,req.reading)
        return {...r,...page(r.rows,req.offset,50)}
      }
      case 'sheet':return records.sheet(p,req.offset)
      case 'history':return records.history(p.id,req.offset)
      case 'shelf':return findBooks(req.query,this.gateway)
      case 'cache':{
        ensure(!busy(p),'BUSY','任务仍在写入。完成或暂停后再下载双语缓存。')
        if(!req.offset)this.refreshCache(p)
        ensure(p.cache,'STORAGE','缓存未保存，请检查项目目录的空间和写入权限。')
        const path=join(records.directory(p.id),'cache.json')
        const stat=lstatSync(path)
        ensure(stat.isFile()&&stat.size<=96*1024*1024&&req.offset<stat.size,'RANGE','缓存不完整，请重新生成。')
        return {offset:req.offset,size:stat.size,sha256:!req.offset?digest(path,stat.size):'',
          data:readPart(path,req.offset,Math.min(blockBytes,stat.size-req.offset)).toString('base64')}
      }
      case 'notices':return page(notices(p).filter(n=>!req.page||n.page===req.page),req.offset,24)
      case 'checks':return checks(p,req.offset)
      case 'preview':{
        const {engine}=this.jobs
        const {preview,tasks,allowed}=batchPlan(p,req.scope,engine.live,engine.target?.())
        if(!engine.live||p.mode!=='pro')return preview
        const byId=new Map(p.units.map(u=>[u.id,u]))
        const rows=tasks[0].ids.map(id=>byId.get(id)!)
        const {name,guide,system,material}=translationProcedure(p,req.scope,rows,tasks[0],allowed)
        return {...preview,procedure:{name,guide,system,material:JSON.stringify(material,null,2)}}
      }
      case 'cancel':this.jobs.cancel(p,req.run);return this.view(p)
      case 'scan':return this.scan(p,req)
    }
    ensure(!busy(p),'BUSY','当前任务尚未结束，可等待或取消后继续。')
    const previousText=['terms','acceptTerms','saveTerm','configure'].includes(req.command)&&p.notes.some(n=>n.reading&&n.state==='open')?
      renderedUnits(p):undefined
    const events:Event[]=[]
    const extra:Parameters<Records['save']>[3]={}
    delete p.check
    switch(req.command){
      case 'configure':{
        events.push(configure(p,req))
        this.studio.copyCover(req.details.cover,records.directory(p.id))
        break
      }
      case 'edit':{
        const u=findUnit(p,req.unit),before=u[req.layer]
        if(req.layer==='target'){
          ensure(!u.keep&&p.confirmed&&(p.mode==='reflow'||p.locked),'SCOPE','请先确认书稿与词表。公式可在书稿中修正。')
          validateReplacement(u,req.value)
          delete p.publicationError
        }
        let value=req.value
        if(u.kind==='formula'&&req.layer==='source'){
          const raw=value.trim()
          ensure(raw&&raw!==formulaPicture,'MATH','请填写数学式。无需在前后加美元符号。')
          const content=displayExpression(raw)
          ensure(content,'MATH','一次请仅填写一个独立数学式，并核对括号和定界符。')
          if(/\\ce\b/.test(content))ensure(textFormula(content)?.kind==='chemistry','MATH',
            '化学式无法可靠转换，请核对元素、系数和电荷，例如 SO4^2-。')
          value='\\['+content+'\\]'
          if(u.hasPicture&&u.source===formulaPicture){p.formats.scans--;p.formats.figures--}
        }
        if(req.layer==='source'&&u.kind!=='verse'){
          const count=(s:string)=>notation(s).filter(t=>'source' in t).length
          p.formats.formulas+=count(value)-count(before)
        }
        if(req.correction){
          ensure(p.mode!=='pro'&&req.layer==='source'&&u.kind!=='formula'&&
            protectedMatch(before,value),'SCOPE','勘误时请保留公式、网址和受保护标记。公式可单独修正。')
        }
        updateUnit(p,u,value,req.layer,[],req.correction)
        events.push({event:req.layer==='source'?p.confirmed&&!req.correction?'人工修正公式':'纠正源文':'人工改稿',details:'第 '+u.no+' 段',unit:u.id,before,after:value});break
      }
      case 'prepare':{
        ensure(p.mode!=='pro'&&!p.locked,'SCOPE','请先核对旧项目的书稿。初翻中的词表已固定。')
        if(!p.confirmed){
          p.confirmed=true
          events.push({event:'自动整理书稿',details:'原件已保留 · '+p.units.length+' 个单元'})
          if(p.mode==='quick'&&p.units.some(u=>!u.target))events.push(extract(p,!this.jobs.engine.live))
        }
        p.prepared=true
        if(p.mode==='quick'&&p.units.some(u=>!u.keep&&!u.target&&u.extractedVersion!==u.sourceVersion)){
          this.jobs.start(p,req,events)
          return this.view(p)
        }
        break
      }
      case 'launch':{
        ensure(p.mode==='quick'&&(!p.locked||req.pages)&&p.confirmed,'SCOPE','初翻已开始或书稿尚未就绪。')
        ensure(req.digest===termSummary(p).digest,'STALE','词表已有变化，请重新查看。')
        const units=req.pages?trialSelection(p,req.pages).units:p.units
        if(!p.locked)events.push(...decideTerms(p,{...req,command:'terms',terms:recommended(p),lock:true}))
        if(units.some(u=>!u.keep&&!u.target&&!u.suggestion)){
          p.cache=false
          this.jobs.start(p,req,events)
          this.refreshCache(p)
          return this.view(p)
        }
        if(req.pages){
          p.trial={pages:req.pages,revision:p.revision+1}
          delete p.publicationError
          p.cache=false
          records.save(p,[...events,{event:'复用选页译文',details:'第 '+req.pages.first+'–'+req.pages.last+' 页'}],req)
          this.refreshCache(p)
          this.deliver(p)
          return this.view(p)
        }
        break
      }
      case 'confirm':
        ensure(!p.confirmed,'FROZEN','源文已经确认。')
        for(const u of p.units){
          if(u.kind==='verse'||!u.source.includes('\\ce'))continue
          for(const chunk of notation(u.source)){
            if('expression' in chunk&&/\\ce\b/.test(chunk.expression))
              ensure(textFormula(chunk.expression)?.kind==='chemistry','MATH',
                '第 '+u.no+' 段的化学式无法可靠转换。请在确认前核对元素、括号和电荷，或改用受支持的 TeX。')
          }
        }
        p.confirmed=true
        events.push({event:'核对源稿',details:'已确认 '+p.units.length+' 个单元。'})
        if(p.mode!=='reflow')events.push(extract(p))
        break
      case 'extract':
        ensure(p.mode!=='quick'||!p.locked,'FROZEN','请在校润前直接编辑词表。')
        events.push(extract(p));break
      case 'saveTerm':{
        const terms=p.terms.slice()
        const i=terms.findIndex(t=>t.id===req.term.id)
        if(i<0)terms.unshift(req.term)
        else terms[i]=req.term
        events.push(...decideTerms(p,{...req,command:'terms',terms,lock:p.locked&&req.term.state!=='pending'}))
        break
      }
      case 'acceptTerms':
        ensure(termSummary(p).digest===req.digest,'STALE','词表已有变化，请重新查看。')
        events.push(...decideTerms(p,{...req,command:'terms',terms:recommended(p),lock:true}))
        break
      case 'terms':events.push(...decideTerms(p,req));break
      case 'run':this.jobs.start(p,req);return this.view(p)
      case 'applyReviews':{
        const {rows,page}=reviewSelection(records,p,req.filter)
        ensure(rows.length&&page.digest===req.digest,'STALE','可采用的建议已有变化，请重新核对。')
        for(const target of rows)events.push(decide(p,{...req,...target,command:'decide',action:'accept'}))
        events.push({event:'批量采用校润建议',details:rows.length+' 项 · '+page.digest})
        break
      }
      case 'decide':events.push(decide(p,req));break
      case 'adopt':events.push(...adopt(p,req.digest));break
      case 'freeze':
        extra.reading=freeze(p);events.push({event:'固定阅读版',details:extra.reading.material_hash});break
      case 'import':{
        const s=this.pending.get(p.id)
        ensure(s&&s.preview.id===req.scan,'STALE','预览已过期，请重新扫描。')
        if(!s.entries.length&&s.preview.duplicate&&!s.preview.more&&!req.candidateIds?.length&&!req.candidateRows?.length){
          records.acknowledge(req,s.submission)
          return this.view(records.get(p.id))
        }
        extra.submission=s.submission
        events.push(applyScan(p,s,req.includeUncertain,req.candidateIds,req.candidateRows));break
      }
      case 'annotate':events.push(localNote(p,req));break
      case 'resolve':events.push(resolve(p,req));break
      case 'check':{
        checkReady(p)
        const report=checks(p)
        ensure(req.hash===report.hash&&!report.totals.error,'CHECK','存在未处理的阻断项或检查结果已变化。')
        p.check=report.hash;events.push({event:'确认检查',details:p.check});break
      }
      default:throw new WorkbenchError('UNKNOWN','书稿操作未识别。')
    }
    if(previousText)recheckPositions(p,previousText)
    const refresh=['saveTerm','acceptTerms','prepare','launch','configure','edit','confirm','terms','decide','applyReviews','adopt','resolve','check'].includes(req.command)
    if(refresh)p.cache=false
    records.save(p,events,req,extra)
    if(refresh)this.refreshCache(p)
    this.pending.delete(p.id)
    return this.view(p)
  }
  get busy(){return this.jobs.busy}
  async close(){await this.jobs.close();this.pending.clear()}
}
