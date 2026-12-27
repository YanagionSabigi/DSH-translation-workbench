import {mathjax} from 'mathjax-full/js/mathjax.js'
import {TeX} from 'mathjax-full/js/input/tex.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'
import {SVG} from 'mathjax-full/js/output/svg.js'
import {liteAdaptor} from 'mathjax-full/js/adaptors/liteAdaptor.js'
import {RegisterHTMLHandler} from 'mathjax-full/js/handlers/html.js'
import type {LiteElement} from 'mathjax-full/js/adaptors/lite/Element.js'

const adaptor=liteAdaptor()
RegisterHTMLHandler(adaptor)
function engine() {
  const input=new TeX({packages:['base','ams'],maxBuffer:8192,maxMacros:500,
    formatError:(_:unknown,e:Error)=>{throw e}})
  return mathjax.document('',{InputJax:input,OutputJax:new SVG({fontCache:'none'})})
}
let document:ReturnType<typeof engine>|undefined
export type Graphic={svg:string,width:number,height:number,baseline:number,alt:string}

function description(source:string) {
  return source
    .replace(/\\(?:,|;|:|!|quad\b|qquad\b| )/g,' ')
    .replace(/\\(?:mathrm|mathbf|mathsf|mathit|text|operatorname)\{([^{}]+)\}/g,'$1')
    .replace(/\\(?:bar|overline)\s*(?:\{([a-zA-Z])\}|([a-zA-Z]))/g,(_,a,b)=>(a||b)+'\u0305')
    .replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/gu,'($1) / ($2)')
    .replace(/\\sqrt\{([^{}]+)\}/gu,'√($1)').replace(/\\pi\b/g,'π').replace(/\\times\b/g,'×')
    .replace(/\\cdot\b/g,'·').replace(/\\pm\b/g,'±').replace(/\\leq?\b/g,'≤').replace(/\\geq?\b/g,'≥')
    .replace(/\\(sin|cos|tan|log|ln|exp)\b/g,'$1')
    .replace(/_([0-9])(?!\d)/g,(_,digit)=>'₀₁₂₃₄₅₆₇₈₉'[Number(digit)])
    .replace(/\^2(?!\d)/g,'²').replace(/\^3(?!\d)/g,'³').replace(/\\(?:left|right)\b/g,'')
    .replace(/\\([A-Za-z]+)/g,' $1 ').replace(/[{}\\]/g,'').replace(/\s+/g,' ').trim()
}

// No document preamble, macro definitions, dynamic extensions, HTML links or filesystem.
export function renderFormula(source:string,display:boolean):Graphic {
  if (!source.trim() || source.length>4096 || /\\(?:[egx]?def|[a-z]*(?:command|environment)|require|input|include|openout|write|read|catcode|csname|special|unicode|href|style|class|cssId|html[a-z]*|label|ref|eqref|tag|new[A-Za-z]*|renew[A-Za-z]*|let|futurelet|expandafter|loop)\b/i.test(source))
    throw Error('公式为空、过长或含不支持的命令。')
  try {
    document??=engine()
    const container=document.convert(source,{display}) as LiteElement
    const svg=adaptor.firstChild(container) as LiteElement
    const box=adaptor.getAttribute(svg,'viewBox').split(' ').map(Number)
    const [x,y,w,h]=box
    if (box.length!==4 || !box.every(Number.isFinite) || w<=0 || h<=0 || w>99000 ||
      h>(display?17500:11500) || Math.abs(y+h)>18000) throw Error()
    // MathJax paths use 1000 units per em. Retain the actual descender and
    // add a small transparent margin so radicals and overbars survive conversion.
    const pad=30
    const width=(w+2*pad)/1000,height=(h+2*pad)/1000,baseline=-(y+h+pad)/1000
    adaptor.setAttribute(svg,'viewBox',[x-pad,y-pad,w+2*pad,h+2*pad].join(' '))
    adaptor.setAttribute(svg,'width',String(width*100))
    adaptor.setAttribute(svg,'height',String(height*100))
    adaptor.removeAttribute(svg,'style')
    const xml=adaptor.outerHTML(svg).replaceAll('currentColor','#10141a')
    if (xml.length>1500000 || !xml.includes('<path') || /<(?!(?:\/?(?:g|svg|path|rect|text|line|polygon|polyline|circle|ellipse|title|desc))\b)|\s(?:href|[a-z]+:href|on[a-z]+)=|url\s*\(|data-mml-node="merror"/i.test(xml))
      throw Error()
    return {svg:xml,width,height,baseline,alt:description(source)||'数学公式'}
  } catch {
    document=undefined
    throw Error('数学式无法排版，请检查括号、命令和长度。')
  }
}
