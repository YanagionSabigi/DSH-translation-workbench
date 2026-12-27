import React,{useEffect,useMemo,useState} from 'react'
import {coverPixels,fontList,pages,palettes,profile,type Design,type FileKind,type Peek,type Studio,type StudioJob} from '../../contracts/studio.ts'
import {sampleText} from './example.ts'
import {FormulaText} from './Formula.tsx'
import {Changed} from './Changes.tsx'
import {formatter} from '../../core/rules/format.ts'
import {fromText,excerpt} from '../../core/rules/book.ts'
import {CoverArt,Cropped,type Photo} from './Cover.tsx'
import {retrieve} from './transfer.ts'
import type {Crop} from '../../contracts/studio.ts'

export type ProofTab='内页'|'封面'|'对照'|'印样'
type Props={d:Design,source?:Peek,photo?:Photo,crop:Crop,job?:StudioJob,
  view:ProofTab,show:(view:ProofTab)=>void,send:Studio}
function Sheets({job,send}:{job:StudioJob,send:Studio}){
  const [page,setPage]=useState(1)
  const [url,setUrl]=useState('')
  const [problem,raise]=useState('')
  const count=Math.min(6,job.result?.pages??0)
  useEffect(()=>{
    const task=new AbortController()
    let asset=''
    setUrl('');raise('')
    retrieve(send,job,('preview'+page) as FileKind,task.signal,()=>{}).then(src=>{
      if(task.signal.aborted)URL.revokeObjectURL(src)
      else {asset=src;setUrl(src)}
    }).catch(()=>{if(!task.signal.aborted)raise('未能读取编译页，请下载 PDF 查看。')})
    return ()=>{task.abort();if(asset)URL.revokeObjectURL(asset)}
  },[page,send,job])
  return <>
    <div className="s-pagebar">
      <button onClick={()=>setPage(page-1)} disabled={page<=1}>上一页</button>
      <span>{page} / {count}　·　PDF 实页</span>
      <button disabled={page>=count} onClick={()=>setPage(page+1)}>下一页</button>
    </div>
    {url?<img className="s-printed" src={url} alt={'实际 PDF 第 '+page+' 页'}/>:
      <div className="s-wait">{problem||'正在读取编译页…'}</div>}
    {count<(job.result?.pages??0)&&<small>显示前六页，下载 PDF 可查看全书。</small>}
  </>
}

export function Proof({d,source,photo,crop,job,view,show,send}:Props) {
  const l=d.settings.layout,colors=palettes[l.palette]
  const {width,height}=pages[l.paper]
  const ratio=width/height,pixels=coverPixels(l)
  const [sample,setSample]=useState(false)
  const [section,turn]=useState(0)
  const isSample=d.source.kind==='text'&&d.source.text===sampleText
  const previewing=sample&&!isSample
  const samples=useMemo(()=>{
    if(!previewing && d.source.kind!=='text')return source?.samples??[]
    const text=previewing||d.source.kind!=='text'?sampleText:d.source.text
    let seq=0
    return excerpt(fromText(text.slice(0,14500),d.title,()=>String(++seq)),48)
  },[d.source,source,d.title,previewing])
  const blocks=useMemo(()=>{
    const checked=profile.shape.rules.safeParse(d.settings.rules)
    const apply=formatter(checked.success?checked.data:d.settings.rules)
    return samples.map(b=>({...b,before:b.text,...(b.kind==='verse'||b.kind==='formula'?{text:b.text,missing:[],unpaired:false}:apply(b.text))}))
  },[samples,d.settings.rules])
  const examples=blocks.filter(b=>b.before!==b.text)
  const missing=Array.from(new Set(blocks.flatMap(b=>b.missing)))
  const starts=blocks.flatMap((b,i)=>b.kind==='title'?[i]:[])
  const index=Math.max(0,Math.min(section,starts.length-1))
  const selected=blocks.slice(starts[index]??0,starts[index+1])
  const chapter=selected[0]?.text??d.title
  const pageNo=l.start+index
  const folio=l.number==='dash'?'– '+pageNo+' –':l.number==='total'?pageNo+' / …':String(pageNo)
  const top=l.folio==='top'
  const header={pair:d.title,title:d.title,chapter,custom:l.customHeader,none:''}[l.header]
  const revealed=view==='印样'&&job?.result?.files.preview1
  const head=view==='内页'||view==='封面'
  return <section className="s-board" aria-label="书稿预览" key={view}>
    <div className="s-proofnav">
      {(['内页','封面','对照','印样'] as const).filter(v=>v!=='印样'||job?.result?.files.preview1).map(v=>
        <button key={v} aria-label={v==='封面'?'封面预览':v} aria-pressed={view===v} onClick={()=>show(v)}>{v}</button>)}
    </div>
    <div className="s-proofbody">
      {(view==='内页'||view==='对照')&&<div className="s-readerbar">
        {isSample?<small>预设样书 · 潮汐与星图</small>:<button className="s-link" aria-pressed={previewing}
          onClick={()=>{turn(0);setSample(!previewing)}}>{previewing?'切回当前稿':'用预设样书看规则'}</button>}
        {view==='内页'&&starts.length>1&&<select aria-label="预览章节" value={index} onChange={e=>turn(Number(e.target.value))}>
          {starts.map((at,i)=><option key={at} value={i}>{String(i+1).padStart(2,'0')}　{blocks[at].text}</option>)}
        </select>}
        {previewing&&<small>仅预览《潮汐与星图》，生成时仍使用你的稿件。</small>}
      </div>}
      {revealed&&job?<Sheets key={job.id} job={job} send={send}/>:view==='对照'?
        <div className="s-diff">
          <h2>规则对照</h2>
          <small>当前片段有 {examples.length} 段改动，带点的底色表示空格。全稿统计随试样生成。</small>
          {!!missing.length&&<p className="s-low">待核实，暂留原名　{missing.join('、')}</p>}
          {blocks.some(b=>b.unpaired)&&<p className="s-low">检测到未配对的引号，请核对原稿。</p>}
          {examples.map((b,i)=><Changed key={i} before={b.before} after={b.text}/>)}
          {!examples.length&&<p>当前片段没有需要改动的文字。</p>}
        </div>:
        <div className="s-stage" style={{'--sheet-ratio':ratio} as React.CSSProperties}>
          {view==='封面'?l.cover==='photo'?<Cropped d={d} photo={photo} crop={crop}/>:l.cover==='none'?
            <div className="s-nopicture">当前选择不加封面</div>:<CoverArt d={d}/>:
            <div className="s-sheet" style={{fontSize:(l.size*25.4/72/width*100)+'cqw',fontFamily:fontList[l.font].css,
              background:colors.paper,color:colors.ink,lineHeight:l.leading,'--s-spot':colors.accent,'--s-wash':colors.wash} as React.CSSProperties}>
              <div className={'s-runhead'+(l.rule&&(header||top)?' s-rule':'')}
                style={{justifyContent:!top&&l.header!=='pair'?'center':'space-between',
                  flexDirection:top&&pageNo%2===0?'row-reverse':'row'}}>
                <span>{header}{l.folio==='top'&&l.header==='pair'?' · '+chapter:''}</span>
                {(top||l.header==='pair')&&<span>{top?folio:chapter}</span>}
              </div>
              <div className="s-contents" key={index+'-'+previewing} tabIndex={0} aria-label="选章试读">
                {selected.map((b,i)=>{
                  const content=<FormulaText text={b.text}/>
                  if(b.kind==='title')return <React.Fragment key={i}><div className="s-chapter">{String(index+1).padStart(2,'0')}</div><strong>{content}</strong></React.Fragment>
                  if(b.kind==='heading')return <b key={i}>{content}</b>
                  if(b.kind==='quote')return <blockquote key={i} className={'q-'+l.quote}>{content}</blockquote>
                  if(b.kind==='verse')return <div key={i} className="s-literal">{b.text}</div>
                  if(b.kind==='table'||b.kind==='formula')return <div key={i}>{content}</div>
                  return <p key={i} style={{textIndent:l.indent?'2em':0}}>{content}</p>
                })}
              </div>
              {l.folio!=='none'&&l.folio!=='top'&&<div className="s-runfoot"
                style={{textAlign:l.folio==='outer'?(pageNo%2?'right':'left'):'center'}}>{folio}</div>}
            </div>}
        </div>}
      {head&&<div className="s-caption">{pages[l.paper].label} · {width} × {height} mm　{view==='内页'?
        fontList[l.font].label+' '+l.size+' pt':l.cover==='none'?'':pixels.width+' × '+pixels.height+' px'}
        <small>选章可滚动试读。分页和图表以生成文件为准。</small></div>}
      {view==='内页'&&examples.length>0&&
        <button className="s-link" onClick={()=>show('对照')}>查看 {examples.length} 段改动 →</button>}
    </div>
  </section>
}
