import {randomUUID} from 'node:crypto'
import type {Action,Term,TermContext} from '../../contracts/flow.ts'
import {ensure} from '../../contracts/index.ts'
import {nameTarget} from '../../contracts/rules.ts'
import {fingerprint} from '../state.ts'
import {vocabulary} from './sample.ts'
import {clearSuggestions,type RecordState,type Event} from './record.ts'

export function recommended(p:RecordState):Term[]{
  return p.terms.map(t=>t.state==='pending'?{...t,state:t.target?'approved':'ignored'}:t)
}
export function termSummary(p:RecordState){
  const terms=recommended(p)
  return {total:terms.length,adopted:terms.filter(t=>t.state==='approved').length,
    names:terms.filter(t=>t.kind==='name').length,conflicts:terms.filter(t=>p.alternatives?.[t.id]?.some(v=>v!==t.target)).length,
    digest:fingerprint({id:p.id,revision:p.revision,terms})}
}
const common=new Set('with from that then once have were will there they before after chapter preface said this them when many what only which where every into through some such those these both about other same their during than over first under because would should could might between another your while'.split(' '))
function clip(s:string,term:string){
  const pos=Math.max(0,s.indexOf(term)-34)
  return s.slice(pos,pos+125).toWellFormed()
}
export function contexts(p:RecordState,terms=p.terms,units=p.units):TermContext[]{
  return terms.map(t=>{
    const hits=units.filter(u=>u.source.includes(t.source))
    const u=hits[0]
    return {...t,reason:p.origins?.[t.id],example:u?clip(u.source,t.source):'',hit:u?.id||'',page:u?.page||0,count:hits.length,
      alternatives:p.alternatives?.[t.id]?.filter(v=>v!==t.target)}
  })
}
export function vocabularyPage(p:RecordState,req:Action<'vocabulary'>){
  const q=req.query?.trim().toLowerCase()
  const units=req.chapter?p.units.filter(u=>u.chapter===req.chapter):p.units
  const rows=p.terms.filter(t=>(!req.kind||t.kind===req.kind)&&
    (!q||t.source.toLowerCase().includes(q)||t.target.toLowerCase().includes(q))&&
    (!req.filter||t.state===req.filter||req.filter==='alternative'&&p.alternatives?.[t.id]?.some(v=>v!==t.target)||
      req.filter==='missing'&&!t.target)&&(!req.chapter||units.some(u=>u.source.includes(t.source))))
  return {count:rows.length,rows:contexts(p,rows.slice(req.offset,req.offset+32),units)}
}
export function mergeTerms(p:RecordState,incoming:Pick<Term,'source'|'target'|'kind'>[],origin='模型推荐'){
  const seen=new Map(p.terms.map(x=>[x.source,x]))
  const origins=p.origins??={}
  let added=0
  for(const row of incoming){
    const known=seen.get(row.source)
    if(known){
      if(known.state==='pending'&&row.target&&(!known.target||origin==='模型推荐'&&
        known.target===known.source&&p.origins?.[known.id]==='本地候选')){
        known.target=row.target;known.kind=row.kind;added++
        origins[known.id]=origin
      }else if(row.target&&known.target!==row.target){
        const variants=(p.alternatives??={})[known.id]??=[]
        if(!variants.includes(row.target))variants.push(row.target)
      }
      continue
    }
    ensure(p.terms.length<100000,'SIZE','词表已满，请先导出词表并分卷处理。')
    const entry:Term={...row,id:randomUUID(),state:'pending'}
    origins[entry.id]=origin
    p.terms.push(entry)
    seen.set(row.source,entry);added++
  }
  if(added){p.locked=false;clearSuggestions(p)}
  return added
}
export function extract(p:RecordState,heuristics=true){
  ensure(p.confirmed&&p.mode!=='reflow','SOURCE','请先确认源文。')
  const count=new Map<string,{kind:Term['kind'],source:string,target:string,score:number,n:number}>()
  function add(source:string,kind:Term['kind'],target='',score=0){
    const s=source.trim()
    if(!s||s.length>96||/[<>\x00-\x1f⟦⟧]/.test(s))return
    const found=count.get(s)
    if(found){found.n++;return}
    count.set(s,{kind,source:s,target,score,n:1})
  }
  const rules=p.details.settings.rules
  for(const person of rules.people)if(p.units.some(u=>u.source.includes(person.source)))
    add(person.source,'name',nameTarget(person,rules.mode),5000)
  // A live quick run should never present repeated common words and title
  // case fragments from the local scanner as if the agent had selected them.
  if(heuristics)for(const unit of p.units){
    if(unit.keep)continue
    const source=unit.source.replace(/https?:\/\/\S+|⟦[^⟧]+⟧/g,' ')
    if(p.sample)for(const [s,t] of Object.entries(vocabulary))if(source.includes(s))
      add(s,/^[A-Z]/.test(s)?'name':'term',t,1000)
    for(const m of source.matchAll(/\b[A-Z][\p{Ll}’'-]{1,26}(?: (?:[A-Z]\.|[A-Z][\p{Ll}’'-]{1,26})){1,3}\b/gu))
      if(!common.has(m[0].split(' ')[0].toLowerCase()))add(m[0],'name','',80)
    for(const m of source.matchAll(/(?:[\p{Script=Han}]{1,8}·){1,4}[\p{Script=Han}]{1,8}/gu))add(m[0],'name','',80)
    for(const m of source.matchAll(/(?:“|「|《)([\p{L}\p{N}·\- ]{2,28})(?:”|」|》)/gu))add(m[1],'term','',30)
    for(const m of source.matchAll(/\b[A-Z][A-Z0-9-]{1,14}\b/g))add(m[0],'term',m[0],18)
    for(const m of source.matchAll(/\b[a-z][a-z-]{4,32}\b/g))if(!common.has(m[0]))add(m[0],'term')
    for(const m of source.matchAll(/\p{Script=Han}{2,6}(?:定律|模型|学派|效应|理论|原理|方程|定理|主义|工程|学说|系数|算法)/gu))
      add(m[0],'term',m[0],20)
  }
  const incoming=[...count.values()].filter(x=>x.score||x.n>=2)
    .sort((a,b)=>(b.score+b.n)-(a.score+a.n))
    .map(({source,target,kind})=>({source,target,kind}))
  const n=mergeTerms(p,incoming,'本地候选')
  return {event:'提取候选',details:'新增 '+n+' 条，尚未进入正式词表。'}
}
export function decideTerms(p:RecordState,{terms,lock}:Action<'terms'>):Event[]{
  ensure(p.mode!=='reflow'&&p.confirmed,'SOURCE','请先核对源文。')
  ensure(!(p.mode==='quick'&&p.locked&&p.units.some(u=>!u.target)),'FROZEN','初翻期间沿用本次词表，完成后可在校润前调整。')
  const existing=new Map(p.terms.map(t=>[t.id,t]))
  ensure(new Set(terms.map(t=>t.id)).size===terms.length&&new Set(terms.map(t=>t.source)).size===terms.length,
    'DUPLICATE','原词或编号有重复。')
  const retained=new Set(terms.map(t=>t.id))
  ensure(p.terms.every(t=>retained.has(t.id)),'MISSING','不可静默移除已有词条，请设为不采用。')
  const events:Event[]=[]
  for(const t of terms){
    const old=existing.get(t.id)
    ensure(!old||old.source===t.source,'IDENTITY','修改原词请新增词条，并停用旧项。')
    ensure(t.state!=='approved'||t.target,'NAME','请为采用的词条填写译法，或明确保留原词。')
    ensure(!lock||t.state!=='pending','PENDING','请逐项处理待审的术语和人名。')
    if(old&&old.kind===t.kind&&old.target===t.target&&old.state===t.state)continue
    const match=p.units.filter(u=>u.source.includes(t.source))
    ensure(match.length>0||!!old,'TERM','新增词条必须能在本书中定位。')
    const person=p.details.settings.rules.people.find(a=>a.source===t.source)
    if(person&&t.state==='approved'&&t.target!==t.source)ensure(nameTarget(person,p.details.settings.rules.mode)===t.target,
      'CONFLICT','词表和人名规则的译名不一致，请先统一「'+t.source+'」。')
    if(!old||old.target!==t.target||old.kind!==t.kind){
      const origins=p.origins??={}
      origins[t.id]='人工指定'
      if(old?.target&&old.target!==t.target){
        const variants=(p.alternatives??={})[t.id]??=[]
        if(!variants.includes(old.target))variants.push(old.target)
      }
    }
    events.push({
      event:'词条审核',details:t.source+' · '+({approved:'采用',ignored:'不采用',pending:'待审'})[t.state]+
        ' · 影响 '+match.length+' 处，现译不变',before:old?.target??'',after:t.target})
  }
  if(events.length||p.locked!==lock){
    clearSuggestions(p)
    p.terms=terms
    if(lock)p.glossaryVersion++
    p.locked=lock
  }
  events.push({event:lock?'锁定词表':'保存词表',details:'版本 '+p.glossaryVersion+' · 已采用 '+
    p.terms.filter(t=>t.state==='approved').length+' 条'})
  return events
}
