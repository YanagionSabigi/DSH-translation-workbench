import React from 'react'

export const HomeIcon=()=><svg aria-hidden="true" width="21" height="21" viewBox="0 -0.5 24 24" fill="none"
  stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
  <path d="m2 10 10-8 10 8M4 8.5V20a1 1 0 0 0 1 1h4v-7h6v7h4a1 1 0 0 0 1-1V8.5"/>
</svg>

export function HomeButton({onClick,disabled}:{onClick:()=>void,disabled?:boolean}){
  return <button type="button" className="quiet back-home icon" aria-label="返回主页" title="返回主页"
    disabled={disabled} onClick={onClick}><HomeIcon/></button>
}
