import type {CreatorMode,CreatorRoute,DraftOutcome,DraftWhenExists} from '../../contracts/session.ts'
import {clientWorkspace,sameWorkspace,type Workspaces} from './workspace.ts'

type Summary={blank:boolean,projectionValues?:{agentPreset?:string}}
export type CreatorHost={
  sessions?:{
    binding:(id:string)=>{sessionId:string,ctx?:unknown}|undefined
    list:{getSnapshot:()=>{byId:Record<string,Summary|undefined>}}
  }
  input?:{
    requestDraftInitialization:(binding:unknown,options:{prompt:string,whenDraftExists:DraftWhenExists})=>DraftOutcome
    for?:(ctx:unknown)=>{state:{getSnapshot:()=>{draftRev:number}}}
  }
  presets?:{select:(sessionId:string,preset:'cordis')=>Promise<{ok:boolean,value?:string,error?:{code?:string}}>}
  workspaces?:Workspaces
  navigation?:{openWorkspace:(id:string,beforeOpen:(target:string)=>void,options:{agentPreset:'cordis'})=>Promise<void>}
}

// Use the same session projection and preset selection boundary as the DSH hero.
// A started conversation is immutable. Only an explicit second route can navigate.
export function creatorMode(id:string,read:()=>CreatorHost):CreatorMode{
  function route(host:CreatorHost):CreatorRoute{
    if(!id||host.sessions?.binding(id)?.sessionId!==id||!host.input?.requestDraftInitialization||
      !clientWorkspace(host.workspaces,id))return 'manual'
    const session=host.sessions.list.getSnapshot().byId[id]
    if(session?.projectionValues?.agentPreset==='cordis')return 'current'
    if(!host.presets?.select)return 'manual'
    if(session?.blank===true)return 'switch'
    if(session?.blank===false&&host.navigation?.openWorkspace)return 'new'
    return 'manual'
  }
  return {
    route(){
      try{return route(read())}catch{return 'manual'}
    },
    async load(expected,prompt,signal){
      if(signal.aborted||!prompt.trim())return 'changed'
      try{
        const host=read()
        const binding=host.sessions?.binding(id)
        const origin=clientWorkspace(host.workspaces,id)
        if(!binding||!origin||route(host)!==expected)return 'changed'
        const unchanged=(next:CreatorHost)=>!signal.aborted&&next.sessions?.binding(id)===binding&&
          sameWorkspace(origin,clientWorkspace(next.workspaces,id))
        if(expected==='new'){
          // openWorkspace may reuse a blank. A throw in beforeOpen releases it
          // without replacing the old conversation or clobbering a draft.
          if(!host.navigation)return 'unavailable'
          let opened=false
          const occupied=new Error('preserved')
          try{
            await host.navigation.openWorkspace(origin.workspaceId,target=>{
              const next=read()
              const dest=next.sessions?.binding(target)
              const summary=next.sessions?.list.getSnapshot().byId[target]
              const preset=summary?.projectionValues?.agentPreset
              // A newly created session may not have reached both lists yet.
              // Leave the prompt available to copy until its owner is known.
              if(!unchanged(next)||id===target||dest?.sessionId!==target||summary?.blank!==true||
                !sameWorkspace(origin,clientWorkspace(next.workspaces,target))||preset!=='cordis')
                throw Error('stale')
              const outcome=next.input?.requestDraftInitialization(dest,{prompt,whenDraftExists:'keep'})
              if(outcome==='preserved')throw occupied
              if(outcome!=='applied')throw Error('blocked')
              opened=true
            },{agentPreset:'cordis'})
          }catch(error){
            return error===occupied?'occupied':'unavailable'
          }
          return opened?'opened':'changed'
        }
        if(expected==='switch'){
          const response=await host.presets!.select(id,'cordis')
          if(!response.ok&&response.error?.code==='agent-preset/locked')return 'locked'
          if(!response.ok||response.value!=='cordis')return 'unavailable'
        }
        const next=read()
        if(!unchanged(next)||expected==='switch'&&next.sessions?.list.getSnapshot().byId[id]?.blank!==true)return 'changed'
        return next.input?.requestDraftInitialization(binding,{prompt,whenDraftExists:'keep'})??'blocked'
      }catch{return 'unavailable'}
    },
  }
}
