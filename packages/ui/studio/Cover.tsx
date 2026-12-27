import {useFileDrop} from '../file-drop.ts'
import React,{useEffect,useRef,useState} from 'react'
import {centered,covers,coverPixels,cropBox,maxCover,pages,type Crop,type Design,type Layout} from '../../contracts/studio.ts'
import {rasterize} from './svg.ts'
import {PageSize} from './Layout.tsx'

export type Photo={bitmap:ImageBitmap,file:Blob,id?:string,sha256?:string}
export async function decodeImage(file:Blob,layout?:Layout):Promise<Photo>{
  if(layout&&(file.type==='image/svg+xml'||file instanceof File&&/\.svg$/i.test(file.name)))
    file=await rasterize(file,layout)
  if(file.size<16||file.size>maxCover||!['image/jpeg','image/png','image/webp'].includes(file.type))
    throw Error('请使用 16 MiB 以内的静态 JPG、PNG 或 WebP 图片。')
  let bitmap:ImageBitmap
  try {bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}
  catch {throw Error('无法读取图片，请换一张 JPG、PNG 或 WebP。')}
  if(bitmap.width*bitmap.height>40_000_000) {
    bitmap.close()
    throw Error('图片超过 4000 万像素，请先缩小再选取。')
  }
  return {bitmap,file}
}

function dimensions(pic:Photo,c:Crop) {
  const {width,height}=pic.bitmap
  return Number(c.rotation)%180?{w:height,h:width}:{w:width,h:height}
}

export function CoverArt({d,kind=d.settings.layout.cover,small=false}:{d:Design,kind?:Layout['cover'],small?:boolean}) {
  const color=kind==='folio'?['#183F3D','#FFFDF5','#D5B274']:
    kind==='seal'?['#FFF9EE','#442A20','#A43F2B']:['#162D55','#F6FAFF','#94BEEB']
  const [bg,fg,ink]=color
  const {width,height}=pages[d.settings.layout.paper]
  const w=240,h=w*height/width
  const xx=kind==='seal'?127:120
  const field=(s:string,y:number,sz:number,maxRows:number,fill:string,weight=400)=>{
    if(!s.trim())return null
    const text=Array.from(s.trim())
    const count=Math.min(maxRows,Math.ceil(text.length/(175/sz)))
    const length=Math.ceil(text.length/count)
    const rows=Array.from({length:count},(_,i)=>text.slice(i*length,(i+1)*length).join(''))
    const size=Math.min(sz,171/length)
    return <text textAnchor="middle" fill={fill} fontSize={size} fontWeight={weight} fontFamily="SimSun,Songti SC,serif">
      {rows.map((row,i)=><tspan key={i} x={xx} y={y*h+(i-(count-1)/2)*size*1.25+size*.36}>{row}</tspan>)}
    </text>
  }
  return <svg aria-hidden="true" viewBox={'0 0 '+w+' '+h} className={small?'s-mini':'s-jacket'}>
    <rect width={w} height={h} fill={bg}/>
    {kind==='folio'?<>
      {[12,15].map(v=><rect key={v} x={v} y={v} width={w-v*2} height={h-v*2} fill="none" stroke={ink} strokeWidth={v===12?.6:.25}/>)}
      <path d={'M106 '+h*.22+'h28'} stroke={ink} strokeWidth=".6"/>
      <circle cx="149" cy={h*.65} r="6" fill={ink}/>
      {Array.from({length:13},(_,i)=><path key={i} d={'M29 '+(.73+.0054*i)*h+
        ' C77 '+(.73+.0043*i)*h+' 94 '+(.59+.0085*i)*h+' 130 '+(.7+.0035*i)*h+
        ' S187 '+(.67+.0063*i)*h+' 211 '+(.71+.0048*i)*h}
        stroke={ink} opacity={.92-i*.043} strokeWidth=".28" fill="none"/>)}
    </>:kind==='seal'?<>
      <rect x="17" y={h*.04} width="3" height={h*.92} fill={ink}/>
      <path d={'M24 '+h*.04+'v'+.92*h+'M43 '+.24*h+'h168M43 '+.61*h+'h168'} stroke={ink} strokeWidth=".42"/>
      <rect x="118" y={h*.72-9} width="18" height="18" stroke={ink} fill="none"/>
      <text x={xx} y={h*.72+4} textAnchor="middle" fill={ink} fontFamily="KaiTi,serif" fontSize="12">文</text>
    </>:<>
      <path d={'M34 '+h*.12+'h172'} stroke={ink} strokeWidth=".5"/>
      <path d={'M34 '+h*.12+'h45'} stroke={ink} strokeWidth="1.5"/>
      {Array.from({length:12},(_,i)=><circle key={i} cx="182" cy={.97*h} r={38+i*6.5}
        fill="none" stroke={ink} opacity={.3+i*.03} strokeWidth=".28"/>)}
      <circle cx="101" cy={.85*h} r="3" fill={ink}/><circle cx="151" cy={.71*h} r="1.6" fill={fg}/>
    </>}
    {field(d.series,kind==='orbit'?.19:.17,7,2,ink)}
    {field(d.title||'书名',kind==='seal'?.39:.37,20,3,fg,700)}
    {field(d.subtitle,kind==='folio'?.55:kind==='seal'?.54:.52,8,2,ink)}
    {field(d.author,kind==='orbit'?.63:.87,8,2,fg)}
  </svg>
}

type Art={d:Design,photo?:Photo,crop:Crop}
export function Cropped({d,photo,crop,change}:Art & {change?:(c:Crop)=>void}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const drag=useRef<{x:number,y:number,start:Crop}>()
  const {width,height}=pages[d.settings.layout.paper]
  const {w,h}=photo?dimensions(photo,crop):{w:1,h:1}
  const cut=cropBox(w,h,width,height,crop)
  useEffect(()=>{
    const el=canvas.current
    if(!el||!photo)return
    const ctx=el.getContext('2d')!
    ctx.save()
    ctx.fillStyle='white';ctx.fillRect(0,0,el.width,el.height)
    ctx.scale(el.width/cut.w,el.height/cut.h)
    ctx.translate(w/2-cut.x,h/2-cut.y)
    ctx.rotate(Number(crop.rotation)*Math.PI/180)
    ctx.drawImage(photo.bitmap,-photo.bitmap.width/2,-photo.bitmap.height/2)
    ctx.restore()
  },[photo,crop,width,height])
  if(!photo)return <div className="s-nopicture">选图后可调整取景</div>
  const clamp=(n:number)=>Math.min(1,Math.max(0,n))
  return <canvas ref={canvas} width={width*5} height={height*5} aria-label={change?'拖动封面调整取景':'裁切后的封面'}
    className={change?'s-cropper':'s-jacket'}
    onPointerDown={e=>{
      if(!change)return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current={x:e.clientX,y:e.clientY,start:crop}
    }}
    onLostPointerCapture={()=>{drag.current=undefined}}
    onPointerMove={e=>{
      const mark=drag.current
      if(!change||!mark)return
      const box=e.currentTarget.getBoundingClientRect()
      change({...crop,
        x:w-cut.w>.001?clamp(mark.start.x-(e.clientX-mark.x)*cut.w/box.width/(w-cut.w)):.5,
        y:h-cut.h>.001?clamp(mark.start.y-(e.clientY-mark.y)*cut.h/box.height/(h-cut.h)):.5})
    }}/>
}

type Editor=Art & {setCrop:(c:Crop)=>void,pick:(file:File)=>void,layout:(part:Partial<Layout>)=>void}
export function invalidEdge(l:Layout) {
  const edge=l.coverOutput
  return typeof edge==='number'&&(!Number.isInteger(edge)||edge<640||edge>4800)
}

function Resolution({value:l,update}:{value:Layout,update:(d:Partial<Layout>)=>void}){
  const edge=l.coverOutput
  const pixels=coverPixels(l)
  return <>
    <label className="s-line">封面分辨率
      <select aria-label="封面分辨率" value={typeof edge==='number'?'custom':edge??'standard'}
        onChange={e=>update({coverOutput:e.target.value==='custom'?pixels.height:
          e.target.value==='print'?'print':undefined})}>
        <option value="standard">标准 · 254 dpi</option><option value="print">印刷 · 300 dpi</option>
        <option value="custom">自定长边</option>
      </select>
    </label>
    {typeof edge==='number'&&<label>封面长边（像素）
      <input type="number" aria-label="封面长边" min={640} max={4800} value={edge||''}
        onChange={e=>update({coverOutput:Number(e.target.value)})}/>
      <small className={invalidEdge(l)?'s-low':''}>请输入 640 至 4800 的整数。短边按纸型比例计算。</small>
    </label>}
    {!invalidEdge(l)&&<small>输出 {pixels.width} × {pixels.height} px，匹配 {pages[l.paper].label} 纸型。改变输出像素不会移动取景。</small>}
  </>
}

export function CoverControls({d,photo,crop,setCrop,pick,layout}:Editor){
  const l=d.settings.layout,choice=l.cover
  const {width,height}=pages[l.paper]
  const file=useRef<HTMLInputElement>(null)
  const drop=useFileDrop(pick)
  const {w,h}=photo?dimensions(photo,crop):{w:1,h:1}
  const area=cropBox(w,h,width,height,crop)
  const pixels=coverPixels(l)
  const dpi=Math.round(25.4*Math.min(area.w,pixels.width)/width)
  const enlarge=area.h+1<pixels.height
  return <div className="s-form">
    <div><h3>TeX 封面</h3>
      <div className="s-covers">
        {(['folio','seal','orbit'] as const).map(k=><button key={k} aria-pressed={choice===k} onClick={()=>layout({cover:k})}>
          <CoverArt d={d} kind={k} small/>{covers[k]}</button>)}
      </div>
      <div className="s-pair s-pickstyle">
        <button aria-pressed={choice==='photo'} onClick={()=>layout({cover:'photo'})}>上传图片</button>
        <button aria-pressed={choice==='none'} onClick={()=>layout({cover:'none'})}>不加封面</button>
      </div>
      {choice!=='photo'&&choice!=='none'&&<small>书名、副标题、作者和系列取自稿件。单独生成 EPUB 时采用同款位图设计。</small>}
    </div>
    <PageSize layout={l} change={layout}/>
    {choice!=='none'&&<Resolution value={l} update={layout}/>}
    {choice==='photo'&&<>
      <div className={'s-photo'+(drop.over?' s-over':'')} {...drop.events}>
        {drop.problem&&<small role="alert">{drop.problem}</small>}
        <input ref={file} aria-label="封面图片" type="file" accept="image/jpeg,image/png,image/webp,image/svg+xml,.svg" hidden
          onChange={e=>{if(e.target.files?.[0])pick(e.target.files[0]);e.target.value=''}}/>
        {photo&&<Cropped d={d} photo={photo} crop={crop} change={setCrop}/>}
        <button onClick={()=>file.current?.click()}>{photo?'更换图片':'选择封面图'}</button>
        <small>{photo?'拖动图片或用下方滑块调整取景。':'支持 JPG、PNG、WebP 或静态 SVG。位图限 16 MiB，SVG 限 2 MiB。'}</small>
      </div>
      {photo&&<>
        <div>
          <b>{w} × {h} px　→　{pixels.width} × {pixels.height} px</b>
          <small className={dpi<150||enlarge?'s-low':''}>有效分辨率约 {dpi} dpi{dpi<150?'，放大可能模糊。':enlarge?'，将放大原图。':'。'}铺满封面，不叠加文字，原件保持不变。</small>
        </div>
        <div className="s-tuners">
          {(['zoom','x','y'] as const).map((k,i)=><label key={k} className="s-line">{['缩放','水平','垂直'][i]}
            <input aria-label={['封面缩放','水平取景','垂直取景'][i]} type="range" min={i?0:1} max={i?1:4} step={.01}
              disabled={i===1?w-area.w<.01:i===2?h-area.h<.01:false}
              value={crop[k]} onChange={e=>setCrop({...crop,[k]:Number(e.target.value)})}/>
            <output>{Math.round(crop[k]*100)}%</output>
          </label>)}
        </div>
        <div className="s-pair">
          <button onClick={()=>setCrop({...centered,rotation:String((Number(crop.rotation)+90)%360) as Crop['rotation']})}>旋转 90°</button>
          <button onClick={()=>setCrop(centered)}>重置取景</button>
        </div>
      </>}
    </>}

  </div>
}
