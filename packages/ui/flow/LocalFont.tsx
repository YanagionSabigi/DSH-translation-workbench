import React,{useState} from 'react'
import {localFontFamily} from '../../contracts/typography.ts'

type FontWindow=Window&{queryLocalFonts?:()=>Promise<ReadonlyArray<{family:string}>>}
type Props={value?:string,fallback:string,choose:(family:string)=>void}

export function LocalFont({value,fallback,choose}:Props){
  const [names,setNames]=useState<string[]>([])
  const [search,find]=useState('')
  const [manual,edit]=useState('')
  const [pending,wait]=useState(false)
  const [problem,report]=useState('')
  const supported=typeof (window as FontWindow).queryLocalFonts==='function'
  const form=localFontFamily.safeParse(manual)
  const matches=names.filter(name=>name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  function applyManual(){
    if(!form.success)return
    choose(form.data)
    edit('')
  }
  async function read(){
    if(pending)return
    wait(true)
    report('')
    try{
      // This call requests browser permission. Keep it on the button gesture.
      const available=await (window as FontWindow).queryLocalFonts!()
      const families=new Set<string>()
      for(const {family} of available){
        const parsed=localFontFamily.safeParse(family)
        if(parsed.success)families.add(parsed.data)
      }
      if(!families.size)report('浏览器没有返回可选字体，可手动填写。')
      setNames([...families].sort(new Intl.Collator('zh-CN',{numeric:true}).compare))
    }catch{report('未能读取字体列表，可以手动填写或重新授权。')}
    finally{wait(false)}
  }
  return <div className="q-local-font stack">
    <div className="row spread wrapRow">
      <b>{value?'已选 · '+value:'未选择前沿用'+fallback}</b>
      {supported&&!names.length&&<button className="quiet" type="button" disabled={pending} onClick={()=>void read()}>
        {pending?'正在读取…':'读取本机字体'}
      </button>}
    </div>
    <small>本机字体不显示样张。字体列表只在本机使用，草稿只写入选中的字体名。</small>
    {names.length>0?<div className="stack">
      <input type="search" aria-label="搜索本机字体" placeholder="搜索字体名" value={search} onChange={e=>find(e.target.value)}/>
      <select aria-label="本机字体" value={value&&matches.includes(value)?value:''} onChange={e=>choose(e.target.value)}>
        <option value="" disabled>{matches.length?'选择本机字体（'+matches.length+'）':'没有匹配的字体'}</option>
        {matches.map(name=><option value={name} key={name}>{name}</option>)}
      </select>
    </div>:<>
      {(!supported||problem)&&<small role="status">{problem||'当前浏览器不支持读取字体列表，可以手动填写。'}</small>}
      <div className="q-font-manual">
        <input type="text" aria-label="手动填写字体族名" maxLength={96} placeholder="手填字体族名，如 思源宋体"
          value={manual} onChange={e=>edit(e.target.value)} onKeyDown={e=>{
            if(e.key==='Enter'&&!e.nativeEvent.isComposing){
              e.preventDefault()
              applyManual()
            }
          }}/>
        <button type="button" disabled={!form.success} onClick={applyManual}>使用</button>
      </div>
      {manual&&!form.success&&<small role="alert">只填写字体族名，不填路径或链接。</small>}
      {form.success&&form.data!==value&&<small role="status">点击「使用」或按回车键应用这个字体名。</small>}
    </>}
  </div>
}
