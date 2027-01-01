import React from 'react'
import {actionLabels,actionLimit,proofPath,type ActionKind,type EditorialAction} from '../../contracts/review-actions.ts'
import type {SavedDecision} from '../../contracts/review-round.ts'
import type {Library} from './library.ts'
import {Thumbnail} from './Materials.tsx'
import {ReviewText} from './ReviewMarkup.tsx'

export const reviewColor=(vote?:SavedDecision)=>!vote?'':vote.mode==='accept'?' is-decided':vote.mode==='keep'?' is-declined':' is-selected'

export function ReviewPicture({library,owner,refPath,alt}:{library:Library,owner:string,refPath?:string,alt:string}){
  if(!refPath)return null
  const path=proofPath(owner,refPath)
  const item=library.items.find(m=>m.group==='proof'&&m.path===path)
  return item?<Thumbnail key={item.key} library={library} item={item} alt={alt}/>:
    <small role="alert">请核对本项目的证据图 {refPath.split('/').at(-1)}</small>
}

export function ActionList({items}:{items?:EditorialAction[]}){
  if(!items?.length)return null
  return <div className="q-edit-list">{items.map((item,i)=><div key={i}>
    <b>{actionLabels[item.kind]}</b><p><ReviewText text={item.instruction}/></p>
  </div>)}</div>
}

export function StructuralEdits({items,change}:{items:EditorialAction[],change:(v:EditorialAction[])=>void}){
  const update=(i:number,patch:Partial<EditorialAction>)=>change(items.map((item,k)=>i===k?{...item,...patch}:item))
  return <div className="q-edit-list">
    {items.map((item,i)=><div key={i}>
      <div className="row">
        <select aria-label={'修改类型 '+(i+1)} value={item.kind} onChange={e=>update(i,{kind:e.target.value as ActionKind})}>
          {Object.entries(actionLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        <button type="button" className="quiet" aria-label={'移除修改 '+(i+1)} onClick={()=>change(items.filter((_,k)=>k!==i))}>移除</button>
      </div>
      <textarea aria-label={'修改说明 '+(i+1)} rows={2} placeholder="说明位置、改法或跳转目标" value={item.instruction}
        maxLength={4000} onChange={e=>update(i,{instruction:e.target.value})}/>
      {item.instruction&&<p><ReviewText text={item.instruction}/></p>}
    </div>)}
    {items.length<actionLimit&&<button type="button" onClick={()=>change([...items,{kind:'quote',instruction:''}])}>添加修改</button>}
  </div>
}
