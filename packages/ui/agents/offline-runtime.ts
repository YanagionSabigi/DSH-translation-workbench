import type {Reading,ReadingRow} from '../../contracts/model.ts'
import type {Feedback,Span} from '../../contracts/index.ts'

/** Serialized into the offline document. Keep self-contained, with no host, storage or network calls. */
export function offlineRuntime(){
  type Entry=Feedback['entries'][number]
  const el=(id:string)=>document.getElementById(id)!
  const input=(id:string)=>el(id) as HTMLInputElement
  const button=(id:string)=>el(id) as HTMLButtonElement
  const tell=(message:string)=>{el('message').textContent=message}
  const page:Reading=JSON.parse(el('reading-data').textContent!)
  const {project_id,document_id,package_id,material_hash,base_revision,rows}=page
  const identity={project_id,document_id,package_id,material_hash,base_revision}
  const add=(parent:HTMLElement,tag:string,text='')=>{
    const child=document.createElement(tag)
    child.textContent=text;parent.append(child);return child
  }
  const quote=(spans:Span[])=>spans.map(x=>x.exact).join(' … ')
  const body=input('thought'), reader=input('reader'),suggestion=input('replacement')
  let spans:Span[]=[],entries:Entry[]=[],editing='',id=''
  const changed=()=>{id='';tell('改动只在当前页面。请下载草稿留存，或下载正式反馈交回。')}
  function setChoice(value:Span[],entry?:Entry){
    if(value.length&&(body.value||suggestion.value||editing)){
      tell('请先加入当前反馈，或取消本条编辑。');return
    }
    spans=value
    editing=entry?.entry_id??''
    body.value=entry?.body??''
    suggestion.value=entry?.suggestion??''
    const replaceable=spans.length===1&&spans[0].text_layer==='target'
    el('replace-field').hidden=!replaceable
    body.disabled=!spans.length
    button('add').disabled=!spans.length
    button('add').textContent=entry?'保存本条':'加入反馈'
    el('quote').textContent=quote(spans)||'在左侧或上方划选文字，也可直接点整段批注。'
    el('where').textContent=spans.length?'第 '+spans.map(x=>rows.find(s=>s.segment_id===x.segment_id)!.number).join('、')+
      ' 段 · '+(spans[0].text_layer==='source'?'原文':'译文'):'未选择'
    if(value.length){
      tell('选区已记录。写下你的阅读想法，再点“'+button('add').textContent+'”。')
      if(innerWidth<840)el('editor').scrollIntoView({block:'start'})
    }
  }
  function mark(s:ReadingRow,layer:Span['text_layer'],from:number,to:number):Span{
    const source=layer==='source',value=source?s.source_text:s.target_text
    const left=value.slice(0,from), exact=value.slice(from,to), right=value.slice(to)
    if(!left.isWellFormed()||!right.isWellFormed()||!exact.trim())throw Error()
    const start=[...left].length
    return {segment_id:s.segment_id,source_version:s.source_version,layer_version:source?s.source_version:s.target_version,
      text_layer:layer,start,end:start+[...exact].length,exact,prefix:[...left].slice(-16).join(''),suffix:[...right].slice(0,16).join('')}
  }
  function capture(){
    const selection=document.getSelection()
    if(!selection?.rangeCount||selection.isCollapsed)return
    const range=selection.getRangeAt(0)
    const block=(node:Node)=>(node instanceof Element?node:node.parentElement)?.closest<HTMLElement>('[data-layer]')
    const first=block(range.startContainer),last=block(range.endContainer)
    if(!first||!last||first.dataset.layer!==last.dataset.layer){
      tell('请在同一种文字中开始和结束选区，例如从一段译文划到下一段译文。');return
    }
    const layer=first.dataset.layer as Span['text_layer']
    const prefix=range.cloneRange(),suffix=range.cloneRange()
    prefix.selectNodeContents(first);prefix.setEnd(range.startContainer,range.startOffset)
    suffix.selectNodeContents(last);suffix.setEnd(range.endContainer,range.endOffset)
    const a=Number(first.dataset.index),b=Number(last.dataset.index)
    if(b-a>=5){tell('每条批注最多跨 5 段，请分开划选。');return}
    try{
      const parts=rows.slice(a,b+1).flatMap((s,i)=>{
        const v=layer==='source'?s.source_text:s.target_text
        const from=i===0?prefix.toString().length:0,to=i+a===b?suffix.toString().length:v.length
        return from<to&&v.slice(from,to).trim()?[mark(s,layer,from,to)]:[]
      })
      if(!parts.length)throw Error()
      setChoice(parts)
    }catch{tell('请重新选择完整文字。')}
  }
  for(const [i,s] of rows.entries()){
    const a=add(el('pages'),'article')
    add(a,'h2','第 '+String(s.number).padStart(2,'0')+' 段')
    for(const layer of ['source','target'] as const){
      const title=layer==='source'?'原文':'译文'
      const label=add(a,'div')
      label.className='line'
      add(label,'small',title+' v'+(layer==='source'?s.source_version:s.target_version))
      const v=layer==='source'?s.source_text:s.target_text
      const select=add(label,'button','批注整段'+title)
      select.onclick=()=>setChoice([mark(s,layer,0,v.length)])
      const p=add(a,'p',v)
      p.dataset.layer=layer;p.dataset.index=String(i);p.tabIndex=0
    }
  }
  for(const type of ['mouseup','keyup','touchend'])el('pages').addEventListener(type,capture)
  function render(){
    el('count').textContent=entries.length+' 条'
    el('list').replaceChildren()
    for(const e of entries){
      const row=add(el('list'),'section')
      add(row,'blockquote',quote(e.spans))
      add(row,'p',e.body)
      if(e.suggestion)add(row,'p','建议替换为　'+e.suggestion)
      add(row,'button','编辑本条').onclick=()=>setChoice(e.spans,e)
      add(row,'button','移除本条').onclick=()=>{
        if(!window.confirm('从当前草稿中移除本条反馈？'))return
        if(editing===e.entry_id)setChoice([])
        entries=entries.filter(k=>k!==e);render();changed()
      }
    }
  }
  button('clear').onclick=()=>{setChoice([]);tell('已清空当前选区，已加入的反馈仍保留。')}
  button('add').onclick=()=>{
    if(!spans.length||!body.value.trim()){tell('请选择文字并填写阅读想法。');return}
    if(!editing&&entries.length>=50){tell('每个反馈文件最多 50 条。请先下载当前内容。');return}
    const value={entry_id:editing||crypto.randomUUID(),spans,body:body.value,
      ...(suggestion.value.trim()?{suggestion:suggestion.value}:{})}
    if(editing)entries=entries.map(e=>e.entry_id===editing?value:e)
    else entries.push(value)
    setChoice([]);render();changed()
  }
  reader.oninput=changed
  function save(final:boolean){
    if(editing||body.value||suggestion.value){tell('还有未加入的意见，请先点“加入反馈”或“保存本条”。');return}
    if(!entries.length){tell('请先加入一条反馈。');return}
    if(final&&!reader.value.trim()){tell('正式反馈请填写读者署名，也可用化名。');return}
    id||=crypto.randomUUID()
    const data=JSON.stringify({schema:'dsh.feedback.v1',state:final?'submitted':'draft',submission_id:id,
      reader:reader.value,...identity,entries})
    if(data.length>180000){tell('本次反馈过大，请分成较少的条目再下载。');return}
    const object=URL.createObjectURL(new Blob([data],{type:'application/json'}))
    const a=document.createElement('a');a.href=object
    a.download=(final?'阅读反馈-':'阅读草稿-')+id.slice(0,8)+'.json'
    document.body.append(a);a.click();a.remove()
    setTimeout(()=>URL.revokeObjectURL(object),30000)
    tell('已请求下载'+(final?'正式反馈':'草稿')+'。请在浏览器中确认文件已保存。'+(final?'将该 JSON 交回工作台。':'草稿仅供自己恢复。'))
  }
  button('save').onclick=()=>save(false)
  button('submit').onclick=()=>save(true)
  input('restore').onchange=async()=>{
    const f=input('restore').files?.[0];input('restore').value=''
    if(!f)return
    try{
      if(f.size>800000)throw Error()
      const data=JSON.parse((await f.text()).replace(/^\uFEFF/u,''))
      const uuid=(s:unknown)=>typeof s==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s)
      if(data.schema!=='dsh.feedback.v1'||!['draft','submitted'].includes(data.state)||
          Object.entries(identity).some(([k,v])=>data[k]!==v)||!uuid(data.submission_id)||
          typeof data.reader!=='string'||data.reader.length>48||!Array.isArray(data.entries)||
          !data.entries.length||data.entries.length>50)throw Error()
      const keys=new Set<string>()
      const checked:Entry[]=data.entries.map((e:Entry)=>{
        if(!uuid(e.entry_id)||keys.has(e.entry_id)||!Array.isArray(e.spans)||!e.spans.length||e.spans.length>5||
            typeof e.body!=='string'||!e.body.trim()||e.body.length>2000||
            (e.suggestion!==undefined&&(typeof e.suggestion!=='string'||e.suggestion.length>12000||
              !e.suggestion.trim()||e.spans.length!==1||e.spans[0].text_layer!=='target')))throw Error()
        keys.add(e.entry_id)
        let last=-1
        const checkedSpans=e.spans.map(x=>{
          const row=rows.find(s=>s.segment_id===x.segment_id)
          if(!row||row.number<=last||!['source','target'].includes(x.text_layer)||
             !Number.isInteger(x.start)||!Number.isInteger(x.end)||x.start<0||x.start>=x.end)throw Error()
          last=row.number
          const chars=[...(x.text_layer==='source'?row.source_text:row.target_text)]
          const restored=mark(row,x.text_layer,chars.slice(0,x.start).join('').length,chars.slice(0,x.end).join('').length)
          if(Object.entries(restored).some(([k,v])=>x[k as keyof Span]!==v))throw Error()
          return restored
        })
        return {entry_id:e.entry_id,spans:checkedSpans,body:e.body,...(e.suggestion?{suggestion:e.suggestion}:{})}
      })
      if((entries.length||body.value||suggestion.value)&&!window.confirm('恢复文件会替换当前页面的意见，是否继续？'))return
      entries=checked;id=data.submission_id;reader.value=data.reader
      setChoice([]);render();tell('已读取 '+entries.length+' 条意见。修改后下载会生成新的提交编号。')
    }catch{tell('无法恢复。请选择由这份阅读页导出且选区有效的 JSON 文件。')}
  }
  setChoice([]);render()
}
