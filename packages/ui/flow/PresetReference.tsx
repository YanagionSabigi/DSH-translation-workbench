import React,{useEffect,useState} from 'react'
import {isClassic,templates,type Template} from '../../contracts/book-draft.ts'
import type {SessionAccess} from '../../contracts/session.ts'
import type {Typography} from '../../contracts/typography.ts'

export type VersionChoice={white:boolean,variant:Typography['variant']}
type RoseProps={value:Typography,white:boolean,selectVersion:(next:VersionChoice)=>void}
export function RoseVersion({value,white,selectVersion}:RoseProps){
  const violet=value.preset&&value.variant==='violet'
  const name=value.preset?'预设版本':'纸面颜色'
  return <label>{name}<select aria-label={name} value={violet?(white?'violet':'violet-warm'):(white?'white':'warm')}
    onChange={e=>{
      const key=e.target.value
      selectVersion({white:key==='white'||key==='violet',variant:key.startsWith('violet')?'violet':'original'})
    }}>
    <option value="warm">{value.preset?'原版 · ':''}暖色</option>
    <option value="white">{value.preset?'原版 · ':''}白底</option>
    {value.preset&&<>
      <option value="violet-warm">紫色题签 · 暖色</option>
      <option value="violet">紫色题签 · 白底</option>
    </>}
  </select></label>
}

type Props={template:Template,article:boolean,epub:boolean,white:boolean,value:Typography,load:SessionAccess['templatePage']}
export function PresetReference({template,article,epub,white,value,load}:Props){
  const violet=template==='rosepine'&&value.variant==='violet'
  const variant=template==='rosepine'?(white?'.white':'')+(violet?'.violet':''):''
  const print=template+variant+(isClassic(template)?'':article?'.article':'.book')
  const key=epub?(template==='epub'?'epub':'epub.'+template):print
  const title=templates[template]+(violet?' · 紫色题签':'')+(template==='rosepine'?(white?' · 白底':' · 暖色'):'')
  const multiple=template==='mathtranslations'||template==='rosepine'&&!violet
  return <Pages key={key} name={key} title={title} multiple={multiple} load={load}/>
}
function Pages({name,title,multiple,load}:{name:string,title:string,multiple:boolean,load:Props['load']}){
  const [index,turn]=useState(0)
  const [image,show]=useState<{key:string,url?:string}>()
  const [zoom,resize]=useState(false)
  const [attempt,retry]=useState(0)
  const file=name+(index?'.2':'')+'.webp'
  useEffect(()=>{
    let active=true
    show(undefined)
    async function request(){
      try{
        const url=await load?.(file)
        if(active)show({key:file,url:url?.startsWith('data:image/webp;base64,')?url:undefined})
      }catch{if(active)show({key:file})}
    }
    void request()
    return ()=>{active=false}
  },[load,file,attempt])
  return <div className="q-reference">
    {image?.key!==file?<small role="status">正在读取模板参考页…</small>:image.url?
      <div key={file} className={'q-reference-scroll'+(zoom?' enlarged':'')} tabIndex={zoom?0:undefined}>
        <button type="button" className="q-reference-open" aria-label={zoom?'适应窗口':'放大参考页'}
          onClick={()=>resize(!zoom)}>
          <img src={image.url} alt={title+' · 模板参考页 '+(index+1)} onError={()=>show({key:file})}/>
        </button>
      </div>:
      <div role="alert">参考页暂不可用。<button type="button" onClick={()=>retry(attempt+1)}>重试</button></div>}
    {multiple&&<div className="row">
      {[0,1].map(i=><button key={i} type="button" className="quiet" aria-pressed={i===index}
        onClick={()=>{resize(false);turn(i)}}>样张 {i+1}</button>)}
    </div>}
  </div>
}
