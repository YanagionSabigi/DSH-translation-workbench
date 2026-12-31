/* One task at a time, then the example, then navigation. Chapters only change
   by explicit navigation. Shared --paper / --ink / --pine with 12/14/16/20px type and 8/12/16/24px gaps. */
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {SessionAccess} from '../../contracts/session.ts'
import {initializeWorkspace} from '../../contracts/initialize.ts'
import {DraftResult,useFillDraft,type Receipt} from '../flow/Draft.tsx'
import {Bookplate,Editions} from '../BookArt.tsx'
import {Mini} from '../flow/Materials.tsx'
import {guideStyles} from './guide-style.ts'

const chapters=[
  {title:'初始化工作区',summary:'在 DSH 选好书稿目录，按现成方案初始化，再按需配置工具。已有工作区可直接复用。',
    hints:['在 DSH 中选择或添加工作区。','点「初始化」，核对提示词后由你发送。','到「设置与接口」按需配置工具。']},
  {title:'从一本书开始',summary:'想读译本，选「翻译」。已有原文或译稿，选「排版」，书内只显示排版和规格检查。旧项目直接点书名。',
    hints:['想先读几页？从「翻译」进入。','已有原文或译稿，选「排版」出书。','继续上次的工作，直接点项目名。']},
  {title:'打开项目',summary:'新书直接导入。文字稿、双语缓存或项目文件夹选「导入已有文件」。已有项目也能从主页直接打开。',
    hints:['把文件拖到「翻译」或「排版」，也可点进去选文件。','PDF 导入后选 OCR 工具，按需展开本机提取。','按 PDF 实际页序试译，从第 1 页算起。']},
  {title:'把任务交给会话',summary:'选「选页试译」先看几页效果。工作台会把提示词填进聊天框，由你发送。如果已有草稿，可选择追加或替换。',
    hints:['展开「规格设定」选人名和标点，再选范围和格式，点「试译并排版」。','也可点「复制给其他 Agent」，在同一工作区使用翻译工作台技能。','回到工作台查看文件，必要时点刷新。']},
  {title:'确认术语再初翻',summary:'「一次性做完」默认请子智能体分工。缺少确认词表时先提词，核对后在会话回复「采用并开始初翻」。',
    hints:['点词条核对义项、译名和出处。','手改后保存，也可以提问并生成下一轮。','另存修订词表，再用它继续翻译。']},
  {title:'选择版式与封面',summary:'选 EPUB、PDF 或 LaTeX。从「正文字体 → 更多」选择本机字体，选用后不显示样张。可上传封面，或让会话尝试绘制和素材合成。',
    hints:['按阅读设备选择输出格式。','展开模板预览，试试字号和行距。','选用封面后生成排版提示词。']},
  {title:'核查与审校',summary:'在「规格检查」里点「说明」查看人名、代词或标点的检查逻辑。PDF 识别有误时可点「重新扫描」另选页码与工具。翻译项目的「审校」支持批注 PDF、微信读书和 Zotero。插图和公式在「图片与公式」中单独核对。',
    hints:['上传与底稿版本一致的批注 PDF。','发送审校提示词，文件返回后打开建议。','对照原句，接受建议、沿用上一版、手改或提问。']},
  {title:'接着改上一版',summary:'通过「历史版本」找回工作稿和成品。若提过问题，回到原词表或审校对照页刷新，核对答复后再载入下一轮。',
    hints:['打开「历史版本」，查看实际文件。','核对文件和版次，再选作本次底稿。','换一种排版，保留之前的成品。']},
] as const

// The illustration has no inputs, service hooks or access to the current book.
function Example({chapter,frame}:{chapter:number,frame:number}){
  const hot=(n:number)=>n===frame?'tg-hot':''
  switch(chapter){
    case 0:return <>
      {frame===0?<><div className="tg-kicker"><Mini name="glossary"/>选择工作区</div>
        <div className="tg-item tg-hot"><span className="tg-folder">我的书房</span><span>打开 〉</span></div>
        <div className="tg-item">＋ 添加工作区</div></>:
        frame===1?<><div className="tg-item">我的书房 <span className="tg-hot tg-init">初始化</span></div>
          <div className="tg-tree"><b>初始化翻译工作区</b>
            <span className="tg-folder">预设配置</span><span className="tg-folder">翻译项目</span><span className="tg-folder">其他文件</span>
          </div></>:
          <><div className="tg-kicker">设置与接口</div>
            <div className="tg-item tg-hot">工具配置提示词 <Mini name="arrow"/></div>
            <div className="tg-pair"><span>OCR 工具</span><span>审阅与批注</span></div></>}
    </>
    case 1:return <>
      <div className={'tg-option '+hot(0)}><b>翻译　→</b><Bookplate/></div>
      <div className={'tg-option tg-print '+hot(1)}><b>排版　→</b><Editions/></div>
      <div className={'tg-item '+hot(2)}><span>海岸观测手册</span><span>打开  〉</span></div>
    </>
    case 2:return <>
      <div className="tg-pair"><span className={hot(0)}>导入 PDF</span><span>导入已有文件</span></div>
      {frame<2?<div className={'tg-drop '+hot(1)}><Mini name="upload"/>选择 PDF</div>:<>
        <div className="tg-item">海岸观测手册.pdf <span>48 页</span></div>
        <div className="tg-item tg-hot">选页试译 <span>1 — 3 页</span></div>
      </>}
    </>
    case 3:return <>
      {frame===0?<><div className="tg-item">选页试译 <span>1 — 3 页</span></div>
        <div className="tg-pair"><span className="tg-picked">EPUB</span><span>PDF</span><span>LaTeX</span></div>
        <div className="tg-item tg-hot">试译并排版</div></>:
        frame===1?<div className="tg-message"><strong>当前会话</strong>
          <div># 选页试译<br/>请翻译并排版第 1–3 页。<br/><b>保留图注和脚注。</b></div>
          <span className="tg-hot">发送 ↑</span></div>:
          <><div className="tg-kicker">会话已另存试读版</div><div className="tg-item">海岸观测手册.epub</div>
            <div className="tg-item tg-hot"><Mini name="history"/>历史版本</div></>}
    </>
    case 4:return <>
      <div className="tg-kicker"><Mini name="glossary"/>术语表</div>
      <div className={'tg-item '+hot(0)}>Grey Cape <span>{frame===2?'灰岬':'灰色海岬'}</span></div>
      {frame===0?<div className="tg-item">harbour <span>港湾</span></div>:
        frame===1?<div className="tg-pair"><span>灰岬</span><span className="tg-hot">保存译名</span></div>:
        <div className="tg-item tg-hot">另存修订词表</div>}
    </>
    case 5:return <>
      <div className="tg-pair"><span className={hot(0)}>EPUB</span><span>PDF</span><span>LaTeX</span></div>
      <div className={'tg-layout '+hot(1)}><div><b>模板预览与微调</b><br/>宋体 · {frame===0?12:14} pt</div>
        <div className="tg-leaf" style={{fontSize:frame===0?12:14}}>海岸的刻度<i/><i/><i/></div>
      </div>
      <div className={'tg-item '+hot(2)}>封面<span>{frame===2?'已选择 1 张':'沿用原封面'}</span></div>
    </>
    case 6:return <>
      {frame===0?<><div className="tg-item">审校来源 <span>批注 PDF</span></div>
        <div className="tg-drop tg-hot"><Mini name="upload"/>上传批注 PDF</div></>:
        frame===1?<><div className="tg-kicker">已检测到新审校建议</div>
          <div className="tg-item tg-hot">查看审校建议 <Mini name="arrow"/></div></>:
        <><div className="tg-kicker">读者意见 · 这里是涨潮吗？</div>
          <div className="tg-pair"><span>潮水退了。</span><span>涨潮了。</span></div>
          <div className="tg-pair"><span>沿用上一版</span><span className="tg-hot">接受</span></div></>}
    </>
    case 7:return <>
      {frame===2?<><div className="tg-item">底稿 · 校润.md <span>切换</span></div>
        <div className="tg-pair"><span>EPUB</span><span className="tg-picked">PDF</span><span>LaTeX</span></div>
        <div className="tg-item tg-hot">输出为 PDF</div></>:
        <><div className={'tg-item '+hot(0)}><Mini name="history"/>历史版本</div>
          <div className="tg-item">校润.md <span>第二版</span></div>
          {frame===0?<div className="tg-item">初译.md <span>第一版</span></div>:
            <div className="tg-item tg-hot">用作本次底稿</div>}</>}
    </>
  }
}

const frameMs=3000

function Demonstration({chapter,hidden,playing,play}:{
  chapter:number,hidden:boolean,playing:boolean,play:(value:boolean)=>void
}){
  const hints=chapters[chapter].hints
  const [frame,select]=useState(0)
  const last=frame===hints.length-1
  useEffect(()=>{
    if(!playing||last||hidden)return
    const timer=window.setTimeout(()=>select(frame+1),frameMs)
    return ()=>window.clearTimeout(timer)
  },[frame,playing,last,hidden])
  const label=last?'重播演示':playing?'暂停演示':'播放演示'
  return <div className="tg-demo">
    <div className="tg-stage" aria-hidden="true">
      <div className="tg-scene" key={frame}><Example chapter={chapter} frame={frame}/></div>
      {playing&&!last&&!hidden&&<i key={'progress-'+frame} className="tg-progress" style={{animationDuration:frameMs+'ms'}}/>}
    </div>
    <div className="tg-caption">
      <div className="row spread">
        <div className="row">
          <button type="button" className="quiet tg-play" aria-label={label} title={label} onClick={()=>{
            if(last){select(0);play(true)}else play(!playing)
          }}>
            {last?<Mini name="refresh"/>:<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d={playing?'M3 2h3v12H3zM10 2h3v12h-3z':'M3 1l11 7-11 7z'}/></svg>}
          </button>
          <small>操作演示</small>
        </div>
        <div className="tg-frames" role="group" aria-label="演示画面">
          {hints.map((hint,n)=><button type="button" key={n} aria-label={'画面 '+(n+1)+'，'+hint} title={hint}
            aria-pressed={frame===n} onClick={()=>{select(n);play(false)}}>{n+1}</button>)}
        </div>
      </div>
      <p aria-live={playing?'off':'polite'}>{hints[frame]}</p>
    </div>
  </div>
}

export function Guide({close,settings,session}:{close:()=>void,settings?:()=>void,session?:SessionAccess}){
  const [receipt,show]=useState<Receipt>()
  const dialog=useRef<HTMLDialogElement>(null),body=useRef<HTMLDivElement>(null)
  const menu=useRef<HTMLButtonElement>(null)
  const [step,choose]=useState(0)
  const [index,setIndex]=useState(false)
  const fillDraft=useFillDraft(session,step,index)
  const [playing,play]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const current=chapters[step]
  useLayoutEffect(()=>{
    const el=dialog.current!
    el.showModal()
    const resize=new ResizeObserver(()=>{
      if(menu.current?.offsetWidth===0)setIndex(false)
    })
    resize.observe(el)
    return ()=>{resize.disconnect();el.close()}
  },[])
  function select(n:number){
    if(index)menu.current?.focus()
    show(undefined)
    choose(n)
    setIndex(false)
    body.current?.scrollTo(0,0)
  }
  return <dialog className="guide tg-guide" ref={dialog} aria-label="使用引导"
    onCancel={event=>{event.preventDefault();close()}}>
    <style>{guideStyles}</style>
    <div className={'tg-guide-body'+(index?' tg-index':'')}>
      <div className="tg-top row spread">
        <div className="row"><Mini name="glossary"/><b>使用引导</b><small>共 {chapters.length} 步</small></div>
        <div className="row">
          <button type="button" ref={menu} className="quiet tg-menu" aria-expanded={index} onClick={()=>{setIndex(!index);body.current?.scrollTo(0,0)}}>{index?'返回':'目录'}</button>
          <button type="button" className="quiet" onClick={close}>跳过</button>
        </div>
      </div>
      <div className="tg-guide-main" ref={body}>
        <div className="steps tg-chapters" role="group" aria-label="引导目录">
          {chapters.map(({title},n)=><button type="button" key={title} aria-label={title}
            aria-current={n===step?'step':undefined} onClick={()=>select(n)}>
            <span>0{n}</span>{title}</button>)}
        </div>
        <div className="tg-lesson">
          <div aria-live="polite">
            <h2>{step===0?'首次使用？':<span className="tg-chapter-no" aria-hidden="true">0{step} </span>}{current.title}</h2>
            <p>{current.summary}</p>
          </div>
          {receipt?<div className="tg-init-result stack">
            <b>初始化翻译工作区</b>
            <DraftResult value={receipt} session={session} label="初始化提示词"/>
            <small>确认发送后，会话按方案补齐目录。已有项目和预设优先保留。</small>
            <button type="button" onClick={close}>返回会话</button>
          </div>:<Demonstration key={step} chapter={step} hidden={index} playing={playing} play={play}/>}
        </div>
      </div>
      <div className="tg-bottom row">
        {settings&&<button type="button" className="quiet tg-link" onClick={settings}>配置工具</button>}
        {step===0&&session&&!index&&<button type="button" onClick={()=>{
          if(receipt)show(undefined)
          else void fillDraft(initializeWorkspace,show)
          body.current?.scrollTo(0,0)
        }}>{receipt?'返回演示':'填入初始化方案'}</button>}
        {step>0&&<button type="button" className="quiet" onClick={()=>select(step-1)}>上一步</button>}
        <button type="button" className="primary" onClick={()=>step===chapters.length-1?close():select(step+1)}>
          {step===chapters.length-1?'完成引导':'下一步'}<Mini name="arrow"/></button>
      </div>
    </div>
  </dialog>
}
