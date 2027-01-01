import React from 'react'
import {defaultTitlePage,titleCompanies,titlePageRoles,type TitleCompany,type TitlePageChoice,type TitlePageRole} from '../../contracts/compose-book.ts'

const roles=Object.keys(titlePageRoles) as TitlePageRole[]
const families:Partial<Record<TitleCompany,string>>={google:'Gemini',alibaba:'Qwen',moonshot:'Kimi'}

export function TitlePage({value,change}:{value:TitlePageChoice,change:(value:TitlePageChoice)=>void}){
  function selectCompany(role:TitlePageRole,company:string){
    const companies={...value.companies}
    if(company==='human')companies[role]='human'
    else if(Object.hasOwn(titleCompanies,company))companies[role]=company as TitleCompany
    else delete companies[role]
    change({...value,companies})
  }
  return <details className="q-fold q-title-page">
    <summary>模型使用声明<small>{value.enabled?'已启用':'默认关闭'}</small></summary>
    <div className="stack">
      <label className="q-tick"><input type="checkbox" aria-label="启用模型使用声明" checked={value.enabled}
        onChange={e=>change({...value,enabled:e.target.checked})}/>启用模型使用声明</label>
      <div className="q-title-fields">
        <div className="q-title-row" aria-hidden="true"><span/><small>公司或人工</small><small>型号或署名</small></div>
        {roles.map(role=>{
          const label=titlePageRoles[role],company=value.companies?.[role]
          return <div key={role} className="q-title-row" role="group" aria-label={label}>
            <span>{label}</span>
            <select aria-label={label+'公司'} disabled={!value.enabled} value={company??''}
              onChange={e=>selectCompany(role,e.target.value)}>
              <option value="">未指定</option>
              <option value="human">人工</option>
              {Object.entries(titleCompanies).map(([id,name])=>{
                const family=families[id as TitleCompany]
                return <option key={id} value={id}>{family?name+'（'+family+'）':name}</option>
              })}
            </select>
            {company==='human'?<input type="text" aria-label={label+'署名'} value={value.people?.[role]??''}
              maxLength={160} disabled={!value.enabled} placeholder="姓名或笔名" autoComplete="off"
              onChange={e=>change({...value,people:{...value.people,[role]:e.target.value}})}/>:
              <input type="text" aria-label={label+'模型'} value={value[role]} maxLength={160} disabled={!value.enabled}
                placeholder={company==='other'?'公司及型号':'填写型号'} autoComplete="off" spellCheck={false}
                onChange={e=>change({...value,[role]:e.target.value})}/>}
          </div>
        })}
      </div>
      <small>未填型号或署名的角色不显示。全部留空时不生成声明页。</small>
      <div><button type="button" className="quiet" onClick={()=>change(defaultTitlePage())}>恢复默认设置</button></div>
    </div>
  </details>
}
