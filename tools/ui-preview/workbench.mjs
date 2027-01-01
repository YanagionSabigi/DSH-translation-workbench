// Offline browser harness. Render the shipped session path, with an isolated book store.
// Only the host boundary (session metadata, draft inbox and tool scan) is simulated.
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {previewPage} from '../../packages/core/flow/bundled.ts'
import {PublicationService} from '../../packages/core/publication.ts'

export const title='灯塔与潮汐'
const original='The tide rose. A boat entered the harbour.\n\nThe gulls returned to Grey Cape.'
const notes=[
  {id:'r1',target_id:'s1',location:'第一章 · 第 2 段',before:'潮水退了。',proposal:'潮水涨了。',
    context:'潮水退了。一艘小船驶进港湾。',comment:'这里是涨潮还是退潮？',evidence:'The tide rose.',rationale:'rose 表示水位上升，与小船进港的情景相符。'},
  {id:'r2',target_id:'s2',location:'第一章 · 第 3 段',before:'海鸥飞回灰色海岬。',proposal:'海鸥飞回灰岬。',
    context:'海鸥飞回灰色海岬。',comment:'统一地名。',evidence:'Grey Cape',rationale:'沿用本章第一次出现的地名。'},
]
const candidates=[
  {source:'Grey Cape',target:'灰色海岬',kind:'name',location:'第一章 · 第 3 段',context:'The gulls returned to Grey Cape.'},
  {source:'harbour',target:'港湾',kind:'term',location:'第一章 · 第 2 段',context:'A boat entered the harbour.'},
  {source:'ebb tide',target:'落潮',kind:'term',location:'第二章 · 第 5 段',note:'与涨潮相对'},
  {source:'tidal range',target:'潮差',kind:'term',location:'第二章 · 第 9 段',note:'相邻高低潮之间的水位差'},
  {source:'lightkeeper',target:'守塔人',kind:'term',location:'第三章 · 第 1 段'},
]
export const termName='海岸术语表.json'
export async function sample(mode='quick',getPaper){
  const root=resolve('.local','ui-fixtures')
  mkdirSync(root,{recursive:true})
  const dir=mkdtempSync(join(root,'book-')),cwd=join(dir,'样例书房')
  mkdirSync(cwd)
  const pub=new PublicationService(join(dir,'store'),resolve('workers/pdf_epub.py'),{live:false},undefined,cwd,getPaper??(async()=>{throw Error('离线预览不连接论文服务。')}))
  try{
    const id=randomUUID()
    const {revision}=await pub.books.dispatch({type:'flow.v1',command:'create',mode,id,input:{kind:'text',title,text:original}})
    const source={kind:'book',id,revision}
    const project=join(cwd,'翻译项目',title),terms=join(project,'本项目术语表')
    const chat=join(project,'工作文件','会话稿')
    const fileOrder=['术语表.json'] // The service creates this before the authored sample files.
    const save=(folder,name,data)=>{
      fileOrder.push(name)
      mkdirSync(folder,{recursive:true})
      writeFileSync(join(folder,name),typeof data==='string'?data:JSON.stringify(data,null,2))
    }
    save(terms,termName,{candidates})
    save(join(chat,'第一版'),'初译.md','# 灯塔与潮汐\n\n潮水退了。一艘小船驶进港湾。\n\n海鸥飞回灰色海岬。')
    save(join(chat,'第二版'),'校润.md','# 灯塔与潮汐\n\n潮水涨了。一艘小船驶进港湾。\n\n海鸥飞回灰岬。')
    save(join(chat,'审校'),'审校建议.json',{basis:'初译.md',items:notes})
    save(join(chat,'校验'),'核查清单.json',{items:[
      {id:'eq1',kind:'formula',page:14,quote:'T = 2π √(l / 9)',reason:'式末字符可能是重力加速度 g。',suggestion:'对照扫描页和本章符号表。'},
      {id:'im1',kind:'image',page:17,reason:'页角标志在多页重复。',suggestion:'对照图注后判断是否移除。'},
      {id:'im2',kind:'image',page:18,reason:'潮汐曲线图带独立图注。',suspect:false},
    ]})
    save(join(project,'工作文件','封面'),'封面样例.svg',readFileSync('tests/fixtures/clock-cover.svg','utf8'))
    const materials=action=>pub.materials({type:'book-material.v1',source,action})
    const list=()=>materials({command:'list'}).items
    const round=(file,operation={kind:'open'})=>materials({command:'round',key:file.key,operation})
    const file=group=>list().find(m=>m.group===group)
    return {pub,mode,source,dir,cwd,terms,chat,project,fileOrder,list,round,term:file('terms'),review:file('review')}
  }catch(e){await pub.close();throw e}
}

export function publish(b){
  const vote=b.round(b.term,{kind:'choose',token:b.round(b.term).token,id:'t1',choice:{mode:'edit',text:'灰岬'}})
  b.published=b.round(b.term,{kind:'publish',token:vote.token}).published
}

export function prepareQuestions(b,terms=true){
  const file=terms?b.term:b.review
  let s=b.round(file)
  const ids=terms?['t1','t2']:['r1','r2']
  const questions=terms?['这里是固定地名，能不能译得简短些？','这里强调的是港口还是自然水域？']:
    ['涨潮能不能说得更自然一点？','这里的地名应该沿用词表吗？']
  for(const [i,id] of ids.entries())
    s=b.round(file,{kind:'choose',id,token:s.token,choice:{mode:'ask',comment:questions[i]}})
  const {waiting}=b.round(file,{kind:'request',token:s.token})
  const output=join(b.cwd,waiting.output)
  const {request_id}=JSON.parse(readFileSync(join(dirname(output),'我的意见.json'),'utf8'))
  const proposals=terms?['灰岬','港口']:['涨潮了。','海鸥飞回灰岬。']
  const reasons=terms?['这里是已命名的地标。保留“灰”和“岬”，与后文地图一致。','原文写到船只进港，这里指停泊区域。']:
    ['原文是水位上升，短句与下一句的节奏更接近。','这里和前文指同一处地标，沿用词表。']
  b.reply=(n=2,word=proposals[0])=>writeFileSync(output,JSON.stringify({request_id,
    items:ids.slice(0,n).map((id,i)=>({id,proposal:i?proposals[i]:word,rationale:reasons[i]}))}))
  b.ticket=waiting.ticket
}

export const scanTitle='海岸观测手册.pdf',cacheTitle='旧版航海笔记'
const sampleTime=Date.parse('2026-12-01T01:30:00Z')
// Only the screenshot transport substitutes sample edition labels. File identity,
// request IDs, wall clocks and the regular interaction environment stay real.
function snapshotLabels(){
  const aliases=new Map()
  return (field,value)=>{
    if(typeof value!=='string'||!['path','name','edition','guide'].includes(field))return value
    return value.replace(/-\d{8}-\d{6}-([0-9a-f]{6,8})(?=[./]|$)/g,(stamp,suffix)=>{
      if(!aliases.has(stamp))aliases.set(stamp,'-20261201-093100-'+(aliases.size+1).toString(16).padStart(suffix.length,'0'))
      return aliases.get(stamp)
    })
  }
}
function scanFile(state){
  const pages=48,size=6700302
  return {id:randomUUID(),state,intent:'quick',name:scanTitle,updated:sampleTime,received:size,size,
    progress:state==='running'?{status:'progress',stage:'ocr',done:16,total:pages}:undefined,
    sha256:'0'.repeat(64),inspection:state==='ready'?{status:'ready',pages,title:'海岸观测手册',
      routes:Array(pages).fill('ocr'),engines:[],ocrAvailable:false}:undefined}
}

async function bundle(){
  const {outputFiles}=await build({bundle:true,platform:'browser',write:false,target:'es2022',
    define:{'process.env.NODE_ENV':'"production"'},
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import React from 'react'
      import {createRoot} from 'react-dom/client'
      import {WorkbenchPanel} from './packages/ui/Panel.tsx'
      import {createClient} from './packages/adapters/dsh/bridge.ts'
      import {emptyReview} from './packages/ui/flow/ReviewPanel.tsx'
      if(window.__task5WereadScope!==undefined){
        emptyReview.wereadScope=window.__task5WereadScope
        delete window.__task5WereadScope
      }
      const draft=(text,mode)=>{
        const inbox=document.getElementById('chat')
        if(inbox.value&&mode==='keep')return 'preserved'
        inbox.value=mode==='append'&&inbox.value?inbox.value+'\\n'+text:text
        return 'applied'
      }
      const client=createClient(window.rpc,{id:'offline',draft})
      sessionStorage.setItem('dwt:guided','yes')
      const root=createRoot(document.getElementById('main'))
      window.showPreviewSession=id=>root.render(<WorkbenchPanel client={client} sessionId={id} active/>)
      window.showPreviewSession('offline')
    `}})
  return outputFiles[0].text
}

export async function renderer(){
  const script=await bundle(),browser=await chromium.launch({headless:true})
  async function mount(book,{width=960,height=980,before,after,pdfState,indexed=false,snapshot=false,zotero,wereadScope}={}){
    const {pub,source,fileOrder}=book
    const labels=snapshot?snapshotLabels():undefined
    const editions=new Map()
    if(pdfState){
      const pdf=scanFile(pdfState)
      editions.set(pdf.id,pdf)
    }
    const cache={key:'b'.repeat(64),title:cacheTitle,kind:'cache',variant:'源文件',updated:sampleTime}
    const page=await browser.newPage({viewport:{width,height},locale:'zh-CN',timezoneId:'Asia/Shanghai',
      deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'})
    if(wereadScope!==undefined)await page.addInitScript(value=>{window.__task5WereadScope=value},wereadScope)
    const errors=[],requests=[]
    page.setDefaultTimeout(10000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
    const origin='https://workbench.invalid/'
    // Serve the single document from memory. There is no server, login or live DSH.
    await page.route('**/*',route=>{
      if(route.request().url()!==origin){
        errors.push('External resource blocked '+route.request().url())
        return route.abort()
      }
      return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="zh-CN">
        <meta name="viewport" content="width=device-width,initial-scale=1"><style>
        html,body,#main{margin:0;width:100%;height:100%}#chat{position:fixed;left:-1000px;top:0}
        </style><main id="main"></main><textarea id="chat" aria-label="离线会话草稿"></textarea></html>`})
    })
    async function dispatch(q){
      if(q.type==='catalog')return {projects:[],capabilities:{executor:'offline',translation:'unavailable'}}
      if(q.type==='template-preview.v1')return previewPage(q.key)
      if(q.type==='paper.v1')return pub.paper(q,'preview-session')
      if(q.type==='workshop.v1')return pub.workshop(q)
      if(q.type==='workspace.v1')return {path:'样例书房',name:'样例书房',model:'离线预览',provider:'fixture',live:false,books:indexed?[cache]:[]}
      if(q.type==='tools.v1'&&q.command==='scan')return {items:[],canSave:false}
      if(q.type==='update.v1')return {enabled:false,phase:'idle'}
      if(q.type==='flow.v1'&&(q.command==='list'||q.command==='archive'||q.command==='open'&&q.id===source.id)){
        const data=await pub.books.dispatch(q)
        return snapshot&&q.command==='list'?data.map(f=>({...f,updated:sampleTime+60000})):data
      }
      if(q.type==='publication.v1'){
        if(q.command==='list')return editions.size?[...editions.values()]:pub.dispatch(q)
        const pdf=editions.get(q.id)
        if(q.command==='inspect'&&!pdf){
          const saved=pub.dispatch({...q,command:'get'})
          if(saved.paper){
            const next={...saved,...scanFile('ready'),name:saved.name,id:q.id}
            editions.set(q.id,next)
            return next
          }
        }
        if(q.command==='get')return pdf??pub.dispatch(q)
        if(q.command==='reopen'&&pdf){
          const next={...scanFile('ready'),id:q.newId,parent:pdf.id,rescan:q.rescan,intent:q.intent??pdf.intent}
          editions.set(next.id,next)
          return next
        }
        if(q.command==='start'&&pdf?.rescan)throw Error('离线预览暂不启动 OCR。')
      }
      // Synthetic PDF and cache entry points share the same isolated book contents.
      const previewPdf=editions.get(q.source?.id)
      if((q.type==='book-material.v1'||q.type==='book-draft.v1')&&q.source&&
        (previewPdf||(indexed&&q.source.id===cache.key)))q={...q,source}
      if(q.source?.id===source.id){
        if(q.type==='book-material.v1'&&q.action.command==='list'&&snapshot){
          const data=pub.materials(q)
          // Files written in the same millisecond can otherwise sort differently across machines.
          const rank=({name})=>fileOrder.includes(name)?fileOrder.indexOf(name):fileOrder.length
          const sorted=data.items.toSorted((a,b)=>rank(b)-rank(a)||a.name.localeCompare(b.name,'zh-CN'))
          return {...data,items:sorted.map((item,i)=>({...item,updated:sampleTime-60000*i}))}
        }
        if(q.type==='book-material.v1'&&q.action.command==='zotero'&&zotero)return zotero(q)
        if(q.type==='book-material.v1'&&['list','round','read','reference','pdf_notes','visual_sources','visual','visual_progress','visual_signal',
          'begin','append','finish','cancel'].includes(q.action.command))return pub.materials(q)
        if(q.type==='book-draft.v1'){
          const files=await pub.prepareDraft(q)
          return previewPdf?{...files,input:files.project+'/源文件/'+previewPdf.name}:files
        }
      }
      const problem='Unsupported preview operation '+q.type+' '+(q.command??q.action?.command??'')
      errors.push(problem)
      throw Error(problem)
    }
    await page.exposeFunction('rpc',async raw=>{
      try{
        const {body:q,session}=JSON.parse(raw)
        if(session!=='offline')throw Error('Unknown preview session')
        requests.push(q)
        await before?.(q)
        const data=await dispatch(q)
        await after?.(q,data)
        return {ok:true,value:JSON.stringify({ok:true,data},labels)}
      }catch(e){return {ok:true,value:JSON.stringify({ok:false,message:e.message})}}
    })
    await page.goto(origin)
    await page.addScriptTag({content:script})
    const button=name=>page.getByRole('button',{name,exact:true})
    const click=name=>button(name).click()
    const label=name=>page.getByLabel(name,{exact:true})
    const openBook=async()=>{
      await page.locator('.q-projects button').filter({hasText:title}).first().click()
      await label(book.mode==='reflow'?'会话任务':'翻译任务').waitFor()
    }
    const chat=page.locator('#chat')
    const ready=async()=>{
      await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
      if(errors.length)throw Error(errors.join('\n'))
    }
    return {page,errors,requests,button,click,label,openBook,chat,ready}
  }
  return {mount,close:()=>browser.close()}
}
