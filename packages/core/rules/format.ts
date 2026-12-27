/** The same deterministic pass drives browser proofs and publication copies. */
import {inlineDollar} from '../../math/notation.ts'
import {nameTarget, type RuleSet, type Person, type NameMode} from '../../contracts/rules.ts'

export function resolveName(p:Person, mode:NameMode) {
  const target=nameTarget(p,mode)
  return {source:p.source,target:target||p.source,missing:!target}
}
export type Match=ReturnType<typeof resolveName>
export type Formatted={text:string,matches:Match[],missing:string[],protectedCount:number,unpaired:boolean}

const full='，。；：？！（）', half=',.;:?!()'
const roman=/[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}\d_]/u
const han=/\p{Script=Han}/u
const digits=/[0-9０-９]/u
const unit=/^(?:kg|mg|g|km|cm|mm|nm|µm|μm|m|ml|mL|L|kHz|MHz|GHz|Hz|kW|W|ms|s|KB|MB|GB|TB|°C|°F|℃|℉|%|％|£|€|¥)(?![A-Za-z])/u
const types='pdf|epub|tex|md|docx?|xlsx?|pptx?|png|jpe?g|gif|tiff?|webp|svg|json|txt|cpp|js|ts|py|css|html?|zip|gz|rar|7z|org|com|net|cn'
const filenames=new RegExp('(?<![\\w.-])(?:[\\w-]+\\.)+(?:'+types.replace(/[a-z]/g,c=>'['+c+c.toUpperCase()+']')+')\\b')
const shield=[
  /⟦AT:[^⟦⟧\n]+⟧/, /```[\s\S]*?```/, /`[^`\n]+`/,
  /\\\([^\n]*?\\\)/, /\\\[[\s\S]*?\\\]/, /\$\$[\s\S]*?\$\$/, /(?<!\S)\$\r?\n[^$]*?\r?\n\$(?!\S)/, inlineDollar,
  /(?:[Hh][Tt][Tt][Pp][Ss]?:\/\/|[Ww]{3}\.)[a-zA-Z0-9._~:/?#@!$&'()*+,;=%-]*[a-zA-Z0-9_~/#=%&*+@-]/,
  /(?:[Dd][Oo][Ii]:\s*)?10\.\d{4,9}\/[-._;()/:a-zA-Z0-9]*[a-zA-Z0-9]/,
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  /(?:[a-zA-Z]:\\|\/)[a-zA-Z0-9_./\\-]+[a-zA-Z0-9]/,
  filenames, /\.{3,}/, /α|🙂/,
  /\b(?:Mr|Ms|Dr|Mrs|Prof|etc|e\.g|i\.e)\./, /\b(?:[A-Z]\.){2,}/,
  /(?<![\d０-９])v?[\d０-９]+(?:[.:,．][\d０-９]+)+/, /\bP\d+[\w-]*/, /\\[A-Za-z]+(?:\{[^{}\n]*\})*/,
].map(p=>p.source).join('|')
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const first=(t:string)=>String.fromCodePoint(t.codePointAt(0)!)
const last=(t:string)=>Array.from(t).at(-1)!
type Atom={s:string,kind:'plain'|'open'|'close'|'end'|'locked'|'math'|'unit'|'name'|'join',gap:string}

function space(a:Atom,b:Atom,r:RuleSet) {
  const left=last(a.s),right=first(b.s)
  const gap=b.gap
  if(right==='、'||left==='、'||(a.kind==='join'||b.kind==='join')) return r.punctuation==='source'?gap:''
  if(r.spacing&&b.kind==='unit'&&digits.test(left))return ''
  if(r.punctuation!=='source') {
    if(a.kind==='open'||b.kind==='close'||b.kind==='end')return ''
    if((a.kind==='end'||a.kind==='close')&&(b.kind==='open'||/[\p{L}\d]/u.test(right)||b.kind==='name'))
      return r.punctuation==='half'?' ':''
    if(b.kind==='open'&&/[\p{L}\d]/u.test(left))return r.punctuation==='half'?' ':''
    if(a.kind==='end'&&(b.kind==='math'||b.kind==='locked'))return r.punctuation==='half'?' ':''
  }
  if(!r.spacing)return gap
  if((han.test(left)&&(roman.test(right)||b.kind==='unit'))||
     (han.test(right)&&(roman.test(left)||a.kind==='unit')))return ' '
  if((a.kind==='math'&&/[\p{L}\d]/u.test(right))||(b.kind==='math'&&/[\p{L}\d]/u.test(left)))return ' '
  if(r.punctuation!=='source' && /^[\p{L}\d]$/u.test(right)&&/^[\p{L}\d]$/u.test(left)&&gap)return ' '
  return gap
}

function lines(s:string,rules:RuleSet,match:RegExp,known:Map<string,Match|null>,out:Formatted) {
  const atoms:Atom[]=[]
  const stack:{type:number,atom:Atom}[]=[]
  let gap=''
  const emit=(s:string,kind:Atom['kind']='plain')=>{
    const atom={s,kind,gap};atoms.push(atom);gap=''
    return atom
  }
  const notation=rules.quotes==='corner'?'「」『』':rules.punctuation==='half'?'"'+'"'+"''":'“”‘’'
  const replace=rules.punctuation!=='source'
  let skip=0
  const matched=s.matchAll(match)
  for (const hit of matched) {
    const i=hit.index
    if(i<skip)continue
    let value=hit[0]
    if(hit[1]) {
      // Keep balanced parentheses inside a URL or DOI. Surrounding prose
      // parentheses are separate tokens and follow the selected typography.
      if(s[i+value.length]===')'&&/^(https?:\/\/|www\.|(?:doi:\s*)?10\.\d{4,9}\/)/i.test(value)) {
        const balance=(value.match(/\(/g)?.length??0)-(value.match(/\)/g)?.length??0)
        for(let n=0;n<balance&&s[i+value.length]===')';n++)value+=')'
        skip=i+value.length
      }
      if(replace&&/^v?[\d０-９]+(?:[.:,．][\d０-９]+)+$/u.test(value))
        value=value.replace(/[０-９]/gu,ch=>String(ch.charCodeAt(0)-65296)).replaceAll('．','.')
      out.protectedCount++
      emit(value,/^(?:\$|\\[([]|⟦AT:math:)/.test(value)?'math':'locked')
      continue
    }
    if(hit[2]) {
      const name=known.get(value)
      if(name) {
        out.matches.push(name)
        if(name.missing&&!out.missing.includes(name.source))out.missing.push(name.source)
      }
      emit(name?.target??value,'name')
      continue
    }
    if(hit[3]) {if(!rules.spacing)gap+=value.slice(0,-hit[3].length);emit(hit[3],'unit');continue}
    if(hit[4]) {gap+=value;continue}
    const left=s[i-1]??'',right=s[i+1]??''
    if(/[“”"'‘’「」『』]/u.test(value)) {
      if(/['’]/u.test(value)&&roman.test(left)&&roman.test(right)){emit(value);continue}
      const type=/['‘’『』]/u.test(value)?2:0
      const top=stack.at(-1)
      const closing=/[”’」』]/u.test(value)||(/['"]/u.test(value)&&top?.type===type)
      if(closing&&top?.type===type) {
        stack.pop()
        const revise=rules.quotes==='corner'||(rules.quotes==='follow'&&replace)
        top.atom.kind='open'
        if(revise)top.atom.s=notation[type]
        emit(revise?notation[type+1]:value,'close')
      } else if(!closing) stack.push({type,atom:emit(value)})
      else {emit(value);out.unpaired=true}
      continue
    }
    const index=Math.max(full.indexOf(value),half.indexOf(value))
    if(index>=0) {
      const form=rules.punctuation==='half'?half:full
      emit(replace?form[index]:value,index<6?'end':index===6?'open':'close')
    } else if(replace&&/[０-９]/.test(value))emit(String(value.charCodeAt(0)-65296))
    else if(replace&&/[【】]/.test(value))emit(value==='【'?'[':']',value==='【'?'open':'close')
    else if(value==='['||value===']')emit(value,value==='['?'open':'close')
    else if(/[–—]/.test(value))emit(value,'join')
    else emit(value)
  }
  if(stack.length)out.unpaired=true
  return atoms.map((b,i)=>(i?space(atoms[i-1],b,rules):b.gap)+b.s).join('')+gap
}

export function formatter(rules:RuleSet) {
  // A literal token can be a source name or a rendered name. In either case
  // consume it once, longest first, before deciding on punctuation and spacing.
  const known=new Map<string,Match|null>()
  for(const p of rules.people){
    const m=resolveName(p,rules.mode)
    known.set(p.source,m)
    if(!known.has(m.target))known.set(m.target,null)
  }
  const names=[...known.keys()].filter(Boolean).sort((a,b)=>b.length-a.length).map(s=>
    (roman.test(first(s))?'(?<!'+roman.source+')':'')+escape(s)+(roman.test(last(s))?'(?!'+roman.source+')':''))
  const units=unit.source.slice(1)
  const pattern=new RegExp('('+shield+')|('+(names.join('|')||'(?!)')+')|'+
    '(?<=[\\d０-９])(?:[ \\t]*)('+units+')|([ \\t]+)|[\\s\\S]','gu')
  return (text:string)=>{
    const out:Formatted={text:'',matches:[],missing:[],protectedCount:0,unpaired:false}
    out.text=lines(text,rules,pattern,known,out)
    return out
  }
}
