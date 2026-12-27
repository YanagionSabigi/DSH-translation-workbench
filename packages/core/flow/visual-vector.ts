import {DOMParser,onErrorStopParsing,type Element} from '@xmldom/xmldom'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import type {Drawing} from '../../contracts/visual-review.ts'
import {checkedText,describe,type Home} from './materials.ts'
import type {Evidence} from './visual-inventory.ts'

export const drawingLimit=2*1024**2
const ns='http://www.w3.org/2000/svg'
const spaces=new Map([['xmlns',ns],['xmlns:xlink','http://www.w3.org/1999/xlink'],
  ['xmlns:inkscape','http://www.inkscape.org/namespaces/inkscape']])
const primitives=new Set('path rect ellipse circle line polygon polyline'.split(' '))
const elements=new Set([...primitives,'svg','title','desc','text','tspan','g','defs','use','clipPath',
  'marker','linearGradient','radialGradient','stop'])
const attrs=new Set(('version viewBox width height preserveAspectRatio id opacity transform x y x1 x2 y1 y2 dx dy cx cy r rx ry '+
  'points d fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit '+
  'stroke-dasharray stroke-dashoffset vector-effect text-anchor dominant-baseline alignment-baseline baseline-shift '+
  'font-size font-family font-style font-weight letter-spacing word-spacing textLength lengthAdjust rotate '+
  'offset stop-color stop-opacity gradientUnits gradientTransform spreadMethod fx fy clip-path clip-rule clipPathUnits '+
  'markerWidth markerHeight markerUnits orient refX refY marker-start marker-mid marker-end data-text role aria-label').split(' '))
const invalid='请使用带 viewBox 和有效图形或文字的静态 SVG 矢量图。移除脚本、样式表、位图、外链和外部字体。'
function check(ok:unknown):asserts ok{
  ensure(ok,'IMAGE',invalid)
}

// Reject empty geometry without executing a renderer. The actual visual
// result, including clipping, labels and fidelity, still needs human review.
const coordinate=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:pt|px|cm|mm|in|%)?$/i
function drawable(node:Element){
  const size=(name:string)=>{
    const value=node.getAttribute(name)?.trim()??''
    return coordinate.test(value)?parseFloat(value):0
  }
  switch(node.tagName){
    case 'rect':return size('width')>0&&size('height')>0
    case 'circle':return size('r')>0
    case 'ellipse':return size('rx')>0&&size('ry')>0
    case 'line':return size('x1')!==size('x2')||size('y1')!==size('y2')
    case 'polyline':
    case 'polygon':{
      const points=node.getAttribute('points')?.trim().split(/[,\s]+/)??[]
      return points.length>=(node.tagName==='polygon'?6:4)&&points.length%2===0&&points.every(v=>coordinate.test(v))
    }
    case 'path':{
      const path=node.getAttribute('d')?.trim()??''
      if(!/^[Mm]/.test(path)||/[^aAcChHlLmMqQsStTvVzZ0-9eE+.,\s-]/.test(path))return false
      // M can be followed by an implicit L. M by itself only moves the pen.
      let command='',values=0
      for(const [token] of path.matchAll(/[a-z]|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi)){
        if(/^[a-z]/i.test(token)){
          if(command==='m'&&values<2)return false
          command=token.toLowerCase();values=0
        }else{
          values++
          const required=command==='m'?4:command==='a'?7:command==='c'?6:
            command==='s'||command==='q'?4:command==='h'||command==='v'?1:command==='l'||command==='t'?2:Infinity
          if(values>=required)return true
        }
      }
      return false
    }
    default:return false
  }
}

// The material service only exposes checked artwork as an image. Never load an
// HTML document, run a compiler, resolve external entities or follow URLs.
export function checkVector(text:string){
  const xml=text.trim().replace(/^<\?xml\s+version=(?:"1\.0"|'1\.0')(?:\s+encoding=(?:"utf-8"|'utf-8'))?\s*\?>\s*/i,'')
  check(xml.startsWith('<svg')&&xml.endsWith('</svg>')&&!/<(?:\?|!(?!--))|[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(xml))
  check(xml.split('<',18002).length<=18001)
  let root:Element|null
  try{root=new DOMParser({onError:onErrorStopParsing}).parseFromString(xml,'image/svg+xml').documentElement}
  catch{throw new WorkbenchError('IMAGE',invalid)}
  check(root&&root.tagName==='svg'&&root.getAttribute('xmlns')===ns)
  const box=root.getAttribute('viewBox')?.trim().split(/[,\s]+/).map(Number)
  check(box?.length===4&&box.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e7)&&box[2]>0&&box[3]>0)
  for(const name of ['width','height']){
    const size=root.getAttribute(name)
    if(size!==null)check(/^(?:\d+(?:\.\d*)?|\.\d+)(?:pt|px|cm|mm|in|%)?$/.test(size)&&parseFloat(size)>0&&parseFloat(size)<=12000)
  }
  const ids=new Map<string,string>(),links:{id:string,kinds:string[]}[]=[]
  const glyphs=new Set<string>(),visibleUses=new Set<string>()
  let count=0,paint=false
  function visit(node:Element,depth:number,definition:boolean,hidden=false){
    const tag=node.tagName
    check(++count<=8000&&depth<=48&&elements.has(tag)&&node.namespaceURI===ns&&(depth===0||tag!=='svg'))
    const inside=definition||tag==='defs'||tag==='clipPath'||tag==='marker'
    hidden=hidden||parseFloat(node.getAttribute('opacity')??'1')===0
    if(tag==='path')check(node.getAttribute('d')?.trim())
    if(tag==='polygon'||tag==='polyline')check(node.getAttribute('points')?.trim())
    if(!hidden&&drawable(node)){
      if(!inside)paint=true
      if(tag==='path'&&node.hasAttribute('id'))glyphs.add(node.getAttribute('id')!)
    }
    for(let i=0;i<node.attributes.length;i++){
      const {name,value}=node.attributes.item(i)!
      if(spaces.has(name)){check(depth===0&&spaces.get(name)===value);continue}
      if(name==='href'||name==='xlink:href'){
        // PDF converters reference a repeated glyph by its path. Restrict the
        // target to a leaf so one use can never expand a chain of other uses.
        check(tag==='use'&&/^#[A-Za-z_][\w.-]*$/.test(value))
        links.push({id:value.slice(1),kinds:['path']})
        if(!inside&&!hidden)visibleUses.add(value.slice(1))
        continue
      }
      check(attrs.has(name)&&!/[\\@]|\/\*|(?:data|https?|file|javascript):/i.test(value))
      if(name==='id'){
        check(/^[A-Za-z_][\w.-]*$/.test(value)&&!ids.has(value))
        ids.set(value,tag)
      }
      if(/url\s*\(/i.test(value)){
        const ref=/^url\(#([A-Za-z_][\w.-]*)\)$/.exec(value)
        check(ref&&!inside)
        const kinds=name==='clip-path'?['clipPath']:name.startsWith('marker-')?['marker']:
          name==='fill'||name==='stroke'?['linearGradient','radialGradient']:[]
        links.push({id:ref[1],kinds})
      }
    }
    if(tag==='use')check(node.hasAttribute('xlink:href')!==node.hasAttribute('href'))
    for(let c=node.firstChild;c;c=c.nextSibling){
      if(c.nodeType===1){
        check(!['title','desc'].includes(tag))
        check(!primitives.has(tag)&&tag!=='use'||['title','desc'].includes(c.nodeName))
        visit(c as Element,depth+1,inside,hidden)
      }else if(c.nodeType===8)check(!/[<>]|--/.test(c.textContent??''))
      else{
        check(c.nodeType===3&&(!c.textContent?.trim()||['text','tspan','title','desc'].includes(tag)))
        if(!inside&&!hidden&&(tag==='text'||tag==='tspan')&&c.textContent?.trim())paint=true
      }
    }
  }
  visit(root,0,false)
  check((paint||[...visibleUses].some(id=>glyphs.has(id)))&&links.every(({id,kinds})=>kinds.includes(ids.get(id)??'')))
}

export function sourceFile(home:Home,drawing:Drawing):Evidence{
  const file=describe(home,join(home.root,drawing.source.path),'record')
  ensure(file.item.key===drawing.source.key&&checkedText(home,file,drawingLimit).sha===drawing.sha,
    'STALE','制图源码已变化，请打回重做。')
  return {...file,sha:drawing.sha}
}

export function readDrawing(home:Home,dir:string,id:string,kind:Drawing['kind']){
  const file=(ext:string)=>{
    const path=join(dir,id+'.'+ext)
    ensure(existsSync(path),'IMAGE','缺少矢量图文件 重绘/'+id+'.'+ext+'，请按本轮要求补齐源码和成图。')
    const row=describe(home,path,'record')
    ensure(row.item.size<=drawingLimit,'SIZE',row.item.name+' 超过 2 MiB，请简化路径。')
    const data=checkedText(home,row,drawingLimit)
    return {file:{...row,sha:data.sha},text:data.text}
  }
  const source=file(kind)
  let svg:string
  if(kind==='html'){
    // Accept only a standalone inline SVG fragment with an optional charset.
    svg=source.text.trim().replace(/^<meta\s+charset=(?:"utf-8"|'utf-8')\s*\/?>\s*/i,'')
    ensure(svg.startsWith('<svg'),'IMAGE',id+'.html 只需包含 UTF-8 声明和一个内联 SVG。')
  }else{
    ensure(!source.text.includes('\0')&&/\\(?:begin\s*\{(?:tikzpicture|axis|picture)\}|tikz\b)/.test(source.text),
      'IMAGE',id+'.tex 缺少 TikZ、PGFPlots 或 picture 绘图源码。')
    svg=file('svg').text
  }
  try{checkVector(svg)}catch{throw new WorkbenchError('IMAGE',id+' 的成图不符合要求。'+invalid)}
  return {kind,source:source.file,svg}
}
