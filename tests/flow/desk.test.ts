import {setTimeout as wait} from 'node:timers/promises'
import type {BookModel} from '../../packages/core/flow/jobs.ts'
import type {StudioJob} from '../../packages/contracts/studio.ts'
import {editionDetails,type Card,type FlowView} from '../../packages/contracts/flow.ts'
import {historicalSelection} from '../../packages/core/flow/legacy-layout.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
import {mkdtempSync,renameSync,mkdirSync,existsSync,readdirSync,readFileSync,writeFileSync,symlinkSync,lstatSync} from 'node:fs'
import {basename,join,resolve} from 'node:path'
import {PublicationService} from '../../packages/core/publication.ts'
import {hash,fingerprint} from '../../packages/core/state.ts'
import type {RecentEdition} from '../../packages/contracts/publication.ts'

function temporary(){
  const tmp=resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  return mkdtempSync(join(tmp,'desk-'))
}
test('an uploading PDF keeps its intended path and progress when opening home or restarting',async t=>{
  const root=temporary()
  const start=()=>new PublicationService(root,resolve('workers/pdf_epub.py'))
  let service=start()
  t.after(()=>service.close())
  const pdf=(command:string,extra={})=>service.dispatch({type:'publication.v1',command,...extra})
  const id=uuid(),name='晨雾.pdf',text='%PDF-1.7 test'
  pdf('begin',{id,name,intent:'reflow',size:text.length,sha256:hash(text)})
  pdf('append',{id,data:Buffer.from(text.slice(0,8)).toString('base64'),offset:0})
  const list=()=>pdf('list') as RecentEdition[]
  assert.equal(list()[0].intent,'reflow')
  assert.equal(list()[0].received,8)
  assert.equal(list()[0].state,'uploading')
  await service.close()
  service=start()
  assert.equal(list()[0].state,'interrupted')
  assert.equal(list()[0].intent,'reflow')
  assert.equal(list()[0].id,id)
})
function shelf(t:{after:(cb:()=>Promise<void>)=>void}){
  const folder=temporary(),cwd=join(folder,'会话'),root=join(folder,'db')
  mkdirSync(cwd)
  const service=new PublicationService(root,resolve('workers/pdf_epub.py'),{live:false},undefined,cwd)
  t.after(()=>service.close())
  const pdf=(command:string,extra={})=>service.dispatch({type:'publication.v1',command,...extra})
  const book=async(id:string,input:object)=>service.books.dispatch({type:'flow.v1',command:'create',id,mode:'reflow',input}) as Promise<import('../../packages/contracts/flow.ts').FlowView>
  return {folder,cwd,root,pdf,book,service}
}
test('session workspace only creates a named book on import, preserves the PDF and separates same names',async t=>{
  const {cwd,service,pdf,book}=shelf(t)
  assert.deepEqual(service.index(),[])
  assert.deepEqual(readdirSync(cwd),[])
  const id=uuid(),name='流星.pdf',text='%PDF-1.7 text'
  const req={id,name,intent:'quick',size:text.length,sha256:hash(text)}
  pdf('begin',req)
  pdf('begin',req)
  const path=join(cwd,'翻译项目','流星')
  for(const part of ['源文件','工作文件','本项目术语表','成品'])assert.ok(existsSync(join(path,part)),part)
  assert.deepEqual(readdirSync(cwd),['翻译项目'])
  pdf('append',{id,data:Buffer.from(text).toString('base64'),offset:0})
  assert.equal(readFileSync(join(path,'源文件',name),'utf8'),text)
  const input={kind:'text',title:'流星',text:'A meteor.'}
  const key=uuid()
  const first=await book(key,input)
  const again=await book(key,input)
  assert.equal(again.cacheFolder,first.cacheFolder)
  const copy=join(cwd,'翻译项目','流星 (2)')
  assert.equal(first.cacheFolder,join(copy,'工作文件'))
  assert.equal(JSON.parse(readFileSync(join(copy,'工作文件','cache.json'),'utf8')).schema,'dsh.cache.v2')
  assert.ok(existsSync(join(copy,'本项目术语表','术语表.json')))
  assert.deepEqual(service.index(),[])
  assert.equal(readFileSync(join(path,'源文件',name),'utf8'),text)
})
test('a busy PDF worker leaves a second indexed book available until inspection can start',async t=>{
  const {cwd,service,pdf}=shelf(t)
  for(const title of ['A','B']){
    const dir=join(cwd,'翻译项目',title,'源文件')
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,title+'.pdf'),'%PDF-1.7 placeholder')
  }
  const [a,b]=service.index()
  const first={id:uuid(),intent:'quick',key:a.key}
  const second={id:uuid(),intent:'reflow',key:b.key}
  pdf('indexed',first)
  pdf('indexed',first)
  assert.throws(()=>pdf('indexed',second),/处理另一份/)
  assert.deepEqual(service.index(),[b])
  assert.equal((pdf('list') as RecentEdition[]).length,1)
  assert.equal(existsSync(join(cwd,'翻译项目',b.title,'工作文件')),false)
})

function stampFile(path:string){
  const stat=lstatSync(path,{bigint:true})
  return {bytes:Number(stat.size),mtime_ns:String(stat.mtimeNs)}
}
function chatInitial(cwd:string,project:string,input:string,edition:string,work=project+'/工作文件'){
  const dir=join(cwd,work,'会话稿',edition)
  mkdirSync(dir,{recursive:true})
  const cache=join(dir,'cache.json'),report=join(dir,'.初翻完成.json')
  writeFileSync(cache,JSON.stringify({items:[{source:'Sea.',target:'海。'}]}))
  const receipt={schema:'dsh.initial.v1',scope:'book',project,edition,input,
    source:stampFile(join(cwd,input)),cache:stampFile(cache),total:1,translated:1,preserved:0,pending:0}
  const save=(changes={})=>writeFileSync(report,JSON.stringify({...receipt,...changes}))
  return {cache,report,save}
}
test('initialComplete · indexed chat results need current whole-book evidence for this edition',t=>{
  const {cwd,service}=shelf(t)
  const project='翻译项目/晨雾',input=project+'/源文件/book.json'
  mkdirSync(join(cwd,project,'源文件'),{recursive:true})
  writeFileSync(join(cwd,input),'{"title":"晨雾"}')
  const first=chatInitial(cwd,project,input,'初翻-20261229-101101-000001')
  const complete=()=>!!service.index().find(b=>b.title==='晨雾')?.initialComplete
  assert.equal(complete(),false,'a chat cache alone does not prove full coverage')
  first.save()
  assert.equal(complete(),true)
  // Later requests may all be interrupted before writing a result. They
  // should not remove evidence of a completed initial translation.
  for(let i=0;i<18;i++)mkdirSync(join(cwd,project,'工作文件','会话稿','续译-20261229-101102-'+String(i).padStart(6,'0')))
  assert.equal(complete(),true)
  for(const change of [{scope:'trial'},{project:'翻译项目/另一册'},{edition:'续译-20261229-101101-000001'},
    {input:'../book.json'},{pending:1},{total:2},{translated:0,preserved:1}]){
    first.save(change)
    assert.equal(complete(),false,JSON.stringify(change))
  }
  first.save()
  writeFileSync(first.cache,'{}')
  assert.equal(complete(),false,'edited result')
  chatInitial(cwd,project,input,'试译-20261229-110101-000002').save()
  assert.equal(complete(),false,'trial output')
  const next=chatInitial(cwd,project,input,'续译-20261229-110101-000003')
  next.save()
  assert.equal(complete(),true)
  writeFileSync(join(cwd,input),'{"title":"晨雾（新版）"}')
  assert.equal(complete(),false,'a new input invalidates old evidence')
  writeFileSync(next.report,'{')
  assert.equal(complete(),false)
})
test('initialComplete · a session-only project keeps its own edition and cannot borrow a sibling receipt',t=>{
  const {cwd,service}=shelf(t)
  const project='翻译项目/孤岛',input=project+'/源文件/孤岛.pdf'
  mkdirSync(join(cwd,project,'源文件'),{recursive:true})
  writeFileSync(join(cwd,input),'%PDF-1.7 source')
  const name='初翻-20261229-102001-000001'
  chatInitial(cwd,project,input,name).save()
  chatInitial(cwd,project,input,'续译-20261229-102001-000002')
  renameSync(join(cwd,input),join(cwd,project,'源文件','手稿.bak'))
  const versions=service.index()
  assert.equal(versions.length,2)
  assert.equal(versions.find(v=>v.variant?.endsWith(name))?.initialComplete,true)
  assert.equal(versions.filter(v=>v.initialComplete).length,1)
})
test('initialComplete · session reports may offer sharing without approving native translation units',async t=>{
  const {cwd,service,pdf}=shelf(t)
  const flow=(q:object)=>service.books.dispatch({type:'flow.v1',...q})
  const cards=async()=>await flow({command:'list'}) as Card[]
  for(const mode of ['quick','reflow'] as const){
    const id=uuid()
    const book=await flow({command:'create',id,mode,input:{kind:'text',title:'钟声',text:'Clock.'}}) as FlowView
    const files=service.prepareDraft({type:'book-draft.v1',stage:'resume',source:{kind:'book',id,revision:book.revision}})
    assert.equal((await cards()).find(c=>c.id===id)?.initialComplete,false,'a draft is not a receipt')
    chatInitial(cwd,files.project,files.input,files.edition!,files.work).save()
    assert.equal((await cards()).find(c=>c.id===id)?.initialComplete,mode==='quick')
    const reopened=await flow({command:'open',id}) as FlowView
    assert.equal(reopened.ready,book.ready)
    assert.equal(reopened.revision,book.revision)
    assert.equal(reopened.initialComplete,false)
  }
  for(const intent of ['quick','reflow']){
    const id=uuid(),name='钟声原稿.pdf',text='%PDF-1.7 synthetic'
    pdf('begin',{id,name,intent,size:text.length,sha256:hash(text)})
    pdf('append',{id,data:Buffer.from(text).toString('base64'),offset:0})
    const local='翻译项目/钟声原稿'+(intent==='quick'?'':' (2)')
    chatInitial(cwd,local,local+'/源文件/'+name,'初翻-20261229-101101-000001').save()
    assert.equal(!!(pdf('list') as RecentEdition[]).find(r=>r.id===id)?.initialComplete,intent==='quick')
  }
})
test('home projects · the first publication counts without certifying a translation or following links',async t=>{
  const {cwd,service,pdf}=shelf(t)
  const flow=(q:object)=>service.books.dispatch({type:'flow.v1',...q})
  const list=async()=>await flow({command:'list'}) as Card[]
  for(const mode of ['quick','reflow'] as const){
    const id=uuid(),title=mode==='quick'?'春雷':'秋声'
    const created=await flow({command:'create',id,mode,input:{kind:'text',title,text:'Tide.'}}) as FlowView
    const dir=join(cwd,'翻译项目',title,'成品'),edition=join(dir,'排版-20261231-120000-abcdef')
    const card=async()=>(await list()).find(c=>c.id===id)!
    mkdirSync(edition)
    for(const folder of ['试译-20261230-123456-012abc','图片','assets','预览']){
      mkdirSync(join(dir,folder))
      writeFileSync(join(dir,folder,'sample-book.pdf'),'%PDF-1.6')
    }
    for(const file of ['封面.pdf','排版报告.pdf','preview.pdf','assets.zip','图片.zip','cache.json','封面.zip','校验.md'])
      writeFileSync(join(edition,file),'ignored')
    writeFileSync(join(edition,'空白.epub'),'')
    const outside=join(cwd,'外部')
    mkdirSync(outside,{recursive:true})
    writeFileSync(join(outside,'foreign.pdf'),'%PDF')
    symlinkSync(outside,join(dir,'越界'),'junction')
    assert.ok(!(await card()).hasProduct)
    const product=join(edition,mode==='quick'?'新书.PDF':'旧书.epub')
    writeFileSync(product,'synthetic')
    const done=await card()
    assert.equal(done.hasProduct,true)
    assert.equal(done.initialComplete,false)
    assert.equal(done.revision,created.revision)
    renameSync(product,product+'.tmp')
    assert.ok(!(await card()).hasProduct)
  }
  const id=uuid(),name='潮声.pdf',text='%PDF-1.7 synthetic'
  pdf('begin',{id,name,intent:'reflow',size:text.length,sha256:hash(text)})
  pdf('append',{id,data:Buffer.from(text).toString('base64'),offset:0})
  const row=()=> (pdf('list') as RecentEdition[]).find(r=>r.id===id)!
  assert.ok(!row().hasProduct)
  writeFileSync(join(cwd,'翻译项目','潮声','成品','潮声-LaTeX.zip'),'PK')
  assert.equal(row().hasProduct,true)
  assert.ok(!row().initialComplete)
  await flow({command:'archive',target:{kind:'pdf',id},archived:true})
  assert.equal(row().archived,true)
  await flow({command:'archive',target:{kind:'pdf',id},archived:false})
  assert.ok(!row().archived)
})
test('home projects · archive and restore survive reopening and do not touch content or decisions',async t=>{
  let closed=false
  const {cwd,root,service,book}=shelf({after:close=>t.after(async()=>{if(!closed)await close()})})
  // Use the same title in two independent folders.
  const id=uuid(),input={kind:'text',title:'钟声',text:'Morning bell.'}
  const first=await book(id,input),second=await book(uuid(),input)
  const target={kind:'book',id}
  const archive=(s:PublicationService,archived:boolean,ref:object=target)=>s.books.dispatch({type:'flow.v1',command:'archive',target:ref,archived})
  const list=async(s:PublicationService)=>await s.books.dispatch({type:'flow.v1',command:'list'}) as Card[]
  await archive(service,true)
  await archive(service,true)
  assert.equal((await list(service)).find(c=>c.id===id)?.archived,true)
  assert.ok(!(await list(service)).find(c=>c.id===second.id)?.archived)
  await assert.rejects(archive(service,true,{kind:'book',id:uuid()}))
  await assert.rejects(archive(service,true,{kind:'indexed',id:'../foreign'}))
  await assert.rejects(archive(service,true,{kind:'indexed',id:'f'.repeat(64)}))
  await service.close()
  closed=true
  const other=new PublicationService(root,resolve('workers/pdf_epub.py'),{live:false},undefined,cwd)
  t.after(()=>other.close())
  const entry=(await list(other)).find(c=>c.id===id)!
  assert.equal(entry.archived,true)
  assert.equal(entry.updated,first.updated)
  assert.equal(entry.revision,first.revision)
  assert.equal(readFileSync(join(cwd,'翻译项目','钟声','源文件','钟声.txt'),'utf8'),input.text)
  await archive(other,false)
  assert.ok(!(await list(other)).find(c=>c.id===id)?.archived)
  const path=join(cwd,'翻译项目','移入')
  mkdirSync(join(path,'成品'),{recursive:true})
  writeFileSync(join(path,'成品','main.tex'),'\\documentclass{book}')
  writeFileSync(join(path,'cache.json'),'{}')
  const indexed=()=>other.index().find(x=>x.title==='移入')!
  assert.equal(indexed().hasProduct,true)
  const original={kind:'indexed',id:indexed().key}
  await archive(other,true,original)
  writeFileSync(join(path,'cache.json'),'{"revision":2}')
  assert.equal(indexed().archived,true)
  await assert.rejects(archive(other,false,original))
  await archive(other,false,{kind:'indexed',id:indexed().key})
  assert.ok(!indexed().archived)
})
test('initialComplete · only full translation guides request a version-bound completion report',async t=>{
  const {cwd,service}=shelf(t)
  const id=uuid()
  const {revision}=await service.books.dispatch({type:'flow.v1',command:'create',mode:'quick',id,
    input:{kind:'text',title:'港口',text:'A port.'}}) as FlowView
  for(const stage of ['quick','resume','trial','layout','polish','terms','review','checks','repair','cover']){
    const files=service.prepareDraft({type:'book-draft.v1',stage,source:{kind:'book',id,revision}})
    const guide=readFileSync(join(cwd,files.guide!),'utf8')
    if(stage==='quick'||stage==='resume'){
      assert.match(guide,/\.初翻完成\.json/)
      assert.match(guide,/dsh\.initial\.v1/)
      assert.match(guide,/mtime_ns/)
      assert.match(guide,/试译.*不.*(生成|写入)/)
    }else assert.doesNotMatch(guide,/\.初翻完成\.json/)
  }
})
test('local, unregistered projects are discoverable and imported without overwriting supplied files',async t=>{
  const {cwd,service,book}=shelf(t)
  const dir=join(cwd,'翻译项目','星图','源文件')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'星图.md'),'# Two stars\nNorth and south.')
  const [item]=service.index()
  assert.equal(item.title,'星图')
  assert.equal(item.kind,'text')
  assert.equal(readFileSync(join(dir,'星图.md'),'utf8'),'# Two stars\nNorth and south.')
  const result=await book(uuid(),{kind:'indexed',key:item.key})
  assert.equal(result.title,'星图')
  assert.equal(result.cacheFolder,join(dir,'..','工作文件'))
  assert.equal(readFileSync(join(dir,'星图.md'),'utf8'),'# Two stars\nNorth and south.')
  const work=join(cwd,'翻译项目','续稿','工作文件')
  mkdirSync(work,{recursive:true})
  const content=readFileSync(join(result.cacheFolder,'cache.json'),'utf8')
  writeFileSync(join(work,'cache.json'),content)
  const [next]=service.index()
  assert.equal(next.kind,'cache')
  const resumed=await book(uuid(),{kind:'indexed',key:next.key})
  assert.notEqual(resumed.cacheFolder,work)
  const write=(command:string,revision:number,extra={})=>service.books.dispatch({
    type:'flow.v1',command,id:resumed.id,revision,op:uuid(),...extra}) as Promise<FlowView>
  const ready=await write('prepare',resumed.revision)
  const fromCache=()=>JSON.parse(readFileSync(join(resumed.cacheFolder,'cache.json'),'utf8'))
  await write('edit',ready.revision,{unit:fromCache().items[1].id,layer:'target',value:'南北两星。'})
  assert.equal(fromCache().items[1].target,'南北两星。')
  const moved=shelf(t)
  const dir2=join(moved.cwd,'翻译项目','续稿')
  const branch=basename(resumed.cacheFolder)
  mkdirSync(join(dir2,'工作文件',branch),{recursive:true})
  writeFileSync(join(dir2,'工作文件','cache.json'),content)
  writeFileSync(join(dir2,'工作文件',branch,'cache.json'),readFileSync(join(resumed.cacheFolder,'cache.json')))
  const versions=moved.service.index()
  assert.equal(versions.length,2)
  const saved=versions.find(b=>b.variant?.includes('续作-'))
  assert.ok(saved)
  assert.equal(new Set(versions.map(b=>b.key)).size,2)
  const imported=await moved.book(uuid(),{kind:'indexed',key:saved.key})
  assert.equal(JSON.parse(readFileSync(join(imported.cacheFolder,'cache.json'),'utf8')).items[1].target,'南北两星。')
  assert.equal(readFileSync(join(dir2,'工作文件','cache.json'),'utf8'),content)
  assert.equal(readFileSync(join(dir2,saved.variant!,'cache.json'),'utf8'),readFileSync(join(resumed.cacheFolder,'cache.json'),'utf8'))
  assert.equal(readFileSync(join(work,'cache.json'),'utf8'),content)
  assert.deepEqual(service.index(),[])
  await assert.rejects(book(uuid(),{kind:'indexed',key:'0'.repeat(64)}),/目录|项目/)
})
test('discovery skips a project junction and refuses a redirected project root',async t=>{
  const {cwd,folder,service,book}=shelf(t)
  const outside=join(folder,'elsewhere')
  mkdirSync(outside)
  mkdirSync(join(cwd,'翻译项目'))
  symlinkSync(outside,join(cwd,'翻译项目','外部'),'junction')
  assert.deepEqual(service.index(),[])
  const other=shelf(t)
  symlinkSync(outside,join(other.cwd,'翻译项目'),'junction')
  await assert.rejects(other.book(uuid(),{kind:'text',title:'../a',text:'Privacy.'}),/目录|路径/)
  assert.deepEqual(readdirSync(outside),[])
})

// The stub stands at the DSH boundary. Inspect the actual inputs to the worker.
const recommendation={reason:'短篇观星笔记，留白并突出题名。',layout:{font:'kai',size:11,leading:1.65,palette:'ocean',indent:false,quote:'tint'},marks:[]}
async function typesetter(t:{after:(cb:()=>Promise<void>)=>void},model:BookModel,text='望远镜\nA small planet.\nDo not reveal secrets.'){
  const root=temporary(),cwd=temporary()
  let route={provider:'deepseek-account',model:'chosen-model'}
  const pub=new PublicationService(root,resolve('workers/pdf_epub.py'),{live:true,model,target:()=>route},undefined,cwd)
  t.after(()=>pub.close())
  const id=uuid()
  const send=(command:string,data={})=>pub.books.dispatch({type:'flow.v1',id,command,...data}) as Promise<FlowView>
  const draft=await send('create',{mode:'reflow',input:{kind:'text',title:'星光',text}})
  let v=await send('prepare',{revision:draft.revision,op:uuid()})
  const begin=(format='epub',job:string=uuid(),purpose='direct')=>pub.studio({type:'studio.v1',command:'start',id:job,
    input:{...editionDetails(v.details,v.terms),format,source:{kind:'flow',purpose,id,revision:v.revision,...(purpose==='direct'?{copy:'current'}:{})}}}) as StudioJob
  const inspect=(job:string,command='get')=>pub.studio({type:'studio.v1',command,id:job}) as StudioJob
  const finish=async(job:string)=>{
    let j=inspect(job)
    for(let i=0;i<600&&j.state==='running';i++){await wait(75);j=inspect(job)}
    return j
  }
  const change=async()=>{
    const details=structuredClone(v.details)
    details.settings.layout.font='hei'
    v=await send('configure',{op:uuid(),revision:v.revision,details,layoutPrompt:'像旧报纸，保留图注。'})
  }
  return {root,cwd,begin,inspect,finish,change,open:()=>send('open'),
    freeze:async()=>{v=await send('freeze',{op:uuid(),revision:v.revision})},
    switchModel:()=>{route={provider:'deepseek-official',model:'another-model'}}}
}
test('AI reflow applies typography and bounded semantic marks, reuses the decision across formats',async t=>{
  const sent:Parameters<BookModel>[0][]=[]
  const f=await typesetter(t,async request=>{
    sent.push(request)
    const data=JSON.parse(request.prompt)
    assert.equal(data.task,'图书排版')
    const item=data.samples.find((s:{text:string})=>s.text==='望远镜')
    return {...recommendation,marks:[{id:item.id,kind:'heading'}]}
  })
  assert.equal(sent.length,0)
  const job=f.begin()
  assert.equal(job.stage,'layout')
  assert.equal(f.begin('epub',job.id).id,job.id)
  const done=await f.finish(job.id)
  assert.equal(done.state,'done',done.error)
  assert.equal(sent.length,1)
  assert.equal(sent[0].provider,'deepseek-account')
  assert.equal(sent[0].model_id,'chosen-model')
  assert.ok(!sent[0].prompt.includes(f.cwd))
  assert.equal(done.ai?.reason,recommendation.reason)
  const get=(file:string,id=job.id)=>JSON.parse(readFileSync(join(f.root,'studio',id,file+'.json'),'utf8'))
  assert.equal(get('design').settings.layout.font,'kai')
  assert.equal(get('design').settings.layout.palette,'ocean')
  assert.equal(get('book').chapters[0].blocks[0].kind,'heading')
  assert.equal(get('book').chapters[0].blocks[0].inline[0].text,'望远镜')
  assert.equal(get('source').chapters[0].blocks[0].kind,'paragraph')
  assert.ok(readdirSync(join(f.cwd,'翻译项目','星光','成品')).some(n=>n.endsWith('.epub')))
  f.switchModel()
  const tex=await f.finish(f.begin('tex').id)
  assert.equal(tex.state,'done',tex.error)
  assert.ok(tex.result?.files.tex)
  assert.equal(tex.ai?.reused,job.id)
  assert.equal(tex.ai?.model,'chosen-model')
  assert.equal(tex.ai?.provider,'deepseek-account')
  assert.equal(tex.ai?.requestHash,done.ai?.requestHash)
  assert.equal(sent.length,1)
  const reopened=await f.open()
  assert.equal(reopened.currentFiles?.['current-epub'],done.id)
  assert.equal(reopened.currentFiles?.['current-tex'],tex.id)
  assert.equal(reopened.currentStyle?.font,'kai')
  await f.change()
  const changed=await f.finish(f.begin().id)
  assert.equal(changed.state,'done',changed.error)
  assert.equal(sent.length,2)
  assert.equal(sent[1].model_id,'another-model')
  assert.match(sent[1].system,/像旧报纸/)
  assert.equal(get('design',changed.id).settings.layout.font,'hei')
  assert.equal((await f.open()).currentFiles?.['current-tex'],undefined)
})
test('a model-bound layout from the first live build survives a provider change without a new request',async t=>{
  const requests:Parameters<BookModel>[0][]=[]
  const f=await typesetter(t,async request=>{requests.push(request);return recommendation})
  const first=await f.finish(f.begin().id)
  assert.equal(first.state,'done',first.error)
  assert.ok(first.input.source.kind==='flow'&&first.ai)
  const {chapters,notes}=JSON.parse(readFileSync(join(f.root,'studio',first.id,'book.json'),'utf8'))
  const request=requests[0]
  assert.equal(fingerprint(request),first.ai.requestHash)
  const old=fingerprint({project:first.input.source.id,request,chapters,notes})
  assert.notEqual(old,first.ai.signature)
  // Reproduce a pre-upgrade receipt in this test's disposable database.
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(join(f.root,'publication.sqlite'))
  try{db.prepare("UPDATE design_jobs SET payload=json_set(payload,'$.ai.signature',?) WHERE id=?").run(old,first.id)}
  finally{db.close()}
  f.switchModel()
  const second=await f.finish(f.begin('tex').id)
  assert.equal(second.state,'done',second.error)
  assert.equal(requests.length,1)
  assert.equal(second.ai?.reused,first.id)
  assert.equal(second.ai?.signature,first.ai.signature)
  assert.equal(second.ai?.requestHash,first.ai.requestHash)
  assert.equal(f.inspect(first.id).ai?.signature,old)
  await f.change()
  const different=await f.finish(f.begin('tex').id)
  assert.equal(requests.length,2)
  assert.equal(different.ai?.model,'another-model')
})
test('an annotated full-length reading uses the same AI decision as direct output',async t=>{
  let calls=0
  const f=await typesetter(t,async()=>{calls++;return recommendation})
  await f.freeze()
  const job=f.begin('epub',uuid(),'reading')
  assert.equal(job.stage,'layout')
  const reading=await f.finish(job.id)
  assert.equal(reading.state,'done',reading.error)
  assert.equal(reading.ai?.model,'chosen-model')
  assert.equal((await f.open()).currentFiles?.['current-epub'],reading.id)
  const tex=await f.finish(f.begin('tex').id)
  assert.equal(tex.ai?.reused,job.id)
  assert.equal(calls,1)
})
test('a failed layout in the reading view never publishes a local substitute',async t=>{
  const f=await typesetter(t,async()=>({bad:true}))
  await f.freeze()
  const reading=await f.finish(f.begin('epub',uuid(),'reading').id)
  assert.equal(reading.state,'failed')
  assert.equal((await f.open()).lastEpub,undefined)
  assert.deepEqual(readdirSync(join(f.cwd,'翻译项目','星光','成品')),[])
})
test('layout refuses invalid, cancelled and stale recommendations without running the renderer',async t=>{
  const latch=Promise.withResolvers<unknown>(),old=Promise.withResolvers<unknown>()
  let n=0
  const f=await typesetter(t,async()=>++n===1?{...recommendation,marks:[{id:'outside',kind:'heading'}]}:n===2?latch.promise:old.promise)
  const failed=await f.finish(f.begin().id)
  assert.equal(failed.state,'failed')
  assert.match(failed.error!,/排版|段落/)
  const pending=f.begin()
  await wait(20)
  f.inspect(pending.id,'cancel')
  latch.resolve(recommendation)
  const stale=f.begin()
  await wait(20)
  await f.change()
  old.resolve(recommendation)
  assert.equal((await f.finish(stale.id)).state,'failed')
  assert.equal(f.inspect(pending.id).state,'cancelled')
  assert.equal(n,3)
  for(const job of [failed,pending,stale])assert.equal(existsSync(join(f.root,'studio',job.id,'book.epub')),false)
})

test('edited files and a moved directory cannot corrupt or block a fresh cache download',async t=>{
  const {cwd,service,book}=shelf(t)
  const base=join(cwd,'翻译项目','晨星'),dir=join(base,'源文件')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'原稿.txt'),'Hello, world.')
  const user=join(base,'本项目术语表','术语表.json')
  mkdirSync(join(base,'本项目术语表'))
  writeFileSync(user,'my glossary')
  const item=service.index()[0]
  const id=uuid()
  const first=await book(id,{kind:'indexed',key:item.key})
  assert.equal(first.cache,true)
  assert.equal(readFileSync(user,'utf8'),'my glossary')
  assert.equal(first.cacheFolder,join(base,'工作文件'))
  const path=join(first.cacheFolder,'cache.json')
  writeFileSync(path,'manual text')
  const download=async()=>service.books.dispatch({type:'flow.v1',id,revision:first.revision,command:'cache',offset:0}) as Promise<{data:string}>
  const copy=JSON.parse(Buffer.from((await download()).data,'base64').toString())
  assert.equal(copy.items[1].source,'Hello, world.')
  assert.equal(readFileSync(path,'utf8'),'manual text')
  const open=()=>service.books.dispatch({type:'flow.v1',id,command:'open'}) as Promise<FlowView>
  assert.match((await open()).cacheIssue!,/手动|保留/)
  renameSync(base,join(cwd,'已另存'))
  const next=await open()
  assert.equal(next.id,id)
  assert.ok((await download()).data)
  assert.equal(existsSync(path),false)
})
test('legacy projects stay untouched on home and acquire a project directory when explicitly exported',async t=>{
  const cwd=temporary(),root=temporary(),id=uuid()
  const make=(path?:string)=>new PublicationService(root,resolve('workers/pdf_epub.py'),{live:false},undefined,path)
  let pub=make()
  t.after(()=>pub.close())
  const flow=async(command:string,data={})=>pub.books.dispatch({type:'flow.v1',id,command,...data}) as Promise<FlowView>
  const old=await flow('create',{mode:'reflow',input:{kind:'text',title:'日记',text:'Early spring.'}})
  const saved=await flow('prepare',{op:uuid(),revision:old.revision})
  await pub.close()
  pub=make(cwd)
  const archive=(archived:boolean)=>pub.books.dispatch({type:'flow.v1',command:'archive',target:{kind:'book',id},archived})
  const archived=async()=>!!(await pub.books.dispatch({type:'flow.v1',command:'list'}) as Card[]).find(c=>c.id===id)?.archived
  await archive(true)
  assert.ok(await archived())
  const p=await flow('open')
  assert.equal(saved.revision,p.revision)
  const dir=join(cwd,'翻译项目','日记')
  assert.equal(existsSync(dir),false)
  const job=uuid()
  const input={...editionDetails(p.details,p.terms),format:'epub',source:{kind:'flow',id,purpose:'direct',copy:'current',revision:p.revision}}
  pub.studio({type:'studio.v1',command:'start',id:job,input})
  let state:StudioJob
  for(let count=0;;count++){
    state=pub.studio({type:'studio.v1',command:'get',id:job}) as StudioJob
    if(state.state!=='running'||count>300)break
    await wait(50)
  }
  assert.equal(state.state,'done',state.error)
  assert.equal((await flow('open')).cacheFolder,join(dir,'工作文件'))
  assert.ok(existsSync(join(dir,'工作文件','cache.json')))
  assert.ok(readdirSync(join(dir,'成品')).some(name=>name.endsWith('.epub')))
  assert.ok(await archived())
  await pub.close()
  pub=make(cwd)
  assert.ok(await archived())
  await archive(false)
  await pub.close()
  pub=make(cwd)
  assert.ok(!await archived())
})

test('AI layout reads every block, preserves a successful first decision and splits only at verifiable boundaries',async t=>{
  const seen=new Set<string>()
  const before='第二天清晨，观察员'
  const merged='山上的一夜很漫长。'.repeat(21)+before+'换下了旧镜片。'
  const lines=Array.from({length:160},(_,i)=>i===57?merged:'第'+(i+1)+'条记录。'+'风从开着的窗边吹过。'.repeat(26))
  const prompts:any[]=[]
  let first='',failed=false
  const f=await typesetter(t,async(req,_signal,work)=>{
    const data=JSON.parse(req.prompt)
    prompts.push(data)
    assert.equal(work?.name,'pdf-to-epub')
    const head=Number(data.samples[0].id.slice(1))
    assert.throws(()=>work!.lookup(head+data.samples.length),/本次材料/)
    if(head>1)assert.throws(()=>work!.lookup(head-1),/本次材料/)
    const local=work!.lookup(head) as {id:string}[]
    assert.equal(local[0].id,data.samples[0].id)
    if(!first)first=data.samples[0].id
    else if(!failed){failed=true;throw Error('lost model connection')}
    else assert.equal(data.manual.font,'kai')
    assert.ok(!seen.has(data.samples[0].id),'already paid material was resubmitted')
    for(const b of data.samples)seen.add(b.id)
    const item=data.samples.find((s:any)=>s.text===merged)
    return {...recommendation,breaks:item?[{id:item.id,before}]:[]}
  },lines.join('\n'))
  const initial=await f.finish(f.begin().id)
  assert.equal(initial.state,'failed')
  assert.equal(initial.result,undefined)
  const result=await f.finish(f.begin().id)
  assert.equal(result.state,'done',result.error)
  assert.equal(result.ai?.samples,lines.length)
  assert.equal(seen.size,lines.length)
  assert.equal(prompts.filter(p=>p.samples[0].id===first).length,1)
  const raw=JSON.parse(readFileSync(join(f.root,'studio',result.id,'source.json'),'utf8'))
  const laid=JSON.parse(readFileSync(join(f.root,'studio',result.id,'book.json'),'utf8'))
  const blocks=laid.chapters[0].blocks
  assert.equal(blocks.length,lines.length+1)
  assert.ok(blocks[58].inline[0].text.startsWith(before))
  assert.equal(blocks[57].inline[0].text+blocks[58].inline[0].text,merged)
  assert.equal(raw.chapters[0].blocks[57].inline[0].text,merged)
  assert.equal(laid.structure_rules.paragraphs[0].from,raw.chapters[0].blocks[57].id)
  const count=prompts.length
  const reuse=await f.finish(f.begin('tex').id)
  assert.equal(reuse.state,'done',reuse.error)
  assert.equal(reuse.ai?.reused,result.id)
  assert.equal(prompts.length,count)
})

test('an invented, ambiguous or protected paragraph break is rejected before rendering',async t=>{
  const invalid=['文中没有的原句','这是一句重复的原文','公式旁不能拆分','1415926535','com/path']
  const f=await typesetter(t,async req=>{
    const data=JSON.parse(req.prompt)
    const before=invalid.shift()
    return {...recommendation,breaks:[{id:data.samples[before==='公式旁不能拆分'?1:0].id,before}]}
  },'这是一句重复的原文。'.repeat(23)+'取值 3.1415926535。见 https://example.com/path 。\n'+'正文。'.repeat(60)+'$x^2$。公式旁不能拆分。')
  while(invalid.length){
    const job=await f.finish(f.begin().id)
    assert.equal(job.state,'failed')
    assert.match(job.error||'',/换段|分段/)
    assert.equal(job.result,undefined)
  }
})

test('real pre-agent layout fingerprints survive the upgrade, including a multi-window format switch',async t=>{
  let calls=0
  const f=await typesetter(t,async()=>{calls++;return recommendation},'星夜。\n'+('全书中未抽到的正文。'.repeat(48)+'\n').repeat(64))
  const first=await f.finish(f.begin().id)
  assert.equal(first.state,'done',first.error)
  assert.ok(first.input.source.kind==='flow'&&first.ai&&calls>1)
  const before=calls
  const book=JSON.parse(readFileSync(join(f.root,'studio',first.id,'book.json'),'utf8'))
  const {chapters,notes}=book
  const {system,prompt}=historicalSelection(book,first.input,{})
  const samples=JSON.parse(prompt).samples
  assert.ok(samples.length<=32&&samples.length<chapters[0].blocks.length)
  const request={system,prompt,provider:first.ai.provider,model_id:first.ai.model}
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(join(f.root,'publication.sqlite'))
  try{
    for(const shape of [request,{system,prompt}]){
      const signature=fingerprint({project:first.input.source.id,request:shape,chapters,notes})
      const legacy:NonNullable<StudioJob['ai']>={...first.ai,samples:samples.length,signature,requestHash:fingerprint(request),agents:undefined,fullPass:undefined}
      db.prepare("UPDATE design_jobs SET payload=json_set(payload,'$.ai',json(?)) WHERE id=?").run(JSON.stringify(legacy),first.id)
      f.switchModel()
      const output=await f.finish(f.begin('tex').id)
      assert.equal(output.state,'done',output.error)
      assert.equal(calls,before)
      assert.equal(output.ai?.reused,first.id)
      assert.equal(output.ai?.requestHash,legacy.requestHash)
      assert.equal(f.inspect(first.id).ai?.signature,signature)
    }
  }finally{db.close()}
  await f.change()
  const next=await f.finish(f.begin('tex').id)
  assert.equal(next.state,'done',next.error)
  assert.ok(calls>before)
})
