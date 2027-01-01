import React,{useEffect,useRef,useState} from 'react'
import type {Material} from '../../contracts/book-material.ts'
import {hasPaperChoices,type Template} from '../../contracts/book-draft.ts'
import {fontList,headers,folios,pages,quoteKinds} from '../../contracts/studio.ts'
import {localFontFamily,pageDefaults,studioDesign,quoteSettings,type Typography} from '../../contracts/typography.ts'
import type {PublicationSpecs,TranslationSpecs} from '../../contracts/check-options.ts'
import {NoteSample} from './CheckOptions.tsx'
import {PresetReference,PaperVersion} from './PresetReference.tsx'
import type {SessionAccess} from '../../contracts/session.ts'
import {LocalFont} from './LocalFont.tsx'
import {AddFile,Pager,Refresh,Thumbnail} from './Materials.tsx'
import {fileDate,type Library} from './library.ts'

type Style={value:Typography,template:Template,epub:boolean,white:boolean,article:boolean,notes:PublicationSpecs,marks:TranslationSpecs['marks']}
const tide=['潮汐与星图','海岸的刻度','清晨，观察员走到栈桥尽头，在木板上记下潮水的高度。','大海没有钟面，月亮却在岩壁上留下了时刻。','今天的高潮比昨天来得稍晚。']
const math=['几何札记','曲线与距离','设平面上有两个定点，动点到它们的距离之和保持不变。这样的轨迹是一条椭圆。','定义　两个定点称为椭圆的焦点。','固定绳子的两端，用笔尖将它拉紧，沿着绳的内侧缓缓移动。']

function Sheet({value:v,template,epub,white,article,notes,marks}:Style){
  const design=studioDesign(template),palette=design?.palette
  const rose=template==='rosepine',magic=template==='mathemagic',warm=hasPaperChoices(template)&&!white
  const mathematical=magic||template==='mathtranslations'
  const top=!epub&&v.folio==='top'
  const number=design?.number==='total'?'17 / 128':design?.number==='dash'?'– 17 –':'17'
  // Only format the built-in example. User text and formula syntax are never rewritten here.
  const sample=(text:string)=>magic&&marks==='half'?text.replaceAll('，',', ').replaceAll('。','. ').trimEnd():text
  const [title,chapter,paragraph,quote,tail]=(mathematical?math:tide).map(sample)
  const showNote=notes.notePosition||notes.noteMarker
  const hybrid=notes.notePosition==='hybrid'
  const short=mathematical?'此处讨论平面上的椭圆。':'潮时依地点而异。'
  const long=mathematical?'这里所说的距离是平面上两点之间的直线距离，改变两个焦点的位置也会改变椭圆的形状。':
    '海岸的形状、水深和当地风向都会影响潮时，实际观测还需结合当地潮汐表核对。'
  const mark=<NoteSample marker={notes.noteMarker} raised={notes.noteSuperscript}/>
  const quoteStyle=quoteSettings(template,v)
  const footnote=showNote&&<div className="q-footnote">
    {(hybrid||notes.notePosition==='chapter')&&<strong>本章注释　</strong>}
    {notes.notePosition==='book'&&<strong>全书注释　</strong>}
    <NoteSample marker={notes.noteMarker} raised={false}/>　{sample(hybrid?long:short)} ↩
  </div>
  const paper=epub?pages.reader:pages[v.paper]
  const rosePalette=rose?(article
    ?warm?{accent:'#91374a',ink:'#302c32',quote:'#735765',wash:'#f4ede8',paper:'#fcf7f0'}
      :{accent:'#286983',ink:'#464261',quote:'#907aa9',wash:'#f3f4f6',paper:'#fff'}
    :{accent:'#8e3b52',ink:'#464261',quote:'#79638d',wash:warm?'#f4e5e2':'#faf7f8',paper:warm?'#faf4ed':'#fff'}):undefined
  const colors=rosePalette??palette
  const spot=colors?.accent??(magic?'#800080':epub?'#426b58':'#252635')
  const style={'--spot':spot,'--quote':rosePalette?.quote??palette?.ink??(epub?'#79a88a':spot),
    '--tint':colors?.wash??(magic?'#f9f2f9':'#f3f4f6'),
    width:'100%',background:colors?.paper??(warm?'#faf4ed':'#fff'),color:colors?.ink??'#202325',
    aspectRatio:paper.width+'/'+paper.height,fontFamily:fontList[v.font].css,
    fontSize:v.size+'px',lineHeight:v.leading,'--indent':v.indent?(epub&&!design?'1.5em':'2em'):'0',
    '--inset':epub?'6%':(rose?20:25)*100/paper.width+'%'} as React.CSSProperties
  return <div className="q-proof">
    <div className="q-leaf" style={style} aria-label="模板样张">
      {!epub&&(v.header!=='none'||top)&&<div className="q-running" style={{fontSize:v.headerSize,
        borderBottom:magic||design?.rule===false||v.header==='none'?'none':undefined}}>
        {v.header!=='none'&&v.header!=='chapter'&&<span>{title}</span>}
        {v.header!=='none'&&v.header!=='title'&&<span>{chapter}</span>}
        {top&&<span style={{fontSize:v.footerSize,marginLeft:'auto',whiteSpace:'nowrap'}}>{number}</span>}
      </div>}
      <div className="q-leaf-body" tabIndex={0}>
        {(!epub||!design)&&<div className="q-section-name">{!epub&&article?'一　·　引言':'第一章'}</div>}
        <div className="q-leaf-title" style={{fontSize:v.heading,color:!epub?palette?.ink:undefined,
          borderBottom:epub&&design?'1px solid':undefined,paddingBottom:epub&&design?'.6em':undefined}}>{chapter}</div>
        <p>{paragraph}{hybrid&&<>〔译者注{magic&&marks==='half'?': ':'：'}{sample(short)}〕</>}</p>
        <blockquote className={'q-quote-'+v.quote} style={{
          ...(design?{fontFamily:'inherit',borderColor:spot,borderLeft:v.quote==='tint'?'2px solid '+spot:undefined,
            background:v.quote==='frame'?'transparent':undefined}:{}),
          ...(epub?{fontFamily:quoteStyle.css,fontSize:quoteStyle.size,color:quoteStyle.color}:{})
        }}>{quote}</blockquote>
        <p>{tail}{showNote&&mark}</p>
        {(epub||notes.notePosition!=='foot')&&footnote}
      </div>
      {!epub&&notes.notePosition==='foot'&&footnote}
      {!epub&&!top&&v.folio!=='none'&&<div className="q-running q-number"
        style={{fontSize:v.footerSize,justifyContent:v.folio==='outer'?'end':'center'}}>{number}</div>}
    </div>
  </div>
}
function Scale({title,min,max,step=.5,value,onChange,unit=' pt'}:{
  title:string,min:number,max:number,step?:number,value:number,onChange:(n:number)=>void,unit?:string}){
  return <label className="q-scale"><span>{title}<output>{value}{unit}</output></span>
    <input type="range" aria-label={title} min={min} max={max} step={step} value={value}
      onChange={e=>onChange(Number(e.target.value))}/></label>
}
type PreviewProps=Style&{change:(v:Typography)=>void,load:SessionAccess['templatePage'],selectVersion:(white:boolean)=>void}
export function PagePreview(props:PreviewProps){
  const {template,epub,white,article,value,change}=props
  const [open,setOpen]=useState(false)
  return <details className="q-fold q-preview" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>模板预览与微调</summary>
    <div className="q-preset-controls">
      <label className="q-tick"><input type="checkbox" checked={!!value.preset}
        onChange={e=>change({...value,preset:e.target.checked})}/>使用模板预设</label>
      {hasPaperChoices(template)&&<PaperVersion {...props}/>}
    </div>
    {value.preset?open&&<PresetReference {...props}/>:<PageOptions key={[template,epub,white,article].join('-')} {...props}/>}
  </details>
}
function QuoteControls({template,value:v,edit}:{template:Template,value:Typography,edit:(patch:Partial<Typography>)=>void}){
  const quote=quoteSettings(template,v)
  const [custom,more]=useState(!!quote.family)
  const [family,write]=useState(quote.family??'')
  const invalid=custom&&!!family&&!localFontFamily.safeParse(family).success
  return <>
    <label>引文字体<select aria-label="引文字体" value={custom?'custom':quote.font} onChange={e=>{
      const id=e.target.value
      more(id==='custom')
      if(id!=='custom'){write('');edit({quoteFont:id as Typography['quoteFont'],quoteFamily:undefined})}
    }}>
      <option value="body">跟随正文</option>
      {Object.entries(fontList).map(([k,f])=><option key={k} value={k}>{f.label}</option>)}
      <option value="custom">自定义字体名</option>
    </select></label>
    <label>引文颜色<input type="color" aria-label="引文颜色" value={quote.color}
      onChange={e=>edit({quoteColor:e.target.value})}/></label>
    {custom&&<label className="q-quote-family">引文字体名<input aria-label="引文字体名" value={family} maxLength={96}
      placeholder={'留空使用'+quote.label} aria-invalid={invalid} onChange={e=>{
        write(e.target.value)
        const parsed=localFontFamily.safeParse(e.target.value)
        edit({quoteFamily:parsed.success?parsed.data:undefined})
      }}/>
      {invalid&&<small role="alert">请只填字体族名。当前沿用{quote.label}。</small>}</label>}
    <Scale title="引文字号" min={8} max={24} value={quote.size} onChange={quoteSize=>edit({quoteSize})}/>
  </>
}
function PageOptions(props:PreviewProps){
  const {value:v,template,change}=props,print=!props.epub,design=studioDesign(template)
  const allowTop=!!design||template==='mathemagic'
  const positionLabel=allowTop?'页码位置':'页脚'
  const [resetKey,reset]=useState(0)
  const [local,expand]=useState(!!v.localFont||!!v.latinFont||!!v.fallbackFonts?.length)
  const edit=(patch:Partial<Typography>)=>change({...v,...patch})
  return <div className={'q-preview-grid'+(local?' q-using-local':'')}>
      {!local&&<div className="q-proof-box">
        <Sheet {...props}/>
        <small>版式示意 · {print?pages[v.paper].label:'可重排 EPUB'} · 实际分页以成品为准</small>
      </div>}
      <div className="q-controls">
        <label>正文字体<select aria-label="正文字体" value={local?'local':v.font} onChange={e=>{
          const id=e.target.value
          expand(id==='local')
          if(id!=='local')edit({font:id as Typography['font'],localFont:undefined,latinFont:undefined,fallbackFonts:undefined})
        }}>
          {Object.entries(fontList).map(([k,f])=><option value={k} key={k}>{f.label}</option>)}
          <option value="local">更多…</option>
        </select></label>
        <label>引文样式<select aria-label="引文样式" value={v.quote} onChange={e=>edit({quote:e.target.value as Typography['quote']})}>
          {Object.entries(quoteKinds).map(([k,label])=><option value={k} key={k}>{label}</option>)}
        </select></label>
        {local&&<LocalFont value={v} edit={edit}/>}
        <Scale title="正文字号" min={9} max={18} value={v.size} onChange={size=>edit({size})}/>
        <Scale title="标题字号" min={14} max={36} step={design ? 0.1 : 0.5} value={v.heading} onChange={heading=>edit({heading})}/>
        <Scale title="行距" unit=" 倍" min={1.2} max={2.2} step={.05} value={v.leading} onChange={leading=>edit({leading})}/>
        <label className="q-tick"><input type="checkbox" checked={v.indent} onChange={e=>edit({indent:e.target.checked})}/>首行缩进</label>
        {print&&<>
          <label>页眉<select aria-label="页眉" value={v.header} onChange={e=>edit({header:e.target.value as Typography['header']})}>
            {Object.entries(headers).filter(([k])=>k!=='custom').map(([k,n])=><option key={k} value={k}>{n}</option>)}
          </select></label>
          <label>{positionLabel}<select aria-label={positionLabel} value={v.folio} onChange={e=>edit({folio:e.target.value as Typography['folio']})}>
            {Object.entries(folios).filter(([k])=>allowTop||k!=='top').map(([k,n])=><option key={k} value={k}>{n}</option>)}
          </select></label>
          <div>{v.header!=='none'&&<Scale title="页眉字号" min={6} max={16} value={v.headerSize} onChange={headerSize=>edit({headerSize})}/>}</div>
          <div>{v.folio!=='none'&&<Scale title={v.folio==='top'?'页码字号':'页脚字号'} min={6} max={16} value={v.footerSize} onChange={footerSize=>edit({footerSize})}/>}</div>
          <label>纸型<select aria-label="纸型" value={v.paper} onChange={e=>edit({paper:e.target.value as Typography['paper']})}>
            {Object.entries(pages).filter(([k])=>k!=='reader').map(([k,p])=><option key={k} value={k}>{p.label}</option>)}
          </select></label>
        </>}
        {!print&&<QuoteControls key={resetKey} value={v} template={template} edit={edit}/>}
        <button type="button" className="quiet" onClick={()=>{expand(false);reset(resetKey+1);change(pageDefaults(template))}}>恢复模板默认值</button>
      </div>
    </div>
}

export function CoverGallery({library:l,value,change,generate,reveal,shown}:{library:Library,value?:Material,reveal?:string,shown:()=>void,
  change:(m?:Material)=>void,generate:()=>void}){
  const [at,turn]=useState(0)
  const covers=l.items.filter(m=>m.group==='cover')
  const index=Math.min(at,Math.max(0,Math.ceil(covers.length/6)-1))
  const fold=useRef<HTMLDetailsElement>(null),target=useRef<HTMLButtonElement>(null)
  const position=reveal?covers.findIndex(item=>item.key===reveal):-1
  useEffect(()=>{
    if(!reveal||!fold.current)return
    if(position<0){shown();return}
    fold.current.open=true
    const page=Math.floor(position/6)
    if(page!==index){turn(page);return}
    target.current?.focus({preventScroll:true})
    target.current?.scrollIntoView({block:'center'})
    shown()
  },[reveal,position,index,shown])
  return <details ref={fold} className="q-fold" onToggle={e=>{if(e.currentTarget.open)void l.refresh()}}>
    <summary>封面<small>{value?'已选择 1 张':'沿用原封面'}</small></summary>
    <div className="stack q-gallery">
      <div className="row spread wrapRow"><button onClick={generate}>生成封面提示词</button><Refresh library={l} label="刷新封面"/></div>
      <AddFile library={l} type="cover" done={m=>{turn(0);change(m)}}/>
      {value&&!covers.some(v=>v.key===value.key)&&!l.loading&&<small role="alert">所选封面已变化，请重新选择。</small>}
      {covers.length>0&&<div className="q-covers">
        {covers.slice(index*6,index*6+6).map(m=><button key={m.key} ref={m.key===reveal?target:undefined} title={m.name} aria-label={'选用封面 '+m.name}
          aria-pressed={m.key===value?.key} onClick={()=>change(m.key===value?.key?undefined:m)}>
          <Thumbnail item={m} library={l} alt={m.name}/>
          <span>{m.key===value?.key?'✓ 已选用':m.name.endsWith('-合成.png')?'素材合成':m.name.endsWith('-绘制.png')?'绘制版':m.name.toLowerCase().endsWith('svg')?'SVG':'图片'}</span>
          <small>{fileDate(m)}</small>
        </button>)}
      </div>}
      <Pager total={covers.length} index={index} pageSize={6} go={turn}/>
      {!covers.length&&<small>会话保存 SVG 或 PNG 后，点刷新封面即可选用。</small>}
    </div>
  </details>
}
