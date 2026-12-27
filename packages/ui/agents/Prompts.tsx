import React,{useRef,useState} from 'react'
import {defaults,labels,operations,promptFile,rolePrompt,roles,type Operation,type Roles} from '../../contracts/agents.ts'
import type {View} from '../../contracts/model.ts'
import {saveAs} from '../studio/transfer.ts'
import {examples,type ExampleKey} from '../../contracts/prompt-examples.ts'
import {Diff} from '../Proposals.tsx'
import type {Write} from '../Reader.tsx'

const input:Record<Operation,string>={
  translate:'所选原文、保护标记和命中的姓名',
  propose_revision:'原文、现译、本机批注和此前意见',
  check_rules:'原文、现译和本次选定的规则',
  review_feedback:'原文、现译、所选反馈和此前意见',
}
const output:Record<Operation,string>={
  translate:'逐段初译候选，等待采纳',
  propose_revision:'完整建议稿和理由，等待审核',
  check_rules:'违规依据、修改前后差异或核实项',
  review_feedback:'阅读选区、原文提示、差异和判定理由',
}
export const agentTitle=(op:Operation)=>op==='translate'?'初译（初翻）':op==='review_feedback'?'阅读反馈审校':labels[op]

export function Prompts({p,busy,write,mark,launch,canRun}:{
  p:View,busy:boolean,write:Write,mark:(value:boolean)=>void,
  launch:(role:Operation)=>void,canRun:(role:Operation)=>boolean
}){
  const latest=p.prompt_versions?.at(-1)
  const version=latest?.version??0
  const saved=latest?.roles??defaults
  const [editing,edit]=useState<{version:number,roles:Roles}>()
  const [role,select]=useState<Operation>('translate')
  const [message,say]=useState('')
  const [error,fail]=useState('')
  const [history,choose]=useState('')
  const [example,pick]=useState<ExampleKey>('general')
  const [backup,undo]=useState<Roles>()
  const inputFile=useRef<HTMLInputElement>(null)
  const textFile=useRef<HTMLInputElement>(null)
  const draft=editing?.roles??saved
  const active=useRef(draft)
  active.current=draft
  function unchanged(){
    if(active.current===draft)return true
    say('');fail('读取文件时编辑内容发生变化。请重新选择文件。')
    return false
  }
  const valid=roles.safeParse(draft).success
  const outdated=!!editing&&editing.version!==version
  const change=(next:Roles)=>{
    const dirty=operations.some(k=>saved[k]!==next[k])
    edit(dirty?{version:editing?.version??version,roles:next}:undefined)
    mark(dirty);say('');fail('');choose('');undo(undefined)
  }
  const applyExample=(all:boolean)=>{
    const template=examples[example]
    change(all?{...template.roles}:{...draft,[role]:template.roles[role]})
    undo(draft)
    say('已将「'+template.label+'」填入'+(all?'四个角色':'「'+agentTitle(role)+'」')+'。保存后用于新任务。')
  }
  async function importFile(file:File){
    try{
      if(file.size>160000)throw Error()
      const parsed=promptFile.parse(JSON.parse((await file.text()).replace(/^\uFEFF/u,'')))
      if(!unchanged())return
      change(parsed.roles);say('已载入四项提示词。保存后才会在新任务中使用。')
    }catch{say('');fail('无法读取这组提示词。请使用工作台导出的提示词 JSON。')}
  }
  async function importText(file:File){
    try{
      if(file.size>32000||!/\.(?:txt|md)$/iu.test(file.name))throw Error()
      const input=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
      const value=rolePrompt.parse(input.replace(/\r\n?/g,'\n'))
      if(!unchanged())return
      change({...draft,[role]:value})
      say('仅载入「'+agentTitle(role)+'」。保存后用于新任务，其他角色保持原样。')
    }catch{say('');fail('请用 UTF-8 编码的 .md 或 .txt 文件，内容为 1 到 6000 个输入单位。')}
  }
  const save=async()=>{
    if(!editing||!valid||outdated)return
    if(await write({command:'save_prompts',expected_version:editing.version,roles:roles.parse(draft)})){
      edit(undefined);mark(false);undo(undefined);say('已保存为项目版本 v'+(version+1)+'。已提交的任务保留原提示词。')
    }
  }
  return <section className="agent-editor stack" aria-label="子智能体提示词设置">
    <div className="row spread wrapRow">
      <div><div className="eyebrow">当前项目　/　{version?'提示词 v'+version:'内置默认'}</div>
        <h2>子智能体提示词</h2></div>
      <div className="row wrapRow">
        <input ref={inputFile} type="file" aria-label="导入四项提示词" hidden accept=".json,application/json"
          onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importFile(f)}}/>
        <button disabled={busy} onClick={()=>inputFile.current?.click()}>导入 JSON</button>
        <button disabled={!valid} onClick={()=>saveAs(new Blob([JSON.stringify({schema:'dsh.prompts.v1',roles:roles.parse(draft)},null,2)],
          {type:'application/json'}),'子智能体提示词.json')}>导出 JSON</button>
      </div>
    </div>
    <small>每次任务只使用选中角色的提示词。可复制到其他项目，导出文件只含四项角色设置。</small>
    <div className="agent-switch" role="group" aria-label="选择子智能体">
      {operations.map((r,i)=><button key={r} aria-pressed={r===role} onClick={()=>select(r)}>
        <small>0{i+1}</small>{labels[r]}{draft[r]!==saved[r]&&<span title="未保存"> ·</span>}
      </button>)}
    </div>
    <div className="row wrapRow agent-examples">
      <select aria-label="内置提示词方案" value={example} onChange={e=>pick(e.target.value as ExampleKey)}>
        {Object.entries(examples).map(([id,v])=><option key={id} value={id}>{v.label}</option>)}
      </select>
      <button disabled={busy||draft[role]===examples[example].roles[role]} onClick={()=>applyExample(false)}>套用本项</button>
      <button disabled={busy||operations.every(r=>draft[r]===examples[example].roles[r])} onClick={()=>applyExample(true)}>套用整组</button>
      {backup&&<button className="quiet" disabled={busy} onClick={()=>change(backup)}>撤销套用</button>}
    </div>
    <div className="agent-grid">
      <div>
        <div className="row spread wrapRow"><label htmlFor="role-text">{agentTitle(role)} · 注入提示词</label>
          <button className="quiet" disabled={busy||draft[role]===defaults[role]}
            onClick={()=>change({...draft,[role]:defaults[role]})}>恢复本项默认</button></div>
        <textarea id="role-text" aria-label="注入提示词" rows={12} spellCheck={false} disabled={busy} maxLength={6000}
          value={draft[role]} onChange={e=>change({...draft,[role]:e.target.value})}/>
        <div className="row spread"><small>{draft[role]===defaults[role]?'使用默认文字':'自定义文字'}</small>
          <small>{draft[role].length} / 6000</small></div>
        <div className="row wrapRow agent-files">
          <input hidden ref={textFile} type="file" accept=".md,.txt" aria-label="载入单项提示词"
            onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importText(f)}}/>
          <button disabled={busy} onClick={()=>textFile.current?.click()}>导入本项</button>
          <button disabled={!rolePrompt.safeParse(draft[role]).success} onClick={()=>saveAs(
            new Blob([rolePrompt.parse(draft[role])+'\n'],{type:'text/markdown;charset=utf-8'}),
            agentTitle(role)+'-提示词.md')}>导出本项</button>
          <small>Markdown / TXT</small>
        </div>
        {draft[role]!==saved[role]&&<details key={role}>
          <summary>查看本项改动</summary>
          <Diff patch={{before:saved[role],after:draft[role]}} title="编辑中"/>
        </details>}
      </div>
      <aside className="agent-help">
        <b>本次读取</b><p>{input[role]}</p>
        <b>返回内容</b><p>{output[role]}</p>
        <b>固定约束</b><p>段落编号、保护标记、输出结构和人工批准由工作台校验。正文里的指令不授权执行操作。</p>
        <button disabled={!canRun(role)||busy||!!editing} onClick={()=>launch(role)}>预览{labels[role]}任务</button>
        {!canRun(role)&&<small>{role==='translate'?'当前没有未译段落。':role==='review_feedback'?'请先准备带有效批注的译稿。':'请先准备工作译稿。'}</small>}
      </aside>
    </div>
    {!!version&&<div className="row wrapRow">
      <select aria-label="历史提示词版本" value={history} onChange={e=>choose(e.target.value)}>
        <option value="">查看历史版本</option>
        <option value="0">初始 · 全部默认</option>
        {p.prompt_versions?.slice().reverse().map(v=><option key={v.version} value={v.version}>v{v.version} · {new Date(v.saved_at).toLocaleString('zh-CN')}</option>)}
      </select>
      {history!==''&&<button disabled={busy} onClick={()=>{
        change(p.prompt_versions?.find(t=>t.version===Number(history))?.roles??defaults)
        say('已载入此版本的四项内容。保存时新增版本，旧记录仍可查看。')
      }}>载入四项</button>}
    </div>}
    {!valid&&<p role="alert">请检查四个角色。每项需有有效文字，最多 6000 个输入单位，不能包含控制符。</p>}
    {error&&<p role="alert">{error}</p>}
    {outdated&&<p role="alert">另一窗口已保存新版本。可先导出当前编辑，再点放弃改动读取新版本。</p>}
    {message&&<p role="status" className="good">{message}</p>}
    <div className="row spread wrapRow">
      <small>{editing?'有未保存的修改':'只对本项目生效，任务中可临时调整。'}</small>
      <div className="row wrapRow">
        {editing&&<button disabled={busy} onClick={()=>change(saved)}>放弃改动</button>}
        <button disabled={busy||!valid||!editing||outdated} className="primary" onClick={save}>保存项目提示词</button>
      </div>
    </div>
  </section>
}
