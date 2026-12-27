import React,{useEffect,useState} from 'react'
import type {Person,RuleSet} from '../../contracts/rules.ts'
import {builtins,profile,samplePeople,type ProfileEntry,type Studio} from '../../contracts/studio.ts'
import {NameTable} from './NameTable.tsx'
import {resolveName} from '../../core/rules/format.ts'

const systems={unknown:'待核实',han:'汉字姓名',latin:'拉丁姓名',other:'其他体系'}
const modes={A:'A · 中文译名',B:'B · 拉丁转写',C:'C · 保留原文',D:'D · 按姓名体系'}
const notes={A:'使用填写的中文译名。',B:'使用填写的拉丁转写。',C:'保留每条姓名的原文拼写。',
  D:'汉字姓名取中文名，拉丁姓名保留原文，其他体系取拉丁转写。'}
export const invalidRule=(rules:RuleSet)=> {
  const result=profile.shape.rules.safeParse(rules)
  if(result.success)return ''
  const first=result.error.issues[0]
  return first.code==='custom'?first.message:'请检查人名内容、条目数量和补充规则。'
}
type RuleProps={rules:RuleSet,change:(r:RuleSet)=>void}

export function RuleControls({rules:r,change}:RuleProps) {
  const [expanded,expand]=useState(-1)
  const set=(patch:Partial<RuleSet>)=>change({...r,...patch})
  const person=(i:number,edit:Partial<Person>)=>set({people:r.people.map((p,j)=>i===j?{...p,...edit}:p)})
  const error=invalidRule(r)
  return <div className="s-form s-rules">
    <div>
      <h3>标点符号</h3>
      <div className="s-segments" role="group" aria-label="标点模式">
        {(['source','full','half'] as const).map((v,i)=><button key={v} aria-pressed={r.punctuation===v}
          onClick={()=>set({punctuation:v})}>{['保留','全角','半角'][i]}</button>)}
      </div>
      <small>网址、DOI、小数、代码和公式保留原样。</small>
    </div>
    <label className="s-line">引号
      <select aria-label="引号" value={r.quotes} onChange={e=>set({quotes:e.target.value as RuleSet['quotes']})}>
        <option value="follow">跟随标点模式</option>
        <option value="corner">直角引号 「『 』」</option><option value="preserve">保留原有引号</option>
      </select>
    </label>
    <label className="s-check"><input type="checkbox" checked={r.spacing} onChange={e=>set({spacing:e.target.checked})}/>
      中西文间加空格，数字与单位紧排</label>
    <div className="s-cut">
      <h3>人名翻译</h3>
      <select aria-label="人名模式" value={r.mode} onChange={e=>set({mode:e.target.value as RuleSet['mode']})}>
        {Object.entries(modes).map(([k,label])=><option key={k} value={k}>{label}</option>)}
      </select>
      <small>{notes[r.mode]} 缺少资料时保留原名。</small>
    </div>
    <div className="s-table">
      <div className="s-between"><b>本次人名表 · {r.people.length}</b>
        <button className="s-link" disabled={r.people.length>=80} onClick={()=>{expand(r.people.length);set({people:[...r.people,
          {source:'',chinese:'',latin:'',system:'unknown'}]})}}>添加人名</button>
      </div>
      <NameTable rules={r} change={people=>{expand(-1);set({people})}}/>
      {r.people.map((p,i)=>{
        const pick=resolveName(p,r.mode)
        return <details key={i} open={expanded===i} className="s-name">
          <summary onClick={e=>{e.preventDefault();expand(expanded===i?-1:i)}}><span>{p.source||'新姓名'}</span><span className="s-arrow">→</span>
            <strong>{pick.target||'待填写'}</strong>{pick.missing&&<span className="s-flag">待核实</span>}</summary>
          <div className="s-pair">
            <label>原名<input aria-label={'原名 '+(i+1)} maxLength={96} value={p.source}
              onChange={e=>person(i,{source:e.target.value})}/></label>
            <label>姓名体系<select aria-label={'姓名体系 '+(i+1)} value={p.system} onChange={e=>person(i,{system:e.target.value as Person['system']})}>
              {Object.entries(systems).map(([k,s])=><option key={k} value={k}>{s}</option>)}
            </select></label>
            <label>中文译名<input aria-label={'中文译名 '+(i+1)} maxLength={96} value={p.chinese}
              onChange={e=>person(i,{chinese:e.target.value})}/></label>
            <label>拉丁转写<input aria-label={'拉丁转写 '+(i+1)} maxLength={96} value={p.latin}
              onChange={e=>person(i,{latin:e.target.value})}/></label>
          </div>
          <button className="s-link" onClick={()=>{expand(-1);set({people:r.people.filter((_,j)=>j!==i)})}}>移除此人</button>
        </details>
      })}
      {!r.people.length&&<div><small>从原名开始建立对应关系。仅处理明确列出的人名。</small>
        <button className="s-link" onClick={()=>set({people:structuredClone(samplePeople)})}>填入三个示例</button></div>}
      {error&&<p role="alert">{error}</p>}
      <small>仅对当前试排副本或所选任务生效，原文和正式词表保持不变。</small>
    </div>
    <label className="s-cut">补充翻译规则
      <textarea rows={3} maxLength={1200} value={r.extra} placeholder="例如，保留人物对白的口语节奏"
        onChange={e=>set({extra:e.target.value})}/>
      <small>随本次选择了此规则的翻译或审校任务发送。本地试排仅应用上方确定的排印规则。</small>
    </label>
  </div>
}

export function PlanRules({studio,rules,change}:{studio:Studio,rules?:RuleSet,change:(r?:RuleSet)=>void}){
  const [data,setData]=useState<ProfileEntry[]>([])
  const [problem,setProblem]=useState('')
  const [key,select]=useState('')
  useEffect(()=>{
    let on=true
    studio({command:'list'}).then(v=>{if(on)setData(v.presets)}).catch(()=>{
      if(on)setProblem('暂时无法读取已存预设，内置规则仍可用。')
    })
    return ()=>{on=false}
  },[studio])
  const options=[...builtins,...data.map(p=>({name:p.name+' · v'+p.revision,settings:p.settings}))]
  return <div className="s-plan">
    <label>本次翻译规则
      <select aria-label="本次翻译规则" value={key} onChange={e=>{
        const k=e.target.value
        select(k)
        change(k===''?undefined:structuredClone(options[Number(k)].settings.rules))
      }}>
        <option value="">沿用项目默认 · demo-v1</option>
        {options.map((p,i)=><option key={i} value={i}>{p.name}</option>)}
      </select>
    </label>
    {problem&&<small>{problem}</small>}
    {rules&&<details>
      <summary>调整本次规则 · {modes[rules.mode]} · {rules.people.length} 人</summary>
      <RuleControls rules={rules} change={change}/>
    </details>}
    {rules&&<small>只发送命中的人名。预览和执行绑定同一套规则，临时修改不影响已存预设。</small>}
  </div>
}
