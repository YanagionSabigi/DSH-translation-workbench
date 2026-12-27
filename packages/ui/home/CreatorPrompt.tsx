import React,{useEffect,useMemo,useRef,useState} from 'react'
import type {CreatorOutcome,CreatorRoute,SessionAccess} from '../../contracts/session.ts'
import {DraftResult,useFillDraft} from '../flow/Draft.tsx'

function creatorPrompt(request:string){
  return [
    '# 为翻译工作台配置新工具',
    request.trim()?'我的需求是 '+request.trim():'请先问我想用什么工具、要解决什么问题、希望从工作台的哪里使用。',
    '请以 DeepSeek Harness 创造模式帮我完成接入。先检查当前工作区已有的工具、Skill、插件和运行环境，尽量复用现有配置。',
    '若需新增能力，请参考当前版本的 dsh-doc，用合适的 Skill、MCP 或 DSH 插件实现。说明入口、权限、输入输出和停用方法，区分会话可调用与工作台已接入。',
    '先给出最小方案。涉及安装、修改共享配置、联网传输资料或费用时，说明影响并等我确认。密钥由我在本机填写，勿索取、显示或记录密钥。',
    '请用合成样例验证，不处理真实书稿或私人批注。完成后列出实际改动、测试结果、未验证项和使用步骤。',
  ].join('\n')
}

const actions:Record<CreatorRoute,string>={
  switch:'切换到创造模式并填入',current:'填入创造模式提示词',new:'新建创造模式会话',manual:'仅填入当前草稿',
}
const problems={
  unavailable:'宿主未能启用创造模式。可手动选择该模式并复制提示词。',
  changed:'会话状态已变，请核对当前会话后重试。',
  locked:'当前会话已有对话，请在新会话中使用创造模式。',
  occupied:'目标会话已有草稿，已保留。请打开该会话后再填入。',
}

export function CreatorPrompt({session}:{session?:SessionAccess}){
  const [request,edit]=useState('')
  const [route,show]=useState<CreatorRoute>('manual')
  const [busy,lock]=useState(false)
  const [outcome,report]=useState<CreatorOutcome>()
  const [copied,mark]=useState(false)
  const pending=useRef<AbortController>()
  const preview=useRef<HTMLTextAreaElement>(null)
  const text=creatorPrompt(request)
  const fillDraft=useFillDraft(session,text)
  const mode=session?.creator
  const receipt=useMemo(()=>
    outcome==='applied'||outcome==='blocked'||outcome==='preserved'?{text,outcome}:undefined,[outcome,text])
  useEffect(()=>{
    show(mode?.route()??'manual')
    report(undefined)
    lock(false)
    return ()=>{pending.current?.abort();pending.current=undefined}
  },[mode])
  async function load(){
    if(!session||pending.current)return
    if(!mode||route==='manual'){
      await fillDraft(text,result=>report(result.outcome))
      return
    }
    const ctl=new AbortController()
    pending.current=ctl
    lock(true)
    report(undefined)
    const timer=window.setTimeout(()=>{
      if(pending.current===ctl){
        ctl.abort()
        pending.current=undefined
        report('changed')
        show(mode.route())
        lock(false)
      }
    },15000)
    ctl.signal.addEventListener('abort',()=>window.clearTimeout(timer),{once:true})
    try{
      const result=await mode.load(route,text,ctl.signal)
      if(!ctl.signal.aborted){
        report(result)
        show(mode.route())
      }
    }catch{if(!ctl.signal.aborted)report('unavailable')}
    finally{
      window.clearTimeout(timer)
      if(pending.current===ctl){
        pending.current=undefined
        lock(false)
      }
    }
  }
  async function copy(){
    try{await navigator.clipboard.writeText(text);mark(true)}
    catch{
      const box=preview.current
      if(box){
        box.closest('details')!.open=true
        box.focus()
        box.select()
      }
    }
  }
  return <details className="tg-creator" onToggle={e=>{
    if(e.currentTarget.open)show(mode?.route()??'manual')
  }}>
    <summary>
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M10 5l2.2 6.8L19 14l-6.8 2.2L10 23l-2.2-6.8L1 14l6.8-2.2zM18 1l1.3 3.7L23 6l-3.7 1.3L18 11l-1.3-3.7L13 6l3.7-1.3z"/>
      </svg>
      <span>想用其他工具？<b>使用创造模式</b></span>
    </summary>
    <div className="tg-builder">
      <label>工具与用途（选填）
        <textarea aria-label="工具与用途（选填）" rows={2} disabled={busy} maxLength={1000} value={request}
          placeholder="例如，读取 Zotero 中指定书籍的划线和批注"
          onChange={e=>{edit(e.currentTarget.value);report(undefined);mark(false)}}/>
      </label>
      <details><summary>预览创造模式提示词</summary>
        <textarea readOnly rows={8} ref={preview} value={text} aria-label="创造模式提示词预览" onFocus={e=>e.currentTarget.select()}/>
      </details>
      <small>{route==='new'?'当前对话保留。将在同一工作区打开空白会话并填入草稿。':
        route==='manual'?'请在 DSH 的新会话中手动选择「创造模式」。':
        route==='current'?'当前已是创造模式。提示词由你发送。':'只切换当前空白会话并填写草稿，默认模式不变。'}</small>
      <div className="row wrapRow">
        {session&&<button type="button" className="primary" disabled={busy} onClick={load}>{busy?'正在准备…':actions[route]}</button>}
        <button type="button" disabled={busy} onClick={copy}>{copied?'已复制':'复制提示词'}</button>
      </div>
      {outcome==='opened'&&<small role="status">已在创造模式会话中填入草稿。</small>}
      {receipt&&<DraftResult portable={false} value={receipt} session={session} label="工具接入提示词"/>}
      {outcome&&outcome in problems&&<small role="alert">{problems[outcome as keyof typeof problems]}</small>}
    </div>
  </details>
}
