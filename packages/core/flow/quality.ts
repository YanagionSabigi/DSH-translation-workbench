import {formulaPicture,editionDetails,type Notice,type Check,type Report,type Unit} from '../../contracts/flow.ts'
import {protectedTokens,ensure} from '../../contracts/index.ts'
import {notation} from '../../math/notation.ts'
import {readingText} from '../../math/unicode.ts'
import {formatter} from '../rules/format.ts'
import {fingerprint} from '../state.ts'
import {slots} from './document.ts'
import type {RecordState} from './record.ts'

// AiNiee text exports may still contain literal emphasis, interpolation or
// escape markers. Keep them in the same sequence as math and other tokens.
const inlineMarker=/(<\/?(?:i|b|em|strong)>|\{\d+\}|%(?:[1-9]\d*\$)?[sdif](?![A-Za-z])|\\[nrt](?![A-Za-z]))/gu
export function shields(s:string){
  return notation(s).flatMap(p=>'source' in p?[p.source]:
    p.text.split(inlineMarker).flatMap((piece,i)=>i%2?[piece]:protectedTokens(piece)))
}
export function protectedMatch(before:string,after:string){
  const tokens=shields(before),next=shields(after)
  return tokens.length===next.length&&tokens.every((v,i)=>v===next[i])&&
    !/[⟦⟧]/u.test(after.replace(/⟦AT:[^⟦⟧\r\n]+⟧/gu,''))
}
// Only pre-existing numeric/transliteration differences in imported targets
// can be acknowledged as warnings. Never trust an exemption in a cache.
const structural=(s:string)=>shields(s).filter(v=>v!=='α'&&!/^\d+\.\d+$/.test(v))
export function markImported(u:Unit){
  if(!u.target||u.keep||protectedMatch(u.source,u.target))return
  if(fingerprint(structural(u.source))===fingerprint(structural(u.target))&&
    !/[⟦⟧]/u.test(u.target.replace(/⟦AT:[^⟦⟧\r\n]+⟧/gu,'')))u.importedTokens=fingerprint(shields(u.target))
}
function unchanged(u:Unit,value:string){
  return !!u.importedTokens&&u.importedTokens===fingerprint(shields(value))&&
    protectedMatch(u.target,value)&&fingerprint(structural(u.source))===fingerprint(structural(value))
}
function validTarget(u:Unit,value:string){
  return protectedMatch(u.source,value)||unchanged(u,value)
}
const markerError=(u:Unit)=>'第 '+u.no+' 段的公式、网址、占位符或受保护数字与原文不一致。请核对译稿并保留原文标记。'
export function validateReplacement(u:Unit,value:string){
  ensure(validTarget(u,value),'PROTECTED_TOKEN',markerError(u))
}
export type Copy='initial'|'current'|'source'
// Projection only. A temporarily untranslated line must not acquire punctuation,
// name substitutions or completion status just because it was printed.
export function outputUnits(units:Unit[],copy:Copy='current'):Unit[]{
  return units.map(u=>{
    if(u.keep||copy==='source'||(copy==='initial'?!u.initial:u.sourceFallback))
      return {...u,target:u.source,keep:true}
    if(copy==='initial')return {...u,...u.initialVersions,source:u.initialSource??u.source,target:u.initial!}
    return u
  })
}
export function invalidOutput(u:Unit){
  return !u.keep&&!u.sourceFallback&&!!u.target&&!validTarget(u,u.target)
}
export function validateOutput(units:Unit[]){
  for(const u of units)if(invalidOutput(u))ensure(false,'PROTECTED_TOKEN',markerError(u))
}
export function renderedUnits(p:RecordState,units=outputUnits(p.units)){
  const transform=formatter(editionDetails(p.details,p.terms).settings.rules)
  return units.filter(u=>!u.folio||p.details.keepPageNumbers).map(u=>{
    const target=u.keep?u.target:transform(u.target).text
    return {...u,target:u.kind==='verse'?target:readingText(target)}
  })
}
const nums=(s:string)=>(s.normalize('NFKC').match(/[0-9]+(?:\.[0-9]+)?/g)??[]).sort().join('/')
const cut=(s:string)=>s.slice(0,200).toWellFormed()

// Existing workspaces may mix extraction receipts with actual findings.
export function notices(p:RecordState):Notice[]{
  const first=new Map<number,Unit>(),math=new Map<number,string>()
  const rows:Notice[]=p.units.filter(invalidOutput).map(u=>({
    unit:u.id,page:u.page,target:true,formula:false,message:markerError(u)}))
  for(const u of p.units){
    if(!first.has(u.page)||u.kind!=='title'&&first.get(u.page)?.kind==='title')first.set(u.page,u)
    if(u.hasPicture&&u.source===formulaPicture){
      rows.push({page:u.page,unit:u.id,formula:true,
        message:'第 '+u.page+' 页公式暂用原图。可对照原图补录数学式或化学式。'})
    }
    if(!math.has(u.page)&&(u.kind==='formula'||u.kind!=='verse'&&notation(u.source).some(c=>'expression' in c)))
      math.set(u.page,u.id)
  }
  for(const message of p.book.issues){
    if(/^第\s*\d+\s*页(?:使用本地识别，文字和表格待校对|为空白页)。$|^已核对文档编号。$|^已按位置和原文核对 \d+ 个缓存单元，按原策略保留 \d+ 处。$/.test(message))continue
    const page=Number(message.match(/第\s*(\d+)\s*页/)?.[1])||undefined
    const formula=message.includes('公式')
    const unit=page?(formula?math.get(page):first.get(page)?.id):undefined
    if(formula&&page&&/公式缺少可用源码，已保留原图/.test(message))continue
    rows.push({page,unit,formula,message})
  }
  return rows
}

export function checks(p:RecordState,offset=0):Report{
  const all:Check[]=[],totals={error:0,warning:0,change:0}
  function add(level:Check['level'],message:string,u?:Unit,after?:string){
    totals[level]++
    all.push({level,message,no:u?.no,unit:u?.id,source:u?cut(u.source):undefined,before:u?cut(u.target):undefined,after:after&&cut(after)})
  }
  const fields=slots(p.book)
  if(!p.confirmed)add('error','请先核对并确认源文。')
  if(!p.locked&&p.mode!=='reflow')add('error','术语与人名尚未锁定。')
  if(fields.length!==p.units.length||new Set(p.units.map(u=>u.id)).size!==fields.length)
    add('error','书稿结构覆盖不完整。')
  if(p.notes.some(n=>n.state==='open'||n.state==='unbound'))add(p.mode==='pro'?'error':'warning','有阅读反馈尚未处理，可在校润时查看。')
  if(p.run?.status==='running')add('error','仍有模型任务正在运行。')
  for(const item of notices(p)){
    if(!item.target){totals.warning++;all.push({...item,level:'warning'})}
  }
  const format=formatter(editionDetails(p.details,p.terms).settings.rules)
  const locked=p.terms.filter(t=>t.state==='approved')
  let covered=0
  for(const [i,u] of p.units.entries()){
    if(!u.target.trim()){add('error','没有工作译稿。',u);continue}
    covered++
    if(fields[i]?.chapter!==u.chapter)add('error','章节映射不一致。',u)
    if(u.suggestion)add(p.mode==='pro'?'error':'warning','待决定的建议尚未应用，保留当前稿。',u)
    if(u.keep||u.sourceFallback)continue
    const result=format(u.target)
    if(u.sourceChanged)add('warning','核对时修改过原文，请同时核对沿用的译文。',u)
    const prior=!protectedMatch(u.source,result.text)
    if(prior){
      if(unchanged(u,result.text))add('warning','旧稿的小数或 α 写法与原文有差异，已沿用导入时的写法，请核对。',u)
      else add('error','公式、受保护标记、链接或小数不一致。',u)
    }
    if(result.missing.length)add('warning','缺少人名译法 · '+result.missing.join('、').slice(0,120),u)
    if(result.unpaired)add('warning','有引号可能没有成对闭合。',u)
    if(!prior&&nums(result.text)!==nums(u.source))add('warning','请核对数字与单位。',u)
    const gaps=locked.filter(t=>u.source.includes(t.source)&&!result.text.includes(t.target))
    if(gaps.length)add('warning','未找到约定译名 · '+gaps.map(t=>t.target).join('、').slice(0,140),u)
    if(result.text!==u.target)add('change','出版时按规则排印，保留工作稿。',u,result.text)
  }
  const hash=fingerprint({units:p.units.map(u=>[u.id,u.version,u.source,u.target,u.suggestion?.hash]),rules:p.details,
    glossary:p.glossaryVersion,terms:p.terms,warnings:all})
  return {totals,hash,count:all.length,covered,rows:all.slice(offset,offset+30)}
}
