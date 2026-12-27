import type {Material} from '../../contracts/book-material.ts'
import {vocabulary as parseTerms,type Entry as SourceEntry} from '../../contracts/vocabulary.ts'
export {type Dispute} from '../../contracts/vocabulary.ts'
export type Entry=SourceEntry&{labels:string}

// The bundled glossaries use D. Display the reference translation and
// the form used in prose separately. Do not infer a person's system by script.
function previewReference(terms:Entry[]){
  const names=new Map<string,string>()
  for(const term of terms)if(term.kind==='name'){
    const source=term.original||term.source
    const name=term.nameSystem==='other'?term.latin:
      term.nameSystem==='latin'||term.nameSystem==='han'&&/\p{Script=Han}/u.test(source)?source:''
    if(name)names.set(term.id,name)
    const hint=name?'D 模式正文用 '+name:'D 模式暂留原文，姓名体系或写法待核实'
    term.labels=[hint,term.labels].filter(Boolean).join('\n')
  }
  for(const term of terms){
    if(term.recognition.length){
      term.labels=['仅供识别　'+term.recognition.join('、'),term.labels].filter(Boolean).join('\n')
      term.aliases=term.aliases.split('、').filter(alias=>!term.recognition.includes(alias)).join('、')
    }
    if(term.derived.length)term.labels=['派生形式　'+term.derived.join('、'),term.labels].filter(Boolean).join('\n')
    if(term.keepSource)term.labels=['正文保留原文',term.labels].filter(Boolean).join('\n')
    if(!term.template||term.target)continue
    const rendered=term.template.replace(/<<person:([^<>]+)>>/g,(token,id)=>names.get(id)??token)
    if(!rendered.includes('<<'))term.target=rendered
    term.labels=[term.target?'冠名术语，按 D 模式预览':'冠名术语，人名待核实',term.labels].filter(Boolean).join('\n')
  }
}

// Presentation labels are searchable, but must not become glossary notes or review rationales.
export function vocabulary(text:string,name:string,builtin=false){
  const parsed=parseTerms(text,name)
  const terms=parsed.terms.map(t=>({...t,labels:''}))
  if(builtin)previewReference(terms)
  for(const term of terms){
    const {category,sense,expansion}=term.scope
    const labels=[category&&'领域　'+category,sense&&'义项　'+sense,expansion&&'全称　'+expansion].filter(Boolean)
    if(labels.length)term.labels=[labels.join(' · '),term.labels].filter(Boolean).join('\n')
  }
  return {...parsed,terms}
}

// Files arrive newest first. A quick translation may be named 初翻-<version>.json.
// When a chat keeps a same-named working copy, open the project's published
// file by default. Both files remain selectable. Never collapse different editions.
export function preferredTerms(files:Material[]){
  const usable=files.filter(v=>v.size>3&&!/(?:分歧|报告|说明|冲突|日志|校验|audit|summary|dispute|report|readme)/i.test(v.name))
  const latest=usable[0]
  if(!latest)return files.find(v=>v.size>3)??files[0]
  const main=usable.find(f=>f.path.endsWith('/本项目术语表/'+latest.name))
  const family=(f:Material)=>f.path.replace(/\.[^.]+$/,'')
  const edition=family(main??latest)
  const companions=usable.filter(f=>family(f)===edition)
  return companions.find(v=>/\.json$/i.test(v.name))??companions.find(v=>/\.(?:jsonl|ndjson)$/i.test(v.name))??companions[0]
}
export const kindNames:Record<string,string>={term:'术语',name:'人名',person:'人名',abbr:'缩写',keep:'不译',
  place:'地名',event:'事件',alias:'别名',title:'标题',organization:'机构'}
export const levels:Record<string,string>={high:'高',medium:'中',low:'低'}
export const stateNames:Record<string,string>={pending:'待核对',candidate:'候选',adopted:'采用',accepted:'采用',rejected:'未采用',approved:'采用',proposed:'候选',ignored:'不替换'}
