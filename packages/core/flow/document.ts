import {randomUUID} from 'node:crypto'
import {copyFileSync,constants,existsSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {z} from 'zod'
import {notation,standaloneBody} from '../../math/notation.ts'
import {ensure} from '../../contracts/index.ts'
import {formulaPicture} from '../../contracts/flow.ts'
import type {Mode,Unit,FlowView} from '../../contracts/flow.ts'
import {digest,readPart} from '../files.ts'
import type {Book,Block,Inline,Asset,PageHints} from '../rules/book.ts'
import {folder,localName,type Bundle,type Uploaded} from './uploads.ts'

const flat=z.string().max(12000).refine(t=>t.isWellFormed()&&!/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(t))
const label=flat.max(800)
const identifier=z.string().min(1).max(180)
const page=z.int().min(1).max(1000000)
const evidence=z.array(z.string().max(240)).optional()
const hints={last_ref_page:page.optional(),page_unknown:z.literal(true).optional()}
// Preserve all physical page evidence, including merged OCR paragraphs.
// A synthetic page 1 for unlocated text is never a selectable PDF page.
function pageEvidence(b:PageHints,refs:string[]|undefined,explicit?:number,asset?:number){
  const values:(number|undefined)[]=[b.page_unknown?undefined:explicit,asset,b.last_ref_page]
  for(const ref of refs??[])values.push(Number(ref.match(/^p(\d{1,7})-/)?.[1]))
  let first=Infinity,last=0
  for(const n of values)if(n&&n>0&&n<=1000000){first=Math.min(first,n);last=Math.max(last,n)}
  return {first:last?first:1,hints:!last?{page_unknown:true as const}:last>first?{last_ref_page:last}:{}}
}
const asset=z.object({page:page.optional(),path:z.string().max(420).optional(),alt:label.optional(),
  sha256:z.string().regex(/^[a-f0-9]{64}$/).optional(),math_source:flat.optional(),
  candidate_tex:flat.optional(),tex_verified:z.boolean().optional()})
const inline=z.object({text:flat.optional(),asset:asset.optional(),note:identifier.optional(),label:label.optional(),
  styles:z.array(z.string().max(40)).max(10).optional()})
const parts=z.array(inline).max(12000)
const span=z.int().min(1).max(100)
const cell=z.union([flat,z.object({inline:parts,header:z.boolean().optional(),rowspan:span.optional(),colspan:span.optional()})])
const block=z.object({kind:z.enum(['paragraph','heading','quote','verse','formula','image','figure','table','table-image']),
  ...hints,page:page.optional(),sources:evidence,level:z.int().min(1).max(6).optional(),inline:parts.default([]),asset:asset.optional(),
  rows:z.array(z.array(cell).min(1).max(500)).max(10000).optional(),column_labels:z.array(label).optional(),
  header_rows:z.int().max(8).optional(),long_cells:z.boolean().optional()})
export const structure=z.object({metadata:z.object({title:label,creator:label.optional().default(''),preserveTitle:z.literal(true).optional()}),
  chapters:z.array(z.object({id:identifier,title:label,title_inline:parts.optional(),
    ...hints,first_page:page.optional(),heading_sources:evidence,blocks:z.array(block)})).min(1).max(6000),
  notes:z.array(z.object({id:identifier,chapter:identifier,label,blocks:z.array(block)})).optional(),
  issues:z.array(z.string().max(1500)).optional()})
type Image=z.infer<typeof asset>
const bad='缓存中的书稿结构不受支持，请选择完整的本插件工作区。'
export function mediaUpload(dir:string,name:string):Uploaded|undefined{
  ensure(/^media\/[a-zA-Z0-9-]+\.(png|jpe?g)$/.test(name),'FILE','无效的媒体路径。')
  const area=join(dir,'media')
  ensure(lstatSync(area).isDirectory(),'FILE','媒体文件夹不可用。')
  const path=join(area,name.slice(6))
  if(!existsSync(path))return
  const size=lstatSync(path).size
  return {path,size,sha256:digest(path,size)}
}
export function normalizeBook(input:unknown,dir:string|null,read:Bundle['read'],stable=false){
  const parsed=structure.safeParse(input)
  ensure(parsed.success,'BOOK',bad)
  const data=parsed.data
  if(stable)ensure(data.chapters.every(c=>c.id.startsWith('c')&&z.uuid().safeParse(c.id.slice(1)).success),'BOOK','章节编号无效。')
  const chapterIds=new Map(data.chapters.map(c=>[c.id,stable?c.id:'c'+randomUUID()]))
  const noteIds=new Map(data.notes?.map(n=>[n.id,'e'+randomUUID()]))
  ensure(chapterIds.size===data.chapters.length&&noteIds.size===(data.notes?.length??0),'BOOK','章节或注释编号重复。')
  const issues=data.issues??[]
  const fmt:FlowView['formats']={formulas:0,figures:0,footnotes:noteIds.size,scans:0}
  let draft=0
  function image(a:Image,icon=false):Asset{
    const name=a.path?.replaceAll('\\','/')
    ensure(name&&localName(name)&&/\.(?:png|jpe?g)$/i.test(name),'RESOURCE','缺少可核查的插图路径。')
    // Read-only comparison with a prior import needs only the slot shape.
    if(dir===null)return {path:'shape-only',alt:a.alt,sha256:a.sha256}
    const f=read(name)
    ensure(f&&f.size>=10&&(!a.sha256||a.sha256===f.sha256),'RESOURCE','缺少原图或图像摘要不一致，请选择包含 media 或原始插图的完整目录。')
    const header=readPart(f.path,0,8).toString('hex')
    const ext=header.startsWith('ffd8ff')?'jpg':header==='89504e470d0a1a0a'?'png':''
    ensure(ext,'RESOURCE','插图只接受 JPEG 和 PNG，不能从书稿加载外部文件。')
    const id='i'+randomUUID(),path='media/'+id+'.'+ext
    const dst=join(folder(join(dir,'media')),id+'.'+ext)
    copyFileSync(f.path,dst,constants.COPYFILE_EXCL)
    ensure(digest(dst,f.size)===f.sha256,'CHANGED','插图在导入时发生变化。')
    fmt.figures++
    return {id,path,sha256:f.sha256,alt:a.alt||'插图',...(icon?{height_em:.9,baseline_em:-.08}:{})}
  }
  function convert(list:z.infer<typeof parts>):Inline[]{
    return list.map(p=>{
      if(p.asset?.math_source)return {text:p.asset.math_source}
      if(p.asset)return {asset:image(p.asset,true)}
      if(p.note){
        const ref=noteIds.get(p.note)
        ensure(ref,'NOTE','找不到引用的注释。')
        return {id:'r'+randomUUID(),note:ref,label:p.label||data.notes?.find(n=>n.id===p.note)?.label||'*'}
      }
      ensure(p.text!==undefined,'BOOK',bad)
      return {text:p.text,styles:p.styles?.filter(k=>['code','bold','italic','sup','sub'].includes(k))}
    })
  }
  function convertBlock(b:z.infer<typeof block>):Block{
    const pos=pageEvidence(b,b.sources,b.page,b.asset?.page)
    const out:Block={id:'b'+randomUUID(),kind:b.kind==='figure'?'image':b.kind,
      page:pos.first,...pos.hints,level:b.level,inline:convert(b.inline)}
    const standalone=out.inline.length===1&&out.inline[0].text&&!out.inline[0].styles?.includes('code')?
      out.inline[0].text:undefined
    const parts=b.kind==='paragraph'&&standalone?notation(standalone.trim()):[]
    if(parts.length===1&&'display' in parts[0]&&parts[0].display)out.kind='formula'
    if(b.kind==='formula'){
      const tex=b.asset?.math_source||b.asset?.candidate_tex
      if(tex){
        if(b.asset?.candidate_tex&&!b.asset.tex_verified)draft++
        ensure(!out.inline.some(p=>p.text?.trim()),'MATH','独立公式含额外题注，请先将题注放在独立段落。')
        out.inline=[{text:'\\['+standaloneBody(tex)+'\\]'}]
      }else if(b.asset){
        ensure(!out.inline.some(p=>p.text?.trim()),'MATH','独立公式的题注需要单独成段。')
        out.asset=image(b.asset);fmt.scans++
      }else{
        ensure(standalone?.trim(),'MATH','书稿缺少公式源码。')
        const marked=notation(standalone!.trim())
        if(marked.length!==1||!('display' in marked[0])||!marked[0].display)
          out.inline=[{text:'\\['+standaloneBody(standalone!)+'\\]'}]
      }
    }else if(['image','table-image','figure'].includes(b.kind)){
      ensure(b.asset,'RESOURCE','缺少图片信息。')
      out.asset=image(b.asset)
    }else if(b.kind==='table'){
      ensure(b.rows?.length,'TABLE','表格没有内容。')
      out.rows=b.rows.map(row=>row.map(c=>typeof c==='string'?{inline:[{text:c}]}:{...c,inline:convert(c.inline)}))
      out.table_evidence='Imported grid'
      out.column_labels=b.column_labels;out.long_cells=b.long_cells;out.header_rows=b.header_rows
    }
    return out
  }
  const book:Book={metadata:{...data.metadata,language:'zh-CN'},issues,structure_rules:{},
    chapters:data.chapters.map(c=>{
      const pos=pageEvidence(c,c.heading_sources,c.first_page)
      return {id:chapterIds.get(c.id)!,title:c.title,first_page:pos.first,...pos.hints,
        title_inline:c.title_inline&&convert(c.title_inline),blocks:c.blocks.map(convertBlock)}
    }),
    notes:data.notes?.map(n=>{
      const chapter=chapterIds.get(n.chapter)
      ensure(chapter,'NOTE','注释对应的章节不存在。')
      return {id:noteIds.get(n.id)!,chapter,label:n.label,blocks:n.blocks.map(convertBlock)}
    })??[]}
  fmt.formulas=slots(book).reduce((n,f)=>n+(f.kind==='verse'?0:notation(f.text).filter(p=>'source' in p).length),0)
  if(draft)issues.unshift('有 '+draft+' 条原缓存中的候选公式，已作为数学源码载入。请对照原书检查后再发布。')
  return {book,formats:fmt}
}

export type InlinePosition={group:number,part:number,total:number,styles?:string[],before?:string,after?:string}
export type Slot={inline?:InlinePosition,picture?:Asset,path:(string|number)[],chapter:string,kind:string,page:number,text:string,
  noteLabel?:string,referencedNotes?:string[],
  set:(value:string,preserve?:boolean)=>void,keep:boolean}
/** Only our own traversal produces setters. External slot_path is matched as
 * an opaque key, never evaluated or used to assign a property on an object. */
export function slots(book:Book):Slot[]{
  const result:Slot[]=[]
  let group=0
  const marker=(p?:Inline)=>p?.note?'note':p?.asset?'image':p?.styles?.includes('code')?'code':undefined
  function collect(items:Inline[],path:Slot['path'],chapter:string,kind:string,page:number){
    const first=result.length
    group++
    const noteLabel=path[0]==='notes'?book.notes?.[Number(path[1])]?.label:undefined
    items.forEach((p,i)=>{
      if(!p.text?.trim())return
      const fragments=notation(p.text.trim())
      const mathOnly=fragments.length>0&&fragments.every(t=>'source' in t)
      result.push({path:[...path,i,'text'],chapter,page,kind:p.styles?.includes('code')?'verse':kind,text:p.text,
        ...(items.length>1||p.styles?.length?{inline:{group,part:i+1,total:items.length,
          styles:p.styles?.length?p.styles:undefined,before:marker(items[i-1]),after:marker(items[i+1])}}:{}),
        ...(noteLabel?{noteLabel}:{}),
        set:(v,preserve)=>{p.text=v;if(preserve)p.preserve=true},
        keep:mathOnly||kind==='verse'||kind==='formula'||!!p.styles?.includes('code')})
    })
    if(result.length>first){
      const labels=items.flatMap(p=>p.note?[p.label||'*']:[])
      if(labels.length)result[first].referencedNotes=labels
    }
  }
  function body(rows:Block[],path:Slot['path'],chapter:string){
    rows.forEach((b,j)=>{
      const root=[...path,'blocks',j]
      if(b.kind==='formula'&&b.asset?.path&&!b.asset.math_source&&!b.inline.some(p=>p.text?.trim())){
        result.push({path:[...root,'asset'],chapter,page:b.page,kind:'formula',text:formulaPicture,
          keep:true,picture:b.asset,set:v=>{
            if(v===formulaPicture)return
            delete b.asset
            b.inline=[{text:v,preserve:true}]
          }})
      }
      collect(b.inline,[...root,'inline'],chapter,b.kind,b.page)
      b.rows?.forEach((row,r)=>row.forEach((c,i)=>{
        if(typeof c!=='string')collect(c.inline,[...root,'rows',r,i,'inline'],chapter,'table',b.page)
      }))
    })
  }
  book.chapters.forEach((c,i)=>{
    const root=['chapters',i]
    if(c.title_inline)collect(c.title_inline,[...root,'title_inline'],c.id,'title',c.first_page)
    else if(c.title.trim())result.push({path:[...root,'title'],chapter:c.id,page:c.first_page,
      kind:'title',text:c.title,set:(v,preserve)=>{c.title=v;if(preserve)c.preserveTitle=true},keep:false})
    body(c.blocks,root,c.id)
  })
  book.notes?.forEach((n,j)=>body(n.blocks,['notes',j],n.chapter))
  return result
}
/** Reconcile cache positions with the containing print block once on import.
 * Every field of an inline paragraph or table belongs to the same page span. */
export function alignPages(book:Book,fields:Slot[],units:Unit[],refs:Map<number,number[]>){
  const locations=fields.map(({path})=>{
    const owner=path[0]==='notes'?book.notes![Number(path[1])]:book.chapters[Number(path[1])]
    return path[2]==='blocks'?owner.blocks[Number(path[3])]:book.chapters[Number(path[1])]
  })
  for(const [no,values] of refs){
    const b=locations[no-1]
    for(const n of values){
      if(b.page_unknown){
        if('page' in b)b.page=n
        else b.first_page=n
        delete b.page_unknown
      }
      const start='page' in b?b.page:b.first_page
      const last=Math.max(b.last_ref_page??start,start,n)
      if('page' in b)b.page=Math.min(start,n)
      else b.first_page=Math.min(start,n)
      if(last>Math.min(start,n))b.last_ref_page=last
    }
  }
  for(const c of book.chapters){
    if(!c.page_unknown||!c.blocks[0]||c.blocks[0].page_unknown)continue
    c.first_page=c.blocks[0].page
    delete c.page_unknown
  }
  for(const [i,b] of locations.entries())units[i].page=fields[i].page='page' in b?b.page:b.first_page
}

export function projectBook(template:Book,units:Unit[],select:(unit:Unit)=>string){
  const book=structuredClone(template),fields=slots(book)
  ensure(fields.length===units.length,'STRUCTURE','稿件与章节结构不一致。')
  fields.forEach((s,i)=>s.set(select(units[i]),units[i].keep))
  for(const c of book.chapters)if(c.title_inline)c.title=c.title_inline.map(i=>i.text||'').join('')
  return book
}
export function makeUnit(s:Slot,i:number,mode:Mode){
  const target=mode==='reflow'||s.keep?s.text:''
  const unit:Unit={id:randomUUID(),no:i+1,chapter:s.chapter,page:s.page,kind:s.kind,
    source:s.text,target,...(s.picture?{hasPicture:true}:{}),version:1,sourceVersion:1,targetVersion:target?1:0,keep:s.keep}
  if(mode==='reflow'&&!s.keep)unit.sourceFallback=true
  if(s.noteLabel)unit.noteLabel=s.noteLabel
  if(s.referencedNotes)unit.referencedNotes=s.referencedNotes
  return unit
}
