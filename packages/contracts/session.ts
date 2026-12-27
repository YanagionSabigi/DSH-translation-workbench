import type {Materials} from './book-material.ts'
import type {DraftSelection,DraftFiles} from './book-draft.ts'
export type IndexedBook={key:string,title:string,kind:'pdf'|'cache'|'structure'|'text',updated:number,variant?:string}
export type SessionInfo={path:string,name:string,model:string,provider:string,live:boolean,books:IndexedBook[]}
export type DraftWhenExists='keep'|'replace'|'append'
// Last observation of the user-visible DSH skill catalog, independent of API credentials.
export type WeReadSkillState='model'|'user'|'absent'|'unknown'
export type CreatorRoute='current'|'switch'|'new'|'manual'
export type CreatorOutcome='applied'|'preserved'|'blocked'|'opened'|'occupied'|'changed'|'unavailable'|'locked'
export type CreatorMode={
  route:()=>CreatorRoute
  load:(expected:Exclude<CreatorRoute,'manual'>,prompt:string,signal:AbortSignal)=>Promise<CreatorOutcome>
}
export type SessionAccess={
  creator?:CreatorMode
  weReadSkill?:(signal:AbortSignal)=>Promise<WeReadSkillState>
  info:()=>Promise<SessionInfo>
  materials:Materials
  prepare:(selection:DraftSelection)=>Promise<DraftFiles>
  draft:(text:string,whenExists?:DraftWhenExists)=>'applied'|'preserved'|'blocked'
}
export type SessionRequest={type:'session.v1',session:string,body:unknown}
