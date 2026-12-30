import React,{useEffect,useRef,useState} from 'react'
import {fontList} from '../../contracts/studio.ts'
import {fallbackLimit,fontKey,localFontFamily,primaryFamily,type Typography} from '../../contracts/typography.ts'

type FontWindow=Window&{queryLocalFonts?:()=>Promise<ReadonlyArray<{family:string}>>}
type Props={value:Typography,edit:(patch:Partial<Typography>)=>void}
const targets={chinese:'中文字体',latin:'英文字体',fallback:'后备字体'} as const
type Target=keyof typeof targets

function FontSample({value:v}:{value:Typography}){
  // Keep the generic family last so it cannot shadow a chosen fallback.
  const defaults=fontList[v.font].css
  const last=defaults.lastIndexOf(',')
  const quote=(name:string)=>'"'+name+'"'
  const suffix=[...(v.fallbackFonts??[]).map(quote),defaults.slice(last+1)].join(',')
  const chinese=(v.localFont?quote(v.localFont):defaults.slice(0,last))+','+suffix
  const latin=v.latinFont?quote(v.latinFont)+','+suffix:chinese
  return <div className="q-font-sample" role="group" aria-label="中英文示例">
    <span lang="zh-CN" style={{fontFamily:chinese}}>潮汐观测</span>
    <span lang="en" style={{fontFamily:latin}}>Tide Table 06:30</span>
  </div>
}

function FallbackOrder({names,change}:{names:string[],change:(next:string[])=>void}){
  function move(index:number,step:number){
    const next=names.slice()
    next.splice(index,1)
    next.splice(index+step,0,names[index])
    change(next)
  }
  return <>
    <small>主字体不可用或缺字时，中英文都按此顺序尝试。</small>
    {!!names.length&&<ol aria-label="后备字体顺序" className="q-font-order">
      {names.map((name,i)=><li key={name}>
        <span title={name}>{i+1}. {name}</span>
        <button type="button" aria-label={'上移 '+name} disabled={!i} onClick={()=>move(i,-1)}>↑</button>
        <button type="button" aria-label={'下移 '+name} disabled={i===names.length-1} onClick={()=>move(i,1)}>↓</button>
        <button type="button" aria-label={'移除 '+name} onClick={()=>change(names.filter(n=>n!==name))}>移除</button>
      </li>)}
    </ol>}
  </>
}

export function LocalFont({value:v,edit}:Props){
  const [target,select]=useState<Target>('chinese')
  const [names,setNames]=useState<string[]>([])
  const panel=useRef<HTMLDivElement>(null)
  const [manual,write]=useState('')
  const [pending,wait]=useState(false)
  const [problem,report]=useState('')
  const supported=typeof (window as FontWindow).queryLocalFonts==='function'
  const form=localFontFamily.safeParse(manual)
  const search=fontKey(manual.trim())
  const matches=names.filter(name=>fontKey(name).includes(search))
  const backups=v.fallbackFonts??[]
  const adding=target==='fallback',full=adding&&backups.length>=fallbackLimit
  const duplicate=(name:string)=>adding&&backups.some(family=>fontKey(family)===fontKey(name))
  const valid=form.success&&!full&&!duplicate(form.data)
  const value=adding?undefined:target==='chinese'?v.localFont:v.latinFont
  const selected={chinese:v.localFont?'已选 · '+v.localFont:primaryFamily(v),latin:v.latinFont??'跟随中文',
    fallback:backups.join('、')||'未设置'}
  function setOrder(next:string[]){edit({fallbackFonts:next.length?next:undefined})}
  function choose(name:string){
    if(full||duplicate(name))return
    if(adding)setOrder([...backups,name])
    else edit(target==='chinese'?{localFont:name}:{latinFont:name})
    write('')
  }
  function applyManual(){
    if(valid)choose(form.data)
  }
  useEffect(()=>{
    if(!supported)return
    const fold=panel.current?.closest('details')
    let live=true,started=false
    async function read(){
      if(started||fold&&!fold.open)return
      started=true
      wait(true)
      try{
        // A restored profile can mount behind a closed preview. Ask only
        // when More is actually visible. Never send the list to the host.
        const available=await (window as FontWindow).queryLocalFonts!()
        if(!live)return
        const families=new Map<string,string>()
        for(const {family} of available){
          const parsed=localFontFamily.safeParse(family)
          if(parsed.success)families.set(fontKey(parsed.data),parsed.data)
        }
        if(!families.size)report('浏览器没有返回可选字体，可手动填写。')
        setNames([...families.values()].sort(new Intl.Collator('zh-CN',{numeric:true}).compare))
      }catch{if(live)report('未能读取字体列表，可以手动填写或重新授权。')}
      finally{if(live)wait(false)}
    }
    void read()
    fold?.addEventListener('toggle',read)
    return ()=>{live=false;fold?.removeEventListener('toggle',read)}
  },[supported])
  return <div className="q-local-font stack" ref={panel}>
    <div className="q-font-targets" role="group" aria-label="字体设置">
      {(Object.keys(targets) as Target[]).map(key=><button type="button" key={key} aria-label={targets[key]}
        aria-pressed={target===key} aria-description={selected[key]} title={selected[key]} onClick={()=>{select(key);write('')}}>
        <b>{targets[key]}</b><small>{selected[key]}</small>
      </button>)}
    </div>
    {adding?<FallbackOrder names={backups} change={setOrder}/>:<div className={'q-font-presets q-font-'+target}>
      {target==='chinese'?(Object.keys(fontList) as Typography['font'][]).map(font=>
        <button type="button" key={font} aria-pressed={!v.localFont&&v.font===font}
          onClick={()=>{edit({font,localFont:undefined});write('')}}>{fontList[font].label}</button>):
        [undefined,'Times New Roman','Georgia','Arial'].map(name=>
          <button type="button" key={name??'same'} aria-pressed={v.latinFont===name}
            onClick={()=>{edit({latinFont:name});write('')}}>{name??'跟随中文'}</button>)}
    </div>}
    {full?<small role="status">最多添加 {fallbackLimit} 款后备字体。移除一款后可继续添加。</small>:<>
    <div className="q-font-picker">
      <input type="text" aria-label="输入字体名" maxLength={96} placeholder="输入字体名" autoComplete="off"
        value={manual} aria-invalid={!!manual&&!valid} onChange={e=>write(e.target.value)}
        onBlur={e=>{
          if(e.relatedTarget instanceof Node&&e.currentTarget.parentElement?.contains(e.relatedTarget))return
          if(!matches.length||matches.some(name=>fontKey(name)===search))applyManual()
        }}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Enter'){e.preventDefault();applyManual()}
          if(e.key==='Escape'){e.preventDefault();write('')}
        }}/>
      <select aria-label="选择本机字体" disabled={!matches.length} value={!manual&&value&&matches.includes(value)?value:''}
        onChange={e=>choose(e.target.value)}>
        <option value="" disabled>{pending?'正在读取…':'选择本机字体'}</option>
        {matches.map(name=><option value={name} key={name} disabled={duplicate(name)}>{name}</option>)}
      </select>
    </div>
    {manual&&!form.success&&<small role="alert">只填写字体族名，不填路径或链接。</small>}
    {form.success&&duplicate(form.data)&&<small role="status">已在后备字体列表中。</small>}
    {valid&&<small role="status">按回车{adding?'添加':'使用'}「{form.data}」</small>}
    {(!supported||problem)&&<small role="status">{problem||'当前浏览器不支持读取字体列表，可以手动填写。'}</small>}
    </>}
    <FontSample value={v}/>
  </div>
}
