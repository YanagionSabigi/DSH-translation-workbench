import type {ReactNode} from 'react'
import type {SessionAccess,WorkspaceBinding} from '../../contracts/session.ts'
import {creatorMode,type CreatorHost} from './creator-mode.ts'
import {clientWorkspace,sameWorkspace} from './workspace.ts'
import {checkWeReadSkill} from './skill-catalog.ts'

export type TabProps = {scope: {sessionId: string}, visible: boolean}
type TabHost=CreatorHost&{
  activeId?:string
  visible:boolean
  skills?:Parameters<typeof checkWeReadSkill>[0]
}

function openingSession(id:string,read:()=>TabHost){
  try{
    const host=read()
    return {binding:host.sessions?.binding(id),origin:clientWorkspace(host.workspaces,id)}
  }catch{return {}}
}

// A retained background session can still have a live input. Never substitute
// the newly selected conversation, or a new generation of the old one.
export function tabSession(id:string,read:()=>TabHost){
  const {binding,origin}=openingSession(id,read)
  let pinned:WorkspaceBinding|undefined
  function current(){
    try{
      const host=read()
      if(!pinned?.binding||!host.visible||host.activeId!==id)return
      if(binding?.sessionId!==id||host.sessions?.binding(id)!==binding||
        !sameWorkspace(pinned,clientWorkspace(host.workspaces,id))){
        // A previously offered replacement must not revive if the path returns.
        pinned=undefined
        return
      }
      return host
    }catch{return undefined}
  }
  const draft:SessionAccess['draft']=(prompt,whenDraftExists='keep')=>
    current()?.input?.requestDraftInitialization(binding,{prompt,whenDraftExists})??'blocked'
  return {
    id,draft,
    active:()=>{
      const host=read()
      return host.visible&&host.activeId===id
    },
    workspace:{
      bind:(info:WorkspaceBinding)=>{
        if(!origin||sameWorkspace(info,origin))pinned=info
      },
      invalidate:()=>{pinned=undefined},
      check:()=>!!current(),
      draftRevision:()=>current()?.input?.for?.(binding?.ctx).state.getSnapshot().draftRev,
    },
    creator:creatorMode(id,()=>current()??{}),
    weReadSkill:(signal:AbortSignal)=>checkWeReadSkill(current()?.skills,id,signal),
  }
}

export interface Tab {
  id: string
  title: string
  description: string
  icon?: (size: number) => ReactNode
  single: true
  order: number
  component: (props: TabProps) => ReactNode
}

export function mountTab(sidebar: {registerTab(tab: Tab): () => void}, component: Tab['component'], icon?: Tab['icon']) {
  return sidebar.registerTab({
    id: 'dsh-translation-workbench',
    title: '翻译工作台',
    description: '对照源文与译稿，批注并审核修订',
    icon,
    order: 42,
    single: true,
    component,
  })
}
