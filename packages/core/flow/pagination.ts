import {ensure} from '../../contracts/index.ts'
import type {Book,Block} from '../rules/book.ts'
import {slots} from './document.ts'
import type {RecordState} from './record.ts'

// Keep the source blocks, sequence numbers and cache slots. Only suppress a
// repeated folio on the display projection. Never infer a footer from a lone
// number or discard an existing translation/annotation.
export function detectFolios(p:RecordState){
  if(p.folios!==undefined||p.mode==='pro'||p.readings.length||p.notes.length)return p
  p.folios=[]
  if(p.book.structure_rules.page_spans!==1&&!p.units.some(u=>u.folio))return p
  const pages=new Map<number,Block[]>()
  for(const chapter of p.book.chapters)for(const b of chapter.blocks){
    if(b.page_unknown||b.last_ref_page)continue
    let list=pages.get(b.page)
    if(!list)pages.set(b.page,list=[])
    list.push(b)
  }
  const restored=p.units.some(u=>u.folio)
  if(pages.size<5&&!restored)return p
  let previous=0,delta=-1
  const run:Block[]=[],recognized=new Set<string>(),endings=new Set<string>()
  const finish=()=>{
    if(run.length>=5)for(const b of run)recognized.add(b.id)
    run.length=0
  }
  for(const [page,blocks] of [...pages].sort(([a],[b])=>a-b)){
    const b=blocks.at(-1)!
    const value=b.inline[0]?.text?.trim()??''
    if(blocks.length<2||!['heading','paragraph'].includes(b.kind)||b.asset||b.rows||b.inline.length!==1||
      b.inline[0].note||b.inline[0].asset||b.inline[0].styles?.includes('code')||
      !/^[1-9][0-9]{0,4}$/.test(value)||Number(value)>page)continue
    endings.add(b.id)
    const offset=page-Number(value)
    if(previous+1!==page||delta!==offset)finish()
    run.push(b)
    previous=page
    delta=offset
  }
  finish()
  if(!recognized.size&&!restored)return p
  const fields=slots(p.book)
  for(const [i,u] of p.units.entries()){
    const {path,text}=fields[i]
    const block=path[0]==='chapters'&&path[2]==='blocks'?
      p.book.chapters[Number(path[1])].blocks[Number(path[3])]:undefined
    if(u.folio){
      // A checksum only covers transport. The projected unit must be the
      // entire last block, never one field of a table, caption or note.
      ensure(block&&pages.size>=5&&endings.has(block.id)&&block.page===u.page&&
        path[4]==='inline'&&path[5]===0&&text===u.source,
        'CACHE','快照中的自动页码必须是独立的页末数字，不能隐藏正文或注释。')
      p.folios.push(block.id)
      continue
    }
    if(!block)continue
    const id=block.id
    if(u.keep||!recognized.has(id)||u.source!==text||u.initial||u.priorDraft||u.suggestion||
      u.sourceVersion!==1||u.targetVersion>1||u.target&&(!u.sourceFallback||u.target!==u.source))continue
    u.folio=true
    u.keep=true
    u.target=u.source
    u.targetVersion=1
    delete u.sourceFallback
    p.folios.push(id)
  }
  return p
}

// A human correction overrides the automatic classification. The old
// reading, original block and other page numbers remain unchanged.
export function releaseFolio(p:RecordState,no:number){
  const u=p.units[no-1]
  if(!u.folio)return
  const {path}=slots(p.book)[no-1]
  const id=p.book.chapters[Number(path[1])].blocks[Number(path[3])].id
  p.folios=p.folios?.filter(value=>value!==id)
  delete u.folio
  u.keep=false
  if(p.mode==='reflow')u.sourceFallback=true
  else{
    u.target=''
    u.targetVersion++
    delete u.sourceFallback
  }
}

export function printBook(p:RecordState,book:Book){
  if(!p.folios?.length||p.details.keepPageNumbers)return book
  const omit=new Set(p.folios)
  for(const c of book.chapters)c.blocks=c.blocks.filter(b=>!omit.has(b.id))
  return book
}
