import React,{useMemo} from 'react'
import {compare} from '../reading.ts'

export function Changed({before,after}:{before:string,after:string}) {
  const diff=useMemo(()=>compare(before,after),[before,after])
  const line=(kind:'add'|'remove')=><p>
    <i>{kind==='add'?'新':'原'}</i>
    <span>{diff.map((chunk,i)=>{
      if(chunk.kind==='equal')return chunk.text
      if(chunk.kind!==kind)return null
      const blank=/^\s+$/u.test(chunk.text)
      return <mark key={i} className={blank?'s-space':undefined}
        title={blank?(kind==='add'?'加入空格':'去掉空格'):undefined}>{chunk.text}</mark>
    })}</span>
  </p>
  return <div className="s-change">{line('remove')}{line('add')}</div>
}
