import type {WorkshopRequest,WorkshopResult} from './workshop.ts'
import type {Materials} from './book-material.ts'
import type {DraftSelection,DraftFiles} from './book-draft.ts'
export type IndexedBook={key:string,title:string,kind:'pdf'|'cache'|'structure'|'text',updated:number,variant?:string,initialComplete?:boolean,hasProduct?:boolean,archived?:boolean}
export type SessionInfo={path:string,name:string,model:string,provider:string,live:boolean,books:IndexedBook[],sessionCwdDiffers?:boolean}
export type DraftWhenExists='keep'|'replace'|'append'
export type DraftOutcome='applied'|'preserved'|'blocked'
// Last observation of the user-visible DSH skill catalog, independent of API credentials.
export type WeReadSkillState='model'|'user'|'absent'|'unknown'
export type CreatorRoute='current'|'switch'|'new'|'manual'
export type CreatorOutcome=DraftOutcome|'opened'|'occupied'|'changed'|'unavailable'|'locked'
export type CreatorMode={
  route:()=>CreatorRoute
  load:(expected:Exclude<CreatorRoute,'manual'>,prompt:string,signal:AbortSignal)=>Promise<CreatorOutcome>
}
export type SessionAccess={
  /** Stable browser preference namespace for this book root. Never an authorization. */
  readonly bookRootKey?:string
  creator?:CreatorMode
  weReadSkill?:(signal:AbortSignal)=>Promise<WeReadSkillState>
  info:()=>Promise<SessionInfo>
  templatePage?:(key:string)=>Promise<string>
  paper?:import('./paper.ts').PaperImport
  workshop?:(request:WorkshopRequest)=>Promise<WorkshopResult>
  materials:Materials
  prepare:(selection:DraftSelection)=>Promise<DraftFiles>
  draft:(text:string,whenExists?:DraftWhenExists,signal?:AbortSignal)=>DraftOutcome|Promise<DraftOutcome>
}
// Issued by workspace.v1 and echoed only for the lifetime of this tab.
export type WorkspaceBinding={binding:string,workspaceId:string,environmentId?:string,path:string}
export type SessionRequest={type:'session.v1',session:string,binding?:string,body:unknown}
