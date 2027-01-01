import React from 'react'
import {wereadColors,wereadKinds,wereadScopeErrors,type ReviewSource,type WereadColor,type WereadKind,type WereadScope} from '../../contracts/compose-book.ts'
import type {Material} from '../../contracts/book-material.ts'
import {zoteroSnapshot} from '../../contracts/reader-sources.ts'
import {fileDate,displayName,type Library} from './library.ts'
import {AddFile,Refresh} from './Materials.tsx'
import {PdfPreview,SavedZotero,ZoteroPicker} from './ReaderNotes.tsx'

export type ReviewDraft={source:Exclude<ReviewSource,'issues'>,pdf?:Material,weread?:Material,zotero?:Material,
  reading:string,allNotes:boolean,wereadScope?:WereadScope}
type Props={library:Library,value:ReviewDraft,change:(v:ReviewDraft)=>void}
export const fileFeedback=(v:ReviewDraft)=>v.source==='pdf'||v.source==='weread'||v.source==='zotero'
export const emptyReview:ReviewDraft={source:'pdf',reading:'',allNotes:false,wereadScope:{kinds:['wave'],colors:['blue']}}
const previewColors:Record<WereadColor,string>={blue:'#3978a8',yellow:'#c28a00',red:'#bd4040',green:'#32845c',purple:'#8156a3'}
function StylePreview({kind,color}:{kind:WereadKind,color:WereadColor}){
  const label=wereadKinds[kind]+' × '+wereadColors[color],stroke=previewColors[color]
  return <figure className="q-weread-preview">
    <svg viewBox="0 0 88 40" aria-hidden="true">
      {kind==='highlight'&&<rect x="6" y="6" width="76" height="26" rx="3" fill={stroke} opacity="0.35"/>}
      <text x="44" y="25" textAnchor="middle" fontSize="17" fill="currentColor">示例文字</text>
      {kind==='underline'&&<path d="M8 32H80" fill="none" stroke={stroke} strokeWidth="2.5"/>}
      {kind==='wave'&&<path d="M8 32Q14 26 20 32T32 32T44 32T56 32T68 32T80 32" fill="none" stroke={stroke} strokeWidth="2.5"/>}
    </svg>
    <figcaption>{label}</figcaption>
  </figure>
}
const styles=`
.dwt .q-compose .q-reading-inbox{display:grid;gap:10px;padding:14px;border:1px solid var(--line);border-radius:var(--round);background:var(--paper)}
.dwt .q-reading-inbox .row :is(input,select){flex:1 1 190px;margin:0}
.dwt .q-reading-inbox article{border-top:1px solid var(--line);padding:10px 0;overflow-wrap:anywhere}
.dwt .q-reading-inbox p{margin:4px 0;white-space:pre-wrap}
.dwt .q-reading-inbox blockquote{margin:5px 0;padding:4px 12px;border-left:3px solid var(--pine);background:var(--paperwash)}
.dwt .q-reading-inbox details{max-height:340px;overflow:auto}
.dwt .q-reading-inbox summary{cursor:pointer;color:var(--pine)}
.dwt .q-weread-mode,.dwt .q-weread-custom fieldset{margin:0;padding:8px 10px;border:1px solid var(--line);border-radius:var(--round)}
.dwt .q-weread-mode,.dwt .q-weread-options{display:flex;gap:4px 16px;flex-wrap:wrap}
.dwt .q-weread-mode label,.dwt .q-weread-options label{display:flex;flex:none;align-items:center;gap:6px;min-height:30px;font-weight:400;white-space:nowrap;cursor:pointer}
.dwt .q-compose .q-review-panel :is(.q-weread-mode,.q-weread-options) input{
  flex:none;width:16px;height:16px;min-height:0;margin:0;padding:0;accent-color:var(--pine);cursor:pointer}
.dwt .q-weread-custom{display:grid;gap:10px}
.dwt .q-weread-preview{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:4px 12px;
  margin:0;padding:4px 8px;border-radius:var(--round);background:var(--soft)}
.dwt .q-weread-preview svg{display:block;width:88px;height:40px;color:var(--ink)}
.dwt .q-weread-preview figcaption{font-size:13px}
.dwt .q-weread-custom [role=status]:empty{display:none}
.dwt .q-weread-scope-error{display:block;margin-top:8px}
`

export function ReviewPanel({library:l,value:v,change}:Props){
  const source=v.source,reading=source==='account'||source==='weread'
  const [showPreview,setShowPreview]=React.useState(false)
  const scope:WereadScope|undefined=v.wereadScope===undefined?{kinds:['wave'],colors:['blue']}:v.wereadScope
  const selectedKinds=Array.isArray(scope?.kinds)?scope.kinds:[],selectedColors=Array.isArray(scope?.colors)?scope.colors:[]
  const scopeErrors=wereadScopeErrors(scope)
  // Checked items append in click order. Only the last pair is previewed, the draft keeps the full scope.
  const previewKind=selectedKinds.at(-1),previewColor=selectedColors.at(-1)
  const picked=source==='pdf'||source==='weread'||source==='zotero'?v[source]:undefined
  const items=l.items.filter(item=>item.group==='feedback'&&(source==='zotero'?zoteroSnapshot(item.name):
    source==='pdf'?/\.pdf$/i.test(item.name):!zoteroSnapshot(item.name)&&/\.(?:json|md|txt)$/i.test(item.name)))
  const stale=picked&&!items.some(i=>i.key===picked.key)&&!l.loading
  function choose(file?:Material){change({...v,[source]:file})}
  function chooseKinds(kind:WereadKind,checked:boolean){
    setShowPreview(true)
    change({...v,allNotes:false,wereadScope:{kinds:checked?[...selectedKinds,kind]:selectedKinds.filter(k=>k!==kind),colors:selectedColors}})
  }
  function chooseColors(color:WereadColor,checked:boolean){
    setShowPreview(true)
    change({...v,allNotes:false,wereadScope:{kinds:selectedKinds,colors:checked?[...selectedColors,color]:selectedColors.filter(c=>c!==color)}})
  }
  return <div className="stack q-review-panel">
    <style>{styles}</style>
    <label>审校来源<select aria-label="审校来源" value={reading?'weread':source}
      onChange={e=>{setShowPreview(false);change({...v,source:e.target.value as ReviewDraft['source']})}}>
      <option value="pdf">批注 PDF</option><option value="weread">微信读书</option><option value="zotero">Zotero</option>
      <option value="assets">全书素材与引用</option><option value="terminology">按词表复审全书</option>
    </select></label>
    {reading&&<div className="row wrapRow" role="group" aria-label="微信读书读取方式">
      <button type="button" aria-pressed={source==='weread'} onClick={()=>change({...v,source:'weread'})}>导出文件</button>
      <button type="button" aria-pressed={source==='account'} onClick={()=>change({...v,source:'account'})}>让会话读取</button>
    </div>}
    {source==='assets'?<small>核对引文、图注、插图、公式、注释和书内跳转。</small>:source==='terminology'?null:source==='account'?<label>书名或书籍编号（可选）
      <input aria-label="微信读书书名或编号" maxLength={160} value={v.reading} placeholder="留空时由会话匹配本书"
        onChange={e=>change({...v,reading:e.target.value})}/>
      <small>使用当前会话已授权的微信读书工具。只读取所选书的划线与想法。</small>
    </label>:<>
      {source==='pdf'&&<small>选择 Acrobat、Edge、SumatraPDF 等保存的带批注副本。Zotero 请使用「导出 PDF」嵌入批注。</small>}
      {source==='zotero'?<ZoteroPicker library={l} choose={choose} selected={picked}/>:
        <AddFile library={l} type={source} done={choose}/>}
      <div className="row spread"><b>{source==='zotero'?'本书已导入的批注':'已存附件'}</b><Refresh library={l}/></div>
      {!!(items.length||picked)&&<select aria-label="审校文件" value={picked?.key??''}
        onChange={e=>choose(items.find(i=>i.key===e.target.value))}>
        <option value="">选择已存附件</option>
        {stale&&<option value={picked.key} disabled>文件已变化，请重新选择</option>}
        {items.map(item=><option key={item.key} value={item.key}>{(source==='zotero'?'Zotero · '+item.name.slice(8,16):displayName(item))+' · '+fileDate(item)}</option>)}
      </select>}
      {!items.length&&!l.loading&&<small>导入后可在这里复用。</small>}
      {source==='pdf'&&picked&&!stale&&<PdfPreview key={picked.key} library={l} file={picked}/>}
      {source==='zotero'&&picked&&!stale&&<SavedZotero key={picked.key} library={l} file={picked}/>}
    </>}
    {reading&&<>
      <fieldset className="q-weread-mode" aria-describedby={!v.allNotes&&scopeErrors.scope?'weread-scope-error':undefined}>
        <legend>反馈范围</legend>
        <label><input type="radio" name="weread-feedback-mode" checked={!v.allNotes} onChange={()=>change({...v,allNotes:false})}/>自定义</label>
        <label><input type="radio" name="weread-feedback-mode" checked={v.allNotes} onChange={()=>{setShowPreview(false);change({...v,allNotes:true})}}/>全部划线与想法</label>
      </fieldset>
      {!v.allNotes&&<div className="q-weread-custom">
        {scopeErrors.scope&&<small className="q-weread-scope-error" id="weread-scope-error" role="alert">{scopeErrors.scope}</small>}
        <fieldset aria-describedby={scopeErrors.kinds?'weread-kinds-error':undefined}>
          <legend>线型</legend>
          <div className="q-weread-options">{Object.entries(wereadKinds).map(([kind,label])=><label key={kind}>
            <input type="checkbox" checked={selectedKinds.includes(kind as WereadKind)} onChange={e=>chooseKinds(kind as WereadKind,e.target.checked)}/>{label}
          </label>)}</div>
          {scopeErrors.kinds&&<small className="q-weread-scope-error" id="weread-kinds-error" role="alert">{scopeErrors.kinds}</small>}
        </fieldset>
        <fieldset aria-describedby={scopeErrors.colors?'weread-colors-error':undefined}>
          <legend>颜色</legend>
          <div className="q-weread-options">{Object.entries(wereadColors).map(([color,label])=><label key={color}>
            <input type="checkbox" checked={selectedColors.includes(color as WereadColor)} onChange={e=>chooseColors(color as WereadColor,e.target.checked)}/>{label}
          </label>)}</div>
          {scopeErrors.colors&&<small className="q-weread-scope-error" id="weread-colors-error" role="alert">{scopeErrors.colors}</small>}
        </fieldset>
        <div role="status" aria-label="最近选择的样式示意">{showPreview&&previewKind&&previewColor&&!Object.keys(scopeErrors).length&&
          <StylePreview kind={previewKind} color={previewColor}/>}</div>
      </div>}
    </>}
  </div>
}
