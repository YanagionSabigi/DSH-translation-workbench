import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {reviewSnapshot} from './workspace.ts'
import type {ReviewRow,SourcePassage,AuditMissingItem,AuditSummary,AuditUnexpectedChange} from '../../contracts/review-round.ts'
import {repairAuditPrompt} from '../../contracts/round-instructions.ts'

export type ApprovedDecisionItem={
  id:string
  target_id?:string
  location:string
  baseline?:string
  before:string
  final:string
  context?:string
  decision?:'keep'|'accept'|'edit'
}
export type PublishedDecisionFile={
  profile?:string
  round?:number
  basis?:string
  basis_sha256?:string
  source?:string
  source_sha256?:string
  items:ApprovedDecisionItem[]
}

const SOURCE_FIELDS=['source','source_text','src'] as const
const TARGET_FIELDS=['target','target_text','translation','translated','translated_text','dst','zh'] as const
const CONTAINER_KEYS=['segments','items','entries','blocks','paragraphs'] as const

function sha256Bytes(input:Buffer|string):string{
  return createHash('sha256').update(typeof input==='string'?Buffer.from(input,'utf8'):input).digest('hex')
}

function normalizeLf(s:string):string{
  return s.replace(/\r\n/g,'\n')
}

function cleanUnitLabel(prefix:string,rawId:string,fallback:string):string{
  const safe=rawId.replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069<>\x60]/g,' ').replace(/\s+/g,' ').trim().slice(0,96)
  return prefix+(safe||fallback)
}

const originOf=(item:ApprovedDecisionItem)=>normalizeLf(item.baseline??item.before)
type Edit={item:ApprovedDecisionItem,start:number,end:number,origin:string,final:string}
const missing=(item:ApprovedDecisionItem,reason:string):AuditMissingItem=>({
  id:item.id,location:item.location,before:originOf(item),expected:item.final,reason,
})

// Search from the next character, not the end of the match. "aa" occurs twice in "aaa".
function position(text:string,needle:string){
  const start=text.indexOf(needle)
  if(start<0||!needle)return -1
  return text.indexOf(needle,start+1)<0?start:-2
}
function locate(text:string,origin:string,context?:string){
  const start=position(text,origin)
  if(start!==-2)return start
  const ctx=normalizeLf(context??'').trim()
  const anchor=position(text,ctx)
  if(anchor<0)return -2
  const inside=position(ctx,origin)
  if(inside>=0)return anchor+inside
  if(inside===-2)return -2
  // A unique neighbouring sentence can identify a paragraph. It must also
  // identify exactly one occurrence within it. Never guess by distance.
  const boundary=/\n[ \t]*\n+/g
  let from=0,previous=0,to=text.length,after=text.length
  for(const hit of text.matchAll(boundary)){
    if(hit.index<anchor){previous=from;from=hit.index+hit[0].length;continue}
    if(to===text.length)to=hit.index
    else{after=hit.index;break}
  }
  const same=position(text.slice(from,to),origin)
  if(same>=0)return from+same
  if(same===-2)return -2
  const adjacent=position(text.slice(previous,after),origin)
  return adjacent<0?-2:previous+adjacent
}

// Resolve every decision against the untouched basis. Earlier choices cannot
// make a later ambiguous passage unique or provide the text for a second edit.
function planText(text:string,items:ApprovedDecisionItem[]){
  const spans:Edit[]=[],failures:AuditMissingItem[]=[]
  for(const item of items){
    const origin=originOf(item),final=normalizeLf(item.final)
    const start=origin.trim()?locate(text,origin,item.context):-1
    if(!final.trim())failures.push(missing(item,'目标文字为空'))
    else if(start===-1)failures.push(missing(item,'底稿中找不到获准替换的原句'))
    else if(start===-2)failures.push(missing(item,'原句重复且上下文无法唯一定位'))
    else spans.push({item,start,end:start+origin.length,origin,final})
  }
  spans.sort((a,b)=>a.start-b.start)
  const conflicts=new Set<Edit>()
  let furthest:Edit|undefined
  for(const span of spans){
    if(furthest&&span.start<furthest.end){conflicts.add(furthest);conflicts.add(span)}
    if(!furthest||span.end>furthest.end)furthest=span
  }
  for(const span of conflicts)failures.push(missing(span.item,'与其他决定的原句范围重叠'))
  return {edits:spans.filter(span=>!conflicts.has(span)),failures}
}
function renderEdits(text:string,edits:Edit[]){
  let cursor=0,out=''
  for(const e of edits){
    out+=text.slice(cursor,e.start)+e.final
    cursor=e.end
  }
  return out+text.slice(cursor)
}
function reject(issue:AuditMissingItem):LocalApplyResult{
  return {ok:false,reason:'条目 '+issue.id+'（'+issue.location+'）'+issue.reason+'，请核实原句与上下文。'}
}

function splitParagraphs(normText:string):string[]{
  return normText.split(/\n[ \t]*\n+/).map(p=>p.trim()).filter(Boolean)
}

/** Deterministic LCS alignment over paragraph strings to pinpoint modified, missing (truncated), or added blocks. */
function diffParagraphs(expected:string[],actual:string[],contexts:string[]):AuditUnexpectedChange[]{
  const n=expected.length,m=actual.length
  // Fast prefix & suffix trim so large books with few edits stay O(k)
  let start=0
  while(start<n&&start<m&&expected[start]===actual[start])start++
  let endExp=n-1,endAct=m-1
  while(endExp>=start&&endAct>=start&&expected[endExp]===actual[endAct]){endExp--;endAct--}
  const expMid=expected.slice(start,endExp+1)
  const actMid=actual.slice(start,endAct+1)
  if(!expMid.length&&!actMid.length)return []

  const en=expMid.length,am=actMid.length
  // Bounded DP table; if hundreds of paragraphs diverged, align greedily by hash map
  const pairs:Array<{e?:number,a?:number}>=[]
  if(en&&am&&en*am<=250000){
    const dp=Array.from({length:en+1},()=>new Int32Array(am+1))
    for(let i=en-1;i>=0;i--){
      for(let j=am-1;j>=0;j--){
        dp[i][j]=expMid[i]===actMid[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1])
      }
    }
    let i=0,j=0
    while(i<en||j<am){
      if(i<en&&j<am&&expMid[i]===actMid[j]){i++;j++}
      else if(i<en&&(j===am||dp[i+1][j]>=dp[i][j+1])){pairs.push({e:i});i++}
      else{pairs.push({a:j});j++}
    }
  }else{
    const maxLen=Math.max(en,am)
    for(let k=0;k<maxLen;k++){
      if(k<en&&k<am&&expMid[k]===actMid[k])continue
      if(k<en)pairs.push({e:k})
      if(k<am)pairs.push({a:k})
    }
  }

  // Coalesce adjacent removed+added into 'modified'
  const changes:AuditUnexpectedChange[]=[]
  let idx=0
  while(idx<pairs.length){
    const cur=pairs[idx]
    const nxt=pairs[idx+1]
    if(cur.e!==undefined&&nxt?.a!==undefined){
      const expText=expMid[cur.e]
      const actText=actMid[nxt.a]
      const paraNo=start+cur.e+1
      const touchedCtx=contexts.some(c=>c&&(expText.includes(c)&&!actText.includes(c)))
      changes.push({
        kind:'modified',
        location:'第 '+paraNo+' 段',
        expected:expText.slice(0,400),
        actual:actText.slice(0,400),
        reason:touchedCtx?'模型擅自改动或吞并了上下文旁文（context）':'计划外文字润色或删改',
      })
      idx+=2
      continue
    }
    if(cur.e!==undefined){
      const paraNo=start+cur.e+1
      const isTail=start+cur.e>=Math.max(0,n-3)&&endExp===n-1
      changes.push({
        kind:'missing',
        location:'第 '+paraNo+' 段',
        expected:expMid[cur.e].slice(0,400),
        actual:'',
        reason:isTail?'末尾段落缺失（疑似模型输出截断漏段）':'未授权删段',
      })
    }else if(cur.a!==undefined){
      const paraNo=start+cur.a+1
      changes.push({
        kind:'added',
        location:'修订稿第 '+paraNo+' 段',
        expected:'',
        actual:actMid[cur.a].slice(0,400),
        reason:'模型插入了计划外段落或说明文字',
      })
    }
    idx++
  }
  return changes
}

type CacheUnit={
  unitId:string
  label:string
  sourceText?:string
  position?:{rows:unknown[],index:number}
  getText:()=>string
  setText:(val:string)=>void
}

function sourceOf(row:unknown){
  if(!row||typeof row!=='object'||Array.isArray(row))return
  const rec=row as Record<string,unknown>
  const key=SOURCE_FIELDS.find(f=>typeof rec[f]==='string')
  if(key)return String(rec[key])
}

function extractCacheUnits(root:unknown,native=false){
  const units:CacheUnit[]=[],seen=new Set<string>()
  let reason=''
  const unique=(id:string,label:string)=>{
    if(!id.trim())reason='缓存中有空白单元编号。'
    if(seen.has(id))reason=label+' 编号重复，请核对原文件。'
    seen.add(id)
    return !reason
  }
  const visitRow=(row:unknown,fallbackId:string,position?:CacheUnit['position'])=>{
    if(!row||typeof row!=='object'||Array.isArray(row))return
    const rec=row as Record<string,unknown>
    const rawId=native?rec.id??fallbackId:rec.segment_id??rec.id??rec.key??rec.unit_id??fallbackId
    if(typeof rawId!=='string'&&!Number.isSafeInteger(rawId)){reason='缓存中有无效的单元编号。';return}
    const unitId=String(rawId),label=cleanUnitLabel('单元 ',unitId,fallbackId)
    // Even an untranslated row reserves its ID. It cannot hide a collision.
    if(!unique(unitId,label))return
    const field=TARGET_FIELDS.find(f=>typeof rec[f]==='string')
    if(!field)return
    units.push({unitId,label,position,sourceText:sourceOf(row),getText:()=>String(rec[field]),setText:val=>{rec[field]=val}})
  }
  const visitLists=(obj:Record<string,unknown>,prefix='')=>{
    for(const k of CONTAINER_KEYS){
      const rows=obj[k]
      if(Array.isArray(rows))rows.forEach((row,i)=>visitRow(row,prefix+(i+1),{rows,index:i}))
    }
  }
  if(Array.isArray(root))root.forEach((row,i)=>visitRow(row,String(i+1),{rows:root,index:i}))
  else if(root&&typeof root==='object'){
    const obj=root as Record<string,unknown>
    if(Array.isArray(obj.chapters))obj.chapters.forEach((ch,i)=>{
      if(ch&&typeof ch==='object')visitLists(ch as Record<string,unknown>,'c'+(i+1)+'-')
    })
    visitLists(obj)
    // Recognize a single bilingual row before considering dictionary keys.
    // Otherwise an untrusted target_id such as "source" could edit its original.
    if(!seen.size&&[...SOURCE_FIELDS,...TARGET_FIELDS].some(k=>Object.hasOwn(obj,k)))visitRow(obj,'1')
    // Dictionary caches can mix raw translations and structured units.
    const entries=Object.entries(obj)
    if(!seen.size&&entries.every(([,v])=>typeof v==='string'||(v&&typeof v==='object'&&!Array.isArray(v)))){
      for(const [k,v] of entries){
        if(typeof v==='string'){
          const label=cleanUnitLabel('键 ',k,String(units.length+1))
          if(unique(k,label))units.push({unitId:k,label,getText:()=>String(obj[k]),setText:val=>{obj[k]=val}})
        }else visitRow(v,k)
      }
    }
  }
  return {units,reason}
}

// Compare the input decimal with the value JSON.stringify would emit.
// Ignore notation (1.2300 and 123e-2 are equal), never round an identifier.
function decimal(raw:string){
  const [mantissa,power='0']=raw.toLowerCase().split('e')
  const [whole,fraction='']=mantissa.replace(/^-/,'').split('.')
  const digits=(whole+fraction).replace(/^0+/,'')
  if(!digits)return '0'
  let end=digits.length
  while(digits[end-1]==='0')end--
  return digits.slice(0,end)+'e'+(Number(power)-fraction.length+digits.length-end)
}

// JSON.parse retains only the last copy of each key and rounds numbers.
// Inspect each literal in the validated stream before using the parsed object.
function cacheProblem(json:string){
  const stack:Set<string>[]=[]
  const tokens=/("(?:[^"\\]|\\.)*")\s*(:?)|[{}]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  for(const [token,literal,colon] of json.matchAll(tokens)){
    if(token==='{')stack.push(new Set())
    else if(token==='}')stack.pop()
    else if(colon){
      const keys=stack.at(-1)!,key=JSON.parse(literal) as string
      if(keys.has(key))return 'JSON 对象中有重复的键，请核对原文件。'
      keys.add(key)
    }else if(!literal){
      const value=Number(token)
      if(!Number.isFinite(value)||Object.is(value,-0)||(Number.isInteger(value)&&!Number.isSafeInteger(value))||
          (String(value)!==token&&decimal(token)!==decimal(String(value))))
        return '含无法无损读写的数字。请核对原始值，将长编号另存为字符串后再审校。'
    }
  }
}

function readCache(json:string){
  let parsed:unknown
  try{parsed=JSON.parse(json)}catch{return {reason:'不是合法的 JSON。'}}
  const problem=cacheProblem(json)
  if(problem)return {reason:problem}
  let snapshot:ReturnType<typeof reviewSnapshot>
  try{snapshot=reviewSnapshot(parsed)}catch{return {reason:'工作台快照结构或校验值不符，请从原项目重新保存。'}}
  const {units,reason}=extractCacheUnits(snapshot?.items??parsed,!!snapshot)
  if(reason)return {reason}
  if(!units.length)return {reason:'无法识别为双语段落或键值缓存，请核对文件格式与译文字段。'}
  const byId=new Map(units.map(unit=>[unit.unitId,unit]))
  return {parsed,units,byId,snapshot}
}
type Cache=Extract<ReturnType<typeof readCache>,{units:CacheUnit[]}>

/** Used to display older, exact bilingual editions. Never search by similar wording. */
export function sourcePassages(json:string,rows:ReviewRow[]){
  const cache=readCache(json)
  if(!cache.units)return
  const source=(text?:string)=>{
    return text?.trim()&&text.length<=4000&&!text.includes('\0')?text:undefined
  }
  const found:Record<string,SourcePassage>={}
  for(const row of rows){
    if(row.passage)continue
    const unit=cache.byId.get(row.target_id)
    if(!unit||normalizeLf(unit.getText())!==normalizeLf(row.baseline))continue
    const text=source(unit.sourceText)
    if(!text)continue
    // Use the original array, never the filtered set of editable translations.
    // A dictionary or a different chapter does not establish adjacency.
    const at=unit.position
    const before=at&&source(sourceOf(at.rows[at.index-1]))
    const after=at&&source(sourceOf(at.rows[at.index+1]))
    found[row.id]={text,before,after}
  }
  return Object.keys(found).length?found:undefined
}

// The parsed basis is a private in-memory copy. Replay only after locating
// every item in the untouched units, for both local application and audit.
function planCache({units,byId,snapshot}:Cache,items:ApprovedDecisionItem[]){
  const groups=new Map<CacheUnit,ApprovedDecisionItem[]>()
  const failures:AuditMissingItem[]=[],edits=new Map<CacheUnit,Edit[]>()
  for(const item of items){
    let unit=byId.get(item.target_id??item.id)
    if(!unit&&item.target_id===undefined){
      // Older callers may omit the target. Only a unique source unit can qualify.
      const hits=units.filter(u=>normalizeLf(u.getText()).includes(originOf(item)))
      if(hits.length===1)unit=hits[0]
    }
    if(!unit){failures.push(missing(item,'底稿中找不到唯一的目标单元'));continue}
    const group=groups.get(unit)??[]
    group.push(item)
    groups.set(unit,group)
  }
  for(const [unit,group] of groups){
    const text=normalizeLf(unit.getText())
    const plan=planText(text,group)
    failures.push(...plan.failures)
    edits.set(unit,plan.edits)
    if(plan.edits.some(e=>e.origin!==e.final))unit.setText(renderEdits(text,plan.edits))
  }
  const problem=failures.length?undefined:snapshot?.finish()
  return {edits,failures,problem}
}

function isJsonFile(name:string):boolean{
  return /\.json$/i.test(name)
}

export type LocalApplyResult={
  ok:true
  content:string
  appliedCount:number
  keptCount:number
}|{
  ok:false
  reason:string
}

/** Deterministically apply human-approved decisions in-memory without calling an AI model. Fails closed on any ambiguity. */
export function applyDecisionsLocally(options:{
  basisRaw:Buffer|string
  basisName:string
  decision:PublishedDecisionFile
}):LocalApplyResult{
  const {basisRaw,basisName,decision}=options
  const rawBuf=typeof basisRaw==='string'?Buffer.from(basisRaw,'utf8'):basisRaw
  if(!decision.basis||!decision.basis_sha256){
    return {ok:false,reason:'审校决定缺少可校验的底稿路径（basis）或 SHA-256 摘要（basis_sha256），请走会话应用提示词核实底稿。'}
  }
  const actualSha=sha256Bytes(rawBuf)
  if(actualSha.toLowerCase()!==decision.basis_sha256.toLowerCase()){
    return {ok:false,reason:'原底稿文件已发生变动（SHA-256 与审校决定不一致），已拒绝本机写入。'}
  }
  if(!/\.(?:md|txt|tex|json)$/i.test(basisName)){
    return {ok:false,reason:'原底稿不是纯文本或标准 cache.json 格式，请使用应用提示词由会话处理排版结构。'}
  }
  let basisText:string
  try{basisText=new TextDecoder('utf-8',{fatal:true}).decode(rawBuf)}
  catch{return {ok:false,reason:'原底稿不是合法的 UTF-8 文本。'}}

  if(!decision.items.length){
    return {ok:false,reason:'审校决定中没有可应用的已批准条目。'}
  }

  if(isJsonFile(basisName)){
    const cache=readCache(basisText)
    if(!cache.units)return {ok:false,reason:'底稿'+cache.reason}
    const {edits,failures,problem}=planCache(cache,decision.items)
    if(problem)return {ok:false,reason:problem}
    if(failures.length)return reject(failures[0])
    let appliedCount=0,keptCount=0
    for(const group of edits.values())for(const e of group){
      if(e.origin===e.final)keptCount++
      else appliedCount++
    }
    return {ok:true,content:JSON.stringify(cache.parsed,null,2)+'\n',appliedCount,keptCount}
  }

  // Plain UTF-8 text (.md / .txt / .tex)
  const hasBom=rawBuf.subarray(0,3).equals(Buffer.from([0xef,0xbb,0xbf]))
  const normBasis=normalizeLf(basisText)
  const {edits,failures}=planText(normBasis,decision.items)
  if(failures.length)return reject(failures[0])
  const keptCount=edits.filter(e=>e.origin===e.final).length
  const output=renderEdits(normBasis,edits)
  const content=(hasBom?'\uFEFF':'')+(basisText.includes('\r\n')?output.replace(/\n/g,'\r\n'):output)
  return {ok:true,content,appliedCount:edits.length-keptCount,keptCount}
}

/** Deterministically audit a model-produced (or locally generated) revision against basis and 审校决定.json. */
export function auditAppliedRevision(options:{
  basisRaw:Buffer|string
  basisPath:string
  candidateRaw:Buffer|string
  candidatePath:string
  candidateName:string
  decisionPath:string
  decision:PublishedDecisionFile
}):AuditSummary{
  const {basisRaw,basisPath,candidateRaw,candidatePath,candidateName,decisionPath,decision}=options
  const basisBuf=typeof basisRaw==='string'?Buffer.from(basisRaw,'utf8'):basisRaw
  const candBuf=typeof candidateRaw==='string'?Buffer.from(candidateRaw,'utf8'):candidateRaw
  const actualSha=sha256Bytes(basisBuf)
  const basisMatched=!!decision.basis_sha256&&actualSha===decision.basis_sha256.toLowerCase()

  const missingItems:AuditMissingItem[]=[]
  const unexpectedChanges:AuditUnexpectedChange[]=[]
  let appliedCount=0,keptCount=0
  const result=(exact:boolean):AuditSummary=>{
    const ok=basisMatched&&exact&&decision.items.length>0&&!missingItems.length&&!unexpectedChanges.length
    const summary:AuditSummary={ok,candidatePath,candidateName,basisPath,basisMatched,
      totalDecisions:decision.items.length,appliedCount,keptCount,missingItems,unexpectedChanges}
    if(!ok)summary.repairPrompt=repairAuditPrompt(decisionPath,summary)
    return summary
  }
  const invalid=(reason:string)=>{
    unexpectedChanges.push({kind:'modified',location:'文件整体',expected:'',actual:'',reason})
    return result(false)
  }
  let basisText:string,candText:string
  try{
    const decoder=new TextDecoder('utf-8',{fatal:true})
    basisText=decoder.decode(basisBuf)
    candText=decoder.decode(candBuf)
  }catch{return invalid('底稿或修订稿不是有效的 UTF-8 文本。')}

  if(isJsonFile(basisPath)||isJsonFile(candidateName)){
    if(!isJsonFile(basisPath)||!isJsonFile(candidateName))return invalid('底稿与修订稿必须同时是 JSON 缓存。')
    const basis=readCache(basisText),candidate=readCache(candText)
    if(!basis.units)return invalid('底稿'+basis.reason)
    if(!candidate.units)return invalid('修订稿'+candidate.reason)
    const {edits,failures,problem}=planCache(basis,decision.items)
    if(problem)return invalid(problem)
    missingItems.push(...failures)
    for(const u of basis.units){
      const exp=u.getText(),candUnit=candidate.byId.get(u.unitId)
      const act=candUnit?.getText()
      for(const e of edits.get(u)??[]){
        if(exp!==act)missingItems.push(missing(e.item,'指定单元的译文与逐项应用决定后的结果不一致'))
        else if(e.origin===e.final)keptCount++
        else appliedCount++
      }
      if(!candUnit||act===undefined){
        unexpectedChanges.push({kind:'missing',location:u.label,expected:exp.slice(0,400),actual:'',reason:'单元缺失（疑似模型输出截断漏段）'})
        continue
      }
      if(u.sourceText!==candUnit.sourceText){
        unexpectedChanges.push({kind:'modified',location:u.label+'（原文）',expected:u.sourceText?.slice(0,300)??'（缺失）',actual:candUnit.sourceText?.slice(0,300)??'（缺失）',reason:'原文字段缺失、新增或内容有变'})
      }
      if(exp!==act){
        unexpectedChanges.push({kind:'modified',location:u.label,expected:exp.slice(0,400),actual:act.slice(0,400),reason:'计划外改动或擅自润色未批准单元'})
      }
    }
    for(const cu of candidate.units){
      if(!basis.byId.has(cu.unitId)){
        unexpectedChanges.push({kind:'added',location:cu.label,expected:'',actual:cu.getText().slice(0,400),reason:'新增了底稿中不存在的单元'})
      }
    }
    // Compare the full projected document as well. This catches reordered
    // arrays, renamed fields and edits outside the recognized translations.
    const exact=isDeepStrictEqual(basis.parsed,candidate.parsed)
    if(!exact&&!unexpectedChanges.length)return invalid('缓存单元顺序、字段或其他未授权内容发生了变化。')
    return result(exact)
  }

  // Plain-text deterministic audit
  const source=normalizeLf(basisText),actual=normalizeLf(candText)
  const {edits,failures}=planText(source,decision.items)
  missingItems.push(...failures)
  const expected=renderEdits(source,edits)
  const exact=expected===actual
  const matched:Edit[]=[]
  // The paragraph checks below only explain a mismatch. They never certify a revision.
  const actualParas=exact?[]:actual.split(/\n[ \t]*\n+/)
  let paragraph=0,cursor=0
  for(const e of edits){
    if(!exact){
      paragraph+=source.slice(cursor,e.start).split(/\n[ \t]*\n+/).length-1
      cursor=e.start
      const para=actualParas[paragraph]??''
      if(!para.includes(e.final)||(e.origin!==e.final&&
          (actual===source||(!e.final.includes(e.origin)&&para.includes(e.origin))))){
        missingItems.push(missing(e.item,'在对应段落中未能核实该决定'))
        continue
      }
    }
    matched.push(e)
    if(e.origin===e.final)keptCount++
    else appliedCount++
  }
  if(!exact){
    const forDiff=renderEdits(source,matched)
    const contexts=decision.items.map(item=>normalizeLf(item.context??'').trim()).filter(Boolean)
    for(const change of diffParagraphs(splitParagraphs(forDiff),splitParagraphs(actual),contexts))unexpectedChanges.push(change)
    if(!unexpectedChanges.length&&forDiff!==actual)
      unexpectedChanges.push({kind:'modified',location:'正文',expected:'',actual:'',reason:'段落间隔或首尾空白发生变化'})
  }
  return result(exact)
}
