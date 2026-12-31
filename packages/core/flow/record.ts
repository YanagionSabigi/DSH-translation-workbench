import type {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {ensure} from '../../contracts/index.ts'
import {defaults,type Roles} from '../../contracts/agents.ts'
import type {Reading} from '../../contracts/model.ts'
import type {Action,Audit,Card,Mode,Note,RunInfo,FlowView,Unit,SheetDecision,SheetEntry,SheetEvidence,Suggestion} from '../../contracts/flow.ts'
import {notation,displayExpression} from '../../math/notation.ts'
import {textFormula} from '../../math/unicode.ts'
import {fingerprint} from '../state.ts'
import {detectFolios,releaseFolio} from './pagination.ts'
import {folder} from './uploads.ts'
import {restorePages,type Workspace,type OriginalPages} from './workspace.ts'

export type RecordState=Workspace&{
  id:string,mode:Mode,revision:number,updated:number,creation:string,roles:Roles,
  extractPrompt?:string,initialReading?:string,publicationError?:string,prepared?:boolean,origins?:Record<string,string>,alternatives?:Record<string,string[]>,confirmed:boolean,locked:boolean,glossaryVersion:number,notes:Note[],
  originalPages?:OriginalPages,folios?:string[],trial?:{revision:number,pages:import('../../contracts/flow.ts').TrialPages},
  readings:FlowView['readings'],run?:RunInfo,check?:string,cache:boolean,cacheIssue?:string,lastJob?:string,
}
export type Event=Omit<Audit,'revision'|'date'>&{review?:SheetEvidence,decision?:SheetDecision}
export function evidence(p:RecordState,u:Unit,suggestion:Suggestion):SheetEvidence{
  const comments=suggestion.feedback.map(id=>{
    const n=p.notes.find(x=>x.id===id)
    ensure(n,'FEEDBACK','未找到建议涉及的阅读意见。')
    return {id,quote:n.quote,body:n.body,reader:n.reader,suggestion:n.suggestion,layer:n.layer}
  })
  return {unit:u.id,no:u.no,source:u.source,sourceVersion:u.sourceVersion,
    targetVersion:u.targetVersion,suggestion,comments}
}
export function initial(req:Action<'create'>,data:Workspace):RecordState{
  return detectFolios({...data,id:req.id,mode:req.mode,revision:0,updated:0,creation:fingerprint(req),roles:{...defaults},
    origins:Object.fromEntries(data.terms.map(t=>[t.id,'导入词表'])),
    confirmed:false,locked:false,glossaryVersion:data.importedGlossaryVersion??0,notes:[],readings:[],cache:false})
}
function completedInitial(units:Unit[]){
  return units.some(u=>!u.keep)&&units.every(u=>u.suggestion?.role!=='translate'&&
    (u.keep||!u.sourceFallback&&u.target?.trim()&&u.initial?.trim()))
}
const savedCard=(p:RecordState)=>JSON.stringify({...card(p),initialCheck:1})
export function card(p:RecordState):Card{
  const ready=p.units.filter(u=>u.target).length,total=p.units.length
  const run=p.run
  const role=run?.scope.role
  const trial=role==='translate'&&!!run?.scope.pages
  const initialComplete=(p.mode==='quick'||p.mode==='pro')&&!p.sample&&!trial&&ready===total&&completedInitial(p.units)
  const step=role==='extract'?'提取术语':role==='translate'?run?.scope.pages?'试译':'翻译':'校润'
  const active=run?.status==='running'
  const status=active?step+'中 · '+run.completed+'/'+run.total:
    run&&run.status!=='done'?step+(run.status==='failed'?'未完成':'已暂停'):
    p.mode==='reflow'?'待排版':!p.confirmed?'待整理':!p.locked?'待确认术语':ready===total?'可阅读':'已译 '+Math.round(100*ready/total)+'%'
  return {id:p.id,mode:p.mode,title:p.details.title,revision:p.revision,updated:p.updated,
    total,ready,status,active,sourceId:p.sourceId,sample:p.sample,initialComplete}
}
export function findUnit(p:RecordState,id:string){
  const u=p.units.find(v=>v.id===id)
  ensure(u,'NOT_FOUND','找不到对应的段落。')
  return u
}
export function stale(p:RecordState,rev:number){
  ensure(p.revision===rev,'STALE','工作稿已有变化，请刷新项目并核对新版本。')
}
export const busy=(p:RecordState)=>p.run?.status==='running'
export const checkReady=(p:RecordState)=>{
  ensure(!busy(p),'RUNNING','请先等待当前任务完成，或取消任务。')
  ensure(p.confirmed,'SOURCE','请先核对并确认提取稿。')
  ensure(p.mode==='reflow'||p.locked,'TERMS','请先审核并锁定术语与人名。')
  ensure(p.units.every(u=>u.target),'INCOMPLETE','译稿还有未完成单元，请完成初翻并采纳译稿。')
  ensure(!p.units.some(u=>u.suggestion),'PENDING','请处理完尚未决定的提案。')
}
export const draftHash=(p:RecordState)=>fingerprint(p.units.flatMap(u=>
  u.suggestion?.role==='translate'?[u.suggestion.hash]:[]))
export function verifyPatch(p:RecordState,unit:Unit,proposal:NonNullable<Unit['suggestion']>){
  const {hash,...data}=proposal
  ensure(fingerprint(data)===hash&&unit.target===proposal.before&&unit.version===proposal.version&&
    data.feedback.every(id=>p.notes.some(n=>n.id===id&&n.state==='open'&&n.ids.includes(unit.id))),
    'STALE','建议或引用反馈已过期，请重新审校。')
}
export function invalidatePolish(p:RecordState){
  if(p.run?.scope.role==='propose_revision'&&p.run.status!=='done')p.run.settingsChanged=true
}
export function clearSuggestions(p:RecordState){
  invalidatePolish(p)
  for(const u of p.units)delete u.suggestion
}
/** Only a human source edit can change protected math. Keep the unrelated
 * text frozen and align identical formula slots in the working translation. */
function correctMath(u:Unit,value:string){
  if(u.kind==='formula')return value
  const before=notation(u.source),after=notation(value)
  ensure(u.kind!=='verse'&&before.some(c=>'source' in c)&&before.length===after.length&&before.every((c,i)=>{
    const next=after[i]
    if('text' in c)return 'text' in next&&c.text===next.text
    if(!('source' in next)||next.display!==c.display)return false
    if(c.source===next.source)return true
    return displayExpression(next.expression)&&(!/\\ce\b/.test(next.expression)||textFormula(next.expression)?.kind==='chemistry')
  }),'FROZEN','源文已固定。可以修正公式，请保留公式外的原文和定界符。')
  if(!u.target)return ''
  const old=before.filter(c=>'source' in c),revised=after.filter(c=>'source' in c)
  let index=0
  const corrected=notation(u.target).map(c=>{
    if('text' in c)return c.text
    ensure(old[index]?.source===c.source,'MATH','译文中的公式无法对应原式，请先核对译文。')
    return revised[index++].source
  }).join('')
  ensure(index===old.length&&corrected.length<=12000,'MATH','请核对译文中的公式数量和段落长度。')
  return corrected
}
export function updateUnit(p:RecordState,u:Unit,value:string,layer:'source'|'target',resolved:string[]=[],correction=false){
  ensure(value.trim()&&value.length<=12000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)&&value.isWellFormed(),'EDIT','请检查段落内容和长度。')
  if(u.folio&&layer==='source'&&value===u.source)return
  if(u.initial&&!u.initialVersions)
    u.initialVersions={version:u.version,sourceVersion:u.sourceVersion,targetVersion:u.targetVersion}
  if(layer==='source'){
    const repaired=p.confirmed&&!correction?correctMath(u,value):undefined
    if(u.initial&&!u.initialSource)u.initialSource=u.source
    if(u.folio&&value!==u.source)releaseFolio(p,u.no)
    const mirror=u.keep||u.sourceFallback===true||
      (u.sourceFallback===undefined&&p.mode==='reflow'&&u.target===u.source)
    u.source=value;u.sourceVersion++
    if(repaired!==undefined){if(u.target!==repaired){u.target=repaired;u.targetVersion++}}
    else if(mirror){u.target=value;u.targetVersion++}
    else if(u.target)u.sourceChanged=true
    delete u.importedTokens
  }else{
    if(u.target!==value){u.target=value;u.targetVersion++}
    u.sourceFallback=false
    delete u.priorDraft
    delete u.sourceChanged
  }
  u.version++
  delete u.suggestion
  for(const n of p.notes){
    if(n.state!=='open'||!n.ids.includes(u.id))continue
    if(resolved.includes(n.id)){
      if(n.ids.length===1){n.state='closed';n.reason='已处理';continue}
      n.reason='跨段批注已有一段调整，请核对其余段落'
    }else n.reason='关联段落已修改，请核对原批注与新稿'
    n.state='unbound'
    n.candidates=[...n.ids]
    for(const other of p.units)if(other.suggestion?.feedback.includes(n.id))delete other.suggestion
  }
}
export class Records{
  readonly db:DatabaseSync
  readonly root:string
  recover?:(p:RecordState)=>OriginalPages|undefined
  constructor(db:DatabaseSync,root:string){
    this.db=db;this.root=join(root,'flows')
    db.exec(`
      CREATE TABLE IF NOT EXISTS flow_projects(id TEXT PRIMARY KEY,revision INTEGER,updated INTEGER,
        card TEXT,payload TEXT,units TEXT,notes TEXT);
      CREATE TABLE IF NOT EXISTS flow_sources(id TEXT PRIMARY KEY,book TEXT,originals TEXT);
      CREATE TABLE IF NOT EXISTS flow_events(project TEXT,revision INTEGER,payload TEXT);
      CREATE INDEX IF NOT EXISTS flow_order ON flow_events(project,revision);
      CREATE TABLE IF NOT EXISTS flow_reviews(project TEXT,proposal TEXT,hash TEXT,revision INTEGER,
        payload TEXT,decision TEXT,decided INTEGER,PRIMARY KEY(project,proposal));
      CREATE INDEX IF NOT EXISTS flow_reviewer ON flow_reviews(project,revision);
      CREATE TABLE IF NOT EXISTS flow_receipts(project TEXT,operation TEXT,stamp TEXT,PRIMARY KEY(project,operation));
      CREATE TABLE IF NOT EXISTS flow_readings(project TEXT,id TEXT PRIMARY KEY,payload TEXT);
      CREATE TABLE IF NOT EXISTS flow_submissions(project TEXT,id TEXT,stamp TEXT,PRIMARY KEY(project,id));
    `)
    for(const row of db.prepare("SELECT id FROM flow_projects WHERE json_extract(payload,'$.run.status')='running'").all()){
      const p=this.get(String(row.id))
      p.run!.unknown=true
      p.run!.status='interrupted';p.run!.message='宿主中断，已完成的批次已保留。'
      this.save(p,[{event:'任务中断',details:p.run!.message}])
    }
  }
  directory(id:string){return folder(join(folder(this.root),id))}
  // Older cards omitted this flag or always returned false in professional
  // mode. Derive it once per saved revision without rewriting a project.
  private readonly legacyInitial=new Map<string,boolean>()
  list(live=false):Card[]{
    const cards=this.db.prepare("SELECT card,json_extract(payload,'$.sourceId') AS sourceId,json_extract(payload,'$.sample') AS sample,"+
      "json_type(payload,'$.run.scope.pages') AS trial FROM flow_projects ORDER BY updated DESC").all()
      .map(x=>{
        const {initialCheck,...rest}=JSON.parse(String(x.card))
        const row={...rest,sourceId:x.sourceId||undefined,sample:!!x.sample} as Card
        if(x.trial||row.sample||row.mode==='reflow'||!row.total||row.total!==row.ready)row.initialComplete=false
        else if(initialCheck!==1){
          const key=row.id+'-'+row.revision
          if(!this.legacyInitial.has(key)){
            const saved=this.db.prepare('SELECT units FROM flow_projects WHERE id=? AND revision=?').get(row.id,row.revision)
            const units:Unit[]=saved?JSON.parse(String(saved.units)):[]
            this.legacyInitial.set(key,units.length===row.total&&completedInitial(units))
          }
          row.initialComplete=this.legacyInitial.get(key)
        }
        return row
      })
    if(!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='design_jobs'").get())return cards
    const states=this.db.prepare(`SELECT json_extract(payload,'$.input.source.id') AS book,
      json_extract(payload,'$.input.source.revision') AS rev,json_extract(payload,'$.input.source.purpose') AS purpose,state,updated,json_type(payload,'$.ai.layout') AS styled
      FROM design_jobs WHERE json_extract(payload,'$.input.source.kind')='flow'
      AND json_extract(payload,'$.input.source.purpose') IN ('initial','direct','final','reading','trial') ORDER BY updated ASC,rowid ASC`).all()
    const latest=new Map(states.map(s=>[s.book,s]))
    // A later edit, failed retry or trial must not hide an earlier full publication.
    const published=new Set(states.filter(s=>s.state==='done'&&s.purpose!=='trial').map(s=>s.book))
    for(const c of cards){
      if(!c.sample&&published.has(c.id))c.hasProduct=true
      const job=latest.get(c.id)
      if(!job||job.rev!==c.revision||live&&c.mode!=='pro'&&job.state==='done'&&!job.styled)continue
      c.active=job.state==='running'
      c.updated=Math.max(c.updated,Number(job.updated))
      c.status=c.active?'排版中':job.state==='done'?job.purpose==='trial'?'试译可读':'可下载':'排版未完成'
    }
    return cards
  }
  load(id:string):RecordState|undefined{
    const row=this.db.prepare('SELECT p.*,s.book FROM flow_projects p JOIN flow_sources s USING(id) WHERE p.id=?').get(id)
    if(!row)return
    const p:RecordState={...JSON.parse(String(row.payload)),book:JSON.parse(String(row.book)),
      units:JSON.parse(String(row.units)),notes:JSON.parse(String(row.notes))}
    // Native PDF extraction builds blocks per physical page. Old external
    // imports may have lost page spans. Restore only a matching original,
    // and never change the projection of an existing reading edition.
    if(p.sourceId)p.book.structure_rules.page_spans=1
    if(p.book.structure_rules.page_spans!==1){
      if(p.mode==='quick'&&!p.originalPages&&!p.notes.length&&!p.readings.length&&
        p.units.some(u=>!u.keep&&!u.target))p.originalPages=this.recover?.(p)
      if(p.originalPages)restorePages(p.book,p.units,p.originalPages)
      else if(p.origin.startsWith('AiNiee')||p.origin==='工作台缓存')p.book.metadata.preserveTitle=true
    }
    // Legacy jobs misclassified the explicit max-tokens finish as a lost receipt.
    if(p.run?.status==='failed'&&p.run.message.endsWith('模型输出达到上限，本批未写入。')){
      p.run.unknown=false
      p.run.message='上次回复被截断。已保留完整译段，继续时只处理未完成的部分。'
    }
    // Early reflow records copied source text into target with no provenance flag.
    // Keep ambiguous lines available as drafts, never promote them to a translation.
    for(const u of p.units){
      if(u.keep||u.sourceFallback!==undefined||!u.target||u.target!==u.source)continue
      if(p.mode==='reflow'&&!u.initial){
        u.sourceFallback=true
        u.priorDraft??=u.target
      }else u.sourceFallback=false
    }
    // Reading a frozen legacy edition must not change its projection or cache.
    return p
  }
  get(id:string){
    const p=this.load(id)
    ensure(p,'MISSING','找不到这本书的工作记录。')
    return p
  }
  sheetCount(id:string){
    return Number(this.db.prepare('SELECT count(*) AS n FROM flow_reviews WHERE project=?').get(id)!.n)
  }
  private entry(p:RecordState,r:Record<string,unknown>){
    const data=JSON.parse(String(r.payload)) as SheetEvidence
    const u=p.units[data.no-1]
    ensure(u?.id===data.unit,'STALE','审校表与书稿位置不符。')
    const decision=r.decision?JSON.parse(String(r.decision)) as SheetDecision:undefined
    const {source,target,initial,sourceVersion,targetVersion,version}=u
    const row:SheetEntry={...data,decision,revision:Number(r.revision),decidedAt:r.decided?Number(r.decided):undefined,
      current:{source,target,initial,sourceVersion,targetVersion,version},
      state:decision?decision.applied?'applied':'rejected':u.suggestion?.hash===r.hash?'proposed':'stale'}
    return row
  }
  reviewEntry(p:RecordState,proposal:string){
    const record=this.db.prepare('SELECT * FROM flow_reviews WHERE project=? AND proposal=?').get(p.id,proposal)
    ensure(record,'MISSING','未找到这条校润记录。')
    return this.entry(p,record)
  }
  *reviews(p:RecordState){
    const query=this.db.prepare('SELECT * FROM flow_reviews WHERE project=? ORDER BY rowid')
    for(const r of query.iterate(p.id))yield this.entry(p,r)
  }
  sheet(p:RecordState,offset:number){
    const all=this.db.prepare('SELECT * FROM flow_reviews WHERE project=? ORDER BY rowid ASC LIMIT 24 OFFSET ?').all(p.id,offset)
    const rows:SheetEntry[]=[]
    let size=0
    for(const r of all){
      const row=this.entry(p,r)
      size+=JSON.stringify(row).length
      if(rows.length&&size>135000)break
      rows.push(row)
    }
    return {count:this.sheetCount(p.id),rows}
  }
  history(id:string,offset:number){
    const count=Number(this.db.prepare('SELECT count(*) AS n FROM flow_events WHERE project=?').get(id)!.n)
    const rows:Audit[]=this.db.prepare('SELECT payload FROM flow_events WHERE project=? ORDER BY rowid DESC LIMIT 12 OFFSET ?')
      .all(id,offset).map(x=>JSON.parse(String(x.payload)))
    return {count,rows}
  }
  reading(id:string,key:string){
    const r=this.db.prepare('SELECT payload FROM flow_readings WHERE project=? AND id=?').get(id,key)
    ensure(r,'READING','阅读版不存在或与项目不一致。')
    return JSON.parse(String(r.payload)) as Reading
  }
  submitted(project:string,id:string,stamp:string){
    const saved=this.db.prepare('SELECT stamp FROM flow_submissions WHERE project=? AND id=?').get(project,id)
    ensure(!saved||saved.stamp===stamp,'REUSE','同一提交编号出现不同的批注内容。')
    return !!saved
  }
  repeat(op:{id:string,op:string}){
    const r=this.db.prepare('SELECT stamp FROM flow_receipts WHERE project=? AND operation=?').get(op.id,op.op)
    ensure(!r||r.stamp===fingerprint(op),'REUSE','请求编号已绑定其他内容。')
    return !!r
  }
  private receipts(project:string,op?:{op:string},submission?:{id:string,stamp:string}){
    if(submission&&!this.submitted(project,submission.id,submission.stamp))
      this.db.prepare('INSERT INTO flow_submissions VALUES(?,?,?)').run(project,submission.id,submission.stamp)
    if(op)this.db.prepare('INSERT INTO flow_receipts VALUES(?,?,?)').run(project,op.op,fingerprint(op))
  }
  // Identical entries may be delivered in a new envelope. Register both
  // identities without changing the checked manuscript or its exports.
  acknowledge(op:Action<'import'>,submission?:{id:string,stamp:string}){
    const {db}=this
    db.exec('BEGIN IMMEDIATE')
    try{
      const current=db.prepare('SELECT revision FROM flow_projects WHERE id=?').get(op.id)
      ensure(current?.revision===op.revision,'STALE','项目版本已变动，请刷新。')
      if(!this.repeat(op))this.receipts(op.id,op,submission)
      db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  save(p:RecordState,events:Event[],op?:{op:string},extra?:{reading?:Reading,submission?:{id:string,stamp:string}}){
    const {db}=this
    db.exec('BEGIN IMMEDIATE')
    try{
      const rev=p.revision
      p.revision++;p.updated=Date.now()
      const {book,units,notes,...metadata}=p
      if(!rev){
        db.prepare('INSERT INTO flow_sources VALUES(?,?,?)').run(p.id,JSON.stringify(book),JSON.stringify(units))
        db.prepare('INSERT INTO flow_projects VALUES(?,?,?,?,?,?,?)').run(p.id,p.revision,p.updated,
          savedCard(p),JSON.stringify(metadata),JSON.stringify(units),JSON.stringify(notes))
      }else{
        const result=db.prepare('UPDATE flow_projects SET revision=?,updated=?,card=?,payload=?,units=?,notes=? WHERE id=? AND revision=?')
          .run(p.revision,p.updated,savedCard(p),JSON.stringify(metadata),JSON.stringify(units),JSON.stringify(notes),p.id,rev)
        ensure(result.changes===1,'STALE','项目版本已变动，请刷新。')
      }
      for(const {review,decision,...e} of events){
        db.prepare('INSERT INTO flow_events VALUES(?,?,?)').run(p.id,p.revision,
          JSON.stringify({...e,revision:p.revision,date:p.updated}))
        if(review)db.prepare('INSERT INTO flow_reviews VALUES(?,?,?,?,?,NULL,NULL)')
          .run(p.id,review.suggestion.id,review.suggestion.hash,p.revision,JSON.stringify(review))
        if(decision){
          const changed=db.prepare('UPDATE flow_reviews SET decision=?,decided=? WHERE project=? AND proposal=? AND hash=? AND decision IS NULL')
            .run(JSON.stringify(decision),p.revision,p.id,decision.proposal,decision.hash)
          ensure(changed.changes===1,'STALE','审校记录不存在或已经处理，未应用修改。')
        }
      }
      if(extra?.reading)db.prepare('INSERT INTO flow_readings VALUES(?,?,?)')
        .run(p.id,extra.reading.package_id,JSON.stringify(extra.reading))
      this.receipts(p.id,op,extra?.submission)
      db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
  }
}
