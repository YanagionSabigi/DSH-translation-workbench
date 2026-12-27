import type {WorkspaceBinding} from '../../contracts/session.ts'

// The host accepts physical local roots only. Map drive paths to the
// existing Windows partition key without folding case for POSIX paths.
export function workspacePathKey(path:string){
  return /^[a-z]:[\\/]/i.test(path)?path.toLowerCase():path
}

type Workspace=Omit<WorkspaceBinding,'binding'>
type View={workspaceId:string,sessionIds:string[],defaultEnvironmentId?:string,path:string}
export type Workspaces={
  list:{getSnapshot:()=>{items:View[],state?:string,phase?:string}}
  environments?:{getSnapshot:()=>Array<{environmentId:string,resources:Array<{kind:string,path:string}>}>}
  unavailableDirectories?:{getSnapshot:()=>ReadonlySet<string>}
}

// Client rows still project path in 0.4. Check the separate environment
// snapshot too: its update can arrive before the corresponding workspace row.
export function clientWorkspace(spaces:Workspaces|undefined,id:string):Workspace|undefined{
  if(!spaces)return
  const list=spaces.list.getSnapshot()
  if((list.state&&list.state!=='idle')||(list.phase&&list.phase!=='ready'))return
  const owners=list.items.filter(w=>w.sessionIds.includes(id))
  if(owners.length!==1)return
  const {workspaceId,defaultEnvironmentId:environmentId,path}=owners[0]
  if(!workspaceId||!path||spaces.unavailableDirectories?.getSnapshot().has(path))return
  if(spaces.environments||environmentId){
    const main=spaces.environments?.getSnapshot().find(e=>e.environmentId===environmentId)?.resources[0]
    if(!environmentId||main?.kind!=='dir'||workspacePathKey(main.path)!==workspacePathKey(path))return
  }
  return {workspaceId,environmentId,path}
}

export function sameWorkspace(expected:Workspace,actual:Workspace|undefined){
  return !!actual&&actual.workspaceId===expected.workspaceId&&actual.environmentId===expected.environmentId&&
    workspacePathKey(actual.path)===workspacePathKey(expected.path)
}
