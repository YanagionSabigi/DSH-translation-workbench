import {coverPixels,type Layout} from '../../contracts/studio.ts'

const allowed=new Set(('svg g path rect circle ellipse line polyline polygon title desc text tspan defs '+
  'linearGradient radialGradient stop clipPath').split(' '))
const attrs=new Set(('xmlns viewBox xmlns:xlink width height preserveAspectRatio id opacity transform x x1 x2 y y1 y2 dx dy cx cy r rx ry '+
  'points d fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin '+
  'stroke-dasharray stroke-dashoffset stroke-miterlimit vector-effect offset stop-color stop-opacity '+
  'gradientUnits gradientTransform spreadMethod fx fy clip-path clip-rule '+
  'text-anchor dominant-baseline font-size font-family font-style font-weight letter-spacing word-spacing '+
  'textLength lengthAdjust rotate').split(' '))
const ns='http://www.w3.org/2000/svg'
function reject():never{throw Error('SVG 只允许静态矢量图形和文字。请移除脚本、样式表、链接、图片或外部字体。')}

/** No attachment to the DOM. Validate a limited XML tree, then decode it only
 * as a local image. The worker and the book receive a raster crop, never SVG. */
export async function rasterize(file:Blob,layout:Layout){
  if(file.size>2*1024*1024)throw Error('SVG 文件请控制在 2 MiB 内。')
  const raw=(await file.text()).trim().replace(/^<\?xml\s[^?]*\?>\s*/i,'')
  if(/<\?|<!DOCTYPE|<!ENTITY|<\!\[CDATA/i.test(raw))reject()
  const doc=new DOMParser().parseFromString(raw,'image/svg+xml')
  const root=doc.documentElement
  if(root.localName!=='svg'||root.namespaceURI!==ns||doc.querySelector('parsererror'))reject()
  const elements=[root,...Array.from(root.querySelectorAll('*'))]
  if(elements.length>8000)reject()
  for(const el of elements){
    if(!allowed.has(el.localName)||el.namespaceURI!==ns||el.prefix||el!==root&&el.localName==='svg')reject()
    for(const attr of Array.from(el.attributes)){
      const {name,value}=attr
      if(!attrs.has(name)||value.includes('\\')||value.includes('/*')||value.includes('@'))reject()
      if(name==='xmlns'||name==='xmlns:xlink'){
        if(el!==root||value!==(name==='xmlns'?ns:'http://www.w3.org/1999/xlink'))reject()
      }else if(/url\s*\(/i.test(value)&&!/^url\(#[A-Za-z][\w-]*\)$/.test(value)||/javascript:|data:|https?:|file:/i.test(value))reject()
    }
  }
  const view=root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const origin=view??[0,0,Number(root.getAttribute('width')),Number(root.getAttribute('height'))]
  if(origin.length!==4||!origin.every(Number.isFinite)||origin[2]<=0||origin[3]<=0)
    throw Error('请为 SVG 指定有效的 viewBox 或宽高。')
  const target=coverPixels(layout)
  // Rasterize with headroom for recropping before making the final-size cover.
  const scale=Math.min(4800/Math.max(origin[2],origin[3]),1.5*Math.max(target.width/origin[2],target.height/origin[3]))
  const width=Math.round(origin[2]*scale),height=Math.round(origin[3]*scale)
  if(!width||!height)reject()
  root.setAttribute('viewBox',origin.join(' '));root.setAttribute('width',String(width));root.setAttribute('height',String(height))
  const xml=new XMLSerializer().serializeToString(root)
  const url=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}))
  try{
    const image=new Image();image.src=url;await image.decode()
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error('无法预览 SVG。')
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,width,height)
    ctx.drawImage(image,0,0,width,height)
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(Error('未能绘制 SVG。')),'image/png'))
  }finally{URL.revokeObjectURL(url)}
}
