import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID, createHash} from 'node:crypto'
import {mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {execFileSync} from 'node:child_process'
import type {Engine} from '../../packages/core/flow/jobs.ts'
import {PublicationService} from '../../packages/core/publication.ts'
import type {Edition} from '../../packages/contracts/publication.ts'

const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const worker = resolve('workers/pdf_epub.py')
const options = {title:'春汛与林涛',author:'编者 & 朋友',pages:'2',mode:'auto'}
function fixture(engine:Engine={live:false}) {
  const tmp = resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  const root = mkdtempSync(join(tmp,'edition-'))
  const file = join(root,'合成稿.pdf')
  execFileSync('python',['-E','-P','-B','-X','utf8','-c',
    'import sys,pathlib;sys.path.insert(0,"tests/export");from test_epub import fixture;fixture(pathlib.Path(sys.argv[1]))',file])
  const data = readFileSync(file)
  let service = new PublicationService(root,worker,engine)
  const id = randomUUID()
  const run = (command:string,params:object={}) =>
    service.dispatch({type:'publication.v1',id,command,...params}) as Edition
  const waitFor = async (state:string) => {
    for (let i=0; i<200; i++) {
      const job = run('get')
      if (job.state===state) return job
      if (['cancelled','failed','interrupted'].includes(job.state)) assert.fail(JSON.stringify(job))
      await delay(80)
    }
    throw Error('timeout')
  }
  const meta = {name:'合成稿.pdf',size:data.length,sha256:digest(data)}
  return {run, data, meta, waitFor, id, root,
    service:()=>service,
    restart:async()=>{await service.close(); service=new PublicationService(root,worker,engine)},
    close:async()=>{await service.close(); rmSync(root,{recursive:true,force:true})}}
}

test('Owner import, repeated chunks, selection, raw download blocked and hashes', async t=>{
  const f=fixture()
  t.after(f.close)
  const {run,data,meta,waitFor}=f
  assert.equal(run('begin',meta).state,'uploading')
  const first = {offset:0,data:data.subarray(0,173).toString('base64')}
  assert.equal(run('append',first).received,173)
  assert.equal(run('append',first).received,173)
  assert.equal(run('begin',meta).received,173)
  assert.throws(()=>run('begin',{...meta,name:'别名.pdf'}))
  assert.throws(()=>run('append',{offset:0,data:'YQ=='}))
  assert.throws(()=>run('inspect'))
  run('append',{offset:173,data:data.subarray(173).toString('base64')})
  run('inspect')
  assert.equal(f.service().busy,true)
  const job=await waitFor('ready')
  assert.equal(f.service().busy,false)
  assert.equal(job.inspection?.pages,2)
  assert.ok(!job.previouslyExtracted)
  assert.deepEqual(job.inspection?.routes,['native','native'])
  assert.equal(run('start',{options}).state,'running')
  assert.equal(run('start',{options}).state,'running')
  assert.throws(()=>run('start',{options:{...options,pages:'1'}}))
  assert.equal(f.service().busy,true)
  const done=await waitFor('done')
  assert.equal(f.service().busy,false)
  assert.equal(done.result?.pages,1)
  assert.ok(done.result?.preview.includes('竹叶落在石阶上。'))
  assert.ok(!done.result?.preview.includes('雾气'))
  assert.equal(done.result?.sourceHash,meta.sha256)
  assert.equal(done.result?.reviewed,false)
  assert.equal(done.result?.artifact,'book.json')
  assert.equal(done.bookHash,digest(readFileSync(join(f.root,f.id,'book.epub.work','book.json'))))
  assert.equal(existsSync(join(f.root,f.id,'book.epub')),false)
  assert.equal(existsSync(join(f.root,f.id,'book.epub.work','draft.epub')),false)
  assert.equal(run('cancel').state,'done')
  await f.restart()
  assert.deepEqual(run('start',{options}),done)
  assert.throws(()=>run('download',{offset:0}),/提取稿/)
  const jobs = f.service().dispatch({type:'publication.v1',command:'list'}) as Edition[]
  assert.equal(jobs[0].id,f.id)
  const newId=randomUUID()
  run('reopen',{newId})
  for(let i=0;i<200&&run('get',{id:newId}).state==='inspecting';i++)await new Promise(resolve=>setTimeout(resolve,100))
  const reopened=run('get',{id:newId})
  assert.equal(reopened.state,'ready')
  assert.equal(reopened.previouslyExtracted,true)
})

test('Refuse arbitrary paths, invalid spans and file substitution',async t=>{
  const f=fixture()
  t.after(f.close)
  const {run,data,meta}=f
  for(const bad of [{id:'../abc'},{size:1073741825},{path:'anything'},{name:'../合成稿.pdf'},{name:'a.txt'}]){
    assert.throws(()=>run('begin',{...meta,...bad}))
  }
  run('begin',{...meta,sha256:'0'.repeat(64)})
  assert.throws(()=>run('download',{offset:0}))
  assert.throws(()=>run('append',{offset:4,data:'YSB0'}))
  assert.throws(()=>run('append',{offset:0,data:'???'}))
  run('append',{offset:0,data:data.toString('base64')})
  assert.equal(run('inspect').state,'failed')
  assert.throws(()=>run('start',{options}))
})

test('Cancel wins over late inspection, download and restart',async t=>{
  const f=fixture()
  t.after(f.close)
  const {run,data,meta}=f
  run('begin',meta)
  run('append',{offset:0,data:data.toString('base64')})
  assert.equal(run('inspect').state,'inspecting')
  assert.equal(run('cancel').state,'cancelled')
  assert.equal(run('cancel').state,'cancelled')
  await f.restart()
  assert.equal(run('get').state,'cancelled')
  assert.throws(()=>run('download',{offset:0}))
})

test('A host restart marks an unfinished import as interrupted without reusing the slot',async t=>{
  const f=fixture()
  t.after(f.close)
  const {run,data,meta}=f
  run('begin',meta)
  run('append',{offset:0,data:data.subarray(0,200).toString('base64')})
  await f.restart()
  assert.equal(run('get').state,'interrupted')
  assert.equal(run('begin',meta).state,'interrupted')
  assert.throws(()=>run('append',{offset:200,data:data.subarray(200).toString('base64')}))
  assert.throws(()=>run('download',{offset:0}))
})

test('Finishing cannot override a conversion cancellation or an interrupted run',async t=>{
  for (const cancel of [true,false]) {
    const f=fixture()
    t.after(f.close)
    const {run,data,meta,waitFor}=f
    run('begin',meta)
    run('append',{offset:0,data:data.toString('base64')})
    run('inspect')
    await waitFor('ready')
    run('start',{options})
    if(cancel) run('cancel')
    await f.restart()
    assert.equal(run('get').state,cancel?'cancelled':'interrupted')
    assert.throws(()=>run('download',{offset:0}))
  }
})

test('selecting pages in another entry preserves the new intent across restarts without changing the original PDF',async t=>{
  const f=fixture()
  t.after(f.close)
  const {run,data,meta,waitFor}=f
  run('begin',{...meta,intent:'quick'})
  run('append',{offset:0,data:data.toString('base64')})
  run('inspect')
  const first=await waitFor('ready')
  const next={newId:randomUUID(),intent:'reflow'}
  const copy=run('reopen',next)
  assert.equal(copy.intent,'reflow')
  assert.equal(copy.parent,f.id)
  assert.equal(copy.sha256,first.sha256)
  assert.equal(run('reopen',next).id,next.newId)
  assert.throws(()=>run('reopen',{...next,intent:'quick'}),{code:'REUSED'})
  for(let i=0;i<200&&run('get',{id:copy.id}).state==='inspecting';i++)await delay(50)
  assert.equal(run('get',{id:copy.id}).state,'ready')
  assert.ok(!run('get',{id:copy.id}).previouslyExtracted,'preflight only is not extraction')
  await f.restart()
  assert.equal(run('get',{id:copy.id}).intent,'reflow')
  assert.deepEqual(run('get'),first)
  const legacy=run('reopen',{id:copy.id,newId:randomUUID()})
  assert.equal(legacy.intent,'reflow')
})

test('rescan pins fresh OCR across reopen, conflicting retries, cancellation and restart',async t=>{
  const f=fixture()
  t.after(f.close)
  const {run,data,meta,waitFor}=f
  run('begin',{...meta,intent:'quick'})
  run('append',{offset:0,data:data.toString('base64')})
  run('inspect')
  await waitFor('ready')
  run('start',{options})
  const original=await waitFor('done')
  const newId=randomUUID()
  const again={newId,intent:'reflow',rescan:true}
  const copy=run('reopen',again)
  assert.equal(copy.rescan,true)
  assert.equal(copy.parent,f.id)
  assert.equal(copy.sha256,original.sha256)
  assert.equal(run('reopen',again).id,newId)
  assert.throws(()=>run('reopen',{newId}),{code:'REUSED'})
  assert.throws(()=>run('reopen',{newId,rescan:true}),{code:'REUSED'})
  for(let i=0;i<200&&run('get',{id:newId}).state==='inspecting';i++)await delay(50)
  await f.restart()
  assert.equal(run('get',{id:newId}).state,'ready')
  const rows=f.service().dispatch({type:'publication.v1',command:'list'}) as Edition[]
  assert.equal(rows.find(e=>e.id===newId)?.rescan,true)
  const scan={...options,mode:'ocr',engine:'tesseract'}
  assert.throws(()=>run('start',{id:newId,next:'quick',options:scan}),{code:'CHANGED'})
  for(const bad of [{mode:'auto'},{mode:'text'},{engine:undefined},{reuseBatches:true}]){
    assert.throws(()=>run('start',{id:newId,options:{...scan,...bad}}),{code:'FRESH_OCR'})
  }
  for(const pages of ['3-1','000','9999'])assert.throws(()=>run('start',{id:newId,options:{...scan,pages}}),{code:'PAGES'})
  assert.throws(()=>run('start',{id:newId,options:{...scan,engine:'not-installed'}}),{code:'OCR_SETUP'})
  assert.equal(run('cancel',{id:newId}).state,'cancelled')
  assert.equal(run('reopen',again).state,'cancelled')
  assert.deepEqual(run('get'),original)
})

test('reopen creates a separate immutable run, refreshes providers, and binds the explicit API port',async t=>{
  const f=fixture()
  t.after(f.close)
  const {run,data,meta,waitFor}=f
  run('begin',meta)
  const newId=randomUUID()
  assert.throws(()=>run('reopen',{newId}),{code:'STATE'})
  run('append',{offset:0,data:data.toString('base64')})
  run('inspect')
  await waitFor('ready')
  for (const bad of [{apiPort:8000},{apiPort:65536},{apiPort:8},{reuseBatches:true},
    {engine:'mineru-api',apiPort:1},{engine:'mineru-api'},{engine:'mineru-api',url:'http://elsewhere:8000'}]) {
    assert.throws(()=>run('start',{options:{...options,...bad}}))
  }
  run('start',{options})
  const first=await waitFor('done')
  assert.throws(()=>run('reopen',{newId:f.id}),{code:'REUSED'})
  const copy=run('reopen',{newId})
  assert.equal(copy.parent,f.id)
  assert.equal(copy.received,first.size)
  assert.equal(copy.sha256,first.sha256)
  assert.deepEqual(copy.priorOptions,options)
  assert.equal(run('reopen',{newId}).id,newId)
  for(let i=0;i<200 && run('get',{id:newId}).state==='inspecting';i++) await delay(50)
  assert.equal(run('get',{id:newId}).state,'ready')
  run('start',{id:newId,options:{...options,pages:'all',reuseBatches:true}})
  for(let i=0;i<200 && run('get',{id:newId}).state==='running';i++) await delay(50)
  assert.equal(run('get',{id:newId}).result?.pages,2)
  assert.deepEqual(run('get'),first)
})

test('explicit PDF continuation makes just one book and stops at the term decision, even after reopening',async t=>{
  let calls=0
  const f=fixture({live:true,model:async({prompt})=>{
    assert.equal(JSON.parse(prompt).task,'提取术语与人名')
    calls++
    return {items:[]}
  }})
  t.after(f.close)
  const {run,data,meta,waitFor}=f
  run('begin',meta)
  run('append',{offset:0,data:data.toString('base64')})
  run('inspect')
  await waitFor('ready')
  assert.equal(calls,0)
  run('start',{options,next:'quick'})
  run('start',{options,next:'quick'})
  assert.throws(()=>run('start',{options,next:'reflow'}),/锁定/)
  const done=await waitFor('done')
  assert.ok(done.project,done.handoffError)
  const open=async()=>await f.service().books.dispatch({type:'flow.v1',command:'open',id:done.project}) as any
  for(let n=0;n<100&&(await open()).run?.status==='running';n++)await delay(20)
  assert.equal((await open()).run.status,'done')
  assert.equal((await open()).locked,false)
  assert.ok(calls)
  const count=calls
  await f.restart()
  assert.equal(run('start',{options,next:'quick'}).project,done.project)
  assert.equal((await open()).confirmed,true)
  assert.equal((await f.service().books.dispatch({type:'flow.v1',command:'list'}) as any[]).length,1)
  assert.equal(calls,count)
})
