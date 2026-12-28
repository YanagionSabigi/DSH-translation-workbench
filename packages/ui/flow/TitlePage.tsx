import React from 'react'
import {defaultTitlePage,type TitlePageChoice} from '../../contracts/compose-book.ts'

const roles=[['initial','初翻模型'],['polish','校润模型'],['layout','排版模型'],['cover','封面模型']] as const

export function TitlePage({value,change}:{value:TitlePageChoice,change:(value:TitlePageChoice)=>void}){
  return <details className="q-fold q-title-page">
    <summary>模型扉页声明<small>{value.enabled?'已启用':'默认关闭'}</small></summary>
    <div className="stack">
      <label className="q-tick"><input type="checkbox" aria-label="启用模型扉页声明" checked={value.enabled}
        onChange={e=>change({...value,enabled:e.target.checked})}/>启用模型扉页声明</label>
      <small>四项名称仅保存在当前浏览器；留空项在成品中保留可填写空位，不从宿主或历史记录猜测。</small>
      {roles.map(([role,label])=><label key={role}>{label}<input type="text" aria-label={label} value={value[role]}
        maxLength={160} disabled={!value.enabled} placeholder="留空待填" autoComplete="off" spellCheck={false}
        onChange={e=>change({...value,[role]:e.target.value})}/></label>)}
      <div><button type="button" className="quiet" onClick={()=>change(defaultTitlePage())}>恢复扉页默认</button></div>
    </div>
  </details>
}
