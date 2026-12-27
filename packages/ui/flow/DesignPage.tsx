import React,{useEffect,useRef,useState} from 'react'
import {aiStyle,defaultLayoutPrompt,builtins,centered,design,profile,type Design,type Layout,type Profile} from '../../contracts/studio.ts'
import {labels,operations,defaults,roles as promptConfig} from '../../contracts/agents.ts'
import {RuleControls,invalidRule} from '../studio/Rules.tsx'
import {CoverControls,decodeImage,invalidEdge,type Photo} from '../studio/Cover.tsx'
import {CoverPrompt} from '../studio/CoverPrompt.tsx'
import {LayoutControls} from '../studio/Layout.tsx'
import {Proof,type ProofTab} from '../studio/Proof.tsx'
import {reopenPhoto,uploadPhoto} from '../studio/transfer.ts'
import {explain,useBook,usePage} from './shell.tsx'
import {defaultExtract,editionDetails} from '../../contracts/flow.ts'
import {ProofImage} from './Manuscript.tsx'

export function DesignPage({kind}:{kind:'rules'|'layout'}){
  const {p,studio,commit,go,task,dirty,busy,error,notice}=useBook()
  const [layoutPrompt,prompt]=useState(p.layoutPrompt??defaultLayoutPrompt)
  const displayed=kind==='layout'&&p.currentStyle?
    {...p.details,settings:{...p.details.settings,layout:{...p.details.settings.layout,...p.currentStyle}}}:p.details
  const [details,update]=useState(displayed)
  const [resetLayout,reset]=useState(false)
  const [presetApplied,lockPreset]=useState(false)
  const [roles,edit]=useState(p.roles)
  const [extractPrompt,extract]=useState(p.extractPrompt??defaultExtract)
  const rules=kind==='rules',l=details.settings.layout
  const [cover,select]=useState(false)
  const [view,show]=useState<ProofTab>(rules?'对照':'内页')
  const [preview,flip]=useState(false),[name,label]=useState(''),[key,refresh]=useState(0)
  const [photo,choose]=useState<Photo>(),[crop,move]=useState(p.details.cover?.crop??centered)
  const [progress,tell]=useState('')
  const [changed,mark]=useState(false)
  const controls=useRef<HTMLDivElement>(null)
  const list=usePage(()=>studio({command:'list'}),[key])
  const presets=[...builtins,...(list?.presets.map(r=>({name:r.name,settings:r.settings}))??[])]
  const adjusted=editionDetails(details,p.terms)
  const d:Design={...adjusted,format:'all',source:{kind:'flow',id:p.id,revision:p.revision,purpose:'final'}}
  const back=p.mode!=='pro'?'overview':p.confirmed?!p.locked?'terms':p.ready<p.total?'translate':
    p.readings.length?'publish':'read':'source'
  const cancel=useRef<AbortController>()
  useEffect(()=>{
    const art=p.details.cover
    if(!art||rules)return
    const controller=new AbortController()
    cancel.current=controller
    void reopenPhoto(studio,art.id,art.sha256,controller.signal).then(img=>{
      if(controller.signal.aborted)img.bitmap.close()
      else choose(img)
    }).catch(e=>{if(!controller.signal.aborted)error(explain(e))})
    return ()=>controller.abort()
  },[])
  useEffect(()=>()=>photo?.bitmap.close(),[photo?.bitmap])
  function change(patch:Partial<typeof details>){
    update(old=>({...old,...patch}));dirty(true);mark(true)
  }
  function layout(part:Partial<Layout>){
    change({settings:{...details.settings,layout:{...l,...part}}})
  }
  function selectCover(value:boolean){
    select(value);show(value?'封面':'内页');controls.current?.scrollTo(0,0)
  }
  async function pick(file:File){
    const next=await task(()=>decodeImage(file,l))
    if(!next)return
    cancel.current?.abort()
    choose(next);move(centered);layout({cover:'photo'});show('封面')
  }
  async function save(leave=false){
    if(invalidRule(details.settings.rules)){error(invalidRule(details.settings.rules));return}
    if(!layoutPrompt.trim()){error('请填写排版提示词或恢复默认。');return}
    if(!promptConfig.safeParse(roles).success||!extractPrompt.trim()){error('角色提示词不能为空，最多 6000 字。');return}
    if(invalidEdge(l)){error('请检查封面输出尺寸。');return}
    const data={...details}
    if(!rules){
      delete data.cover
      if(l.cover==='photo'){
        if(!photo){selectCover(true);error('请选择封面图。');return}
        const pic=await task(()=>uploadPhoto(studio,photo,new AbortController().signal,n=>tell('保存图片 '+n+'%')))
        tell('')
        if(!pic)return
        choose({...photo,...pic})
        data.cover={...pic,crop}
      }
    }
    if(!design.safeParse({...d,...data,cover:data.cover}).success){
      error('请检查书名、成品尺寸、字号、起始页和自定义页眉。');return
    }
    const adjustedLayout=aiStyle.keyof().options.filter(key=>presetApplied||l[key]!==displayed.settings.layout[key])
    const saved=await commit({command:'configure',details:data,...(rules?{roles,extractPrompt}:p.mode!=='pro'?
      {layoutPrompt,adjustedLayout,...resetLayout?{resetLayout:true as const}:{}}:{})})
    if(saved){
      mark(false);update(saved.details);reset(false);lockPreset(false)
      if(leave)go(saved.confirmed&&saved.mode==='pro'&&!saved.locked?'terms':back,true)
      notice(rules?'已保存本书规则和角色提示词。':'已保存本书版式与封面。')
    }
  }
  const apply=(settings:Profile)=>{
    if(!rules)lockPreset(true)
    change({settings:{...details.settings,[kind]:structuredClone(settings[kind])}})
  }
  const store=async()=>{
    const value=profile.safeParse(details.settings)
    if(!value.success){error('请先检查当前设置。');return}
    if(await task(()=>studio({command:'save',id:crypto.randomUUID(),name,settings:value.data}))){
      label('');refresh(n=>n+1);notice('预设已保存。加载时只会应用当前页面的设置。')
    }
  }
  return <div className={'studio flow-design'+(preview?' s-show-preview':'')}>
    <header className="s-head">
      <h2>{rules?'翻译规则':cover?'设置封面':'书籍排版'}</h2>
      <button className="s-toggle" onClick={()=>flip(!preview)}>{preview?'继续编辑':'看预览'}</button>
      {!rules&&<button disabled={busy} onClick={()=>{selectCover(!cover);flip(false)}}>{cover?'返回排版':'设置封面'}</button>}
    </header>
    <div className="s-work">
      <aside className="s-toolsheet">
        <div className="s-controls" ref={controls}>
          <fieldset disabled={busy} className="s-edit">
            {!cover&&<div className="s-form">
              <label>{rules?'套用规则':'套用版式'}
                <select aria-label={rules?'规则预设':'版式预设'} value="" onChange={e=>{if(e.target.value)apply(presets[Number(e.target.value)].settings)}}>
                  <option value="">使用当前设置</option>
                  {presets.map((v,i)=><option key={i} value={i}>{v.name}</option>)}
                </select>
              </label>
              <details><summary>保存为可复用预设</summary>
                <div className="row"><input aria-label="新预设名称" placeholder="预设名" maxLength={40} value={name} onChange={e=>label(e.target.value)}/>
                  <button disabled={!name.trim()} onClick={()=>void store()}>保存预设</button></div>
                <small>不含正文、角色提示词和图片。加载时只应用本页设置。</small>
              </details>
            </div>}
            {rules?<>{adjusted!==details&&<p className="flow-hint">词表中已选择保留原词或不采用的名字不会自动替换。请在术语与人名页调整。</p>}<RuleControls rules={details.settings.rules} change={r=>change({settings:{...details.settings,rules:r}})}/>
              <div className="s-form">
                <h3>角色提示词</h3>
                <small>修改提示词会使该任务的未采用建议过期。已采用的文字保留。</small>
                {p.importedRoles&&<button onClick={()=>{
                  edit(p.importedRoles!);extract(p.importedExtract??defaultExtract);mark(true);dirty(true)
                }}>载入缓存提示词供核对</button>}
                <details>
                  <summary>抽词提示词</summary>
                  <textarea rows={5} maxLength={6000} aria-label="抽词提示词" value={extractPrompt}
                    onChange={e=>{extract(e.target.value);mark(true);dirty(true)}}/>
                  <button onClick={()=>{extract(defaultExtract);mark(true);dirty(true)}}>恢复默认</button>
                </details>
                {operations.map(k=><details key={k}>
                  <summary>{labels[k]}提示词</summary>
                  <textarea rows={8} maxLength={6000} aria-label={labels[k]+'提示词'} value={roles[k]}
                    onChange={e=>{edit({...roles,[k]:e.target.value});mark(true);dirty(true)}}/>
                  <button onClick={()=>{edit({...roles,[k]:defaults[k]});mark(true);dirty(true)}}>恢复默认</button>
                </details>)}
              </div></>:cover?<><CoverControls d={d} layout={layout} photo={photo} crop={crop}
                setCrop={value=>{move(value);mark(true);dirty(true)}} pick={file=>void pick(file)}/>
              {p.proofPages.includes(1)&&<ProofImage page={1} save/>}
              <CoverPrompt d={d} doc={p.peek} pick={file=>void pick(file)}/></>:
            <>
              <div className="s-form">
                <h3>书籍信息</h3>
                {(['title','subtitle','author','series'] as const).map((k,i)=><label key={k}>
                  {['书名','副标题','作者','系列'][i]}
                  <input aria-label={['书名','副标题','作者','系列'][i]} maxLength={k==='series'?50:160} value={details[k]} onChange={e=>change({[k]:e.target.value})}/>
                </label>)}
              </div>
              {p.mode!=='pro'&&<details className="s-form">
                <summary>AI 排版提示词</summary>
                <textarea aria-label="AI 排版提示词" rows={6} maxLength={6000} value={layoutPrompt}
                  onChange={e=>{prompt(e.target.value);mark(true);dirty(true)}}/>
                {p.importedLayoutPrompt&&<button onClick={()=>{prompt(p.importedLayoutPrompt!);mark(true);dirty(true)}}>载入缓存排版提示词供核对</button>}
                <button onClick={()=>{prompt(defaultLayoutPrompt);mark(true);dirty(true)}}>恢复默认提示词</button>
                <button onClick={()=>{reset(true);lockPreset(false);layout(aiStyle.parse(Object.fromEntries(
                  aiStyle.keyof().options.map(k=>[k,displayed.settings.layout[k]]))))}}>解除手动版式设置</button>
                <small>{resetLayout?'保存后解除原来的手动设置。':'手调字体、字号、行距、首行缩进、引文或配色后，AI 会保留你的选择。'}</small>
              </details>}
              {!!p.folioCount&&<label><input type="checkbox" checked={!!details.keepPageNumbers}
                onChange={e=>change({keepPageNumbers:e.target.checked})}/>保留正文中的原书页码（{p.folioCount} 处）</label>}
              <LayoutControls layout={l} change={layout}/>
            </>}
          </fieldset>
        </div>
        <footer className="s-actions">
          <small>{progress|| (changed?'尚未保存':'已保存')}</small>
          <div className="flow-actions">
            <button disabled={busy||!changed} onClick={()=>void save()}>{rules?'保存规则':cover?'保存封面':'保存版式'}</button>
            <button className="primary" disabled={busy} onClick={()=>changed?void save(true):go(back)}>{changed?'保存并继续':p.mode==='pro'?'继续':'完成'}</button>
          </div>
        </footer>
      </aside>
      <Proof d={d} send={studio} source={p.peek} photo={photo} crop={crop} view={view} show={show}/>
    </div>
  </div>
}
