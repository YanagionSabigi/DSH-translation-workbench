import React from 'react'
import {fontList,headers,folios,pages,palettes,quoteKinds,type Layout} from '../../contracts/studio.ts'

type Editor={layout:Layout,change:(l:Partial<Layout>)=>void}
export function PageSize({layout:l,change:set}:Editor){
  return <label className="s-line">成品尺寸
    <select aria-label="成品尺寸" value={l.paper} onChange={e=>set({paper:e.target.value as Layout['paper']})}>
      {Object.entries(pages).map(([id,p])=><option key={id} value={id}>{p.label} · {p.width} × {p.height} mm</option>)}
    </select>
  </label>
}

export function LayoutControls({layout:l,change:set}:Editor) {
  return <div className="s-form">
    <div>
      <h3>正文字体</h3>
      <div className="s-fonts">{Object.entries(fontList).map(([id,f])=>
        <button key={id} aria-pressed={l.font===id} onClick={()=>set({font:id as Layout['font']})}>
          <span aria-hidden="true" style={{fontFamily:f.css}}>永</span>{f.label}
        </button>)}
      </div>
    </div>
    <div className="s-tuners">
      <label className="s-line">字号
        <input aria-label="正文字号" type="range" min={9} max={18} step={.5} value={l.size}
          onChange={e=>set({size:Number(e.target.value)})}/><output>{l.size} pt</output>
      </label>
      <label className="s-line">行距
        <input aria-label="正文行距" type="range" min={1.25} max={2.2} step={.05} value={l.leading}
          onChange={e=>set({leading:Number(e.target.value)})}/><output>{l.leading.toFixed(2)} 倍</output>
      </label>
    </div>
    <label className="s-check"><input type="checkbox" checked={l.indent} onChange={e=>set({indent:e.target.checked})}/>
      正文首行缩进两字</label>
    <div>
      <label className="s-check"><input type="checkbox" checked={l.embed} onChange={e=>set({embed:e.target.checked})}/>
        EPUB 内嵌 Fandol 中文字体</label>
      <small>内嵌约增加 3–8 MB。阅读器可覆盖字体和字号。</small>
    </div>
    <div className="s-cut">
      <h3>正文配色</h3>
      <div className="s-palette">{Object.entries(palettes).map(([id,p])=>
        <button key={id} aria-pressed={l.palette===id} onClick={()=>set({palette:id as Layout['palette']})}>
          <i style={{background:p.accent,borderColor:p.wash}}/>{p.label}
        </button>)}
      </div>
    </div>
    <label className="s-line">引用框
      <select aria-label="引用框" value={l.quote} onChange={e=>set({quote:e.target.value as Layout['quote']})}>
        {Object.entries(quoteKinds).map(([id,v])=><option key={id} value={id}>{v}</option>)}
      </select>
    </label>
    <div className="s-cut"><h3>TeX 内页</h3><PageSize layout={l} change={set}/></div>
    <label className="s-line">页眉内容
      <select aria-label="页眉内容" value={l.header} onChange={e=>set({header:e.target.value as Layout['header']})}>
        {Object.entries(headers).map(([id,v])=><option key={id} value={id}>{v}</option>)}
      </select>
    </label>
    {l.header==='custom'&&<label>自定义页眉<input maxLength={50} value={l.customHeader}
      placeholder="例如，近代学术史 · 第一辑" onChange={e=>set({customHeader:e.target.value})}/></label>}
    {(l.header!=='none'||l.folio==='top')&&<label className="s-check"><input type="checkbox" checked={l.rule}
      onChange={e=>set({rule:e.target.checked})}/>显示页眉横线</label>}
    <label className="s-line">页码位置
      <select aria-label="页码位置" value={l.folio} onChange={e=>set({folio:e.target.value as Layout['folio']})}>
        {Object.entries(folios).map(([id,v])=><option key={id} value={id}>{v}</option>)}
      </select>
    </label>
    {l.folio!=='none'&&<div className="s-pair">
      <label>页码格式<select aria-label="页码格式" value={l.number} onChange={e=>set({number:e.target.value as Layout['number']})}>
        <option value="arabic">1</option><option value="dash">– 1 –</option><option value="total">1 / 末页码</option>
      </select></label>
      <label>起始页码<input aria-label="起始页码" type="number" min={1} max={9999} value={l.start||''}
        onChange={e=>set({start:Number(e.target.value)})}/></label>
    </div>}
    <small>封面不编号。页眉、页码只用于重排 PDF 和 TeX 源码。</small>
  </div>
}
