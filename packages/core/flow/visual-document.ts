import {ensure} from '../../contracts/index.ts'
import {notation,standaloneBody} from '../../math/notation.ts'
import type {Asset,Block,Book,Inline} from '../rules/book.ts'
import {structure,slots} from './document.ts'
import {readSnapshot} from './workspace.ts'

export type Occurrence={
  kind:'image'|'formula',page:number|null,location:string,quote:string,caption:string,
  display:boolean,source?:Asset,reason?:string,suspect?:boolean,syntax?:'tex'|'typst',editIssue?:string,
}
export type TextReplacement={content:string,rows?:string[][],header?:boolean,caption:string}
export type Replacement={omit?:boolean,tex?:string,asset?:Asset,caption?:string,keep?:boolean,text?:TextReplacement}
export type Visit=(item:Occurrence)=>Replacement|undefined
type ScanAsset=Asset&{candidate_tex?:string,tex_verified?:boolean,page?:number}
type Illustrated=Block&{caption?:string,image_caption?:string,suspect?:boolean,reason?:string,asset?:ScanAsset}
const composite='复合公式含题注、注释或其他附属内容。请先把附属内容拆为独立段落，再修改公式。'
function delimit(source:string,tex:string){
  if(source.startsWith('\\['))return '\\['+tex+'\\]'
  if(source.startsWith('\\('))return '\\('+tex+'\\)'
  if(source.startsWith('$$'))return '$$'+tex+'$$'
  if(source.includes('\n')){
    const start=source.slice(0,source.indexOf('\n')+1)
    const end=source.lastIndexOf('\n')
    return start+tex+source.slice(source[end-1]==='\r'?end-1:end)
  }
  return '$'+tex+'$'
}
function equations(text:string,page:number|null,location:string,visit:Visit,mono=false){
  return notation(text).map(piece=>{
    if('text' in piece)return piece.text
    const result=visit({kind:'formula',page,location,display:piece.display,quote:piece.expression,caption:'',
      reason:mono?'公式使用打字机体':''})
    return result?.tex?delimit(piece.source,result.tex):piece.source
  }).join('')
}
function transcribed(asset?:ScanAsset){
  return asset?.math_source||asset?.candidate_tex
}
function titleText(items:Inline[]){
  return items.map(i=>i.text??transcribed(i.asset)??i.asset?.alt??'').join('')
}
function transcriptionIssue(asset?:ScanAsset){
  if(asset?.candidate_tex&&!asset.tex_verified)return 'OCR 公式尚未核实'
  if(asset?.path&&!transcribed(asset))return '只有公式截图，尚无可排版的源码'
  return ''
}

function captionText(caption:string){return caption.trim().replace(/\s*(?:\r\n?|\n)\s*/g,' ')}
function markdownCaption(caption:string){
  return captionText(caption).replace(/[!-\/:-@\[-`{-~]/g,'\\$&')
}

function textBlocks(block:Illustrated,text:TextReplacement){
  const place={id:block.id,page:block.page,...(block.page_unknown?{page_unknown:true as const}:{})}
  const rows=text.rows?.map((row,r)=>row.map(cell=>text.header&&r===0?{inline:[{text:cell}],header:true}:cell))
  const content:Block=text.rows?{...place,kind:'table',inline:[],rows:rows!,
    ...(text.header?{header_rows:1}:{})}:{...place,kind:'paragraph',inline:[{text:text.content}]}
  const result=[content],caption=captionText(text.caption)
  if(caption)result.push({...place,id:block.id?block.id+'-caption':block.id,kind:'paragraph',inline:[{text:caption}]})
  return result
}

function markdownText(text:TextReplacement){
  let output=text.content
  if(text.rows){
    const cell=(value:string)=>value.replace(/\\/g,'\\\\').replace(/\|/g,'\\|').replace(/\r\n?|\n/g,'<br>')
    const line=(values:string[])=>'| '+values.map(cell).join(' | ')+' |'
    const separator='| '+text.rows[0].map(()=>'---').join(' | ')+' |'
    const first=text.header?text.rows[0]:text.rows[0].map(()=>'')
    const body=text.header?text.rows.slice(1):text.rows
    output=[line(first),separator,...body.map(line)].join('\n')
  }
  const caption=markdownCaption(text.caption)
  return output+(caption?'\n\n'+caption:'')
}

// Read the actual book, preserving its metadata and stable IDs. Decisions are
// replayed by traversal, never by a path or array index provided by a client.
export function readStructure(raw:unknown){
  const cache=readSnapshot(raw)
  const data=cache?cache.book:raw
  const parsed=structure.safeParse(data)
  ensure(parsed.success,'BOOK','这份文件不是可遍历的工作台结构稿。请改选 book.json、工作台缓存或生成全书清单。')
  const book=data as Book
  for(const group of [...book.chapters,...book.notes??[]])for(const b of group.blocks)b.inline??=[]
  if(cache){
    const fields=slots(book)
    ensure(fields.length===cache.items.length,'CACHE','快照与书稿位置不一致，请重新保存。')
    cache.items.forEach((unit,i)=>{
      const field=fields[i]
      ensure(field.text===unit.source,'CACHE','快照中的原文与书稿位置不一致。')
      field.set(unit.keep||!unit.target||unit.priorDraft?unit.source:unit.target,unit.keep)
    })
    for(const c of book.chapters)if(c.title_inline)c.title=titleText(c.title_inline)
  }
  return book
}

export function visitBook(book:Book,visit:Visit){
  // Append newly supported formula attachments after the original walk.
  // Never shift the IDs of existing occurrences or reparse formula text.
  const attachments:(()=>void)[]=[]
  function parts(items:Inline[],page:number|null,location:string,apply=visit,assetsOnly=false){
    return items.filter(p=>{
      const a=p.asset as ScanAsset|undefined
      const math=transcribed(a)
      if(math){
        const editIssue=p.note||p.label||p.text?.trim()&&standaloneBody(p.text)!==standaloneBody(math)?composite:undefined
        const result=apply({kind:'formula',page:a?.page??page,location,display:false,quote:standaloneBody(math),
          caption:'',source:a,reason:transcriptionIssue(a),editIssue})
        if(result?.tex){
          ensure(!editIssue,'MATH',composite)
          delete p.asset;p.text='\\('+result.tex+'\\)';p.preserve=true
        }
        else if(result?.asset)p.asset={...a,...result.asset}
      }else if(a){
        const result=apply({kind:'image',page:a.page??page,location,display:false,quote:a.alt??'',caption:'',source:a})
        ensure(!result?.text,'IMAGE','只能将独立的误识别图片块恢复为文本。')
        if(result?.omit)return false
        if(result?.asset)p.asset={...a,...result.asset,alt:result.caption??a.alt}
      }else if(p.text&&!assetsOnly){
        const mono=p.styles?.includes('code')
        const revised=equations(p.text,page,location,apply,mono)
        if(mono&&revised!==p.text)p.styles=p.styles!.filter(s=>s!=='code')
        p.text=revised
      }
      return true
    })
  }
  function body(blocks:Block[],location:string){
    return blocks.flatMap((block:Illustrated)=>{
      const a=block.asset,page=a?.page??(block.page_unknown?null:block.page??null)
      const label=block.inline.map(p=>p.text??'').join('').trim()
      const reason=typeof block.reason==='string'?block.reason.slice(0,4000):''
      const suspect=block.suspect===true
      if(block.kind==='formula'){
        const math=transcribed(a),quote=standaloneBody(math||label)
        const editIssue=block.inline.length>1||block.inline.some(p=>p.asset||p.note||p.label)||
          a&&label&&(!math||standaloneBody(label)!==quote)?composite:undefined
        const result=visit({kind:'formula',page,location,display:true,quote,caption:'',source:a,suspect,editIssue,
          reason:reason||transcriptionIssue(a)||(block.inline.some(p=>p.styles?.includes('code'))?'公式使用打字机体':'')})
        if(result?.tex){
          ensure(!editIssue,'MATH',composite)
          delete block.asset
          const part=block.inline[0]??{}
          if(part.styles)part.styles=part.styles.filter(s=>s!=='code')
          block.inline=[{...part,text:'\\['+result.tex+'\\]',preserve:true}]
        }else if(result?.asset)block.asset={...a,...result.asset}
        if(block.inline.some(p=>p.asset))attachments.push(()=>{
          block.inline=parts(block.inline,page,location+' · 公式附属内容',visit,true)
        })
        return [block]
      }
      if(['figure','image','table-image'].includes(block.kind)){
        const caption=[block.caption,block.image_caption,label].find(v=>typeof v==='string'&&v.trim())||''
        const result=visit({kind:'image',page,location,display:true,source:a,caption,quote:a?.alt??'',suspect,reason})
        let kept=false,edited=false
        block.inline=parts(block.inline,page,location+' · 图注',item=>{
          const change=visit(item)
          if(change?.keep)kept=true
          // Unchanged attachments also get a new media path in a copy.
          // A replacement image carries a caption, even when it is empty.
          if(change?.omit||change?.tex||change?.text||change?.caption!==undefined)edited=true
          return change
        })
        const newCaption=result?.caption!==undefined&&result.caption!==caption
        if(result?.omit||result?.text||result?.caption!==undefined)
          ensure(!edited&&!(kept&&(result.omit||result.text||newCaption)),
            'IMAGE','图注中的内容也有独立决定，请先撤销其中一项，避免覆盖。')
        if(result?.omit)return []
        if(result?.text)return textBlocks(block,result.text)
        if(result?.asset)block.asset={...a,...result.asset,alt:result.caption||a?.alt}
        if(newCaption){
          ensure(!block.inline.some(p=>p.note||p.asset),'IMAGE','复合图注包含注释或图片，无法直接覆盖。请将图注拆为独立文字后重试。')
          block.inline=result.caption?[{text:result.caption}]:[]
          if(block.caption!==undefined)block.caption=result.caption
          if(block.image_caption!==undefined)block.image_caption=result.caption
        }else if(label){
          // An independent formula edit must update exact mirrors of the
          // inline caption. A descriptive alt may be different and stays so.
          const revised=block.inline.map(p=>p.text??'').join('').trim()
          if(revised!==label){
            if(typeof block.caption==='string'&&block.caption.trim()===label)block.caption=revised
            if(typeof block.image_caption==='string'&&block.image_caption.trim()===label)block.image_caption=revised
            if(block.asset?.alt?.trim()===label)block.asset.alt=revised
          }
        }
        return [block]
      }
      block.inline=parts(block.inline,page,location)
      block.rows?.forEach((row,r)=>row.forEach((cell,i)=>{
        const cellLocation=location+' · 表格 '+(r+1)+' 行 '+(i+1)+' 列'
        if(typeof cell==='string')row[i]=equations(cell,page,cellLocation,visit)
        else cell.inline=parts(cell.inline,page,cellLocation)
      }))
      return [block]
    })
  }
  for(const chapter of book.chapters){
    const label=chapter.title||'未命名章节',page=chapter.page_unknown?null:chapter.first_page??null
    if(chapter.title_inline){
      const before=titleText(chapter.title_inline)
      chapter.title_inline=parts(chapter.title_inline,page,label+' · 章名')
      const after=titleText(chapter.title_inline)
      if(after!==before)chapter.title=after
    }
    else chapter.title=equations(chapter.title,page,label+' · 章名',visit)
    chapter.blocks=body(chapter.blocks,label)
  }
  for(const note of book.notes??[])note.blocks=body(note.blocks,'注释 '+note.label)
  for(const apply of attachments)apply()
}

// Handle local Markdown figures and delimited expressions. Preserve punctuation,
// line endings, fenced examples and inline code. No remote images are fetched.
export function visitMarkdown(text:string,visit:Visit){
  const mark=String.fromCharCode(96)
  const fence=new RegExp('^ {0,3}('+mark+'{3,}|~{3,})')
  const figure=new RegExp(mark+'+[^'+mark+'\\n]*'+mark+'+|(?<!\\\\)!\\[([^\\]\\n]*)\\]\\((?:<([^>\\n]+)>|([^\\s()]+))(?:[ \\t]+"([^"\\n]*)")?\\)','gu')
  let buffer='',out='',block='',section='正文'
  function standaloneFigure(start:number,end:number){
    const before=buffer.slice(0,start).split(/(?<=\n)/)
    let beginning=0
    for(let i=0;i<before.length;i++)if(before[i].endsWith('\n')&&!before[i].trim())beginning=i+1
    if(before.slice(beginning).some(line=>line.trim()))return false
    const after=buffer.slice(end).split(/(?<=\n)/)
    for(let i=0;i<after.length;i++){
      if(i>0&&!after[i].trim())break
      if(after[i].trim())return false
    }
    return true
  }
  function flush(){
    if(!buffer)return
    let at=0
    for(const m of buffer.matchAll(figure)){
      if(m[0].startsWith(mark))continue
      out+=equations(buffer.slice(at,m.index),null,section,visit)
      const [,alt,quoted,plain,title]=m
      const standalone=standaloneFigure(m.index,m.index+m[0].length)
      const result=visit({kind:'image',page:null,location:section,display:standalone,source:{path:quoted||plain,alt},
        caption:title||alt,quote:alt})
      ensure(!result?.text||standalone,'IMAGE','只能将独立的误识别图片块恢复为文本。')
      if(result?.text){out+=markdownText(result.text);at=m.index+m[0].length;continue}
      const caption=(result?.caption??alt).replace(/[\\[\]]/g,'\\$&').replace(/\s+/g,' ')
      if(!result?.omit)out+=result?.asset?'!['+caption+']('+result.asset.path+
        (result.caption===undefined&&title?' "'+title+'"':'')+')':m[0]
      at=m.index+m[0].length
    }
    out+=equations(buffer.slice(at),null,section,visit)
    buffer=''
  }
  for(const line of text.split(/(?<=\n)/)){
    const marker=line.match(fence)?.[1]
    if(block){
      out+=line
      if(marker?.startsWith(block)&&line.trim()===marker)block=''
    }else if(marker){flush();block=marker;out+=line}
    else{
      const heading=line.match(/^#{1,6}[ \t]+(.+)/)
      if(heading){flush();section=heading[1].trim().slice(0,300)}
      buffer+=line
    }
  }
  flush()
  return out
}
