import React,{useEffect,useState} from 'react'
import {isClassic,templateLabel,type Template} from '../../contracts/book-draft.ts'
import type {SessionAccess} from '../../contracts/session.ts'
import {layoutKey,type Typography} from '../../contracts/typography.ts'

type PaperProps={value:Typography,white:boolean,selectVersion:(white:boolean)=>void}
export function PaperVersion({value,white,selectVersion}:PaperProps){
  const name=value.preset?'预设版本':'纸面颜色'
  return <label>{name}<select aria-label={name} value={white?'white':'warm'}
    onChange={e=>selectVersion(e.target.value==='white')}>
    <option value="white">白底</option>
    <option value="warm">暖色</option>
  </select></label>
}

type Props={template:Template,article:boolean,epub:boolean,white:boolean,load:SessionAccess['templatePage']}
export function PresetReference({template,article,epub,white,load}:Props){
  const key=!epub&&isClassic(template)?template:layoutKey(template,epub,white,article)
  const title=templateLabel(template,white)
  const multiple=template==='mathtranslations'||template==='rosepine'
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
