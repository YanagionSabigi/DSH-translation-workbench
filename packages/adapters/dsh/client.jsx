import React from 'react'
import {z} from 'zod'
import {mountTab} from './mount.ts'
import {descriptor} from './descriptor.mjs'
import {creatorMode} from './creator-mode.ts'
import {checkWeReadSkill} from './skill-catalog.ts'
import {createClient} from './bridge.ts'
import {WorkbenchPanel} from '../../ui/Panel.tsx'
import {Bookplate} from '../../ui/BookArt.tsx'

export const inject = ['remote', 'betterSidebar']
export async function apply(ctx) {
  const unmountRemote = await ctx.remote.$mount(descriptor(z))
  const ui = ctx.inject(['betterSidebar', 'remote', 'remote.translationWorkbench'], scope => {
    function Panel({scope: tab, visible}) {
      const client=React.useMemo(()=>createClient(body=>scope.remote.translationWorkbench.run(body),{
        id:tab.sessionId,
        creator:creatorMode(tab.sessionId,()=>({
          sessions:scope.get('sessions'),input:scope.get('conversation')?.input,
          presets:scope.get('remote.agentPresets'),workspaces:scope.get('workspaces'),navigation:scope.get('uiWorkspace'),
        })),
        weReadSkill:signal=>checkWeReadSkill(scope.get('remote.skills'),tab.sessionId,signal),
        draft:(prompt,whenExists='keep')=>{
          const binding=scope.get('sessions')?.binding(tab.sessionId)
          const input=scope.get('conversation')?.input
          if(!binding||!input)return 'blocked'
          return input.requestDraftInitialization(binding,{prompt,whenDraftExists:whenExists??'keep'})
        }
      }),[tab.sessionId])
      return <WorkbenchPanel client={client} sessionId={tab.sessionId} active={visible} key={tab.sessionId}/>
    }
    scope.effect(() => mountTab(scope.betterSidebar, Panel, size =>
      <span style={{display:'inline-flex',width:size,height:size,'--paper':'#fff','--gold':'#f59e0b'}}><Bookplate/></span>))
  })
  await ui
  return async () => {await ui.dispose(); await unmountRemote()}
}
