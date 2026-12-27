import React from 'react'
import type {ReviewSource} from '../../contracts/compose-book.ts'
import type {Material} from '../../contracts/book-material.ts'
import {zoteroSnapshot} from '../../contracts/reader-sources.ts'
import {fileDate,displayName,type Library} from './library.ts'
import {AddFile,Refresh} from './Materials.tsx'
import {PdfPreview,SavedZotero,ZoteroPicker} from './ReaderNotes.tsx'

export type ReviewDraft={source:Exclude<ReviewSource,'issues'>,pdf?:Material,weread?:Material,zotero?:Material,
  reading:string,allNotes:boolean}
type Props={library:Library,value:ReviewDraft,change:(v:ReviewDraft)=>void}
export const emptyReview:ReviewDraft={source:'pdf',reading:'',allNotes:false}
const styles=`
.dwt .q-compose .q-reading-inbox{display:grid;gap:10px;padding:14px;border:1px solid var(--line);border-radius:var(--round);background:var(--paper)}
.dwt .q-reading-inbox .row :is(input,select){flex:1 1 190px;margin:0}
.dwt .q-reading-inbox article{border-top:1px solid var(--line);padding:10px 0;overflow-wrap:anywhere}
.dwt .q-reading-inbox p{margin:4px 0;white-space:pre-wrap}
.dwt .q-reading-inbox blockquote{margin:5px 0;padding:4px 12px;border-left:3px solid var(--pine);background:var(--paperwash)}
.dwt .q-reading-inbox details{max-height:340px;overflow:auto}
.dwt .q-reading-inbox summary{cursor:pointer;color:var(--pine)}
`

export function ReviewPanel({library:l,value:v,change}:Props){
  const source=v.source,reading=source==='account'||source==='weread'
  const picked=source==='account'?undefined:v[source]
  const items=l.items.filter(item=>item.group==='feedback'&&(source==='zotero'?zoteroSnapshot(item.name):
    !zoteroSnapshot(item.name)&&(/\.pdf$/i.test(item.name)===(source==='pdf'))))
  const stale=picked&&!items.some(i=>i.key===picked.key)&&!l.loading
  function choose(file?:Material){change({...v,[source]:file})}
  return <div className="stack q-review-panel">
    <style>{styles}</style>
    <label>审校来源<select aria-label="审校来源" value={reading?'weread':source}
      onChange={e=>change({...v,source:e.target.value as ReviewDraft['source']})}>
      <option value="pdf">批注 PDF</option><option value="weread">微信读书</option><option value="zotero">Zotero</option>
    </select></label>
    {reading&&<div className="row wrapRow" role="group" aria-label="微信读书读取方式">
      <button type="button" aria-pressed={source==='weread'} onClick={()=>change({...v,source:'weread'})}>导出文件</button>
      <button type="button" aria-pressed={source==='account'} onClick={()=>change({...v,source:'account'})}>让会话读取</button>
    </div>}
    {source==='account'?<label>书名或书籍编号（可选）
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
    {reading&&<label>反馈范围<select aria-label="反馈范围" value={v.allNotes?'all':'wave'}
      onChange={e=>change({...v,allNotes:e.target.value==='all'})}>
      <option value="wave">浅蓝色波浪线及关联想法</option><option value="all">全部划线与想法</option>
    </select></label>}
  </div>
}
