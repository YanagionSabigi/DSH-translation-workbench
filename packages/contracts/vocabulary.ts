// A declaration inside a model's file can never approve a term.
import {unwrapJsonText} from './review-round.ts'

type Row=Record<string,unknown>
const record=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value)
const raw=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value).trim():''
const line=(value:unknown)=>raw(value).slice(0,4000)
const form=(value:unknown)=>line(record(value)?value.text:value)
const first=(row:Row,names:string[])=>names.map(k=>form(row[k])).find(Boolean)??''
const originals=['source','source_form','original','original_term','term','src','原词','原文','原文术语','原名','源词','术语','英文','外文']
const sources=['source_display',...originals]
const targets=['target','target_form','chinese_translation','translation','translated','dst','suggested_translation','suggested_target',
  '译名','译文','译法','建议译法','推荐译法','建议译名','推荐译名','中文译名','中文译法','参考译法','中文','翻译']
const originalColumns={
  position:['location','位置','出处','page','页码','原文位置','first_occurrence'],
  kind:['kind','type','类型','类别'],
  note:['note','notes','comment','reason','备注','说明','理由','译法说明','basis'],
  state:['state','status','状态'],
  count:['count','frequency','次数','频次','出现次数'],
  priority:['priority','优先级'],
  confidence:['confidence','置信度'],
}
// Freeze the original single-row heuristic for ambiguous flat JSON dictionaries.
// Existing decisions are bound to the exact file and its row order (t1, t2, …).
const rowFields=new Set([...sources,...targets,...Object.values(originalColumns).flat(),'category',
  'id','divergence_id','context','aliases','group','occurrences','pdf_page','chapter','basis','relation','pattern'])
const columns={
  ...originalColumns,
  // Preserve a named note ahead of imported comments and model rationales.
  note:['note','Note','notes','备注',...originalColumns.note.filter(k=>!['note','notes','备注'].includes(k))],
  category:['category','领域','学科'],
  sense:['sense','义项','词义'],
  expansion:['expansion','全称','展开'],
}
const pick=(s:string)=>s.trim().replace(/^\*\*(.*?)\*\*$/,'$1').replace(/^\x60([^\x60]+)\x60$/,'$1').trim()
const list=(v:unknown)=>Array.isArray(v)?v.filter(record):[]
function location(item:Row){
  const position=first(item,columns.position)
  if(position)return position
  const rows=list(item.positions).slice(0,30)
  if(!rows.length)rows.push(item)
  const pages=new Set(rows.map(r=>line(r.pdf_page)).filter(Boolean))
  const chapter=line(rows[0].chapter)
  return [pages.size?'PDF 第 '+[...pages].join('、')+' 页':'',chapter].filter(Boolean).join(' · ')
}
const keyFields=[...sources,...targets,'id','divergence_id',...columns.category,...columns.sense,...columns.expansion,...columns.note]
const tooLong=(v:unknown)=>raw(record(v)?v.text:v).length>4000
const moduleRefPattern=/^预设配置\/翻译模组\/([^\/\\#]+)\/glossary\.locked\.json#([a-zA-Z0-9._-]+)$/
const moduleRefControls=/[\p{Cc}\p{Cf}\u2028\u2029]/u
function moduleReference(item:Row){
  if(!Object.hasOwn(item,'module_ref'))return {}
  if(typeof item.module_ref!=='string')return {invalid:true}
  const value=item.module_ref.trim(),match=moduleRefPattern.exec(value)
  if(value.length>512||moduleRefControls.test(item.module_ref)||!match||match[1].trim()!==match[1]||match[1]==='.'||match[1]==='..')
    return {invalid:true}
  return {value}
}
// Older exports also used category for a row type. Domain labels are
// evidence about the sense, never an identity, a merge key or an approval.
const legacyKinds=new Set(['term','name','person','abbr','keep','place','event','alias','title','organization','术语','人名','缩写','地名','机构'])
function meaning(item:Row,group:string,names?:Map<string,string>){
  const category=first(item,columns.category)
  const kind=first(item,columns.kind)
  const legacy=!kind&&legacyKinds.has(category)
  const rawIds=Array.isArray(item.category_ids)?item.category_ids:raw(item.category_ids).split(/[,，、|]/)
  const ids:string[]=[],labels:string[]=[]
  let length=0
  for(const value of rawIds){
    const id=raw(value)
    if(!id)continue
    const label=names?.get(id)||id
    length+=Math.max(id.length,label.length)+(ids.length?1:0)
    if(length>4000)break
    ids.push(id)
    labels.push(label)
  }
  return {
    kind:kind||(legacy?category:group)||'term',
    scope:{
      category:(!legacy&&category)||labels.join('、')||undefined,
      category_ids:ids.length?ids:undefined,
      sense:first(item,columns.sense)||undefined,
      expansion:first(item,columns.expansion)||undefined,
    },
    overflow:length>4000,
  }
}
function word(item:Row,group:string,candidate:boolean,names?:Map<string,string>){
  const {kind,scope,overflow}=meaning(item,group,names)
  const provenance=moduleReference(item)
  return {
    source:first(item,sources),
    original:first(item,originals),
    // Retain the bounded legacy preview, but never publish its shortened key
    // or translation. This also covers source_form and structured text rows.
    truncated:overflow||provenance.invalid===true||keyFields.some(k=>tooLong(item[k]))||record(item.revision)&&
      (tooLong(item.revision.before)||tooLong(item.revision.baseline)),
    module_ref:provenance.value,
    target:first(item,targets),
    kind,scope,
    // Read-only hints for the built-in glossary. Never copied to a project choice.
    nameSystem:line(item.name_system),latin:form(item.latin_form),
    template:line(item.target_template),keepSource:item.keep_source===true,
    recognition:list(item.aliases).slice(0,30).filter(a=>a.usage==='recognition_only').map(form).filter(Boolean),
    derived:list(item.derived_forms).slice(0,30).map(form).filter(Boolean),
    note:first(item,columns.note),
    state:candidate||item.human_approved===false?'candidate':first(item,columns.state),
    location:location(item),
    count:line(record(item.occurrences)?item.occurrences.total:item.occurrences)||first(item,columns.count),
    priority:first(item,columns.priority),
    confidence:first(item,columns.confidence),
    aliases:Array.isArray(item.aliases)?item.aliases.slice(0,30).map(form).filter(Boolean).join('、'):line(item.aliases),
    id:line(item.id),divergenceId:line(item.divergence_id),
    // Metadata in a copied revision remains evidence, never a submitted choice.
    roundNote:record(item.revision)?{
      noProposal:item.revision.noProposal===true,before:line(item.revision.before),baseline:line(item.revision.baseline),
      question:line(item.revision.question),rationale:line(item.revision.rationale),evidence:line(item.revision.evidence),
      turn:typeof item.revision.turn==='number'?item.revision.turn:1,
    }:undefined,
    context:line(list(item.positions)[0]?.context)||line(item.context),
  }
}
const divergence=(v:Row)=>({
  id:line(v.id),title:line(v.title)||line(v.source)||line(v.issue),
  issue:line(v.issue),approved:line(v.approved),draft:line(v.draft),
  recommendation:line(v.recommendation),decision:line(v.decision),location:location(v),
  priority:line(v.priority),related:Array.isArray(v.related_candidates)?v.related_candidates.map(line).filter(Boolean):[],
})
export type Entry=ReturnType<typeof word>&{dispute?:Dispute,unresolved?:boolean}
export type Dispute=ReturnType<typeof divergence>

export type Terms={terms:Entry[],divergences:Dispute[],skipped:number,round:number,categories?:{id:string,name:string}[]}
// Do not attach another entry's advice when a model reused IDs across fragments.
function linkIssues({terms,divergences}:Terms){
  const forward=new Map<string,Dispute|null>(),back=new Map<string,Dispute|null>()
  const seen=new Set<string>(),duplicates=new Set<string>()
  for(const t of terms)if(t.id){
    if(seen.has(t.id))duplicates.add(t.id)
    seen.add(t.id)
  }
  for(const issue of divergences){
    if(issue.id)forward.set(issue.id,forward.has(issue.id)?null:issue)
    for(const id of new Set(issue.related))back.set(id,back.has(id)?null:issue)
  }
  for(const term of terms){
    if(!term.divergenceId&&!back.has(term.id))continue
    const resolved=term.divergenceId?forward.get(term.divergenceId):!duplicates.has(term.id)&&back.get(term.id)
    if(resolved)term.dispute=resolved
    else term.unresolved=true
  }
}

function add(result:Terms,row:unknown,kind='',candidate=false,names?:Map<string,string>){
  if(record(row)){
    const value=word(row,kind,candidate,names)
    if(value.source){result.terms.push(value);return}
  }
  result.skipped++
}
function structured(result:Terms,value:unknown,allowDictionary:boolean){
  if(Array.isArray(value)){for(const row of value)add(result,row);return}
  if(!record(value)){result.skipped++;return}
  let recognized=false
  const names=new Map<string,string>()
  for(const row of list(value.categories)){
    const id=line(row.id)
    if(id&&!tooLong(row.id))names.set(id,names.has(id)?'':raw(row.name))
  }
  // The declared order and unused categories cannot be inferred from entries.
  if(names.size)result.categories=Array.from(names,([id,name])=>({id,name})).filter(c=>c.name&&!tooLong(c.name))
  for(const [key,kind] of Object.entries({candidates:'term',entries:'term',terms:'term',glossary:'term',items:'term',terminology:'term',
    persons:'name',names:'name',abbreviations:'abbr',non_translate:'keep',候选术语:'term',术语表:'term'})){
    const rows=value[key]
    if(!Array.isArray(rows))continue
    recognized=true
    for(const row of rows)add(result,row,kind,value.human_approved===false||key==='candidates'||key==='候选术语',names)
  }
  if(Array.isArray(value.divergences)){
    recognized=true
    for(const v of list(value.divergences)){
      const issue=divergence(v)
      if(issue.title)result.divergences.push(issue)
    }
  }
  if(recognized)return
  const fields=Object.keys(value)
  // A JSON Lines record is a single row. In a plain dictionary "source",
  // "version" or "type" may themselves be words awaiting translation.
  const single=sources.some(k=>!!form(value[k]))
  const pairs=allowDictionary&&fields.length&&Object.values(value).every(s=>typeof s==='string')
  const onlyColumns=fields.every(k=>rowFields.has(k))
  if(single&&(!pairs||(onlyColumns&&targets.some(k=>Object.hasOwn(value,k))))){
    add(result,value)
    return
  }
  const metadata=Object.hasOwn(value,'status')&&fields.every(k=>/^(status|project|task|type|schema|format|version|metadata|generated_at|note|title|error)$/.test(k))
  if(pairs&&!metadata){
    for(const [source,target] of Object.entries(value))add(result,{source,target})
  }else result.skipped++
}

function json(result:Terms,text:string,lines:boolean){
  let value:unknown
  try{value=JSON.parse(text)}
  catch{
    // Some chats save line-delimited objects with a .json extension.
    for(const raw of text.split(/\r?\n/)){
      if(!raw.trim())continue
      let row:unknown
      try{row=JSON.parse(raw)}catch{result.skipped++;continue}
      structured(result,row,false)
    }
    return
  }
  if(record(value)&&value.profile==='terms'&&Number.isInteger(value.round)&&Number(value.round)>0&&Number(value.round)<=10000)
    result.round=Number(value.round)
  structured(result,value,!lines)
}

// Quoted CSV/TSV may include commas in names, quotes, and multiline notes.
// A bad row must not silently move a translation into the source column.
function delimited(text:string,separator:string){
  const rows:string[][]=[]
  let fields:string[]=[],field='',quoted=false
  for(let i=0;i<=text.length;i++){
    const ch=text[i]
    if(quoted){
      if(ch===undefined)throw Error('词表的引号未闭合。')
      if(ch==='"'&&text[i+1]==='"'){field+='"';i++}
      else if(ch==='"')quoted=false
      else field+=ch
    }else if(ch==='"'&&!field.trim())quoted=true
    else if(ch===separator||ch==='\n'||ch==='\r'||ch===undefined){
      fields.push(field.trim());field=''
      if(ch!==separator){
        if(fields.length>1&&fields.some(Boolean))rows.push(fields)
        fields=[]
      }
    }else field+=ch
  }
  return rows
}

const header=(row:string[])=>row.map(s=>pick(s).toLowerCase())
const named=(h:string[])=>h.some(k=>sources.includes(k))
const fields=(h:string[],cells:string[])=>Object.fromEntries(h.map((k,i)=>[k,cells[i]]))
const cells=(s:string)=>s.trim().replace(/^\||(?<!\\)\|$/g,'').split(/(?<!\\)\|/).map(t=>pick(t.replaceAll('\\|','|')))
const rule=(row:string[])=>row.length>1&&row.every(s=>/^:?-+:?$/.test(s))
function markdown(result:Terms,text:string){
  const lines=text.split(/\r?\n/)
  let titles:string[]|undefined
  for(let i=0;i<lines.length;i++){
    const current=lines[i]
    if(!current.includes('|')){titles=undefined;continue}
    const row=cells(current)
    if(rule(row))continue
    const heading=lines[i+1]?.includes('|')&&rule(cells(lines[i+1]))
    if(!titles||heading){
      const h=header(row)
      titles=named(h)&&h.some(k=>targets.includes(k))?h:undefined
      continue
    }
    if(row.length>titles.length){result.skipped++;continue}
    add(result,fields(titles,row))
  }
}
function table(result:Terms,text:string,name:string){
  const first=text.split(/\r?\n/).find(s=>/[|,\t]/.test(s))
  if(!first)throw Error('未找到可阅读的词表。')
  if(/\.md$/i.test(name)||(!/\.(tsv|csv)$/i.test(name)&&first.includes('|'))){
    markdown(result,text)
    return
  }
  const sep=/\.tsv$/i.test(name)?'\t':/\.csv$/i.test(name)?',':first.includes('\t')?'\t':','
  const rows=delimited(text,sep)
  if(!rows.length)throw Error('未找到可阅读的词表。')
  const titles=header(rows[0])
  const withTitle=named(titles)
  for(const row of rows.slice(Number(withTitle))){
    if(withTitle&&row.length>titles.length){result.skipped++;continue}
    add(result,withTitle?fields(titles,row):{source:row[0],target:row[1],note:row.slice(2).join(' ')})
  }
}
export function vocabulary(text:string,name:string):Terms{
  const result:Terms={terms:[],divergences:[],skipped:0,round:1}
  text=unwrapJsonText(text)
  if(/\.(json|jsonl|ndjson)$/i.test(name))json(result,text,!/\.json$/i.test(name))
  else table(result,text,name)
  if(!result.terms.length&&!result.divergences.length&&(result.skipped||!/\.json$/i.test(name)))
    throw Error('未识别可阅读的词条。')
  linkIssues(result)
  return result
}
