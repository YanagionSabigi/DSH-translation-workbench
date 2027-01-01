import {existsSync} from 'node:fs'
import {dirname,extname,join} from 'node:path'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {diagnoseFindings,parseVisualChecklist} from '../../contracts/findings.ts'
import {imageLimit,type ChecklistDiagnosis} from '../../contracts/book-material.ts'
import {visualInventoryLimit,type VisualRow,type VisualState} from '../../contracts/visual-review.ts'
import {displayExpression} from '../../math/notation.ts'
import {digest,readPart} from '../files.ts'
import {fingerprint} from '../state.ts'
import {checkedText,describe,scan,visualInputs,type Local,type Home} from './materials.ts'
import {child} from './shelf.ts'
import {checkVector,drawingLimit} from './visual-vector.ts'
import {readStructure,visitBook,visitMarkdown,type Occurrence,type Visit,type Translations} from './visual-document.ts'
import {revision,type Origin,type Readback} from './visual-origin.ts'

export type Evidence=Local&{sha:string}
export type Inventory=Pick<VisualState,'rows'|'coverage'|'skipped'|'badIndices'|'duplicateIds'|'source'>&{
  sha:string,scope:string,files:Map<string,Evidence>,render?:(visit:Visit,readback?:Readback)=>{name:string,text:string,origin:Origin},
  formulaContexts?:Map<string,string>,captionChecks?:Map<string,(caption:string)=>void>,formulaParents?:Set<string>,
}
export const visualSourceLimit=96*1024**2
const auxiliary=/报告|核查|说明|日志|清单|待核实事项|audit|report|summary|readme|^notice(?:[_. -]|$)/i
function candidates(home:Home){
  const {entries,truncated}=scan(home,{includeProofs:false})
  const files=entries.filter(({item})=>item.group==='issues'||['work','product'].includes(item.group)&&
    (/^(book|cache|书稿|结构稿)(?:-修订-.+)?\.json$/i.test(item.name)||/\.md$/i.test(item.name)&&!auxiliary.test(item.name)))
  const inputs=visualInputs(home)
  for(const input of inputs)if(!files.some(f=>f.path===input.path)&&
    (!/\.md$/i.test(input.item.name)||!auxiliary.test(input.item.name)))files.push(input)
  return {files,truncated,entries,inputs}
}
function checkListSource(text:string,key:string,diagnose?:string):boolean|ChecklistDiagnosis{
  try{parseVisualChecklist(text);return true}catch{
    // Only the requested, version-checked checklist may supply a repair hint.
    // The draft lists up to 20 examples. Never stream a large manuscript to the panel.
    if(key!==diagnose)return false
    try{
      const {badIndices,duplicateIds}=diagnoseFindings(text)
      return {key,badIndices:badIndices.slice(0,20),duplicateIds:duplicateIds.slice(0,20)}
    }catch{return {key,badIndices:[],duplicateIds:[]}}
  }
}
function supportedSource(home:Home,file:Local,registered?:(key:string)=>boolean,diagnose?:string){
  try{
    const {text}=checkedText(home,file,visualSourceLimit)
    if(file.item.group==='issues')return checkListSource(text,file.item.key,diagnose)
    if(/\.json$/i.test(file.item.name))readStructure(JSON.parse(text))
    else{
      let found=false
      visitMarkdown(text,()=>{found=true;return undefined})
      // An approved removal can leave a valid manuscript with only prose.
      return found||!!registered?.(file.item.key)
    }
    return true
  }catch{return false}
}
export function visualSources(home:Home,registered?:(key:string)=>boolean,diagnose?:string){
  const {files,truncated}=candidates(home)
  let diagnosis:ChecklistDiagnosis|undefined
  const supported=files.filter(file=>{
    const result=supportedSource(home,file,registered,diagnose)
    if(typeof result==='boolean')return result
    diagnosis=result
    return false
  })
  return {files:supported,truncated,diagnosis}
}
export function evidence(home:Home,path:string,expected?:string):Evidence{
  const file=describe(home,path,'proof')
  ensure(file.item.size>8&&file.item.size<=imageLimit,'IMAGE','请使用 16 MiB 以内的原图。')
  let sha:string
  if(/\.svg$/i.test(path)){
    const result=checkedText(home,file,drawingLimit)
    checkVector(result.text)
    sha=result.sha
  }else{
    const header=readPart(file.path,0,8).toString('hex')
    ensure(/\.png$/i.test(path)?header==='89504e470d0a1a0a':/\.jpe?g$/i.test(path)&&header.startsWith('ffd8ff'),
      'IMAGE','原图应为 PNG、JPEG 或静态 SVG。')
    sha=digest(path,file.item.size)
  }
  ensure((!expected||expected===sha)&&describe(home,path,'proof').item.key===file.item.key,'STALE','图片已变化，请刷新并重新核对。')
  return {...file,sha}
}

function resolvePicture(home:Home,base:string,path:string,sha?:string){
  // Only the selected manuscript's media trees are addressable. Even a book
  // with valid-looking IDs cannot point at a sibling save, URL or user file.
  const parts=path.replaceAll('\\','/').replace(/^\.\//,'').split('/')
  if(parts.length<2||parts.length>10||!/^(media|assets|images)$/i.test(parts[0])||
    !/\.(png|jpe?g|svg)$/i.test(parts.at(-1)!)||parts.some(p=>!p||p.startsWith('.')||/[. ]$|[<>:"|?*\x00-\x1f]/.test(p)))return
  // evidence() verifies every parent, the canonical path and the file.
  return evidence(home,join(base,...parts),sha)
}
function flags(row:Occurrence,missing:boolean){
  const messages=new Set<string>()
  if(row.reason)messages.add(row.reason)
  if(row.editIssue)messages.add(row.editIssue)
  if(missing)messages.add('原图缺失、无法读取或与记录不符')
  if(row.kind==='image'){
    if(/污渍|页眉|页脚|装饰|花纹|水印|扫描噪声|stain|ornament|header|footer|watermark/i.test(row.quote+' '+row.caption))
      messages.add('疑似污渍、页眉页脚或装饰花纹')
  }else{
    if(/\\(?:mathtt|texttt|tt)\b/.test(row.quote))messages.add('公式使用打字机体')
    if(!row.quote.trim())messages.add('缺少公式源码')
    else if(row.syntax!=='typst'&&!displayExpression(row.quote))messages.add('公式括号或定界符可疑')
  }
  return Array.from(messages).join(' · ')
}

export function visualInventory(home:Home,key:string,origin?:Origin):Inventory{
  const all=candidates(home)
  const file=all.files.find(f=>f.item.key===key)
  if(!file){
    const rejected=[...all.entries,...all.inputs].some(f=>f.item.key===key)
    if(rejected)throw new WorkbenchError('INPUT','所选文件不是可读取的图文底稿。请提供结构稿、工作台缓存、Markdown 或格式完整的图文核查清单。')
  }
  ensure(file,'STALE','图文底稿已变化，请刷新后重新选择。')
  const {text,sha}=checkedText(home,file,visualSourceLimit),source=file.item,dir=dirname(file.path)
  const rows:VisualRow[]=[],files=new Map<string,Evidence>(),formulaContexts=new Map<string,string>()
  const captionChecks=new Map<string,(caption:string)=>void>(),formulaParents=new Set<string>()
  let coverage:Inventory['coverage']='structure',render:Inventory['render']
  let skipped=0,badIndices:number[]=[],duplicateIds:string[]=[]
  const shared=new Map<string,Evidence|undefined>(),pageUses=new Map<string,VisualRow[]>()
  if(source.group==='issues'){
    let parsed:ReturnType<typeof parseVisualChecklist>
    try{parsed=parseVisualChecklist(text)}
    catch(error){
      const hint=error instanceof Error&&error.message.startsWith('清单')?error.message:'无法读取核查清单'
      throw new WorkbenchError('INPUT',hint+'。请让会话修复清单的格式和编号，或重新生成全书清单。')
    }
    ;({coverage,skipped,badIndices,duplicateIds}=parsed)
    for(const {row,n} of parsed.rows){
      let original:Evidence|undefined
      try{
        const evidenceDir=child(dir,'证据')
        for(const ext of ['png','jpg','jpeg']){
          const path=join(evidenceDir,row.id+'.'+ext)
          if(existsSync(path)){original=evidence(home,path);break}
        }
      }catch{/* Missing or redirected evidence is shown explicitly on the affected item. */}
      const missing=!original&&(row.kind==='image'||!row.quote.trim())
      const extra=flags({...row,reason:''},missing)
      if(original)files.set(row.id,original)
      rows.push({...row,n,missing,original:original?.item,suspect:row.suspect||!!extra,
        reason:[row.reason,extra].filter(Boolean).join(' · ')})
    }
  }else{
    let parent:string|undefined
    const collect:Visit=item=>{
      ensure(rows.length<visualInventoryLimit,'SIZE','图文条目过多，请按章审校。')
      const n=origin?.numbers[rows.length]??rows.length+1
      const id=(item.kind==='image'?'img-':'eq-')+String(n).padStart(4,'0')
      const path=item.source?.path
      let media:Evidence|undefined
      if(path){
        const ref=JSON.stringify([path,item.source?.sha256])
        if(!shared.has(ref)){
          try{shared.set(ref,resolvePicture(home,dir,path,item.source?.sha256))}
          catch{shared.set(ref,undefined)}
        }
        media=shared.get(ref)
      }
      const missing=!media&&(item.kind==='image'||!!path),reason=flags(item,missing)
      const row:VisualRow={id,n,kind:item.kind,caption:item.caption,quote:item.quote,
        page:item.page,location:item.location,display:item.display,original:media?.item,missing,editIssue:item.editIssue,
        replacementIssue:item.replacementIssue,
        syntax:item.kind==='formula'?'tex':undefined,reason,suggestion:'',suspect:!!item.suspect||!!reason}
      if(item.checkRestoredCaption)captionChecks.set(id,item.checkRestoredCaption)
      // The walker visits inline caption runs immediately after their figure.
      // Joining runs before parsing can hide a formula after a URL or code.
      if(!item.captionPart)parent=item.kind==='image'?id:undefined
      else if(parent&&item.kind==='formula')formulaParents.add(parent)
      if(item.kind==='formula'&&item.context&&item.context!==item.quote&&item.context.length<=600)
        formulaContexts.set(id,item.context)
      if(item.current_translation)row.current_translation=item.current_translation
      if(item.previous_translation)row.previous_translation=item.previous_translation
      const before=origin?.previous[n]
      if(before!==undefined&&item.context){
        row.current_translation=item.context
        if(before)row.previous_translation=before
      }
      if(media){
        files.set(id,media)
        if(item.kind==='image'){
          const group=pageUses.get(media.sha)??[]
          group.push(row);pageUses.set(media.sha,group)
        }
      }
      rows.push(row)
      return undefined
    }
    if(extname(source.name).toLowerCase()==='.md'){
      coverage='markdown'
      visitMarkdown(text,collect)
      ensure(rows.length||origin,'INPUT','这份 Markdown 不含可核对的图片或公式，请另选图文底稿。')
      render=(visit,readback)=>{
        const review=revision(rows,visit,origin,true)
        const draft=visitMarkdown(text,review.apply)
        ensure(draft.trim(),'INPUT','移除图片后没有可另存的正文，请保留内容或恢复为文字。')
        return {name:'图文修订稿.md',text:draft,origin:review.verify(check=>visitMarkdown(draft,check),readback)}
      }
    }else{
      let raw:unknown
      try{raw=JSON.parse(text)}catch{throw new WorkbenchError('INPUT','结构稿不是有效的 JSON，请核对所选底稿。')}
      const translations:Translations=new WeakMap()
      const book=readStructure(raw,translations)
      visitBook(book,collect,translations)
      render=(visit,readback)=>{
        const review=revision(rows,visit,origin,false)
        visitBook(book,review.apply,translations)
        const draft=JSON.stringify(book,null,2)
        ensure(Buffer.byteLength(draft)<=visualSourceLimit,'SIZE','修订稿过大，请按章审校。')
        let copy:ReturnType<typeof readStructure>
        try{copy=readStructure(JSON.parse(draft))}
        catch{throw new WorkbenchError('BOOK','修订稿未通过结构校验，请检查正文、表格、章名和图注的长度。原稿未变。')}
        return {name:'book.json',text:draft,origin:review.verify(check=>visitBook(copy,check),readback)}
      }
    }
    ensure(!origin||origin.numbers.length===rows.length,'STALE','图文副本的条目已变化，请重新核对底稿。')
    for(const group of pageUses.values()){
      if(new Set(group.map(r=>r.page).filter(Boolean)).size<3)continue
      for(const row of group){
        row.reason=[row.reason,'同一图像在多页重复，检查是否为页饰'].filter(Boolean).join(' · ')
        row.suspect=true
      }
    }
  }
  const scope=fingerprint([home.dir,home.scope,key,sha,Array.from(files,([id,media])=>[id,media.sha])])
  return {rows,source,sha,scope,coverage,files,render,formulaContexts,captionChecks,formulaParents,skipped,badIndices,duplicateIds}
}
