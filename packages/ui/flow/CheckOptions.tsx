import React,{useRef} from 'react'
import {personScope,nameDecision,nameSystems,nameFallback,namedTerms,markScope,markRule,markDashes,texDashes,followQuotes,mixedSpacing,mathPunctuation} from '../../contracts/check-guidance.ts'
import {active,raisedMarker,markerGuide,checkIds,checkFields,checkGroups,checkTip,checkSpacing,checklist,details,policies,allFields,restoreTranslation,
  translationFields,translationPolicies,withTranslation,writingStyle,type TranslationSpecs,type RulePolicy,type Options,type Check,type PublicationSpecs} from '../../contracts/check-options.ts'

const modeLabels:Record<keyof TranslationSpecs,string>={
  person:'人名翻译模式',marks:'标点模式',quotes:'引号样式',spacing:'自动添加空格',
}
type Choices=Record<string,readonly [string,string]>
function ModeSelect({choices,label,value,disabled,change}:{
  choices:Choices,label:string,value:string,disabled?:boolean,change:(value:string)=>void
}){
  return <select aria-label={label} value={value} disabled={disabled} onChange={e=>change(e.target.value)}>
    {Object.entries(choices).map(([id,[name]])=>
      choices===policies.notePosition&&id==='source'&&value!=='source'?null:<option key={id} value={id}>{name}</option>)}
  </select>
}

const layoutMarkers:Choices={template:['跟随模板',''],...policies.noteMarker}
export function LayoutSettings({value,change}:{value:Options,change:(value:Options)=>void}){
  return <details className="q-fold q-layout-specs">
    <summary>规格设置</summary>
    <div className="q-rule-inner"><div className="q-writing-fields">
      {(['imagePosition','notePosition'] as const).map(field=>{
        const label=details[field==='imagePosition'?'images':'notes'][field][0]
        return <label key={field}>{label}
          <ModeSelect choices={policies[field]} label={label} value={value.modes[field]}
            change={mode=>change({...value,modes:{...value.modes,[field]:mode}})}/>
        </label>
      })}
      <label>注释符号
        <ModeSelect choices={layoutMarkers} label="注释符号"
          value={value.fields.notes.includes('noteMarker')?value.modes.noteMarker:'template'}
          change={mode=>{
            const notes=value.fields.notes.filter(k=>k!=='noteMarker')
            if(mode!=='template')notes.push('noteMarker')
            const noteMarker=mode==='template'?'source':mode
            change({...value,modes:{...value.modes,noteMarker},fields:{...value.fields,notes},
              noteSuperscript:noteMarker==='source'?undefined:value.noteSuperscript})
          }}/>
      </label>
      <MarkerPosition value={value} change={change}/>
    </div>
      {value.modes.notePosition==='hybrid'&&<InlineNotes/>}
    </div>
  </details>
}

function InlineNotes(){
  return <small>30 字以内用〔译者注：……〕，超过 30 字放到章末。原注保留原署名。</small>
}

export function TranslationSettings({value,change,persistent,manualMarks,defaults}:{
  value:TranslationSpecs,change:(value:TranslationSpecs,manualMarks:boolean)=>void,persistent:boolean,
  manualMarks:boolean,defaults:TranslationSpecs
}){
  const {person}=value
  const changed=manualMarks||translationFields.some(key=>value[key]!==defaults[key])
  return <details className="q-fold q-translation-specs">
    <summary>规格设定</summary>
    <div className="q-rule-inner">
      <div className="q-writing-fields">
        {translationFields.map(key=><label key={key}>{modeLabels[key]}
          <ModeSelect choices={translationPolicies[key]} label={modeLabels[key]} value={value[key]}
            change={mode=>change(restoreTranslation({...value,[key]:mode}),manualMarks||key==='marks')}/>
        </label>)}
      </div>
      <div className="q-writing-sample" aria-live="polite">
        <span><small>示例　</small>{writingStyle(value).phrases.map((part,i)=><bdi key={i}>{part}</bdi>)}</span>
        <small>{person==='D'?'汉字姓名用原有汉字，拉丁体系保留原拼写，其余用已核实的拉丁转写。':policies.person[person][1].replace(/（[^）]+）/,'')}
          缺少依据时暂留原文，标为待核实。</small>
      </div>
      {(!persistent||changed)&&<div className="row spread wrapRow">
        {!persistent&&<small role="status">浏览器未能保存规格，仅本次有效。</small>}
        {changed&&<button type="button" className="quiet" onClick={()=>change(defaults,false)}>恢复默认规格</button>}
      </div>}
    </div>
  </details>
}
export function NoteSample({marker,raised}:{marker:PublicationSpecs['noteMarker'],raised?:boolean}){
  if(!marker||marker==='source')return <>①</>
  const sample={number:'1',bracket:'[1]',circle:'①',han:'（一）'}[marker]
  return raisedMarker(marker,raised)?<sup>{sample}</sup>:<>{sample}</>
}
function MarkerPosition({value,change}:Pick<CheckProps,'value'|'change'>){
  const marker=value.modes.noteMarker as NonNullable<PublicationSpecs['noteMarker']>
  if(marker==='source'||!value.fields.notes.includes('noteMarker'))return null
  return <label className="q-tick q-marker-raise"><input aria-label="注释符号上标" type="checkbox"
    checked={raisedMarker(marker,value.noteSuperscript)} onChange={e=>change({...value,noteSuperscript:e.target.checked})}/>
    上标<span className="q-note-sample" aria-label="注号示例">正文<NoteSample marker={marker} raised={value.noteSuperscript}/></span>
  </label>
}
function checkChoices(key:RulePolicy,layoutOnly=false):Choices{
  if(!layoutOnly&&(key==='marks'||key==='quotes'))return translationPolicies[key]
  return policies[key]
}
function CheckHelp({field,tip,mode,layoutOnly,spacing}:{field:string,tip:string,mode:string,layoutOnly?:boolean,spacing:boolean}){
  const title=(id:string,name:string)=><b>{name}{mode===id?'（当前）':''}</b>
  if(field==='notePosition'&&mode==='hybrid')return <p>{policies.notePosition.hybrid[1]}</p>
  if(field==='person')return <div className="q-check-explanation">
    <p>{personScope}</p>
    <p>{title('D',policies.person.D[0])}　{nameDecision}</p>
    <ul>{nameSystems.map(([id,name,rule,example])=><li key={id}>
      <b>{name}</b>　{rule} {example}
    </li>)}</ul>
    <p>{nameFallback}</p>
    {Object.entries(policies.person).map(([id,[name,rule]])=>id!=='D'&&<p key={id}>{title(id,name)}　{rule}</p>)}
    <p>例如经济学词表里，A 用中文译名「置盐信雄」，D 用原有汉字「置塩信雄」。</p>
    <p>{namedTerms}</p>
  </div>
  if(field==='marks')return <div className="q-check-explanation">
    <p>{markScope}</p>
    {Object.entries(checkChoices('marks',layoutOnly)).map(([id,[name]])=><p key={id}>{title(id,name)}　{markRule(id,spacing)}</p>)}
    <p>{markDashes(spacing)}</p>
    <p>{tip}</p>
    <details className="q-check-more">
      <summary>引号、间距与 TeX 写法</summary>
      <p>引号跟随标点时，{followQuotes.full}{followQuotes.half}只有明确选择时才使用「」和『』。</p>
      {spacing&&<p>半角示例为 <code>他说: "好." 随后离开.</code> 及 <code>解释 (附注) 后继续</code>。</p>}
      {spacing&&<p>选「{layoutOnly?'中西文间留空':modeLabels.spacing}」时，{mixedSpacing}</p>}
      <p>{texDashes}{mathPunctuation}</p>
      <p>引号样式、空格和公式排版按各自的勾选项核查。</p>
    </details>
  </div>
  return <div className="q-check-explanation">
    <p>{tip}</p>
    <p>例如原稿已约定使用 ta 们 时，核对 TA 们、ta们 等写法。未采用这一写法的地方不把“他”或“她”改成 ta。</p>
  </div>
}
type CheckProps={value:Options,change:(v:Options)=>void,temporary?:boolean,layoutOnly?:boolean}
function RuleGroup({id,value,change,temporary,layoutOnly,spacing}:CheckProps&{id:Check,spacing:boolean}){
  const box=useRef<HTMLInputElement>(null)
  const [explaining,explain]=React.useState('')
  const panel=React.useId()
  const name=checklist[id][0],items=checkFields(id,layoutOnly),picked=value.fields[id]
  const some=!!picked.length&&picked.length<items.length
  React.useLayoutEffect(()=>{if(box.current)box.current.indeterminate=some},[some])
  const set=(fields:string[])=>change({...value,fields:{...value.fields,[id]:fields}})
  const modes=picked.filter(k=>Object.hasOwn(policies,k)) as RulePolicy[]
  const summaryText=modes.map(k=>k==='noteMarker'?markerGuide(value.modes.noteMarker as NonNullable<PublicationSpecs['noteMarker']>,value.noteSuperscript)[0]:!layoutOnly&&k==='spacing'?modeLabels.spacing:checkChoices(k,layoutOnly)[value.modes[k]][0])
    .map(s=>id==='epub'?s.split('（')[0]:s.split(' · ').at(-1)).join(' · ')
  return <div className="q-rule">
    <label className="q-tick"><input ref={box} type="checkbox" aria-label={name}
      checked={picked.length===items.length} onChange={e=>set(e.target.checked?items:[])}/></label>
    <details>
      <summary aria-label={'展开'+name}>
        <span>{name}</span>
        <small title={summaryText?summaryText+' · '+picked.length+' / '+items.length:undefined}>{summaryText?summaryText+' · ':''}{picked.length} / {items.length}</small>
        <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.7" fill="none"/></svg>
      </summary>
      <div className="q-rule-inner">
        {!temporary&&id==='epub'&&<small>按目标阅读器选择。勾选的格式也用于本书的 EPUB 排版。</small>}
        {items.map(field=>{
          const spacingToggle=!layoutOnly&&field==='spacing'
          const label=spacingToggle?modeLabels.spacing:details[id][field][0],tip=checkTip(id,field,layoutOnly,spacing)
          const help=field==='person'||field==='pronouns'||field==='marks'
          const policy=field as RulePolicy
          return <div className={id==='epub'?'q-rule-chunk q-epub-rule':'q-rule-chunk'} key={field}>
            <div className="q-check-title"><label className="q-tick" title={tip}>
              <input type="checkbox" checked={picked.includes(field)} aria-label={'检查'+label}
                onChange={e=>set(e.target.checked?[...picked,field]:picked.filter(k=>k!==field))}/>{label}
            </label>
            {help&&<button type="button" className="quiet q-check-help" aria-label={label+'说明'}
              aria-controls={explaining===field?panel:undefined} aria-expanded={explaining===field}
              onClick={()=>explain(explaining===field?'':field)}>说明<span aria-hidden="true">{explaining===field?'−':'＋'}</span></button>}
            </div>
            {!spacingToggle&&Object.hasOwn(policies,field)&&<ModeSelect choices={checkChoices(policy,layoutOnly)} label={field==='person'?modeLabels.person:label}
              value={value.modes[policy]} disabled={!picked.includes(field)}
              change={mode=>change({...value,modes:{...value.modes,[field]:mode}})}/>}
            {explaining===field&&<div className="q-check-info" id={panel}>
              <CheckHelp field={field} tip={tip} mode={picked.includes(field)?value.modes[policy]:''} layoutOnly={layoutOnly} spacing={spacing}/>
            </div>}
          </div>
        })}
        {id==='notes'&&<MarkerPosition value={value} change={change}/>}
        {id==='notes'&&picked.includes('notePosition')&&value.modes.notePosition==='hybrid'&&<InlineNotes/>}
        {id==='notes'&&picked.includes('notePosition')&&value.modes.notePosition==='foot'&&
          <small>纸书用当页脚注。EPUB 使用独立注释块和回链，弹窗效果由阅读器决定。</small>}
      </div>
    </details>
  </div>
}

export function CheckOptions({value,change,temporary,layoutOnly=false,translation}:CheckProps&{translation?:TranslationSpecs}){
  const groups=checkGroups(layoutOnly)
  const totalPicked=groups.reduce((n,id)=>n+value.fields[id].length,0)
  const all=groups.every(id=>value.fields[id].length===checkFields(id,layoutOnly).length)
  const none=totalPicked===0
  const chosen=active(value)
  const spacing=checkSpacing(value,chosen,layoutOnly)
  const overridden=translation&&translationFields.some(key=>key==='spacing'?
    translation.spacing==='off'&&value.fields.punctuation.includes('spacing'):value.modes[key]!==translation[key])
  function selectAll(){
    change({...value,fields:allFields(layoutOnly)})
  }
  function clearAll(){
    const empty=allFields()
    for(const key of checkIds)empty[key]=[]
    change({...value,fields:empty})
  }
  return <div className="stack q-check-options">
    {translation&&<div className="q-stage-guide row spread wrapRow">
      <small>{overridden?'临时调整仅用于本次检查。':'已勾选的项目沿用「翻译」中的规格设定。'}</small>
      {overridden&&<button type="button" className="quiet" onClick={()=>change(withTranslation(value,translation))}>沿用本书规格</button>}
    </div>}
    <div className="row spread">
      <b>检查项目（已选 {totalPicked} 项）</b>
      <div className="row">
        {!all&&<button type="button" className="quiet" onClick={selectAll}>全选</button>}
        {!none&&<button type="button" className="quiet" onClick={clearAll}>清空选择</button>}
      </div>
    </div>
    <div className="q-rules">{groups.map(id=><RuleGroup key={id} id={id} value={value} change={change} temporary={temporary} layoutOnly={layoutOnly} spacing={spacing}/>)}</div>
    {(chosen.includes('math')||chosen.includes('images'))&&<label className="q-inline">图文清单
      <select aria-label="图文清单" value={value.inventory} onChange={e=>change({...value,inventory:e.target.value==='all'?'all':'suspects'})}>
        <option value="suspects">仅列可疑项</option><option value="all">列出全部，标记疑点</option>
      </select>
    </label>}
  </div>
}
