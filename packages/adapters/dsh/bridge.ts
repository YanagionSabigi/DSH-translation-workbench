import type {MaterialRequest} from '../../contracts/book-material.ts'
import type {DraftRequest} from '../../contracts/book-draft.ts'
import type {SessionAccess,SessionRequest} from '../../contracts/session.ts'
import type {Request as FlowRequest} from '../../contracts/flow.ts'
import type {ToolRequest} from '../../contracts/tools.ts'
import type {ApiRequest} from '../../contracts/index.ts'
import type {Workbench} from '../../contracts/model.ts'

import type {StudioRequest} from '../../contracts/studio.ts'
import type {PublicationRequest} from '../../contracts/publication.ts'

type Remote = (body: string) => Promise<{ok:boolean, value?:string}>
export function createClient(run: Remote,scope?:{id:string}&Pick<SessionAccess,'draft'|'weReadSkill'|'creator'>): Workbench {
  async function request(payload: FlowRequest | ToolRequest | ApiRequest | PublicationRequest | StudioRequest | DraftRequest | MaterialRequest | {type:'workspace.v1'}) {
    const envelope:SessionRequest|typeof payload=scope?{type:'session.v1',session:scope.id,body:payload}:payload
    const reply = await run(JSON.stringify(envelope))
    if (!reply.ok || !reply.value) throw Error('连接已中断，请刷新并核对任务记录。')
    const response = JSON.parse(reply.value)
    if (!response.ok) throw Error(response.message)
    return response.data
  }
  return {
    session:scope?{info:()=>request({type:'workspace.v1'}),prepare:selection=>request({...selection,type:'book-draft.v1'}),
      materials:(source,action)=>request({type:'book-material.v1',source,action}),draft:scope.draft,
      weReadSkill:scope.weReadSkill,creator:scope.creator}:undefined,
    flow:action=>request({...action,type:'flow.v1'} as FlowRequest),
    tools:action=>request({...action,type:'tools.v1'} as ToolRequest),
    studio:action=>request({...action,type:'studio.v1'} as StudioRequest),
    publication:action => request({...action,type:'publication.v1'} as PublicationRequest),
    catalog:() => request({type:'catalog'}),
    init:input => request({type:'init',input}),
    open:project_id => request({type:'open',project_id}),
    preview:(project_id,requestBody) => request({type:'preview',project_id,request:requestBody}),
    write:input => request({type:'write',input}),
  }
}
