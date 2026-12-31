/* Each row keeps the tool and its state together. Group by the reader's task.
   Configuration uses host-discovered installations and local, editable prompts. */
import React,{useEffect,useRef,useState} from 'react'
import type {SessionAccess,WeReadSkillState} from '../../contracts/session.ts'
import {Installation,type ToolControls} from './Installation.tsx'
import type {LocalTool,ToolChoice,ToolsSnapshot} from '../../contracts/tools.ts'
import {CreatorPrompt} from './CreatorPrompt.tsx'
import {ToolPrompts} from './ToolPrompts.tsx'
import {readingTools,weReadGuide,weReadInstall,type Check} from './tool-prompts.ts'

const skillLabels:Record<WeReadSkillState,string>={
  model:'会话模型可调用',user:'仅用户可调用',absent:'目录未列出',unknown:'无法确认',
}

function WeRead({configured,check,suggest}:{configured?:boolean,check?:SessionAccess['weReadSkill'],suggest:()=>void}){
  const [status,set]=useState<WeReadSkillState|'loading'>()
  const pending=useRef<AbortController>()
  useEffect(()=>{
    set(undefined)
    return ()=>{pending.current?.abort();pending.current=undefined}
  },[check])
  async function inspect(){
    if(!check||pending.current)return
    const ctl=new AbortController()
    pending.current=ctl
    set('loading')
    const timer=window.setTimeout(()=>{
      if(pending.current===ctl){
        pending.current=undefined
        ctl.abort()
        set('unknown')
      }
    },6000)
    ctl.signal.addEventListener('abort',()=>window.clearTimeout(timer),{once:true})
    try{
      const value=await check(ctl.signal)
      if(!ctl.signal.aborted)set(value)
    }catch{
      if(!ctl.signal.aborted)set('unknown')
    }finally{
      window.clearTimeout(timer)
      if(pending.current===ctl)pending.current=undefined
    }
  }
  const skill=!check?'未知':!status?'待查':status==='loading'?'…':
    ({model:'可用',user:'手动',absent:'未列出',unknown:'未知'} as const)[status]
  return <details className="tg-weread">
    <summary className="tg-tool"><b>微信读书</b>
      <span className="tg-state-pair">Skill {skill} · API {configured===undefined?'未知':configured?'已设':'未设'}</span>
    </summary>
    <div className="tg-reader-settings">
      <div className="row spread wrapRow">
        <span role="status">{!check?'宿主未提供检查':!status?'未检查':status==='loading'?'检查中…':skillLabels[status]}</span>
        {check&&<button type="button" className="quiet" disabled={status==='loading'} onClick={inspect}>
          {status==='loading'?'正在检查…':'检查 Skill'}
        </button>}
      </div>
      <div className="row spread"><span>工作台 API</span>
        <span>{configured===undefined?'未知':configured?'检测到密钥':'未检测到密钥'}</span>
      </div>
      <small><a href={weReadGuide} target="_blank" rel="noopener noreferrer">微信读书官方配置</a> · 安装 Skill</small>
      <code className="tg-install">{weReadInstall}</code>
      <small>在官方页面获取密钥，在本机设置 <code>WEREAD_API_KEY</code> 后重启 DSH。检查 Skill 只核对会话目录，不读取书架。</small>
      <button type="button" onClick={suggest}>选用微信读书配置预设</button>
    </div>
  </details>
}

const states={available:'已找到',configured:'已配置',missing:'未找到',invalid:'需检查'}

export function toolStatus(tool?:ToolChoice){
  if(!tool)return '未知'
  if(tool.issue)return ({runtime:'缺少程序',models:'缺少模型',languages:'缺少语言包'} as const)[tool.issue]
  return tool.id==='api'&&tool.state==='missing'?'待设置':states[tool.state]??'需检查'
}

const icons={
  ocr:'M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m13-5v4a1 1 0 0 1-1 1h-4M7 9h10M7 12h7M7 15h10',
  review:'M12 4H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M9 16l1-4 9-9a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2l-9 9L9 16zm8-11 3 3',
  layout:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm-2 6h18M10 9v12',
}
function Group({icon,title,children}:{icon:keyof typeof icons,title:string,children:React.ReactNode}){
  return <section className="tg-group" aria-label={title}>
    <h3><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
      strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"><path d={icons[icon]}/></svg>{title}</h3>
    {children}
  </section>
}
function Status({tool}:{tool?:ToolChoice}){
  return <span className="tg-state" data-state={tool?.state??'unknown'}>{toolStatus(tool)}</span>
}

export function ToolGroups({info,session,settings,controls}:{
  info?:ToolsSnapshot,session?:SessionAccess,settings:React.ReactNode,controls:ToolControls
}){
  const panel=useRef<HTMLDetailsElement>(null)
  const [selected,select]=useState<Check[]>([])
  function suggest(checks:Check[]){
    if(!panel.current)return
    select([...checks])
    panel.current.open=true
    panel.current.querySelector('summary')?.focus({preventScroll:true})
    panel.current.scrollIntoView({block:'start'})
  }
  const find=(id:ToolChoice['id'])=>info?.items.find(item=>item.id===id)
  const prompt=(name:string,...checks:Check[])=><button type="button" className="quiet tg-suggest"
    onClick={()=>suggest(checks)}>选用{name}配置预设</button>
  function installation(t?:ToolChoice){
    return t&&<Installation key={JSON.stringify([t.index,t.choices])} item={t} controls={controls}/>
  }
  function local(id:LocalTool,name:string){
    const t=find(id)
    return <details className="tg-local" data-tool={id}>
      <summary className="tg-tool"><b>{name}</b><Status tool={t}/></summary>
      <div className="tool-settings">
        {installation(t)}
        {(id==='paddle'||id==='tesseract')&&<small>导入 PDF 后在「本地识别器」中选用，按行识别文字。</small>}
        {id==='acrobat'&&<small>从{name}导出带批注的 PDF，在「审校」中上传。</small>}
        {id==='zotero'&&<small>这里只检测桌面程序。到「审校」选择 Zotero，主动搜索本机文库并选择附件后可预览批注。也可上传导出的批注 PDF。</small>}
        {prompt(name,id)}
      </div>
    </details>
  }
  const cli=find('mineru'),api=find('api')
  const mineru=api?.state==='invalid'||api?.state==='configured'?api:cli
  const header=<><b>本地部署 MinerU</b><Status tool={mineru}/></>
  return <>
    <div className="tg-setup">
      <ToolPrompts {...{session,panel,selected,select}}/>
      <CreatorPrompt session={session}/>
    </div>
    <Group icon="ocr" title="OCR 工具">
      {settings?<details className="tg-mineru">
        <summary className="tg-tool">{header}</summary>
        <div className="tool-settings">
          <strong>本机命令行 · {toolStatus(cli)}</strong>
          {installation(cli)}
          <strong>本机服务 · {toolStatus(api)}</strong>
          {settings}
          {prompt('本地 MinerU','mineru')}
        </div>
      </details>:<div className="tg-tool">{header}</div>}
      <details className="tg-local" data-tool="online">
        <summary className="tg-tool"><b>在线 MinerU</b><span className="tg-state" data-state="reserved" aria-label="暂未直连">—</span></summary>
        <div className="tool-settings"><small>可在会话中配置。工作台不直接上传文档。</small>{prompt('在线 MinerU','online')}</div>
      </details>
      {local('paddle','PaddleOCR')}{local('tesseract','Tesseract')}
    </Group>
    <Group icon="review" title="审阅与批注">
      {session&&<details className="tg-local" data-tool="pdf">
        <summary className="tg-tool"><b>批注 PDF</b><span className="tg-state" data-state="available">可上传</span></summary>
        <div className="tool-settings">
          <small>在「审校」上传带批注的 PDF，使用本机 Python 读取。</small>
          {prompt('批注 PDF','pdf','python')}
        </div>
      </details>}
      <WeRead configured={info?.wereadConfigured} check={session?.weReadSkill} suggest={()=>suggest(readingTools)}/>
      {local('acrobat','Adobe Acrobat')}{local('zotero','Zotero')}
    </Group>
    <Group icon="layout" title="排版与运行环境">
      {local('tex','TeX Live')}{local('python','Python')}
    </Group>
  </>
}
