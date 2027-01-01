import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,existsSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {setTimeout as delay} from 'node:timers/promises'
import {EditionStore} from '../../packages/core/publication/store.ts'
import {ProjectShelf} from '../../packages/core/flow/shelf.ts'
import {PublicationService} from '../../packages/core/publication.ts'
import {composeBookPrompt} from '../../packages/contracts/compose-book.ts'
import type {Getter} from '../../packages/core/publication/paper-download.ts'

const pdf=Buffer.from('%PDF-1.4\n% workbench synthetic fixture\n%%EOF\n'),tex=Buffer.from('\\documentclass{article}\n\\end{document}')
function fixture(t:TestContext,load:Getter){
  const temp=resolve('.local/tmp')
  mkdirSync(temp,{recursive:true})
  const dir=mkdtempSync(join(temp,'papers-')),cwd=join(dir,'books')
  mkdirSync(cwd)
  const root=join(cwd,'翻译项目')
  const service=new PublicationService(join(dir,'store'),resolve('workers/pdf_epub.py'),{live:false},undefined,cwd,load)
  t.after(()=>service.close())
  const id=randomUUID()
  const send=(command:string,patch={})=>service.paper({type:'paper.v1',command,id,...patch},'session-A')
  const request={identifier:'arXiv:2201.00012v2'}
  const begin=()=>send('begin',request)
  async function ready(){
    for(let i=0;i<100;i++){
      if(send('poll').state==='ready')return
      await delay(10)
    }
    assert.fail('no completed paper')
  }
  return {root,cwd,service,request,send,begin,ready,id}
}
test('a second session in the same workspace cannot drive or cancel a pending paper',async t=>{
  const {root,service,request,begin,ready,id,send}=fixture(t,async(_,kind)=>({status:200,body:kind==='pdf'?pdf:tex}))
  begin()
  await ready()
  for(const command of ['begin','poll','save','cancel']){
    const req={type:'paper.v1',command,id,...(command==='begin'?request:{})}
    assert.throws(()=>service.paper(req,'session-B'),/会话/)
  }
  assert.equal(send('poll').state,'ready')
  assert.ok(!existsSync(root)||readdirSync(root).length===0)
  assert.equal(send('save').state,'saved')
})
test('downloads stay out of the workspace until the bound tab saves, originals are immutable and import is idempotent',async t=>{
  let count=0
  const zip=gzipSync(tex)
  const {root,cwd,service,send,begin,ready,id}=fixture(t,async(_,kind)=>{
    count++
    return {status:200,body:kind==='pdf'?pdf:zip}
  })
  const old=join(root,'arXiv-2201.00012v2','源文件')
  mkdirSync(old,{recursive:true})
  const previous=join(old,'arXiv-2201.00012v2.pdf')
  writeFileSync(previous,'do not touch')
  begin()
  begin()
  assert.throws(()=>send('begin',{identifier:'arxiv:2301.01234'}),/已绑定|已使用/)
  await ready()
  assert.equal(count,2)
  assert.equal(readdirSync(root).length,1)
  assert.equal(send('save').state,'saved')
  assert.equal(send('save').state,'saved')
  assert.equal(begin().state,'saved')
  assert.equal(count,2)
  assert.equal(readFileSync(previous,'utf8'),'do not touch')
  const project=join(root,'arXiv-2201.00012v2 (2)','源文件')
  assert.deepEqual(readFileSync(join(project,'arXiv-2201.00012v2.pdf')),pdf)
  assert.deepEqual(readFileSync(join(project,'arXiv-2201.00012v2.tex.gz')),zip)
  assert.deepEqual(readFileSync(join(project,'TeX/main.tex')),tex)
  const job=service.dispatch({type:'publication.v1',command:'get',id})
  assert.ok('paper' in job&&job.paper?.source&&job.received===pdf.length&&job.intent==='quick')
  const req={type:'book-draft.v1',source:{kind:'pdf',id},stage:'quick',domain:'math',template:'epub'}
  const target=service.prepareDraft(req)
  assert.ok(target.originalTex&&target.originalTex.endsWith('.tex.gz')&&existsSync(join(cwd,target.originalTex)))
  const text=composeBookPrompt({stage:'quick',domain:'math',format:'epub',template:'epub',white:false,article:true,checks:[]},target)
  assert.match(text,/原始 TeX.*\.tex\.gz/)
  assert.match(text,/不执行/)
  assert.doesNotMatch(text,/documentclass/)
  writeFileSync(join(cwd,target.originalTex),'changed')
  assert.equal(service.prepareDraft(req).originalTex,undefined)
})
test('an interrupted PDF copy or database save rolls back registration and can be retried',async t=>{
  for(const failure of ['copy','register']){
    const {root,begin,ready,send,service}=fixture(t,async(_,kind)=>({status:200,body:kind==='pdf'?pdf:tex}))
    begin()
    await ready()
    const fail=()=>{throw Object.assign(new Error('out of space'),{code:'ENOSPC'})}
    const fault=failure==='copy'?t.mock.method(ProjectShelf.prototype,'original',fail):
      t.mock.method(EditionStore.prototype,'save',fail)
    assert.throws(()=>send('save'),/out of space|空间|保存失败/)
    fault.mock.restore()
    const kept=service.index()
    assert.equal(kept.length,failure==='copy'?0:1)
    assert.equal(send('save').state,'saved')
    assert.ok(readdirSync(root).some(name=>existsSync(join(root,name,'源文件','arXiv-2201.00012v2.pdf'))))
    if(kept.length)assert.equal(service.index()[0].key,kept[0].key)
  }
})
test('interrupted transfers never reserve a project or commit after cancellation',async t=>{
  const gate=Promise.withResolvers<void>()
  const {root,send,begin}=fixture(t,async()=>{await gate.promise;return {status:200,body:pdf}})
  begin()
  assert.throws(()=>send('save'),/未完成/)
  assert.equal(send('cancel').state,'cancelled')
  gate.resolve()
  await delay(10)
  assert.throws(()=>send('save'),/不存在|过期|取消/)
  assert.equal(existsSync(root),false)
})
test('a missing PDF does not leave a project. An unavailable TeX source still gives a PDF and an explanation',async t=>{
  const missing=fixture(t,async()=>({status:404,body:Buffer.alloc(0)}))
  missing.begin()
  await delay(10)
  assert.throws(()=>missing.send('poll'),/页面不存在/)
  assert.equal(existsSync(missing.root),false)
  const other=fixture(t,async(_,kind)=>({status:kind==='source'?403:200,body:pdf}))
  other.begin()
  await other.ready()
  other.send('save')
  const job=other.service.dispatch({type:'publication.v1',command:'get',id:other.id})
  assert.ok('paper' in job&&job.paper?.notice?.includes('未开放下载')&&!job.paper.source)
  assert.equal(readdirSync(other.root).length,1)
})
