import {useCallback,useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react'
import type {VisualProgress,VisualProgressChange,VisualState} from '../../contracts/visual-review.ts'
import {message,type Library} from './library.ts'

export type Selection=Omit<VisualProgress['items'][number],'id'>
type Draft=Omit<VisualProgress,'stamp'|'items'>&{selected:Record<string,Selection>}
export const startView:Draft['view']={filter:'all',page:0,suspects:false,query:'',compare:false}

function resume(state:VisualState):Draft{
  const saved=state.progress
  const selected=Object.fromEntries((saved?.items??[]).map(({id,...value})=>[id,value]))
  const view=saved?.view??{...startView,compare:state.current?.status==='compare'}
  return {selected,imageNote:saved?.imageNote??'',formulaNote:saved?.formulaNote??'',
    view:view.filter==='selected'&&!saved?.items.length?{...view,filter:'all'}:view}
}

// Transfer only the changed annotations. Submission refers to a verified
// checkpoint, so hundreds of notes never need to fit in one host message.
function changes(before:Draft,after:Draft,stamp?:string):VisualProgressChange{
  const put=Object.entries(after.selected).flatMap(([id,entry])=>{
    const old=before.selected[id]
    return old?.note===entry.note&&old.mode===entry.mode?[]:[{id,...entry}]
  })
  return {stamp,put,remove:Object.keys(before.selected).filter(id=>!Object.hasOwn(after.selected,id)),
    view:after.view,imageNote:after.imageNote,formulaNote:after.formulaNote}
}

export function useVisualProgress(l:Library,initial:VisualState){
  const [draft,set]=useState(()=>resume(initial))
  const [stored,remember]=useState(draft),[error,warn]=useState(''),[confirmed,confirm]=useState(false)
  const saved=useRef({value:draft,stamp:initial.progress?.stamp,token:initial.token})
  const queue=useRef<Promise<unknown>>(Promise.resolve())
  const dirty=draft!==stored
  function patch(part:Partial<Draft>){
    confirm(false)
    set(old=>({...old,...part}))
  }
  function view(part:Partial<Draft['view']>){
    confirm(false)
    set(old=>({...old,view:{...old.view,...part}}))
  }
  const flush=useCallback((explicit=false)=>{
    const save=async()=>{
      if(draft!==saved.current.value||explicit&&!saved.current.stamp){
        const {value,token,stamp}=saved.current
        const result=await l.saveVisual(initial.source,token,changes(value,draft,stamp))
        saved.current={value:draft,token,stamp:result.stamp}
        remember(draft)
      }
      warn('')
      if(explicit)confirm(true)
      return saved.current.stamp
    }
    const task=queue.current.then(save)
    queue.current=task.catch(e=>warn(message(e)))
    return task
  },[draft,l.saveVisual,initial.source])
  useEffect(()=>{
    if(!dirty)return
    const save=()=>{void flush()}
    const timer=window.setTimeout(save,180)
    const hidden=()=>{if(document.visibilityState==='hidden')save()}
    window.addEventListener('pagehide',save)
    document.addEventListener('visibilitychange',hidden)
    return ()=>{
      window.clearTimeout(timer)
      window.removeEventListener('pagehide',save)
      document.removeEventListener('visibilitychange',hidden)
    }
  },[dirty,flush])
  function accept(result:VisualState){
    const value=resume(result)
    saved.current={value,token:result.token,stamp:result.progress?.stamp}
    set(value);remember(value);warn('');confirm(false)
  }
  return {draft,patch,view,flush,accept,dirty,error,confirmed,saved:!!saved.current.stamp}
}

/** Keep a logical card, never a pixel offset. The sidebar, preview height and
 * number of columns can all change between two visits. */
export function useReadingPosition(root:RefObject<HTMLElement>,initial:VisualState,
  progress:ReturnType<typeof useVisualProgress>,paused:boolean){
  const latest=useRef({progress,paused})
  latest.current={progress,paused}
  useLayoutEffect(()=>{
    const area=root.current
    if(!area)return
    const scroller=area.closest('.scroll')??document
    const anchor=initial.progress?.view.anchor
    const target=anchor?area.querySelector<HTMLElement>('[data-visual-id="'+anchor+'"]'):null
    target?.scrollIntoView({block:'start'})
    let timer=0
    function locate(){
      const {paused,progress}=latest.current
      if(paused||progress.error||!area)return
      const edge=scroller instanceof Element?Math.max(0,scroller.getBoundingClientRect().top):0
      const top=Math.max(edge,area.querySelector('.v-review-head')?.getBoundingClientRect().bottom??0)
      const active=progress.draft.view.anchor
      const cards=Array.from(area.querySelectorAll<HTMLElement>('[data-visual-id]'))
      const first=cards.find(card=>card.getBoundingClientRect().bottom>top+40)
      if(!first||first.getBoundingClientRect().top>top+120)return
      const current=cards.find(card=>card.dataset.visualId===active)
      if(current&&Math.abs(current.getBoundingClientRect().top-first.getBoundingClientRect().top)<4)return
      progress.view({anchor:first.dataset.visualId})
    }
    function scroll(event:Event){
      if(event.target instanceof Element&&!event.target.contains(area))return
      window.clearTimeout(timer)
      timer=window.setTimeout(locate,420)
    }
    scroller.addEventListener('scroll',scroll,true)
    return ()=>{
      window.clearTimeout(timer)
      scroller.removeEventListener('scroll',scroll,true)
    }
  },[root,initial])
}

// Never send a message or approve a proposal here. Stat the current order
// while visible. A new file version uses the same reader as a manual click.
export function useVisualReply(l:Library,data:VisualState,order:{requestId:string,answerKey?:string}|undefined,
  paused:boolean,receive:()=>Promise<boolean|undefined>,warn:(s:string)=>void){
  const live=useRef({paused,receive})
  live.current={paused,receive}
  const request=order?.requestId,read=order?.answerKey
  const attempt=useRef<{key:string,count:number,next:number}>()
  useEffect(()=>{
    if(!request||request.startsWith('user-upload-'))return
    let stopped=false,probing=false
    const paused=()=>stopped||live.current.paused||document.visibilityState==='hidden'
    async function probe(){
      if(probing||paused())return
      probing=true
      try{
        const {key}=await l.visualSignal(data.source,data.token,request!)
        if(paused())return
        if(!key){attempt.current=undefined;return}
        const last=attempt.current?.key===key?attempt.current:undefined
        if(key===read||last&&Date.now()<last.next)return
        const accepted=await live.current.receive()
        // A second reply can arrive while another file is being imported.
        // A busy reader returns undefined. A delayed drawing or partial file
        // retries with backoff even when the JSON itself has not changed.
        if(accepted===undefined)return
        const count=(last?.count??0)+1
        attempt.current={key,count,next:accepted?Infinity:Date.now()+Math.min(60000,1000*2**Math.min(count,6))}
      }catch(e){if(!stopped)warn(message(e))}
      finally{probing=false}
    }
    const first=window.setTimeout(probe,650),timer=window.setInterval(probe,2300)
    window.addEventListener('focus',probe)
    document.addEventListener('visibilitychange',probe)
    return ()=>{
      stopped=true
      window.clearTimeout(first);window.clearInterval(timer)
      window.removeEventListener('focus',probe)
      document.removeEventListener('visibilitychange',probe)
    }
  },[data.source,data.token,l.visualSignal,request,read,warn])
}
