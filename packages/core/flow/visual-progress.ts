import type {DatabaseSync} from 'node:sqlite'
import {ensure} from '../../contracts/index.ts'
import {textLimit} from '../../contracts/book-material.ts'
import type {VisualOperation,VisualProgress,VisualProgressChange,VisualRound,VisualState} from '../../contracts/visual-review.ts'
import {fingerprint} from '../state.ts'
import type {Inventory} from './visual-inventory.ts'

const conflict='图文进度已在其他窗口更新。请先核对另一窗口的进度，再刷新此页。'
const empty:Omit<VisualProgress,'stamp'>={view:{page:0,filter:'all',query:'',suspects:false,compare:false},
  items:[],imageNote:'',formulaNote:''}
type Draft=typeof empty&{prefilled?:string[]}
type Checkpoint=Draft&{stamp:string}
type Working=Pick<VisualState,'choices'|'current'|'model'>

/** Notes are mutable until submission. Their own version avoids either taking
 * a vote on a stale candidate or invalidating a vote on every keystroke. */
export class VisualProgressStore{
  private readonly db:DatabaseSync
  constructor(db:DatabaseSync){
    this.db=db
    db.exec('CREATE TABLE IF NOT EXISTS visual_progress (scope TEXT PRIMARY KEY, stamp TEXT NOT NULL, draft TEXT NOT NULL, last_change TEXT NOT NULL)')
  }
  private stored(scope:string):Checkpoint|undefined{
    const record=this.db.prepare('SELECT stamp,draft FROM visual_progress WHERE scope=?').get(scope)
    return record?{...JSON.parse(String(record.draft)),stamp:String(record.stamp)}:undefined
  }
  read(scope:string):VisualProgress|undefined{
    const draft=this.stored(scope)
    if(!draft)return
    const {prefilled,...progress}=draft
    return progress
  }
  // Clear a comparison or an obsolete classification filter before taking
  // the stamp. A UI reset afterwards would look like new reader activity.
  beginScreen(scope:string,comparing:boolean){
    const draft=this.stored(scope)
    if(draft?draft.view.compare||['mathImage','restore','decoration','realImage','uncertain'].includes(draft.view.filter):comparing)
      return this.write(scope,{...(draft??empty),view:empty.view},'',draft?.stamp).stamp
    return draft?.stamp
  }
  // A second screening may replace only untouched model annotations.
  // Never send this bookkeeping to the browser or a drawing task.
  forScreen(scope:string,ids:string[]){
    const draft=this.stored(scope)
    if(!draft?.prefilled?.length)return draft
    const rechecked=new Set(ids)
    const replace=new Set(draft.prefilled.filter(id=>rechecked.has(id)))
    return {...draft,items:draft.items.filter(item=>!replace.has(item.id)),
      prefilled:draft.prefilled.filter(id=>!replace.has(id))}
  }
  private write(scope:string,draft:Draft,last='',before?:string){
    const {view,items,imageNote,formulaNote}=draft
    const prefilled=draft.prefilled?.length?draft.prefilled:undefined
    const data=JSON.stringify({view,items,imageNote,formulaNote,prefilled})
    ensure(Buffer.byteLength(data)<=textLimit,'SIZE','修改说明超过单份存档大小，请先提交一部分。')
    const stamp=fingerprint([before,data])
    this.db.prepare('INSERT OR REPLACE INTO visual_progress VALUES(?,?,?,?)').run(scope,stamp,data,last)
    return {stamp}
  }
  prefill(scope:string,saved:Checkpoint|undefined,queued:VisualProgress['items'],focus:boolean){
    if(!saved&&!queued.length&&!focus)return
    const draft:Draft=saved??empty
    const view=focus&&!draft.items.length?{...empty.view,filter:'screenPending' as const}:draft.view
    const prefilled=[...(draft.prefilled??[]),...queued.map(t=>t.id)]
    this.write(scope,{...draft,items:[...draft.items,...queued],view,prefilled},'',saved?.stamp)
  }
  save(book:Inventory,state:Working,change:VisualProgressChange){
    const {scope}=book,saved=this.stored(scope),action=fingerprint(change)
    if(saved?.stamp!==change.stamp){
      const last=this.db.prepare('SELECT last_change FROM visual_progress WHERE scope=?').get(scope)
      ensure(saved&&last?.last_change===action,'STALE',conflict)
      return {stamp:saved.stamp}
    }
    const items=new Map(saved?.items.map(t=>[t.id,t])),seen=new Set<string>()
    for(const id of change.remove){
      ensure(items.delete(id),'INPUT','找不到要取消的图文条目。')
      seen.add(id)
    }
    const rows=new Map(book.rows.map(r=>[r.id,r]))
    const occupied=new Set(state.current?.items.map(t=>t.id))
    for(const task of change.put){
      const row=rows.get(task.id)
      ensure(row&&!seen.has(task.id)&&!state.choices[task.id]&&!state.model?.[task.id]&&!occupied.has(task.id)&&!row.editIssue&&
        (row.original||row.kind==='formula'&&row.quote.trim())&&(row.kind==='image'||task.mode==='redraw'),
        'INPUT','请选择当前底稿中可修改且未重复的条目。')
      seen.add(task.id)
      items.set(task.id,task)
    }
    const {view,imageNote,formulaNote}=change
    ensure(!view.anchor||rows.has(view.anchor),'STALE','找不到要继续审核的图文条目。')
    const prefilled=saved?.imageNote===imageNote?saved.prefilled?.filter(id=>!seen.has(id)):undefined
    return this.write(scope,{view,items:[...items.values()],imageNote,formulaNote,prefilled},action,saved?.stamp)
  }
  forSubmission(scope:string,stamp:string){
    const draft=this.read(scope)
    ensure(draft?.stamp===stamp,'STALE',conflict)
    ensure(draft.items.length,'INPUT','请先选择待修改项。')
    return draft
  }
  // A legacy client has no draft stamp. Only the exact set of notes returned
  // by its last cancellation can be reused under that revision. Any save in
  // another window replaces last_change, even when the text later matches.
  reuseWithdrawn(scope:string,op:Extract<VisualOperation,{kind:'request'}>){
    const draft=this.read(scope)
    if(!draft?.items.length)return false
    const requested=new Map(op.items.map(t=>[t.id,t]))
    if(!draft.items.some(t=>requested.has(t.id)))return false
    const last=this.db.prepare('SELECT last_change FROM visual_progress WHERE scope=?').get(scope)
    ensure(last?.last_change==='withdraw:'+op.token&&draft.items.length===op.items.length&&
      draft.imageNote===(op.imageNote??'')&&draft.formulaNote===(op.formulaNote??'')&&
      draft.items.every(t=>requested.get(t.id)?.note===t.note),'STALE',conflict)
    return true
  }
  // Change the submitted subset in the same transaction as its work order.
  // Cancelling an older request also makes its annotations editable again.
  transfer(book:Inventory,round:VisualRound,restoreAt?:string){
    const restore=!!restoreAt
    const saved=this.stored(book.scope)
    if(!saved&&!restore)return
    const draft=saved??empty,items=new Map(draft.items.map(t=>[t.id,t]))
    for(const {id,note,mode} of round.items){
      if(restore)items.set(id,{id,note,mode:mode==='redraw'||!mode?'redraw':'auto'})
      else items.delete(id)
    }
    const rows=new Map(book.rows.map(r=>[r.id,r]))
    const values=[...items.values()]
    const global=(kind:'image'|'formula',prior:string,returned?:string)=>
      values.some(t=>rows.get(t.id)?.kind===kind)?prior||(restore&&returned)||'':''
    this.write(book.scope,{
      items:values,imageNote:global('image',draft.imageNote,round.imageNote),formulaNote:global('formula',draft.formulaNote,round.formulaNote),
      prefilled:saved?.prefilled?.filter(id=>items.has(id)),
      view:{...draft.view,compare:false},
    },restoreAt&&!draft.items.length?'withdraw:'+restoreAt:'',saved?.stamp)
  }
}
