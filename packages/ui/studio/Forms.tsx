import React,{useRef,useState} from 'react'
import {builtins,maxStudioText,profile,type Design,type Download,type Profile,type StudioJob,type StudioList} from '../../contracts/studio.ts'
import {Changed} from './Changes.tsx'
import {saveAs} from './transfer.ts'

export type Starter={edition?:string,text?:string,title?:string}

export function Presets({data,disabled,settings,apply,save,notify,label,modified}:{
  data:StudioList,disabled:boolean,settings:Profile,apply:(settings:Profile,key:string,keep:boolean)=>void,
  save:(name:string)=>Promise<boolean>,notify:(message:string)=>void,label:string,modified:boolean
}) {
  const [open,setOpen]=useState(false)
  const [name,setName]=useState('')
  const [scope,selectScope]=useState<'全部'|'仅规则'|'仅版式'>('全部')
  const [hint,describe]=useState('')
  function adopt(next:Profile,key:string,keep:boolean,from:string){
    const mixed=scope==='仅规则'?{...next,layout:settings.layout}:
      scope==='仅版式'?{...next,rules:settings.rules}:next
    apply(mixed,scope==='全部'?key:'local',keep)
    describe(scope==='全部'?'':from+(scope==='仅规则'?' · 已套用规则，保留当前版式与封面。':' · 已套用版式与封面，保留当前规则。'))
  }
  const file=useRef<HTMLInputElement>(null)
  const choose=(key:string)=>{
    if(key.startsWith('base-')){
      const chosen=builtins[Number(key.slice(5))]
      adopt(chosen.settings,key,true,chosen.name)
    }else {
      const entry=data.presets.find(p=>p.id===key)
      if(entry)adopt(entry.settings,key,false,entry.name+' · v'+entry.revision)
    }
  }
  async function read(f:File) {
    try {
      if(f.size>200000)throw Error()
      const value=JSON.parse((await f.text()).replace(/^\uFEFF/u,''))
      const result=profile.safeParse(value?.version==='studio.v1'?value.settings:value)
      if(!result.success)throw Error()
      adopt(result.data,'local',false,'导入预设')
      setName(f.name.replace(/\.json$/i,'').slice(0,40))
      setOpen(false)
    } catch {notify('无法使用此预设。请选择工作台导出的预设或排版记录 JSON。')}
  }
  return <div className="s-presets">
    <div className="s-between s-scope">
      <span>预设方案</span>
      <div role="group" aria-label="套用范围">
        {(['全部','仅规则','仅版式'] as const).map(v=><button key={v} aria-pressed={scope===v}
          onClick={()=>{describe('');selectScope(v)}}>{v}</button>)}
      </div>
    </div>
    <div className="s-presetline">
      <label>
        <select aria-label="预设方案" value={scope==='全部'?label:''} disabled={disabled} onChange={e=>choose(e.target.value)}>
          {scope!=='全部'?<option disabled value="">{scope==='仅规则'?'选择规则来源':'选择版式来源'}</option>:
            label==='local'?<option disabled value="local">自定义方案</option>:null}
          <optgroup label="内置 · 保留当前人名表">
            {builtins.map((b,i)=><option key={i} value={'base-'+i}>{b.name}{label==='base-'+i&&modified?' · 已调整':''}</option>)}
          </optgroup>
          {data.presets.length>0&&<optgroup label="已保存 · 含人名表">
            {data.presets.map(p=><option key={p.id} value={p.id}>{p.name} · v{p.revision}{p.id===label&&modified?' · 已调整':''}</option>)}
          </optgroup>}
        </select>
      </label>
      <button disabled={disabled} onClick={()=>setOpen(!open)}>{open?'收起':'保存预设'}</button>
    </div>
    {hint&&!modified&&<small className="s-which" role="status">{hint}</small>}
    {open&&<div className="s-save">
      <div className="s-between"><b>保存规则和版式</b><button className="s-link" onClick={()=>file.current?.click()}>导入 JSON</button></div>
      <input hidden type="file" accept="application/json,.json" ref={file} onChange={e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value=''
        if(file)void read(file)
      }}/>
      <label>预设名称<input aria-label="预设名称" value={name} maxLength={40} placeholder="例如，读书会校样" onChange={e=>setName(e.target.value)}/></label>
      <small>同名保存为新版本。包含人名和补充规则，不含正文、封面原图和输出格式。</small>
      <div className="s-between">
        <button disabled={disabled} onClick={()=>{
          if(!profile.safeParse(settings).success){notify('请先检查规则与排版参数。');return}
          saveAs(new Blob([JSON.stringify(settings,null,2)],{type:'application/json'}),(name.trim()||'规则与版式')+'.json')
        }}>导出 JSON</button>
        <button className="primary" disabled={disabled||!name.trim()} onClick={async()=>{
          if(await save(name.trim())){setOpen(false);selectScope('全部');describe('')}
        }}>确认保存</button>
      </div>
    </div>}
  </div>
}

export function SourceControls({value,change,clear,choose,info}:{
  value:Design,change:(d:Partial<Design>)=>void,clear:()=>void,choose?:()=>void,info?:string
}){
  return <div className="s-form">
    <div className="s-between">
      <b>稿件信息</b>
      {choose&&<button className="s-link" onClick={choose}>从 PDF 导入 →</button>}
    </div>
    <label>书名<input value={value.title} placeholder="输入书名" maxLength={160} onChange={e=>change({title:e.target.value})}/></label>
    <div className="s-pair">
      <label>作者<input value={value.author} maxLength={160} onChange={e=>change({author:e.target.value})} placeholder="选填"/></label>
      <label>系列<input value={value.series} maxLength={50} onChange={e=>change({series:e.target.value})} placeholder="选填"/></label>
    </div>
    <label>副标题<input value={value.subtitle} maxLength={160} onChange={e=>change({subtitle:e.target.value})} placeholder="选填"/></label>
    {value.source.kind==='text'?<div className="s-cut">
      <div className="s-between"><h3>试排正文</h3><button className="s-link" onClick={clear}>新建空白稿</button></div>
      <textarea rows={8} aria-label="试排正文" maxLength={maxStudioText} value={value.source.text}
        placeholder={'# 章节名\n\n正文每段一行。\n\n> 引用的文字'}
        onChange={e=>change({source:{kind:'text',text:e.target.value}})}/>
      <small>每行一段，用 # 标章节、## 标小节、&gt; 标引文。代码块前后各放一行 ~~~。</small>
      <small>行内公式用 $x^2$，独立公式用 $$x^2$$。只支持数学表达式，不能加载宏包。</small>
      <small>{value.source.text.length.toLocaleString('zh-CN')} / {maxStudioText.toLocaleString('zh-CN')}　·　只改动这份副本</small>
    </div>:<div className="s-notice">
      <b>{info||'复用已完成的 PDF 转换'}</b>
      <p>生成时使用完整章节和插图，不重复 OCR。可在封面和排版中调整样式。</p>
      <button className="s-link" onClick={clear}>改用自填文字</button>
    </div>}
  </div>
}

const states={interrupted:'已中断',failed:'未完成',running:'排版中',done:'已生成',cancelled:'已取消'}
export function Recents({data,open,demo,close}:{
  data:StudioList,open:(id:string)=>void,demo:()=>void,close:()=>void
}){
  return <div className="s-recents">
    <div className="s-between"><h2>试排记录</h2><button className="quiet" onClick={close}>关闭</button></div>
    <small>打开记录会恢复对应的稿件和配置。重新生成时保留上一份试样。</small>
    <button onClick={demo}>打开《潮汐与星图》示例</button>
    {!data.jobs.length&&<p>还没有生成记录。</p>}
    {data.jobs.map(j=><button key={j.id} className="s-row" onClick={()=>open(j.id)}>
      <span>{j.title}<small>{new Date(j.updated).toLocaleString('zh-CN',{hour12:false})}</small></span>
      <small>{states[j.state]} ›</small>
    </button>)}
  </div>
}

const filenames:Record<Download,string>={pdf:'下载 PDF',epub:'下载 EPUB',tex:'TeX 源码',cover:'下载封面',report:'排版记录'}
export function Results({job,download,disabled,edit}:{
  job:StudioJob,download:(type:Download)=>void,disabled:boolean,edit:()=>void
}){
  const {result,stats}=job
  const noPdf=['pdf','all'].includes(job.input.format)&&!result?.files.pdf
  return <div className="s-results">
    <div className="s-between">
      <h2>{job.state==='done'?(noPdf?'已保留源码，PDF 未生成':'试样已生成'):states[job.state]}</h2>
      <button className="s-link" disabled={disabled} onClick={edit}>再试一版</button>
    </div>
    {job.error&&<p role="alert">{job.error}</p>}
    {result&&<>
      <small>{job.input.title}{result.pages?' · PDF 共 '+result.pages+' 页':''} · 待校对</small>
      <div className="s-pair">
        {(Object.keys(filenames) as Download[]).map(k=>result.files[k]?
          <button className={k==='epub'||k==='pdf'?'primary':''} key={k} disabled={disabled} onClick={()=>download(k)}>{filenames[k]}</button>:null)}
        <button disabled={disabled} onClick={()=>saveAs(new Blob([JSON.stringify(job.input.settings,null,2)],
          {type:'application/json'}),job.input.title+'-预设.json')}>导出预设</button>
      </div>
      <small>预设和排版记录包含人名表与补充规则，分享前请核对内容。</small>
      {result.issues.map((issue,i)=><p key={i} className="s-low">{issue}</p>)}
      <div className="s-summary">
        <b>{stats.changed} 段或单元格改动 · {stats.replaced} 次姓名转换</b>
        <small>保留 {stats.protectedCount} 处受保护内容。</small>
        {!!stats.missing.length&&<p>待核实　{stats.missing.join('、')}</p>}
        {!!stats.examples.length&&<details>
          <summary>查看改动样例</summary>
          {stats.examples.map((row,i)=><Changed key={i} {...row}/>)}
        </details>}
      </div>
    </>}
    <small>每次生成都保存在本机，可从试排记录重新下载。</small>
  </div>
}
