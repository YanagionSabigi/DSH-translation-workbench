import React from 'react'

export function Bookplate({chinese=false}:{chinese?:boolean}) {
  const dots=React.useId()
  return <svg className="plate" viewBox="0 0 176 144" aria-hidden="true">
    <defs><pattern id={dots} width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill="currentColor"/></pattern></defs>
    <circle cx="100" cy="74" r="62" fill={'url(#'+dots+')'} opacity=".32"/>
    <g transform="rotate(9 105 73)" stroke="currentColor" strokeWidth="1.7">
      <path d="M62 16h82v106H62z" fill="var(--paper)"/>
      <path d="M101 30h30M101 37h30M101 44h18M101 94h30M101 101h22" fill="none"/>
      <path d="M105 64q14 29 26-9M103 80h30M112 54v31" fill="none"/>
    </g>
    <g transform="rotate(-11 60 75)">
      <rect x="22" y="25" width="78" height="104" rx="4" fill="var(--paper)" stroke="currentColor" strokeWidth="1.6"/>
      <rect x="22" y="21" width="78" height="102" rx="4" fill="currentColor"/>
      <path d="M31 22v100M41 37h48m-48 4h22m-22 63h30" stroke="var(--paper)" opacity=".7"/>
      <text x="40" y="82" fill="var(--paper)" fontFamily="Georgia,serif" fontSize="36" fontStyle={chinese?'normal':'italic'}>{chinese?'文':'Aa'}</text>
      <path d="M75 92h11v44l-5.5-5-5.5 5Z" fill="var(--gold)"/>
    </g>
  </svg>
}

export function Editions(){
  return <svg aria-hidden="true" viewBox="0 0 166 110">
    <g transform="translate(80 12) rotate(12 30 40)">
      <rect width="60" height="86" fill="#273f6d"/><circle cx="40" cy="60" r="19" stroke="#8fa8d5" fill="none"/>
      <path d="M10 15h40m-40 4h16" stroke="#a6bfe5"/></g>
    <g transform="translate(58 10) rotate(3 30 40)">
      <rect width="60" height="86" fill="#fff8e8"/>
      <path d="M6 5v76M10 20h40M10 54h40" stroke="#ae5240" strokeWidth="1.4"/></g>
    <g transform="translate(25 8) rotate(-10 30 40)">
      <rect width="62" height="88" fill="#183f3d" stroke="#1a534c"/>
      <rect x="4" y="4" width="54" height="80" fill="none" stroke="#d5b274" strokeWidth=".65"/>
      <text x="31" y="42" textAnchor="middle" fontSize="21" fontFamily="SimSun,serif" fill="#fff8ed">文</text>
      <path d="M10 66q12-9 22-4t20-2M10 69q12-9 22-4t20-2" fill="none" stroke="#d5b274" strokeWidth=".9"/>
    </g>
  </svg>
}
