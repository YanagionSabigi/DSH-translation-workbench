import {ensure} from '../../contracts/index.ts'
import {editionDetails,type SectionInfo,type SectionRow,type Unit,type TrialPages} from '../../contracts/flow.ts'
import {applyBook,type Asset,type Block} from '../rules/book.ts'
import {fingerprint} from '../state.ts'
import {outputUnits,validateOutput} from './quality.ts'
import {printBook} from './pagination.ts'
import {projectBook,slots} from './document.ts'
import type {RecordState} from './record.ts'

type Part={chapter:string,key:string,title:string,temporary:boolean,from:number,to:number,
  units:Unit[],notes:Set<string>}

function visit(blocks:Block[],add:(id:string)=>void){
  for(const b of blocks){
    for(const item of b.inline)if(item.note)add(item.note)
    for(const row of b.rows??[])for(const cell of row)if(typeof cell!=='string')
      for(const item of cell.inline)if(item.note)add(item.note)
  }
}

/** Physical pages stay tied to the imported blocks, including rows without
 * a text slot (e.g. illustrations). Notes follow references, not page numbers. */
export function pageRange(p:RecordState):TrialPages|undefined{
  if(p.mode!=='quick'||p.sample||p.book.structure_rules.page_spans!==1)return
  let first=Infinity,last=0
  for(const c of p.book.chapters){
    for(const b of c.blocks)if(!b.page_unknown){
      first=Math.min(first,b.page);last=Math.max(last,b.last_ref_page??b.page)
    }
    if(!c.page_unknown&&(c.title.trim()||c.title_inline?.length)){
      first=Math.min(first,c.first_page);last=Math.max(last,c.last_ref_page??c.first_page)
    }
  }
  // Some earlier projects kept the page reference only on the unit.
  if(last&&p.units.some(u=>!u.noteLabel&&u.page>last)){
    const fields=slots(p.book)
    for(const [i,u] of p.units.entries())if(fields[i].path[0]==='chapters')last=Math.max(last,u.page)
  }
  if(!Number.isFinite(first)||(!p.sourceId&&last===1&&p.origin!=='工作台提取记录'))return
  return {first,last}
}
export function trialSelection(p:RecordState,pages:TrialPages,mode:'run'|'progress'='run'){
  const bounds=pageRange(p)
  const {first,last}=pages
  if(mode==='run')ensure(p.book.structure_rules.page_spans===1,'TRIAL','旧稿缺少完整页码。选页试译请重新导入原始目录，整书翻译可以继续。')
  if(mode==='run')ensure(bounds&&first<=last&&first>=bounds.first&&last<=bounds.last,'TRIAL','请选择已导入的原书页码范围。')
  const inRange=(start:number,end=start)=>{
    if(start>last||end<first)return false
    if(mode==='run')ensure(start>=first&&end<=last,'TRIAL',
      '有段落跨越第 '+start+'–'+end+' 页。请包含这几页，或避开该段后再试。')
    return start>=first&&end<=last
  }
  const chapters=new Set<string>(),included=new Map<string,string>()
  const headings=new Set<string>(),selected=new Set<string>()
  const {notes=[]}=p.book
  const noteById=new Map(notes.map(n=>[n.id,n]))
  for(const c of p.book.chapters){
    const blocks=c.blocks.filter(b=>!b.page_unknown&&inRange(b.page,b.last_ref_page))
    if(!c.page_unknown&&(c.title.trim()||c.title_inline?.length)&&inRange(c.first_page,c.last_ref_page))headings.add(c.id)
    if(!blocks.length&&!headings.has(c.id))continue
    for(const b of blocks)selected.add(b.id)
    chapters.add(c.id)
    const own=(id:string)=>{if(!included.has(id))included.set(id,c.id)}
    if(headings.has(c.id))for(const item of c.title_inline??[])if(item.note)own(item.note)
    visit(blocks,own)
  }
  // Follow nested note references once. A cycle cannot duplicate notes.
  for(const [id,owner] of included){
    const note=noteById.get(id)
    ensure(note,'TRIAL','选页中的注释缺少原文。')
    visit(note.blocks,child=>{if(!included.has(child))included.set(child,owner)})
  }
  const fields=slots(p.book)
  const units=p.units.filter((u,i)=>{
    const {path,page}=fields[i]
    if(path[0]==='notes')return included.has(notes[Number(path[1])].id)
    // If an old SQLite record disagrees with the structural page, never
    // include an adjacent page silently. Only a full span can be selected.
    if(u.page!==page)inRange(Math.min(page,u.page),Math.max(page,u.page))
    const c=p.book.chapters[Number(path[1])]
    return path[2]==='blocks'?selected.has(c.blocks[Number(path[3])].id):headings.has(c.id)
  })
  if(mode==='run'){
    ensure(units.some(u=>!u.keep),'TRIAL','这些页面没有可翻译的文字，请选择正文所在的页码。')
    ensure(!units.some(u=>u.suggestion),'TRIAL','选页中有未处理的译稿建议，请先查看。')
  }
  const ids=new Set(units.map(u=>u.id))
  return {units,ids,chapters,included,headings,selected}
}

export function trialBook(p:RecordState,pages:TrialPages){
  const {units,chapters,included,headings,selected}=trialSelection(p,pages)
  ensure(units.every(u=>u.target&&!u.sourceFallback),'INCOMPLETE','试译页面尚未完成。')
  validateOutput(units)
  const book=projectBook(p.book,outputUnits(p.units),u=>u.target||u.source)
  book.chapters=book.chapters.filter(c=>chapters.has(c.id))
  for(const c of book.chapters){
    c.blocks=c.blocks.filter(b=>selected.has(b.id))
    if(!headings.has(c.id)){
      const first=c.blocks[0].page,end=c.blocks.at(-1)!,last=end.last_ref_page??end.page
      c.first_page=first
      c.title='第 '+first+(last!==first?'–'+last:'')+' 页'
      delete c.title_inline
    }
  }
  book.notes=book.notes?.filter(n=>included.has(n.id)).map(n=>({...n,chapter:included.get(n.id)!}))
  book.structure_rules={purpose:'trial',pages,flow_version:p.revision,glossary_version:p.glossaryVersion}
  return printBook(p,book)
}

// Keep an uncertain PDF's page ranges out of the permanent table of contents.
// Readiness includes the entire referenced note, even if it lives on a later page.
export function parts(p:RecordState):Part[]{
  const {chapters,notes=[]}=p.book
  const all:Part[]=[],byChapter=new Map<string,Part[]>()
  const byNote=new Map(notes.map(n=>[n.id,n]))
  const owners=new Map<string,Part[]>()
  for(const chapter of chapters){
    const {id,blocks}=chapter
    const starts=[0]
    if(chapters.length===1&&blocks.length){
      let page=blocks[0].page
      for(let j=1;j<blocks.length;j++)if(blocks[j].page>=page+8){
        starts.push(j);page=blocks[j].page
      }
    }
    const list=starts.map((from,i):Part=>{
      const to=starts[i+1]??blocks.length
      const temporary=starts.length>1
      const title=temporary?'第 '+blocks[from].page+(blocks[to-1].page===blocks[from].page?'':'–'+blocks[to-1].page)+' 页':chapter.title
      const part={chapter:id,key:temporary?id+'-'+from:id,title,temporary,from,to,units:[],notes:new Set<string>()}
      visit(blocks.slice(from,to),n=>part.notes.add(n))
      if(!from)for(const item of chapter.title_inline??[])if(item.note)part.notes.add(item.note)
      for(const n of part.notes){
        const note=byNote.get(n)
        if(note)visit(note.blocks,child=>part.notes.add(child))
        const refs=owners.get(n)??[]
        refs.push(part);owners.set(n,refs)
      }
      return part
    })
    byChapter.set(id,list);all.push(...list)
  }
  for(const n of notes)if(!owners.has(n.id)){
    const owner=byChapter.get(n.chapter)!.at(-1)!
    owner.notes.add(n.id);owners.set(n.id,[owner])
  }
  if(!notes.length&&all.length===chapters.length){
    for(const u of p.units)byChapter.get(u.chapter)![0].units.push(u)
  }else{
    const fields=slots(p.book)
    let k=0
    for(const [i,u] of p.units.entries()){
      const path=fields[i].path
      if(path[0]==='notes'){
        for(const part of owners.get(notes[Number(path[1])].id)!)part.units.push(u)
      }else{
        const list=byChapter.get(u.chapter)!
        const pos=path[2]==='blocks'?Number(path[3]):0
        if(k>=list.length||list[k].from>pos)k=0
        while(k+1<list.length&&pos>=list[k].to)k++
        list[k].units.push(u)
      }
    }
  }
  return all
}

function describe(part:Part,settings:string,enabled:boolean,conflicts?:Set<string>):SectionInfo{
  const {key,chapter,temporary,units}=part
  const heading=units.filter(u=>u.kind==='title')
  const title=temporary?part.title:heading.map(u=>u.target||u.source).join('')||part.title
  const remaining=units.filter(u=>!u.target).length
  const conflict=conflicts&&units.some(u=>conflicts.has(u.id))||undefined
  const stamp=enabled&&!remaining&&!conflict?fingerprint([settings,key,units.map(u=>[u.id,u.version,u.target])]):undefined
  return {key,chapter,title,temporary,remaining,stamp,conflict}
}
const settingsHash=(p:RecordState)=>fingerprint([p.id,p.details,p.glossaryVersion])
export function sections(p:RecordState,conflicts:Set<string>){
  const settings=settingsHash(p)
  return parts(p).map(part=>describe(part,settings,p.confirmed&&(p.locked||p.mode==='reflow'),conflicts))
}
export function sectionBook(p:RecordState,key:string,stamp:string){
  const part=parts(p).find(s=>s.key===key)
  ensure(part&&p.confirmed&&(p.locked||p.mode==='reflow'),'SECTION','找不到此试读章节。')
  validateOutput(part.units)
  const info=describe(part,settingsHash(p),true)
  ensure(info.stamp&&info.stamp===stamp,'STALE','试读章节尚未完成或已有变化，重新打开即可。')
  const book=projectBook(p.book,outputUnits(p.units),u=>u.target||u.source)
  const chapter=book.chapters.find(c=>c.id===part.chapter)!
  book.chapters=[chapter]
  book.notes=book.notes?.filter(n=>part.notes.has(n.id)).map(n=>({...n,chapter:part.chapter}))
  chapter.blocks=chapter.blocks.slice(part.from,part.to)
  if(part.temporary){
    chapter.first_page=chapter.blocks[0].page
    if(part.from){
      chapter.title=info.title
      delete chapter.title_inline
    }
  }
  return {book:printBook(p,book),title:info.title}
}
export function sectionText(p:RecordState,key:string,stamp:string){
  const section=sectionBook(p,key,stamp)
  const {book}=applyBook(section.book,editionDetails(p.details,p.terms).settings.rules)
  const rows:SectionRow[]=[...book.chapters[0].blocks]
  for(const note of book.notes??[])for(const [i,b] of note.blocks.entries())
    rows.push({...b,noteLabel:i?'':note.label})
  return {title:book.chapters[0].title,rows}
}

export function findImage(p:RecordState,id:string):Asset{
  for(const owner of [...p.book.chapters,...(p.book.notes??[])]){
    if('title_inline' in owner)for(const i of owner.title_inline??[])if(i.asset?.id===id)return i.asset
    for(const b of owner.blocks){
      if(b.asset?.id===id)return b.asset
      for(const i of b.inline)if(i.asset?.id===id)return i.asset
      for(const row of b.rows??[])for(const cell of row)if(typeof cell!=='string')
        for(const i of cell.inline)if(i.asset?.id===id)return i.asset
    }
  }
  ensure(false,'MISSING','没有找到书中引用的插图。')
}
