import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'
import {workspacePathKey} from './workspace.ts'
import type {VisualPart} from './visual-transfer.ts'
import {blockBytes,textLimit} from '../../contracts/publication.ts'
import {encode} from '../../ui/edition-file.ts'
import type {MaterialRequest} from '../../contracts/book-material.ts'
import type {DraftRequest} from '../../contracts/book-draft.ts'
import type {SessionAccess,SessionRequest,SessionInfo,WorkspaceBinding} from '../../contracts/session.ts'
import type {Request as FlowRequest} from '../../contracts/flow.ts'
import type {ToolRequest} from '../../contracts/tools.ts'
import type {UpdateRequest} from '../../contracts/updates.ts'
import type {ApiRequest} from '../../contracts/index.ts'
import type {Workbench} from '../../contracts/model.ts'

import type {StudioRequest} from '../../contracts/studio.ts'
import type {PublicationRequest} from '../../contracts/publication.ts'

type Remote = (body: string) => Promise<{ok:boolean, value?:string}>
type Scope=Pick<SessionAccess,'draft'|'weReadSkill'|'creator'>&{
  id:string
  active?:()=>boolean
  workspace?:{
    bind:(info:WorkspaceBinding)=>void
    check:()=>boolean
    invalidate:()=>void
    draftRevision:()=>number|undefined
  }
}
export function createClient(run: Remote,scope?:Scope): Workbench {
  type BookRequest=import('../../contracts/workshop.ts').WorkshopRequest | FlowRequest | PublicationRequest | StudioRequest | DraftRequest | MaterialRequest | {type:'workspace.v1'|'workspace-check.v1'} | {type:'template-preview.v1',key:string} | import('../../contracts/paper.ts').PaperRequest
  type Workspace=SessionInfo&WorkspaceBinding
  let workspace:WorkspaceBinding|undefined,opening:Promise<Workspace>|undefined
  let bookRootKey:string|undefined
  // A hidden tab may only release an upload it started. These receipts never
  // replace the host's owner, session, binding and material-source checks.
  const attachments=new Map<string,string>(),pdfs=new Set<string>(),papers=new Set<string>()
  function release(payload:BookRequest){
    if(payload.type==='paper.v1'&&payload.command==='cancel')return papers.delete(payload.id)
    if(payload.type==='publication.v1'&&payload.command==='cancel')return pdfs.delete(payload.id)
    if(payload.type==='book-material.v1'&&payload.action.command==='cancel'&&
      attachments.get(payload.action.id)===JSON.stringify(payload.source))return attachments.delete(payload.action.id)
    return false
  }
  async function request(payload: BookRequest | ToolRequest | ApiRequest) {
    if(scope&&payload.type==='book-material.v1'&&payload.action.command==='visual'){
      const {key,operation}=payload.action
      if((operation.kind==='readScreen'&&operation.reply!==undefined||operation.kind==='omitDecorations')&&
        JSON.stringify(operation).length>220000){
        const text=operation.kind==='readScreen'?operation.reply!:JSON.stringify(operation.ids)
        const bytes=new TextEncoder().encode(text),size=bytes.length
        if(size>textLimit)throw Error('图文数据过大，请检查文件和初筛范围。')
        const digest=bytesToHex(sha256(bytes))
        for(let offset=0;offset<size;offset+=blockBytes){
          check()
          const part=bytes.subarray(offset,offset+blockBytes)
          const result=await dispatch({type:'visual-part.v1',source:payload.source,key,token:operation.token,
            kind:operation.kind,sha256:digest,size,offset,data:encode(part)})
          if(offset+part.length===size)return result
          if(result?.received!==offset+part.length)throw Error('图文传输中断，请重新选择。')
        }
      }
    }
    return dispatch(payload)
  }
  async function dispatch(payload:BookRequest|ToolRequest|ApiRequest|VisualPart|UpdateRequest){
    const envelope:SessionRequest|typeof payload=scope?{type:'session.v1',session:scope.id,binding:workspace?.binding,body:payload}:payload
    const reply = await run(JSON.stringify(envelope))
    if (!reply.ok || !reply.value) throw Error('连接已中断，请刷新并核对任务记录。')
    const response = JSON.parse(reply.value)
    if (!response.ok) {
      if(response.code==='SESSION')scope?.workspace?.invalidate()
      throw Error(response.message)
    }
    return response.data
  }
  // The three home queries start together. Only the first workspace lookup
  // may omit the precondition. Polls must never silently rebind an open tab.
  async function book(payload:BookRequest){
    if(scope&&!workspace){
      opening??=request({type:'workspace.v1'}).then((info:Workspace)=>{
        const {workspaceId,environmentId,path,binding}=info
        workspace={workspaceId,environmentId,path,binding}
        scope.workspace?.bind(workspace)
        // Two physical roots may index byte-identical copies under the same ID.
        // Keep absolute paths out of localStorage and share the host's case rules.
        if(path)bookRootKey=bytesToHex(sha256(new TextEncoder().encode(workspacePathKey(path))))
        return info
      }).finally(()=>{opening=undefined})
      const info=await opening
      if(payload.type==='workspace.v1'){
        check()
        return info
      }
    }
    if(!release(payload))check()
    const data=await request(payload)
    let cleanup:BookRequest|undefined
    if(scope?.workspace){
      if(payload.type==='book-material.v1'){
        const {source,action}=payload
        if(action.command==='begin'&&typeof data?.id==='string'){
          attachments.set(data.id,JSON.stringify(source))
          cleanup={type:payload.type,source,action:{command:'cancel',id:data.id}}
        }else if(action.command==='finish')attachments.delete(action.id)
      }else if(payload.type==='paper.v1'){
        if(payload.command==='begin'&&data?.state!=='saved'){
          papers.add(payload.id)
          cleanup={type:payload.type,command:'cancel',id:payload.id}
        }else if(data?.state==='saved')papers.delete(payload.id)
      }else if(payload.type==='publication.v1'){
        if(payload.command==='begin'&&data?.id===payload.id&&data.state==='uploading'){
          pdfs.add(payload.id)
          cleanup={type:payload.type,command:'cancel',id:payload.id}
        }else if(payload.command==='inspect')pdfs.delete(payload.id)
      }
    }
    try{check()}catch(error){
      // If begin returns after unmount, the upload loop never receives its ID.
      if(cleanup&&release(cleanup))await request(cleanup).catch(()=>{})
      throw error
    }
    return data
  }
  function check(){
    if(scope?.workspace&&!scope.workspace.check())throw Error('会话或工作区已变化，请核对主目录并重新打开工作台。')
  }
  async function confirm(signal?:AbortSignal){
    if(signal?.aborted)return false
    if(!scope?.workspace)return true
    if(!workspace)return false
    try{return await book({type:'workspace-check.v1'})===true&&!signal?.aborted}
    catch{return false}
  }
  // A directory can disappear before the next poll. While the host checks
  // the binding, edits to the composer also retire a requested override.
  const draft:SessionAccess['draft']=async(text,when='keep',signal)=>{
    if(!scope)return 'blocked'
    try{
      const guard=when==='keep'?undefined:scope.workspace
      const revision=guard?.draftRevision()
      if(guard&&revision===undefined)return 'blocked'
      if(!await confirm(signal)||signal?.aborted)return 'blocked'
      if(guard&&revision!==guard.draftRevision())return 'blocked'
      return scope.draft(text,when,signal)
    }catch{return 'blocked'}
  }
  const creator=scope?.creator
  return {
    session:scope?{get bookRootKey(){return bookRootKey},
      info:()=>book({type:'workspace.v1'}),prepare:selection=>book({...selection,type:'book-draft.v1'}),
      templatePage:key=>book({type:'template-preview.v1',key}),
      paper:action=>book({...action,type:'paper.v1'}),
      workshop:request=>book(request),
      materials:(source,action)=>book({type:'book-material.v1',source,action}),draft,
      weReadSkill:scope.weReadSkill,creator:creator&&{
        route:creator.route,
        load:async(route,text,signal)=>await confirm(signal)?creator.load(route,text,signal):'changed',
      }}:undefined,
    flow:action=>book({...action,type:'flow.v1'} as FlowRequest),
    tools:action=>request({...action,type:'tools.v1'} as ToolRequest),
    updates:scope?async action=>{
      if(scope.active&&!scope.active())throw Error('请切回当前页签后重试。')
      return dispatch({...action,type:'update.v1'})
    }:undefined,
    studio:action=>book({...action,type:'studio.v1'} as StudioRequest),
    publication:action => book({...action,type:'publication.v1'} as PublicationRequest),
    catalog:() => request({type:'catalog'}),
    init:input => request({type:'init',input}),
    open:project_id => request({type:'open',project_id}),
    preview:(project_id,requestBody) => request({type:'preview',project_id,request:requestBody}),
    write:input => request({type:'write',input}),
  }
}
