import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {visualPlaceholder} from '../../contracts/visual-review.ts'
import {formulaInput} from '../../math/formula-input.ts'
import {notation,standaloneBody} from '../../math/notation.ts'
import type {Asset,Block,Book,Inline} from '../rules/book.ts'
import {structure,slots} from './document.ts'
import {readSnapshot} from './workspace.ts'

type Translation={current_translation:string,previous_translation?:string}
export type Translations=WeakMap<object,Translation>
type FieldPath=(string|number)[]
export type TextPosition={start:number,end:number}|{path:FieldPath}
export type Occurrence=Partial<Translation>&{
  kind:'image'|'formula',page:number|null,location:string,quote:string,caption:string,
  display:boolean,source?:Asset,reason?:string,suspect?:boolean,syntax?:'tex'|'typst',editIssue?:string,
  context?:string,position?:TextPosition,mirrors?:TextPosition[],attribute?:'title'|'alt'|'both',
  captionPart?:boolean,inlineCaption?:string,replacementIssue?:string,
  checkRestoredCaption?:(caption:string)=>void,
}
export type TextReplacement={content:string,rows?:string[][],header?:boolean,caption:string}
export type Replacement={
  omit?:boolean,tex?:string,asset?:Asset,caption?:string,keep?:boolean,text?:TextReplacement,
  // A caption can outlive a figure that was restored as text or a table.
  captureCaption?:(position:TextPosition)=>void,
}
export type Visit=(item:Occurrence)=>Replacement|undefined
type ScanAsset=Asset&{candidate_tex?:string,tex_verified?:boolean,page?:number}
type Illustrated=Block&{sources?:string[],caption?:string,image_caption?:string,suspect?:boolean,reason?:string,asset?:ScanAsset}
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
function equations(text:string,page:number|null,location:string,visit:Visit,
  {mono,translation,offset,markdown,path}:{mono?:boolean,translation?:Translation,offset?:number,markdown?:string,path?:FieldPath}={}){
  let at=0,start=0,end=0
  let context=offset===undefined?text:undefined
  return notation(text).map(piece=>{
    if('text' in piece){at+=piece.text.length;return piece.text}
    // Markdown buffers may span an entire chapter. Only the actual line(s)
    // containing this expression can serve as revision evidence.
    if(offset!==undefined&&(at>=end||at+piece.source.length>end)){
      start=text.lastIndexOf('\n',at)+1
      end=text.indexOf('\n',at+piece.source.length)
      if(end<0)end=text.length
      context=end-start<=12000?text.slice(start,end).trimEnd():undefined
    }
    at+=piece.source.length
    const position=path?{path}:offset!==undefined&&context?{start:offset+start,end:offset+start+context.length}:undefined
    const result=visit({kind:'formula',page,location,display:piece.display,quote:piece.expression,caption:'',
      context,position,...translation,reason:mono?'公式使用打字机体':''})
    if(!result?.tex)return piece.source
    if(markdown!==undefined&&offset!==undefined&&/[\r\n|]/.test(result.tex)){
      // The local expression buffer stops at adjacent pictures. Look for
      // table separators on the complete input line on either side.
      const from=offset+at-piece.source.length,to=offset+at
      const left=markdown.slice(markdown.lastIndexOf('\n',from)+1,from)
      const next=markdown.indexOf('\n',to),right=markdown.slice(to,next<0?undefined:next)
      if(hasCellDivider.test(left)||hasCellDivider.test(right))checkCellMath(result.tex)
    }
    return delimit(piece.source,result.tex)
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

export function captionText(caption:string){return caption.trim().replace(/\s*(?:\r\n?|\n)\s*/g,' ')}
function markdownLiteral(text:string){
  // A backslash before a literal bracket or parenthesis would create a
  // TeX delimiter when the saved Markdown is opened again.
  return text.replace(/[!-\/:-@\[-`{-~]/g,char=>{
    if(char==='('||char===')')return char
    if(char==='['||char===']')return '&#'+char.charCodeAt(0)+';'
    return '\\'+char
  })
}

const complexCaption='图注含注释、附图或独立内容，无法无损转换。请先将图注拆为独立段落。'
const inlineLimit='行内图片只能替换为一行文字、字形或行内公式。请留空图注，不要提供表格或独立公式。'
function inlineText(text:TextReplacement){
  ensure(!text.rows&&text.header===undefined&&!text.caption&&text.content.trim()&&!/[\r\n\u2028\u2029]/.test(text.content)&&
    !notation(text.content).some(piece=>'display' in piece&&piece.display),'IMAGE',inlineLimit)
}
const hasCellDivider=/(?:^|[^\\])(?:\\\\)*\|/
function checkCellMath(source:string){
  ensure(!/[\r\n]/.test(source)&&!hasCellDivider.test(source),'MATH','Markdown 行内或表格中请用单行公式，竖线请用 TeX 的 \\vert。')
}
function checkContent(value:string,checked:Set<string>,cell=false){
  ensure(!/!\[|<\s*(?:image|img|svg)\b/i.test(value),'IMAGE','请用文字或公式恢复内容，不要插入新的图片引用。')
  for(const part of notation(value)){
    if('text' in part){
      ensure(!/(?<!\\)(?:\\(?:[()[\]]|[a-zA-Z]+\{)|\$(?:\$|[A-Za-z\\]))/.test(part.text),
        'MATH','请给数学式补齐 TeX 定界符。')
    }else{
      const key=part.source
      if(cell)checkCellMath(key)
      if(checked.has(key))continue
      try{formulaInput({syntax:'tex',expression:part.expression},part.display)}
      catch{throw new WorkbenchError('MATH','正文、表格或图注中的公式无法排版。请检查定界符和公式语法。')}
      checked.add(key)
    }
  }
}
export function checkCaption(row:{caption:string},caption:string,checked=new Set<string>()){
  if(caption===row.caption)return
  ensure(!row.caption.trim()||visualPlaceholder(row.caption)||caption.trim(),'IMAGE','请保留并翻译原图注。')
  checkContent(caption,checked)
  const paragraph=captionText(caption)
  if(paragraph!==caption)checkContent(paragraph,checked)
}
export function checkText(row:{display:boolean,caption:string},text:TextReplacement,markdown=false){
  const checked=new Set<string>()
  if(!row.display)inlineText(text)
  else checkCaption(row,text.caption,checked)
  if(text.rows)for(const row of text.rows)for(const cell of row)checkContent(cell,checked,markdown)
  else checkContent(text.content,checked,markdown&&!row.display)
}
function inlineLabel(parts:Inline[]){return parts.map(p=>p.text??'').join('').trim()}
function captionParts(block:Illustrated,caption:string){
  const parts=block.inline
  // When the literal caption is retained, the original run boundaries,
  // styles, note references and attachment identities must travel with it.
  if(caption&&caption===inlineLabel(parts))return parts
  const plain=parts.filter(p=>p.text?.trim())
  ensure(!parts.some(p=>p.asset||p.note&&p.text||p.label&&!p.note),'IMAGE',complexCaption)
  if(!plain.length)return caption?[{text:caption},...parts]:parts
  if(plain.length===1&&caption)return parts.map(p=>p===plain[0]?{...p,text:caption}:p)
  ensure(!parts.some(p=>p.id||p.note||p.styles?.length),'IMAGE',complexCaption)
  return caption?[{text:caption}]:[]
}
function textBlocks(block:Illustrated,text:TextReplacement,ids:Set<string>){
  const assetPage=block.asset?.page
  const page=assetPage?Math.min(assetPage,block.page_unknown?assetPage:block.page??assetPage):block.page
  const last=Math.max(block.last_ref_page??0,assetPage??0,block.page_unknown?0:block.page??0)
  const place={id:block.id,page,...(block.page_unknown&&!assetPage?{page_unknown:true as const}:{}),
    ...(block.sources?{sources:block.sources}:{}),...(last>page||block.last_ref_page?{last_ref_page:last}:{})}
  const {asset,inline,caption,image_caption,suspect,reason,page_unknown,rows:originalRows,column_labels,header_rows,long_cells,...metadata}=block
  const rows=text.rows?.map((row,r)=>row.map(cell=>text.header&&r===0?{inline:[{text:cell}],header:true}:cell))
  const content:Block=text.rows?{...metadata,...place,kind:'table',inline:[],rows:rows!,
    ...(text.header?{header_rows:1}:{})}:{...metadata,...place,kind:'paragraph',inline:[{text:text.content}]}
  const result=[content],parts=captionParts(block,captionText(text.caption))
  if(parts.length){
    let id=block.id
    if(id){
      const name=id+'-caption'
      id=name
      for(let suffix=2;ids.has(id);suffix++)id=name+'-'+suffix
      ids.add(id)
    }
    result.push({...place,id,kind:'paragraph',inline:parts})
  }
  return result
}

function markdownCell(value:string,inline=false){
  return notation(value).map(part=>{
    if('text' in part&&inline)return markdownLiteral(part.text)
    if('text' in part)return part.text.replace(/\\/g,'\\\\').replace(/\|/g,'\\|').replace(/\r\n?|\n/g,'<br>')
    checkCellMath(part.source)
    return part.source
  }).join('')
}
export function markdownCaption(value:string){return markdownLiteral(captionText(value))}
// A replacement in a Markdown image must not close its attribute or split a cell.
export function markdownAttribute(value:string,attribute:NonNullable<Occurrence['attribute']>){
  let label=captionText(value).replace(/\|/g,'&#124;')
  if(attribute!=='alt')label=label.replace(/"/g,'&quot;')
  if(attribute!=='title')label=label.replace(/\[/g,'&#91;').replace(/\]/g,'&#93;')
  return label
}
export function markdownText(text:TextReplacement){
  let output=text.content
  if(text.rows){
    const line=(values:string[])=>'| '+values.map(value=>markdownCell(value)).join(' | ')+' |'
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
export function readStructure(raw:unknown,translations?:Translations){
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
      ensure(field.text===unit.source&&(!('chapter' in unit)||unit.chapter===field.chapter),'CACHE','快照中的原文与书稿位置不一致。')
      const translated=!unit.keep&&!!unit.target&&!unit.priorDraft
      field.set(translated?unit.target:unit.source,unit.keep)
      if(!translations||!translated||unit.target===unit.source&&!unit.sameAsSource)return
      // Only walk paths produced by slots(book), never a path in a cache or
      // a reply. Equal formula text in another cell is a different binding.
      let owner:object=book
      for(const key of field.path.slice(0,-1))owner=Reflect.get(owner,key)
      const saved=cache.schema==='dsh.cache.v2'?cache.items[i]:undefined
      const initial=saved&&!saved.sourceChanged&&(!saved.initialSource||saved.initialSource===unit.source)&&
        (!saved.initialVersions||saved.initialVersions.sourceVersion===saved.sourceVersion)?saved.initial:undefined
      translations.set(owner,{current_translation:unit.target,...(initial?{previous_translation:initial}:{})})
    })
    for(const c of book.chapters)if(c.title_inline)c.title=titleText(c.title_inline)
    ensure(structure.safeParse(book).success,'CACHE','快照译文越出结构稿允许的范围，请先修正。')
  }
  return book
}

export function visitBook(book:Book,visit:Visit,translations?:Translations){
  // Append newly supported formula attachments after the original walk.
  // Never shift the IDs of existing occurrences or reparse formula text.
  const attachments:(()=>void)[]=[]
  const ids=new Set<string>()
  for(const group of [...book.chapters,...book.notes??[]])for(const block of group.blocks)if(block.id)ids.add(block.id)
  function single(parts:Inline[]){
    if(!translations)return
    const fields=parts.filter(p=>p.text?.trim())
    return fields.length===1?translations.get(fields[0]):undefined
  }
  function parts(items:Inline[],page:number|null,location:string,path:FieldPath,apply=visit,assetsOnly=false){
    return items.filter((p,i)=>{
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
        const replacementIssue=p.note||p.label||p.text?.trim()||assetsOnly?
          '这处图片还包含正文、注释或公式附属内容，请先拆分后再处理。':undefined
        const result=apply({kind:'image',page:a.page??page,location,display:false,quote:a.alt??'',caption:'',source:a,replacementIssue})
        if((result?.text||result?.omit)&&replacementIssue)throw new WorkbenchError('IMAGE',replacementIssue)
        if(result?.omit)return false
        if(result?.text){
          inlineText(result.text)
          delete p.asset
          p.text=result.text.content
        }else if(result?.asset)p.asset={...a,...result.asset,alt:result.caption||a.alt}
      }else if(p.text&&!assetsOnly){
        const mono=p.styles?.includes('code')
        const revised=equations(p.text,page,location,apply,{mono,translation:translations?.get(p),path:[...path,i,'text']})
        if(mono&&revised!==p.text)p.styles=p.styles!.filter(s=>s!=='code')
        p.text=revised
      }
      return true
    })
  }
  function body(blocks:Block[],location:string,path:FieldPath){
    let shift=0
    return blocks.flatMap((block:Illustrated,j)=>{
      const root=[...path,'blocks',j],inline=[...root,'inline']
      const a=block.asset,page=a?.page??(block.page_unknown?null:block.page??null)
      const label=inlineLabel(block.inline)
      const labelIndex=label?block.inline.findIndex(p=>p.text===label):-1
      const labelPosition=labelIndex<0?undefined:{path:[...inline,labelIndex,'text']}
      const reason=typeof block.reason==='string'?block.reason.slice(0,4000):''
      const suspect=block.suspect===true
      if(block.kind==='formula'){
        const math=transcribed(a),quote=standaloneBody(math||label)
        const editIssue=block.inline.length>1||block.inline.some(p=>p.asset||p.note||p.label)||
          a&&label&&(!math||standaloneBody(label)!==quote)?composite:undefined
        const result=visit({kind:'formula',page,location,display:true,quote,caption:'',source:a,suspect,editIssue,
          context:label||quote,position:labelPosition,...(translations?.get(block)??single(block.inline)),
          reason:reason||transcriptionIssue(a)||(block.inline.some(p=>p.styles?.includes('code'))?'公式使用打字机体':'')})
        if(result?.tex){
          ensure(!editIssue,'MATH',composite)
          delete block.asset
          const part=block.inline[0]??{}
          if(part.styles)part.styles=part.styles.filter(s=>s!=='code')
          block.inline=[{...part,text:'\\['+result.tex+'\\]',preserve:true}]
        }else if(result?.asset)block.asset={...a,...result.asset}
        if(block.inline.some(p=>p.asset))attachments.push(()=>{
          block.inline=parts(block.inline,page,location+' · 公式附属内容',inline,visit,true)
        })
        return [block]
      }
      if(['figure','image','table-image'].includes(block.kind)){
        const caption=[block.caption,block.image_caption,label].find(v=>typeof v==='string'&&v.trim())||''
        // Some exports repeat a caption in several fields. Only bind
        // byte-identical copies of the label, never a separate description.
        const fields:{path:FieldPath}[]=[]
        if(caption&&caption===label&&labelPosition)fields.push(labelPosition)
        if(caption&&caption===block.caption)fields.push({path:[...root,'caption']})
        if(caption&&caption===block.image_caption)fields.push({path:[...root,'image_caption']})
        if(caption&&caption===a?.alt)fields.push({path:[...root,'asset','alt']})
        const [position,...mirrors]=fields
        const labels=[block.caption,block.image_caption,label].flatMap(value=>typeof value==='string'&&value.trim()?[captionText(value)]:[])
        const distinct=new Set(labels).size>1||block.inline.some(p=>p.asset)
        const hasNotes=block.inline.some(p=>p.note||p.label)
        const tableIssue=block.rows?.length||block.column_labels?.length?'这张图片已有表格内容，请先单独保留原表格。':undefined
        const replacementIssue=tableIssue??(distinct||hasNotes?complexCaption:undefined)
        const result=visit({kind:'image',page,location,display:true,source:a,caption,inlineCaption:label,quote:a?.alt??'',suspect,reason,replacementIssue,
          checkRestoredCaption:value=>{captionParts(block,captionText(value))},
          context:caption,position,mirrors,...(caption===label?single(block.inline):undefined)})
        let kept=false,edited=false
        block.inline=parts(block.inline,page,location+' · 图注',inline,item=>{
          const change=visit({...item,captionPart:true,mirrors:item.context===caption&&position===labelPosition?mirrors:undefined})
          if(change?.keep)kept=true
          // Unchanged attachments also get a new media path in a copy.
          // A replacement image carries a caption, even when it is empty.
          if(change?.omit||change?.tex||change?.text||change?.caption!==undefined)edited=true
          return change
        })
        const proposed=result?.caption,newCaption=proposed!==undefined&&proposed!==caption
        if(result?.omit||result?.text||result?.caption!==undefined)
          ensure(!edited&&!(kept&&(result.omit||result.text||newCaption)),
            'IMAGE','图注中的内容也有独立决定，请先撤销其中一项，避免覆盖。')
        if((result?.omit||result?.text)&&tableIssue)throw new WorkbenchError('IMAGE',tableIssue)
        if(result?.omit||result?.text||newCaption)ensure(!distinct,'IMAGE',complexCaption)
        if(result?.omit){
          ensure(!hasNotes,'IMAGE',complexCaption)
          shift--
          return []
        }
        if(result?.text){
          const restored=textBlocks(block,result.text,ids)
          if(result.captureCaption&&restored[1]){
            const label=captionText(result.text.caption)
            const index=restored[1].inline.findIndex(part=>part.text===label)
            if(index>=0)result.captureCaption({path:[...path,'blocks',j+shift+1,'inline',index,'text']})
          }
          shift+=restored.length-1
          return restored
        }
        if(result?.asset)block.asset={...a,...result.asset}
        if(newCaption){
          block.inline=captionParts(block,proposed)
          if(block.asset&&(!a?.alt||a.alt.trim()===caption.trim()))block.asset.alt=proposed
          if(block.caption!==undefined)block.caption=proposed
          if(block.image_caption!==undefined)block.image_caption=proposed
        }else if(label){
          // An independent formula edit must update exact mirrors of the
          // inline caption. A descriptive alt may be different and stays so.
          const revised=inlineLabel(block.inline)
          if(revised!==label){
            if(typeof block.caption==='string'&&block.caption.trim()===label)block.caption=revised
            if(typeof block.image_caption==='string'&&block.image_caption.trim()===label)block.image_caption=revised
            if(block.asset?.alt?.trim()===label)block.asset.alt=revised
          }
        }
        return [block]
      }
      block.inline=parts(block.inline,page,location,inline)
      block.rows?.forEach((row,r)=>row.forEach((cell,i)=>{
        const cellLocation=location+' · 表格 '+(r+1)+' 行 '+(i+1)+' 列'
        const cellPath=[...root,'rows',r,i]
        if(typeof cell==='string')row[i]=equations(cell,page,cellLocation,visit,{path:cellPath})
        else cell.inline=parts(cell.inline,page,cellLocation,[...cellPath,'inline'])
      }))
      return [block]
    })
  }
  for(const [i,chapter] of book.chapters.entries()){
    const label=chapter.title||'未命名章节',page=chapter.page_unknown?null:chapter.first_page??null
    if(chapter.title_inline){
      const before=titleText(chapter.title_inline)
      chapter.title_inline=parts(chapter.title_inline,page,label+' · 章名',['chapters',i,'title_inline'])
      const after=titleText(chapter.title_inline)
      if(after!==before)chapter.title=after
    }
    else chapter.title=equations(chapter.title,page,label+' · 章名',visit,{translation:translations?.get(chapter),path:['chapters',i,'title']})
    chapter.blocks=body(chapter.blocks,label,['chapters',i])
  }
  for(const [i,note] of (book.notes??[]).entries())note.blocks=body(note.blocks,'注释 '+note.label,['notes',i])
  for(const apply of attachments)apply()
}

// Handle local Markdown figures and delimited expressions. Preserve punctuation,
// line endings, fenced examples and inline code. No remote images are fetched.
export function visitMarkdown(text:string,visit:Visit,fragment=false){
  const mark=String.fromCharCode(96)
  const fence=new RegExp('^ {0,3}('+mark+'{3,}|~{3,})')
  const figure=new RegExp(mark+'+[^'+mark+'\\n]*'+mark+'+|(?<!\\\\)!\\[([^\\]\\n]*)\\]\\((?:<([^>\\n]+)>|([^\\s()]+))(?:[ \\t]+"([^"\\n]*)")?\\)','gu')
  let buffer='',out='',block='',section='正文',cursor=0
  const newline=text.includes('\r\n')?'\r\n':'\n'
  function standaloneFigure(start:number,end:number){
    // Check adjacent lines only. Splitting the entire remaining chapter for
    // every figure would make source filtering quadratic in illustrated books.
    const before=buffer.lastIndexOf('\n',start-1)
    if(buffer.slice(before+1,start).trim())return false
    if(before>0){
      const previous=buffer.slice(buffer.lastIndexOf('\n',before-1)+1,before)
      if(previous.trim()&&!/^#{1,6}[ \t]+/.test(previous))return false
    }
    const after=buffer.indexOf('\n',end)
    if(after===-1)return !buffer.slice(end).trim()
    const next=buffer.indexOf('\n',after+1)
    return !buffer.slice(end,next<0?buffer.length:next).trim()
  }
  function flush(){
    if(!buffer)return
    const offset=cursor-buffer.length
    let at=0
    for(const m of buffer.matchAll(figure)){
      if(m[0].startsWith(mark))continue
      out+=equations(buffer.slice(at,m.index),null,section,visit,{offset:offset+at,markdown:text})
      const [,alt,quoted,plain,title]=m
      const standalone=standaloneFigure(m.index,m.index+m[0].length)
      const start=offset+m.index+(title?m[0].lastIndexOf('"')-title.length:2)
      const shared=!!title&&title===alt,altStart=offset+m.index+2
      const replacementIssue=/\[\^[^\]]+\]/.test(title||alt)?complexCaption:undefined
      const result=visit({kind:'image',page:null,location:section,display:standalone,source:{path:quoted||plain,alt},replacementIssue,
        caption:title||alt,quote:alt,context:title||alt,attribute:shared?'both':title?'title':'alt',
        position:{start,end:start+(title||alt).length},mirrors:shared?[{start:altStart,end:altStart+alt.length}]:undefined})
      if((result?.text||result?.omit||result?.caption!==undefined)&&replacementIssue)
        throw new WorkbenchError('IMAGE',replacementIssue)
      if(result?.text){
        if(!standalone)inlineText(result.text)
        out+=standalone?markdownText(result.text).replace(/\r\n?|\n/g,newline):markdownCell(result.text.content,true)
        if(standalone&&result.captureCaption){
          const label=markdownCaption(result.text.caption)
          if(label)result.captureCaption({start:out.length-label.length,end:out.length})
        }
        at=m.index+m[0].length
        continue
      }
      if(!result?.omit){
        if(!result?.asset)out+=m[0]
        else{
          // Keep the source spelling around the destination. The caption is
          // the title when present, and a distinct alt still describes the art.
          const start=m[0].indexOf('](')+2+(quoted?1:0)
          let left=m[0].slice(0,start),right=m[0].slice(start+(quoted||plain).length)
          if(result.caption!==undefined&&result.caption!==(title||alt)){
            const caption=captionText(result.caption)
            if(title)right=right.slice(0,right.indexOf('"')+1)+markdownAttribute(caption,shared?'both':'title')+'")'
            if(!title||shared)left='!['+markdownAttribute(caption,shared?'both':'alt')+']('+(quoted?'<':'')
          }
          out+=left+result.asset.path+right
        }
      }
      at=m.index+m[0].length
    }
    out+=equations(buffer.slice(at),null,section,visit,{offset:offset+at,markdown:text})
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
    cursor+=line.length
  }
  flush()
  ensure(!fragment||!block,'INPUT','修订片段的代码围栏未闭合，会改变后续正文或公式边界。')
  return out
}
