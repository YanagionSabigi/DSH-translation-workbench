import {existsSync} from 'node:fs'
import {dirname,extname,join} from 'node:path'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {parseVisualChecklist} from '../../contracts/findings.ts'
import {imageLimit} from '../../contracts/book-material.ts'
import type {VisualRow,VisualState} from '../../contracts/visual-review.ts'
import {displayExpression} from '../../math/notation.ts'
import {digest,readPart} from '../files.ts'
import {fingerprint} from '../state.ts'
import {checkedText,describe,scan,visualInputs,type Local,type Home} from './materials.ts'
import {child} from './shelf.ts'
import {checkVector,drawingLimit} from './visual-vector.ts'
import {readStructure,visitBook,visitMarkdown,type Occurrence,type Visit} from './visual-document.ts'

export type Evidence=Local&{sha:string}
export type Inventory=Pick<VisualState,'rows'|'coverage'|'skipped'|'badIndices'|'duplicateIds'|'source'>&{
  sha:string,scope:string,files:Map<string,Evidence>,render?:(visit:Visit)=>{name:string,text:string},
}
export const visualSourceLimit=96*1024**2
function supportedSource(home:Home,file:Local){
  try{
    const {text}=checkedText(home,file,visualSourceLimit)
    if(file.item.group==='issues')parseVisualChecklist(text)
    else if(/.json$/i.test(file.item.name))readStructure(JSON.parse(text))
    return true
  }catch{return false}
}
export function visualSources(home:Home){
  const {entries,truncated}=scan(home)
  const files=entries.filter(({item})=>item.group==='issues'||(
    ['work','product'].includes(item.group)&&(
      /^(book|cache|书稿|结构稿)\.json$/i.test(item.name)||
      /\.md$/i.test(item.name)&&!/报告|核查|说明|日志|清单|audit|report|summary|readme/i.test(item.name))))
  for(const input of visualInputs(home))if(!files.some(f=>f.path===input.path))files.push(input)
  return {files:files.filter(file=>supportedSource(home,file)),truncated}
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
  let dir=base
  for(const part of parts.slice(0,-1))dir=child(dir,part)
  return evidence(home,join(dir,parts.at(-1)!),sha)
}
function flags(row:Occurrence,missing:boolean){
  const messages=new Set<string>()
  if(row.reason)messages.add(row.reason)
  if(row.editIssue)messages.add(row.editIssue)
  if(missing)messages.add('原图缺失、无法读取或与记录不符')
  if(row.kind==='image'){
    if(/污渍|页眉|页脚|装饰|花纹|水印|扫描噪声|stain|ornament|header|footer|watermark/i.test(row.quote+' '+row.caption))
      messages.add('疑似污渍、页眉页脚或装饰花纹')
    if(row.display&&!row.caption)messages.add('未找到图注')
  }else{
    if(/\\(?:mathtt|texttt|tt)\b/.test(row.quote))messages.add('公式使用打字机体')
    if(!row.quote.trim())messages.add('缺少公式源码')
    else if(row.syntax!=='typst'&&!displayExpression(row.quote))messages.add('公式括号或定界符可疑')
  }
  return Array.from(messages).join(' · ')
}

export function visualInventory(home:Home,key:string):Inventory{
  const file=visualSources(home).files.find(f=>f.item.key===key)??visualInputs(home).find(f=>f.item.key===key)
  if(!file){
    const rejected=[...scan(home).entries,...visualInputs(home)].some(f=>f.item.key===key)
    if(rejected)throw new WorkbenchError('INPUT','所选文件不是可读取的图文底稿。请提供结构稿、工作台缓存、Markdown 或格式完整的图文核查清单。')
  }
  ensure(file,'STALE','图文底稿已变化，请刷新后重新选择。')
  const {text,sha}=checkedText(home,file,visualSourceLimit),source=file.item,dir=dirname(file.path)
  const rows:VisualRow[]=[],files=new Map<string,Evidence>()
  let coverage:Inventory['coverage']='structure',render:Inventory['render']
  let skipped=0,badIndices:number[]=[],duplicateIds:string[]=[]
  const shared=new Map<string,Evidence|undefined>(),pageUses=new Map<string,VisualRow[]>()
  if(source.group==='issues'){
    let parsed:ReturnType<typeof parseVisualChecklist>
    try{parsed=parseVisualChecklist(text)}
    catch{throw new WorkbenchError('INPUT','无法读取核查清单。请让会话修复清单的格式和编号，或重新生成全书清单。')}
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
    const collect:Visit=item=>{
      const n=rows.length+1
      ensure(n<=100000,'SIZE','图文条目过多，请按章审校。')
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
        syntax:item.kind==='formula'?'tex':undefined,reason,suggestion:'',suspect:!!item.suspect||!!reason}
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
      render=visit=>({name:'图文修订稿.md',text:visitMarkdown(text,visit)})
    }else{
      let raw:unknown
      try{raw=JSON.parse(text)}catch{throw new WorkbenchError('INPUT','结构稿不是有效的 JSON，请核对所选底稿。')}
      const book=readStructure(raw)
      visitBook(book,collect)
      render=visit=>{visitBook(book,visit);return {name:'book.json',text:JSON.stringify(book,null,2)}}
    }
    for(const group of pageUses.values()){
      if(new Set(group.map(r=>r.page).filter(Boolean)).size<3)continue
      for(const row of group){
        row.reason=[row.reason,'同一图像在多页重复，检查是否为页饰'].filter(Boolean).join(' · ')
        row.suspect=true
      }
    }
  }
  const scope=fingerprint([home.dir,home.scope,key,sha,Array.from(files,([id,media])=>[id,media.sha])])
  return {rows,source,sha,scope,coverage,files,render,skipped,badIndices,duplicateIds}
}
