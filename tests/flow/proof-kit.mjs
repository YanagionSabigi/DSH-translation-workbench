// Create disposable FLOW-01 examples through the same service and installed worker as the UI.
// No process here can submit a real OCR, translation or bookshelf task.
import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,copyFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {execFileSync} from 'node:child_process'
import {PublicationService} from '../../packages/core/publication.ts'
import {hash} from '../../packages/core/state.ts'

const parent=resolve('.local/evidence')
mkdirSync(parent,{recursive:true})
const root=mkdtempSync(join(parent,'flow-kit-')),kit=join(root,'kit')
const service=new PublicationService(join(root,'test'),resolve('packages/adapters/dsh/dist/workers/pdf_epub.py'),{live:false})
const send=(command,data)=>service.books.dispatch({type:'flow.v1',command,...data})
let p
const current=()=>({id:p.id,revision:p.revision})
const read=(command,data={})=>send(command,{...current(),...data})
const write=async(command,data={})=>p=await read(command,{op:uuid(),...data})
const save=(name,obj)=>{
  const path=join(kit,name)
  mkdirSync(dirname(path),{recursive:true})
  writeFileSync(path,JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
}
const upload=async(name,file,id=uuid())=>{
  const data=readFileSync(join(kit,name)),uuidForFile=uuid()
  await send('file',{id,name:file,file:uuidForFile,size:data.length,sha256:hash(data.toString('utf8'))})
  await send('append',{id,file:uuidForFile,offset:0,data:data.toString('base64')})
  return id
}
async function start(mode,dir,files){
  const id=uuid()
  for(const file of files)await upload(dir+'/'+file,file,id)
  p=await send('create',{id:uuid(),mode,input:{kind:'folder',title:dir,upload:id}})
}
const pending=['Measure the water first.','Record the mass.']
const original='01-混合状态',snapshot='02-重排快照',wrong='03-错配文档',chapter='04-公式与脚注'
async function checkPlan(dir){
  await start('pro',dir,['cache.json'])
  assert.deepEqual([p.ready,p.total],[5,7])
  await write('confirm')
  await write('terms',{terms:p.terms.map(({id,source,target,kind})=>({id,source,target,kind,state:'ignored'})),lock:true})
  const plan=await read('preview',{scope:{role:'translate'}})
  assert.deepEqual(JSON.parse(plan.prompt).segments.map(s=>s.source_text),pending)
  assert.doesNotMatch(plan.prompt,/旧草稿|Never translate/)
}
async function cacheExamples(){
  const items=[{source_text:'Never translate this line.',translation_status:7,translated_text:''},
    {source_text:pending[0],translation_status:0,translated_text:'旧草稿，仅供核对。'},
    {source_text:pending[1],translation_status:0,translated_text:''},
    {source_text:'The bottle is empty.',translation_status:1,translated_text:'瓶子是空的。'},
    {source_text:'Replace the stopper.',translation_status:2,translated_text:'重新塞好瓶塞。'},
    {source_text:'NaCl',translation_status:1,translated_text:'NaCl'}]
  save(original+'/cache.json',{files:{test:{items}}})
  await checkPlan(original)
  await start('reflow',original,['cache.json'])
  await write('confirm')
  const file=join(root,'test','flows',p.id,'cache.json')
  save(snapshot+'/cache.json',JSON.parse(readFileSync(file,'utf8')))
  await checkPlan(snapshot)
  const meta={document_id:'source-A'}
  save(wrong+'/cache.json',{files:{test:{extra:{ainiee_pdf:meta},items:[{...items[3],
    extra:{ainiee_pdf:{...meta,slot_path:['chapters',0,'blocks',0,'inline',0,'text']}}}]}}})
  save(wrong+'/book.json',{document_id:'source-B',metadata:{title:'错配样本'},
    chapters:[{id:'opening',title:'',blocks:[paragraph(items[3].source_text)]}]})
  await assert.rejects(start('pro',wrong,['book.json','cache.json']),/文档编号不一致/)
}
const paragraph=text=>({kind:'paragraph',page:1,inline:[{text}]})
const formula=text=>({...paragraph('\\['+text+'\\]'),kind:'formula'})
const heading=text=>({...paragraph(text),level:2,kind:'heading'})
const sample={metadata:{title:'一杯水的笔记',creator:'工作台合成样章'},chapters:[
  {id:'water',title:'一杯水的笔记',first_page:1,blocks:[
    paragraph('玻璃杯旁压着一张方格纸。纸上有好几个 2，有的写在字母前面，有的藏在右下角，还有一个悬在右上角。'),
    heading('一个水分子里有几个氢原子？'),
    paragraph('水分子的化学式是 $\\ce{H2O}$，每个水分子有两个氢原子。写成 $\\ce{2H2O}$ 时，前面的 2 数的是整个分子。'),
    formula('\\ce{2H2 + O2 -> 2H2O}'),
    {kind:'paragraph',page:1,inline:[{text:'再看一个带电的例子。硫酸根写作 $\\ce{SO4^2-}$。'},{id:'anchor',note:'charge',label:'1'}]},
    heading('回到方格纸上'),
    paragraph('正方形的边长是 $x$，面积是 $x^2$。沿对角线把正方形分成两个三角形，每个三角形的面积都是原来的一半。'),
    formula('S=\\frac{x^2}{2}'),
    {kind:'paragraph',page:1,inline:[{text:'旧稿排印对照　H'},{text:'2',styles:['sub']},{text:'O 与 x'},
      {text:'2',styles:['sup']},{text:'。普通型号 CO2 和年份 2026 保持原样。'}]}
  ]}],notes:[{id:'charge',chapter:'water',label:'1',blocks:[
    paragraph('右下角的 4 表示四个氧原子，右上角的 2− 表示整个离子带两个单位的负电荷。')]}]}

async function journal(){
  save(chapter+'/book.json',sample)
  await start('reflow',chapter,['book.json'])
  assert.deepEqual(p.formats,{figures:0,scans:0,formulas:7,footnotes:1})
  await write('confirm')
  await write('freeze')
  const reading=p.readings[0].id
  const marks={schema:'weread-snapshot/1',book_id:'synthetic',title:sample.metadata.title,
    responses:{highlights:{updated:['硫酸根写作 SO₄²⁻','面积是 x²'].map((markText,i)=>({
      bookmarkId:'mark'+i,colorStyle:3,style:2,type:1,chapterUid:10,range:i+'-'+(i+1),markText}))},reviews:[]}}
  save('05-模拟划线.json',marks)
  const scan=await read('scan',{reading,source:{upload:await upload('05-模拟划线.json','notes.json')}})
  assert.equal(scan.unique,2)
  const checks=await read('checks',{offset:0})
  assert.equal(checks.totals.error,0)
  await write('check',{hash:checks.hash})
  const id=uuid(),dir=join(root,'test','studio',id)
  const studio=(command,data={})=>service.studio({type:'studio.v1',command,id,...data})
  const input={...p.details,source:{kind:'flow',...current(),purpose:'final'},format:'all'}
  let job=studio('start',{input})
  for(let i=0;i<600&&job.state==='running';i++){await delay(250);job=studio('get')}
  assert.equal(job.state,'done',job.error)
  assert.ok(job.result.files.pdf&&job.result.files.tex&&job.result.files.epub)
  const report=JSON.parse(readFileSync(join(dir,'report.json'),'utf8'))
  assert.deepEqual(report.checks.epubFormulas,{mathText:2,chemistryText:4,images:1})
  assert.equal(report.checks.nativeMath,7)
  assert.equal(report.checks.missing,0)
  assert.equal(report.checks.overflow,0)
  execFileSync('python',['-E','-P','-B','-X','utf8','tests/flow/inspect_kit.py',dir],{stdio:'inherit'})
  const target=join(kit,'成品对照')
  mkdirSync(target)
  for(const [file,name] of [['book.epub','一杯水的笔记.epub'],['book.pdf','一杯水的笔记.pdf'],
    ['source.zip','一杯水的笔记-TeX.zip'],['report.json','排版记录.json']])copyFileSync(join(dir,file),join(target,name))
  console.log('Proof',dir)
}
try{
  console.log('Kit',kit)
  await cacheExamples()
  await journal()
  execFileSync('python',['-E','-P','-B','-X','utf8','tests/flow/scan_fixture.py',join(kit,'06-脚注扫描三页.pdf')],{stdio:'inherit'})
  console.log('PASS. Identical preview, conflicting pair rejected, two annotations located. EPUB, PDF and TeX checked.')
}finally{await service.close()}
