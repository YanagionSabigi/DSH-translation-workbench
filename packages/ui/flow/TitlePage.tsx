import React,{useRef} from 'react'
import {defaultTitlePage,titleCompanies,titleCredits,titlePageRoles,type TitleCompany,type TitleCredit,type TitlePageChoice,type TitlePageRole} from '../../contracts/compose-book.ts'

const roles=Object.keys(titlePageRoles) as TitlePageRole[]
const families:Partial<Record<TitleCompany,string>>={google:'Gemini',alibaba:'Qwen',moonshot:'Kimi'}
type Props={value:TitlePageChoice,change:(value:TitlePageChoice)=>void}

function CreditGroup({role,value,change}:Props&{role:TitlePageRole}){
  const label=titlePageRoles[role],rows=titleCredits(value,role),disabled=!value.enabled
  const focus=useRef<number>()
  function save(next:TitleCredit[]){
    const [first,...extra]=next
    const companies={...value.companies},people={...value.people},additional={...value.additional}
    if(first.company)companies[role]=first.company
    else delete companies[role]
    if(first.person)people[role]=first.person
    else delete people[role]
    if(extra.length)additional[role]=extra
    else delete additional[role]
    change({...value,[role]:first.model??'',companies,people,additional})
  }
  function add(){
    focus.current=rows.length
    save([...rows,{}])
  }
  function remove(i:number){
    focus.current=Math.min(i,rows.length-2)
    save(rows.filter((_,index)=>index!==i))
  }
  return <div className="q-title-group" role="group" aria-label={label}>
    <span>{label}</span>
    <div className="q-title-rows">
      {rows.map(({company,model,person},i)=>{
        const suffix=i?' '+(i+1):'',human=company==='human'
        const update=(patch:TitleCredit)=>save(rows.map((row,index)=>index===i?{...row,...patch}:row))
        const removeLabel='移除'+label+'第 '+(i+1)+' 条署名'
        return <div key={i} className="q-title-row">
          <select aria-label={label+'公司'+suffix} disabled={disabled} value={company??''}
            ref={node=>{if(node&&focus.current===i){focus.current=undefined;node.focus()}}}
            onChange={e=>update({company:(e.target.value||undefined) as TitleCredit['company']})}>
            <option value="">未指定</option>
            <option value="human">人工</option>
            {Object.entries(titleCompanies).map(([id,name])=>{
              const family=families[id as TitleCompany]
              return <option key={id} value={id}>{family?name+'（'+family+'）':name}</option>
            })}
          </select>
          <div className="q-title-name">
            <input type="text" aria-label={label+(human?'署名':'模型')+suffix} value={(human?person:model)??''}
              maxLength={160} disabled={disabled} autoComplete="off" spellCheck={false}
              placeholder={human?'姓名或笔名':company==='other'?'公司及型号':'填写型号'}
              onChange={e=>update(human?{person:e.target.value}:{model:e.target.value})}/>
            {rows.length>1&&<button type="button" className="quiet q-title-remove" aria-label={removeLabel} title={removeLabel}
              disabled={disabled} onClick={()=>remove(i)}>×</button>}
          </div>
        </div>
      })}
    </div>
    <button type="button" className="quiet q-title-add" aria-label={'添加'+label+'署名'} title={'添加'+label+'署名'}
      disabled={disabled} onClick={add}>＋</button>
  </div>
}

export function TitlePage({value,change}:Props){
  return <details className="q-fold q-title-page">
    <summary>模型使用声明<small>{value.enabled?'已启用':'默认关闭'}</small></summary>
    <div className="stack">
      <label className="q-tick"><input type="checkbox" aria-label="启用模型使用声明" checked={value.enabled}
        onChange={e=>change({...value,enabled:e.target.checked})}/>启用模型使用声明</label>
      <div className="q-title-fields">
        <div className="q-title-group q-title-head" aria-hidden="true">
          <span/><div className="q-title-row"><small>公司或人工</small><small>型号或署名</small></div>
        </div>
        {roles.map(role=><CreditGroup key={role} role={role} value={value} change={change}/>)}
      </div>
      <small>未填型号或署名的角色不显示。全部留空时不生成声明页。</small>
      <div><button type="button" className="quiet" onClick={()=>change(defaultTitlePage())}>恢复默认设置</button></div>
    </div>
  </details>
}
