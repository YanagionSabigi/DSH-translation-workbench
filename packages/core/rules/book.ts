import type {RuleSet} from '../../contracts/rules.ts'
import type {Stats, Sample} from '../../contracts/studio.ts'
import {notation} from '../../math/notation.ts'
import {formatter} from './format.ts'

export type Asset={math_source?:string,alt?:string,path?:string,id?:string,sha256?:string,height_em?:number,baseline_em?:number}
export type Inline={text?:string,preserve?:boolean,asset?:Asset,styles?:string[],id?:string,note?:string,label?:string}
export type Cell=string|{inline:Inline[],header?:boolean,rowspan?:number,colspan?:number}
export type PageHints={page_unknown?:true,last_ref_page?:number}
export type Block=PageHints&{id:string,kind:string,inline:Inline[],page:number,level?:number,asset?:Asset,
  rows?:Cell[][],column_labels?:string[],table_evidence?:string,header_rows?:number,long_cells?:boolean}
export type Chapter=PageHints&{id:string,title:string,preserveTitle?:boolean,title_inline?:Inline[],first_page:number,blocks:Block[]}
export type Endnote={id:string,chapter:string,label:string,blocks:Block[]}
export type Book={chapters:Chapter[],notes?:Endnote[],metadata:{title:string,creator:string,language:string,preserveTitle?:true},
  issues:string[],source_sha256?:string,raw_sha256?:string,structure_rules:Record<string,unknown>}

export function fromText(text:string,title:string,id:()=>string):Book {
  const chapters:Chapter[]=[]
  let chapter:Chapter|undefined
  function begin(label:string){
    chapter={id:'c'+id(),title:label,first_page:1,blocks:[]}
    chapters.push(chapter)
  }
  let fence='',display='',code:string[]=[]
  function block(kind:string,value:string,level?:number){
    if(!chapter)begin(title)
    chapter!.blocks.push({id:'n'+id(),kind,page:1,level,inline:[{text:value}]})
  }
  const closed=(rest:string)=>display==='\\]'?rest.includes(display):
    display==='$$'?/(?<!\\)\$\$/.test(rest):/(?<!\\)\$/.test(rest)
  function finishDisplay() {
    const value=code.join('\n').trim()
    const parts=notation(value)
    // A trailing full stop or other text makes this a mixed paragraph.
    block(parts.length===1 && 'display' in parts[0] && parts[0].display?'formula':'paragraph',value)
    code=[];display=''
  }
  for(const raw of text.replace(/\r\n?/g,'\n').split('\n')){
    const line=raw.trim()
    if(display && /^#{1,6}\s/.test(line))finishDisplay()
    if(display) {
      code.push(raw)
      if(closed(line))finishDisplay()
    } else if(fence) {
      if(line.startsWith(fence)) {block('verse',code.join('\n'));code=[];fence=''}
      else code.push(raw)
    } else if(line.startsWith('~~~')||line.startsWith(String.fromCharCode(96).repeat(3)))fence=line.slice(0,3)
    else if(line==='$'||line.startsWith('$$')||line.startsWith('\\[')){
      display=line==='$'?'$':line.startsWith('$$')?'$$':'\\]'
      code=[raw]
      if(closed(line.slice(2)))finishDisplay()
    }
    else if(line.startsWith('# ')) begin(line.slice(2).trim())
    else if(/^#{2,6}\s/.test(line))block('heading',line.replace(/^#+\s+/,''),line.search(/\s/))
    else if(line.startsWith('> ')) block('quote',line.slice(2).trimStart())
    else if(line) block('paragraph',line)
  }
  if(display)finishDisplay()
  if(fence)block('verse',[fence,...code].join('\n'))
  return {chapters,metadata:{title,creator:'',language:'zh-CN'},structure_rules:{},issues:[]}
}

export function excerpt(book:Book,limit=20):Sample[] {
  const samples:Sample[]=[]
  for(const chapter of book.chapters){
    const label=chapter.title_inline?.map(i=>i.text??i.asset?.math_source??'').join('')??chapter.title
    samples.push({kind:'title',text:label.slice(0,240).toWellFormed()})
    for(const b of chapter.blocks) {
      const text=b.asset?.math_source??b.inline.map(i=>i.text??i.asset?.math_source??'').join('')
      if(text) {
        const literal=b.kind!=='formula'&&b.inline.every(i=>!i.asset?.math_source&&(!i.text||i.styles?.includes('code')))
        samples.push({kind:literal?'verse':b.kind,text:text.slice(0,650).toWellFormed()})
      }
      if(b.rows) for(const row of b.rows.slice(0,3)){
        const value=row.map(c=>typeof c==='string'?c:c.inline.map(i=>i.text??i.asset?.math_source??'').join('')).join('　')
        samples.push({kind:'table',text:value.slice(0,450)})
      }
      if(samples.length>=limit)return samples.slice(0,limit)
    }
    if(samples.length>=limit)break
  }
  return samples.slice(0,limit)
}

// A publication is a new view of the book, never an edit of the extraction.
export function applyBook(original:Book,rules:RuleSet) {
  const book=structuredClone(original)
  const stats:Stats={changed:0,replaced:0,protectedCount:0,unpaired:0,missing:[],examples:[]}
  const format=formatter(rules)
  function transform(before:string) {
    const {text,matches,missing,unpaired,protectedCount}=format(before)
    stats.protectedCount+=protectedCount
    stats.replaced+=matches.filter(m=>m.target!==m.source).length
    if(unpaired)stats.unpaired++
    for(const name of missing)if(!stats.missing.includes(name))stats.missing.push(name)
    if(text!==before) {
      stats.changed++
      if(stats.examples.length<20) {
        let first=0
        while(first<before.length&&before[first]===text[first])first++
        const start=Math.max(0,first-30)
        const snip=(s:string)=>s.slice(start,start+150).toWellFormed()
        stats.examples.push({before:snip(before),after:snip(text)})
      }
    }
    return text
  }
  function inline(parts:Inline[]) {
    for(const p of parts)if(p.text&&!p.preserve&&!p.styles?.includes('code'))p.text=transform(p.text)
  }
  for(const c of book.chapters) {
    if(c.title_inline) {
      inline(c.title_inline)
      c.title=c.title_inline.map(i=>i.text??i.asset?.alt??'').join('')
    } else if(!c.preserveTitle)c.title=transform(c.title)
    for(const b of [...c.blocks,...(book.notes??[]).filter(n=>n.chapter===c.id).flatMap(n=>n.blocks)]) {
      if(!['paragraph','quote','heading','table','image','table-image'].includes(b.kind))continue
      inline(b.inline)
      if(b.rows)for(const row of b.rows)for(const [i,cell] of row.entries()){
        if(typeof cell==='string')row[i]=transform(cell)
        else inline(cell.inline)
      }
      if(b.column_labels)b.column_labels=b.column_labels.map(s=>format(s).text)
    }
  }
  book.structure_rules={...book.structure_rules,punctuation_mode:rules.punctuation}
  return {book,stats}
}
