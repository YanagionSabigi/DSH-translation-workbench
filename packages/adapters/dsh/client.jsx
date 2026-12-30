import React from 'react'
import {z} from 'zod'
import {mountTab,tabSession} from './mount.ts'
import {descriptor} from './descriptor.mjs'
import {createClient} from './bridge.ts'
import {WorkbenchPanel} from '../../ui/Panel.tsx'
import {FileDragReader} from '../../ui/file-drop.ts'
import {Bookplate} from '../../ui/BookArt.tsx'

export const inject = ['remote', 'betterSidebar']
export async function apply(ctx) {
  const unmountRemote = await ctx.remote.$mount(descriptor(z))
  // Cordis 4.3 uses colon keys. Older hosts only register dot keys.
  const remote=ctx.get('remote:translationWorkbench')?'remote:':'remote.'
  const ui = ctx.inject(['betterSidebar', 'remote', remote+'translationWorkbench'], scope => {
    function Panel({scope: tab, visible}) {
      // A response from the first A must stay inactive after A → B → A.
      const tabState=React.useMemo(()=>({visible:false}),[tab.sessionId])
      React.useLayoutEffect(()=>{
        tabState.visible=visible
        return ()=>{tabState.visible=false}
      },[tabState,visible])
      const client=React.useMemo(()=>{
        const id=tab.sessionId
        return createClient(body=>scope.remote.translationWorkbench.run(body),tabSession(id,()=>({
          visible:tabState.visible,activeId:scope.betterSidebar.getSnapshot().sessionId,
          sessions:scope.get('sessions'),input:scope.get('conversation')?.input,
          presets:scope.get(remote+'agentPresets'),workspaces:scope.get('workspaces'),navigation:scope.get('uiWorkspace'),
          skills:scope.get(remote+'skills'),
        })))
      },[tab.sessionId,tabState])
      const read=transfer=>{
        if(tabState.visible&&scope.betterSidebar.getSnapshot().sessionId===tab.sessionId)
          return scope.get('fileDrag')?.read?.(transfer)
      }
      return <FileDragReader.Provider value={read}>
        <WorkbenchPanel client={client} sessionId={tab.sessionId} active={visible} key={tab.sessionId}/>
      </FileDragReader.Provider>
    }
    scope.effect(() => mountTab(scope.betterSidebar, Panel, size =>
      <span style={{display:'inline-flex',width:size,height:size,'--paper':'#fff','--gold':'#f59e0b'}}><Bookplate/></span>))
  })
  await ui
  return async () => {await ui.dispose(); await unmountRemote()}
}
