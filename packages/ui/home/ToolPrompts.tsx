import React,{useId,useState} from 'react'
import type {SessionAccess} from '../../contracts/session.ts'
import {DraftResult,useFillDraft,type Receipt} from '../flow/Draft.tsx'
import {checks,configurationPrompt,presets,type Check} from './tool-prompts.ts'

export function ToolPrompts({session,panel,selected,select}:{
  session?:SessionAccess,panel:React.Ref<HTMLDetailsElement>,selected:Check[],select:(ids:Check[])=>void
}){
  // A new selection immediately retires the old receipt and its overwrite controls.
  const [draft,receive]=useState<{tools:Check[],receipt?:Receipt}>()
  const result=draft?.tools===selected?draft:undefined
  const help=useId()
  const text=configurationPrompt(selected)
  const fillDraft=useFillDraft(session,selected)
  const preview=<textarea aria-label="配置提示词预览" rows={8} readOnly value={text} onFocus={e=>e.currentTarget.select()}/>
  return <details className="tg-prompts" ref={panel}>
    <summary>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z M7 9h10M7 13h6"/>
      </svg>
      <b>工具配置提示词</b><small>按用途选工具</small>
    </summary>
    <div className="tg-builder">
      <div className="tg-presets" role="group" aria-label="按用途选择工具">
        {presets.map(({label,tools})=><button type="button" key={label}
          aria-pressed={selected.length===tools.length&&tools.every(id=>selected.includes(id))}
          onClick={()=>select([...tools])}>{label}</button>)}
      </div>
      <div className="row spread"><b>需要配置的工具 · {selected.length}</b>
        <button type="button" className="quiet" disabled={!selected.length} onClick={()=>select([])}>清空选择</button>
      </div>
      <div className="tg-options" role="group" aria-label="需要配置的工具">
        {(Object.keys(checks) as Check[]).map(id=><label key={id}>
          <input type="checkbox" checked={selected.includes(id)}
            onChange={e=>select(e.target.checked?[...selected,id]:selected.filter(i=>i!==id))}/>
          {checks[id].name}
        </label>)}
      </div>
      <small id={help}>{session?'只填入聊天框，由你发送。已有草稿会保留。':'可复制到会话中，核对后再发送。'}不含本机路径和密钥。</small>
      {!!session&&text&&(!result||result.receipt?.outcome==='applied')&&<details>
        <summary>预览提示词</summary>{preview}
      </details>}
      <div className="row wrapRow">
        <button type="button" className="primary" disabled={!text} aria-describedby={help}
          onClick={()=>session?fillDraft(text,receipt=>receive({tools:selected,receipt})):receive({tools:selected})}>生成配置提示词</button>
      </div>
      {result&&(result.receipt?<DraftResult portable={false} value={result.receipt} session={session} label="配置提示词"/>:preview)}
    </div>
  </details>
}
