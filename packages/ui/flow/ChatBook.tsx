import React from 'react'
import {BookComposer,type ComposerContext} from './BookComposer.tsx'
import {Cache} from './Delivery.tsx'
import {useBook} from './shell.tsx'
import type {SessionAccess} from '../../contracts/session.ts'
import {retrieve} from '../studio/transfer.ts'
import {formats} from '../../contracts/compose-book.ts'

export function ChatBook({session,checks=false,onRescan}:{session:SessionAccess,checks?:boolean,onRescan?:()=>void}){
  const {p,base,go,studio,busy,task,dirty}=useBook()
  const trackEditor=React.useCallback(({editing}:ComposerContext)=>dirty(editing),[dirty])
  const resume=p.locked&&p.ready<p.total
  const interrupted=p.run?.scope.role==='translate'&&p.run.status!=='done'?p.run.scope.pages:undefined
  const uncertain=!!(p.run?.unknown||p.run?.earlierUnknown)
  const initial=checks?'checks':p.formulaFailure?'repair':p.mode==='reflow'?'layout':interrupted?'trial':resume?'resume':'quick'
  const archive=<>
        <small>{p.origin} · 工作台存档</small>
        <Cache/>
        <div className="flow-actions">
          {Object.entries(p.currentFiles??{}).map(([label,id])=>{
            const [copy,kind]=label.split('-')
            if(kind!=='epub'&&kind!=='pdf'&&kind!=='tex')return null
            return <button key={label} disabled={busy} onClick={()=>void task(async()=>{
              const job=await studio({command:'get',id})
              await retrieve(studio,job,kind,new AbortController().signal,()=>{})
            })}>下载{copy==='initial'?'初译':copy==='source'?'原文':'存档'} {formats[kind]}</button>
          })}
          {p.trial?.download&&<button disabled={busy} onClick={()=>void task(async()=>{
            const job=await studio({command:'get',id:p.trial!.download!})
            await retrieve(studio,job,'epub',new AbortController().signal,()=>{})
          })}>下载试译 EPUB</button>}
          {p.lastEpub&&!Object.values(p.currentFiles??{}).includes(p.lastEpub)&&<button disabled={busy} onClick={()=>void task(async()=>{
            const job=await studio({command:'get',id:p.lastEpub!})
            await retrieve(studio,job,'epub',new AbortController().signal,()=>{})
          })}>下载上一版 EPUB</button>}
          <button onClick={()=>go('source')}>校对原文与公式</button>
          {p.confirmed&&p.ready===p.total&&p.locked&&<button onClick={()=>go('read')}>阅读存档</button>}
        </div>
      </>
  const termArchive=p.confirmed&&p.mode==='quick'&&<button onClick={()=>go('terms')}>查看存档术语表</button>
  return <div className="stack q-chat-book">
    <BookComposer key={p.id} onContextChange={trackEditor} {...{session,initial,termArchive,onRescan}} mode={p.mode} source={{kind:'book',...base}} disabled={busy}
      archive={archive} range={p.pageRange} suggested={interrupted??p.trial?.pages??p.suggestedTrial}
      failure={p.formulaFailure} uncertain={uncertain}/>
  </div>
}
