import React,{useState} from 'react'
import {initializeWorkspace} from '../../contracts/initialize.ts'
import type {SessionInfo,SessionAccess} from '../../contracts/session.ts'
import {fillDraft,DraftResult,type Receipt} from './Draft.tsx'

export function Session({info,session}:{info:SessionInfo,session:SessionAccess}){
  const [receipt,set]=useState<Receipt>()
  return <div className="q-space">
    <div className="row spread">
      <div title={info.path}>
        <b>{info.name}</b>
        <small>当前会话 · {info.model||'聊天草稿'}</small>
      </div>
      <button className="quiet" onClick={()=>set(fillDraft(session,initializeWorkspace))} title="将现成的初始化方案填入聊天框，核对后由你发送">初始化</button>
    </div>
    <small className="q-space-tip">首次使用点「初始化」载入方案，已有项目可直接打开。</small>
    {receipt&&<DraftResult value={receipt} session={session} label="初始化提示词"/>}
  </div>
}
