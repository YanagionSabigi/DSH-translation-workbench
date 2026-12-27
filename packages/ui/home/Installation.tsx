import React,{useState} from 'react'
import type {LocalTool,ToolCandidate,ToolChoice} from '../../contracts/tools.ts'

type Pick=number|'auto'
export type ToolControls={
  busy:boolean
  edit:()=>void
  canSave:boolean
  apply:(id:LocalTool,pick:Pick,remember:boolean)=>void
  feedback:(id:LocalTool)=>React.ReactNode
}

const language:Record<string,string>={chi_sim:'简体中文',chi_tra:'繁体中文',eng:'英文'}
function profile(c:ToolCandidate){
  return c.profile?.split('+').map(s=>language[s]??s).join('＋')
}

export function Installation({item,controls}:{item:ToolChoice,controls:ToolControls}){
  const [choice,setChoice]=useState<Pick>(item.index??(item.choices?.length?0:'auto'))
  if(item.id==='api')return null
  const id=item.id
  const choices=item.choices??[]
  const candidate=choice==='auto'?undefined:choices[choice]
  const noun=id==='paddle'?'识别模型':id==='tesseract'?'识别语言':'本机安装'
  const title=id==='tex'?'程序目录':id==='mineru'?'部署目录':'程序'
  const {busy,canSave,apply,feedback}=controls
  return <div className="tg-install">
    {item.state==='invalid'&&<small className="warn">{item.note}</small>}
    {choices.length>0?<><label>{noun}
      <select aria-label={item.name+' '+noun} value={choice} disabled={busy} onChange={e=>{
        controls.edit()
        setChoice(e.target.value==='auto'?'auto':Number(e.target.value))
      }}>
        {choices.map((c,i)=>{
          const name=profile(c)
          const repeat=choices.some((other,n)=>n!==i&&profile(other)===name)
          const shortPath=c.value.replaceAll('\\','/').split('/').slice(-2).join('/')
          return <option key={i} value={i} title={c.value}>
            {name&&!repeat?name:(choices.length>1?(i+1)+' · ':'')+(name??shortPath)}
          </option>
        })}
        <option value="auto">恢复自动检测</option>
      </select>
    </label>
    {candidate&&<dl>
      <dt>{title}</dt><dd>{candidate.value}</dd>
      {candidate.data&&<><dt>{id==='paddle'?'模型目录':'语言包目录'}</dt><dd>{candidate.data}</dd></>}
    </dl>}
    {choice==='auto'&&<small>清除该工具的手动选择，按环境和安装位置重新查找。</small>}
    <div className="tg-save">
      <button type="button" aria-label={item.name+' 仅本次使用'} disabled={busy}
        onClick={()=>apply(id,choice,false)}>仅本次使用</button>
      <button type="button" aria-label={item.name+' 保存到工作台'} className="primary" disabled={busy||!canSave}
        onClick={()=>apply(id,choice,true)}>保存到工作台</button>
    </div></>:item.value?<span className="tg-path">{item.value}</span>:
      <small>安装后重新扫描，或在本机设置 <code>{item.variable}</code>。</small>}
    {feedback(id)}
  </div>
}
