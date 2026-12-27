import type {CreatorMode,CreatorRoute,DraftWhenExists,SessionAccess} from '../../contracts/session.ts'

type Summary={blank:boolean,projectionValues?:{agentPreset?:string}}
type Host={
  sessions?:{
    binding:(id:string)=>unknown
    list:{getSnapshot:()=>{byId:Record<string,Summary|undefined>}}
  }
  input?:{requestDraftInitialization:(binding:unknown,options:{prompt:string,whenDraftExists:DraftWhenExists})=>ReturnType<SessionAccess['draft']>}
  presets?:{select:(sessionId:string,preset:'cordis')=>Promise<{ok:boolean,value?:string,error?:{code?:string}}>}
  workspaces?:{list:{getSnapshot:()=>{items:Array<{workspaceId:string,sessionIds:string[]}>}}}
  navigation?:{openWorkspace:(id:string,beforeOpen:(target:string)=>void,options:{agentPreset:'cordis'})=>Promise<void>}
}

// Use the same session projection and preset selection boundary as the DSH hero.
// A started conversation is immutable. Only an explicit second route can navigate.
export function creatorMode(id:string,read:()=>Host):CreatorMode{
  const workspace=(host:Host,session=id)=>host.workspaces?.list.getSnapshot().items.find(w=>w.sessionIds.includes(session))?.workspaceId
  function route(host:Host):CreatorRoute{
    if(!id||!host.sessions?.binding(id)||!host.input?.requestDraftInitialization)return 'manual'
    const session=host.sessions.list.getSnapshot().byId[id]
    if(session?.projectionValues?.agentPreset==='cordis')return 'current'
    if(!host.presets?.select)return 'manual'
    if(session?.blank===true)return 'switch'
    if(session?.blank===false&&host.navigation?.openWorkspace&&workspace(host))return 'new'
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
        if(!binding||route(host)!==expected)return 'changed'
        if(expected==='new'){
          // openWorkspace may reuse a blank. A throw in beforeOpen releases it
          // without replacing the old conversation or clobbering a draft.
          const workspaceId=workspace(host)
          if(!workspaceId||!host.navigation)return 'unavailable'
          let opened=false
          const occupied=new Error('preserved')
          try{
            await host.navigation.openWorkspace(workspaceId,target=>{
              const next=read()
              const dest=next.sessions?.binding(target)
              const summary=next.sessions?.list.getSnapshot().byId[target]
              const preset=summary?.projectionValues?.agentPreset
              // A newly created blank may not have reached both lists yet.
              // Reject contradictory membership before initializing any text.
              const destination=workspace(next,target)
              if(signal.aborted||id===target||!dest||summary?.blank===false||
                (destination!==undefined&&destination!==workspaceId)||
                (preset!==undefined&&preset!=='cordis')||next.sessions?.binding(id)!==binding||workspace(next)!==workspaceId)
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
        if(signal.aborted||next.sessions?.binding(id)!==binding)return 'changed'
        return next.input?.requestDraftInitialization(binding,{prompt,whenDraftExists:'keep'})??'blocked'
      }catch{return 'unavailable'}
    },
  }
}
