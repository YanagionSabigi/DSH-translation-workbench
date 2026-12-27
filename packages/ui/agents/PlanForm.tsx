import {suggestionOf} from '../../contracts/model.ts'
import React,{useEffect,useState} from 'react'
import type {Plan,View,Workbench,Annotation} from '../../contracts/model.ts'
import {defaults,isAudit,labels,rolePrompt,type Operation} from '../../contracts/agents.ts'
import type {Write} from '../Reader.tsx'
import type {RuleSet} from '../../contracts/rules.ts'
import {PlanRules,invalidRule} from '../studio/Rules.tsx'

export const author=(n:Annotation)=>n.feedback?.reader??(n.author_id==='sample'?'样例读者':'本机批注')
export function feedbackNotes(p:View){
  return p.annotations.filter(a=>a.status==='open'&&a.spans.every(x=>p.segments.some(s=>
    s.segment_id===x.segment_id&&s.target_version&&s.target_state!=='stale')))
}
export function scopeFor(p:View,operation:Operation) {
  const relevant=new Set(feedbackNotes(p).flatMap(a=>a.spans.map(x=>x.segment_id)))
  return p.segments.filter(s=>operation==='translate'?s.target_version===0&&!p.candidates.some(c=>
    c.base.segment_id===s.segment_id&&c.status==='pending'):
    operation==='review_feedback'?relevant.has(s.segment_id):s.target_version>0).map(s=>s.segment_id)
}
const verbs={translate:'执行初译',propose_revision:'生成校润提案',check_rules:'执行规格检查',review_feedback:'生成审校表'}
export function PlanForm({client,p,write,operation,close,busy,canExecute,noteIds}:{
  client:Workbench,p:View,write:Write,operation:Operation,close:()=>void,busy:boolean,canExecute:boolean,noteIds?:string[]
}) {
  const ids=scopeFor(p,operation)
  const available=feedbackNotes(p)
  const feedback=operation==='review_feedback'
  const [selected,choose]=useState(()=>{
    if(operation==='propose_revision'){
      const marked=ids.filter(id=>p.annotations.some(a=>!a.feedback&&a.status==='open'&&a.spans.some(x=>x.segment_id===id)))
      if(marked.length)return marked
    }
    return feedback?noteIds??available.map(a=>a.annotation_id):ids
  })
  const [version]=useState(p.project_revision)
  const changed=version!==p.project_revision
  const [rules,setRules]=useState<RuleSet>()
  const [instruction,setInstruction]=useState('')
  const saved=p.prompt_versions?.at(-1)
  const projectPrompt=saved?.roles[operation]??defaults[operation]
  const [role,setRole]=useState(projectPrompt)
  const [plan,update]=useState<Plan>()
  const [error,setError]=useState('')
  const [copy,setCopy]=useState('')
  const [inspect,expand]=useState(false)
  const count=feedback?new Set(available.filter(a=>selected.includes(a.annotation_id)).flatMap(a=>a.spans.map(x=>x.segment_id))).size:selected.length
  const toggle=(id:string,on:boolean)=>{update(undefined);choose(on?[...selected,id]:selected.filter(x=>x!==id))}
  useEffect(()=>{
    let current=true
    setError('');setCopy('');update(undefined)
    if(!selected.length||changed||(rules&&invalidRule(rules))||!rolePrompt.safeParse(role).success)return
    if(feedback&&selected.length>50){setError('每次最多审校 50 条反馈，请分批选择。');return}
    const handle=setTimeout(()=>{
      const spans=feedbackNotes(p).filter(a=>selected.includes(a.annotation_id)).flatMap(a=>a.spans)
      const segment_ids=feedback?[...new Set(spans.map(x=>x.segment_id))]:selected
      client.preview(p.project_id,{operation,segment_ids,instruction,...(rules?{rules}:{}),
        ...(role!==projectPrompt?{role_prompt:role}:{}),...(feedback?{annotation_ids:selected}:{})})
        .then(result=>{if(current)update(result)})
        .catch(e=>{if(current)setError(e instanceof Error?e.message:'任务预览未完成。')})
    },160)
    return ()=>{current=false;clearTimeout(handle)}
  },[client,p.project_id,operation,selected,instruction,changed,rules,role,projectPrompt])
  return <section className="plan stack" aria-label="任务预览">
    <div className="row spread"><h2>{labels[operation]}计划</h2>
      <button className="quiet" disabled={busy} onClick={close}>取消</button></div>
    {feedback?<div className="choose-feedback">
      <div className="row spread wrapRow"><b>选择反馈 · {selected.length} / {available.length}</b>
        <button className="quiet" onClick={()=>{update(undefined);choose(selected.length?[]:available.map(a=>a.annotation_id))}}>
          {selected.length?'清空选择':'选择全部反馈'}</button></div>
      {available.map(n=><label key={n.annotation_id}>
        <input type="checkbox" checked={selected.includes(n.annotation_id)} onChange={e=>toggle(n.annotation_id,e.target.checked)}/>
        <span><b>{author(n)} · 第 {n.spans.map(x=>p.segments.findIndex(s=>s.segment_id===x.segment_id)+1).join('、')} 段</b>
          <small>「{n.spans.map(x=>x.exact).join(' … ')}」</small>
          <span>{n.body}</span>
          {suggestionOf(n)&&<small>读者建议　{suggestionOf(n)}</small>}</span>
      </label>)}
      <small>同一段的多条意见会一并列出。可只选其中一条，分别生成备选。</small>
    </div>:<div><b>段落范围</b><div className="row wrapRow scope">
      {p.segments.map((s,i)=>ids.includes(s.segment_id)&&<label key={s.segment_id}>
        <input type="checkbox" checked={selected.includes(s.segment_id)} onChange={e=>toggle(s.segment_id,e.target.checked)}/>第 {i+1} 段
      </label>)}
    </div>
      {operation==='propose_revision'&&<small>有本机批注时优先选中对应段。也可勾选没有批注的段落。外部意见使用反馈审校。</small>}
      {operation==='check_rules'&&<small>只核查所选规则。没有发现问题的段落也会列出判定依据。</small>}
    </div>}
    <details className="agent-once">
      <summary>本次子智能体提示词 · {role!==projectPrompt?'临时调整':saved?'项目 v'+saved.version:'默认'}</summary>
      <textarea rows={7} aria-label="本次注入提示词" maxLength={6000} value={role}
        onChange={e=>{update(undefined);setRole(e.target.value)}}/>
      <div className="row spread wrapRow"><small>本次修改不会覆盖项目提示词。</small>
        <button className="quiet" disabled={role===projectPrompt} onClick={()=>{update(undefined);setRole(projectPrompt)}}>还原本次提示词</button>
      </div>
    </details>
    {!rolePrompt.safeParse(role).success&&<p role="alert">请填写有效的本次提示词。</p>}
    {client.studio&&<PlanRules studio={client.studio} rules={rules} change={r=>{update(undefined);setRules(r)}}/>}
    <label>补充要求<textarea rows={2} placeholder="可选，例如保留原文的论证语气" maxLength={1500}
      value={instruction} onChange={e=>{update(undefined);setInstruction(e.target.value)}}/></label>
    {error&&<p role="alert">{error}</p>}
    {changed&&<p role="alert">项目已有新版本，请取消后重新预览。</p>}
    {plan&&!changed&&<>
      <details open={inspect} onToggle={e=>expand(e.currentTarget.open)}><summary>查看完整提示词与输入</summary>
        <pre>{plan.system}{'\n'}{plan.prompt}</pre>
        <div className="row"><button onClick={async()=>{
          try{await navigator.clipboard.writeText(plan.system+'\n'+plan.prompt);setCopy('已复制')}
          catch{setCopy('无法自动复制，请选取上方文字。')}
        }}>复制提示词</button><small>{copy}</small></div>
      </details>
      <small>{!canExecute?'仅预览，不会发送。可复制完整提示词，在配置好模型后执行。':plan.executor==='fixture'?
        isAudit(operation)?'本地演示仅核对机械规则、样例和明确的替换建议，不调用模型或解释自由文字。':
        rules?'本地演示对固定样例应用排印规则，不执行文字要求。':'本地演示使用预置结果，不发送数据，也不执行补充要求。':
        '将所选内容发送给 DSH 的 '+plan.model_id+'，可能产生模型费用。'}</small>
    </>}
    <div className="row spread"><span>已选 {count} 段</span>
      <button disabled={!canExecute||busy||changed||!plan} className="primary" onClick={async()=>{
        if(canExecute&&plan&&await write({command:'execute',request:plan.request,input_hash:plan.input_hash}))close()
      }}>{!canExecute?'仅供预览':plan?.executor==='fixture'?'运行演示':verbs[operation]}</button>
    </div>
  </section>
}
