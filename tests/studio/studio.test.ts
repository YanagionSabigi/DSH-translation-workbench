import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID, createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {execFileSync} from 'node:child_process'
import {PublicationService} from '../../packages/core/publication.ts'
import {builtins,centered,samplePeople,type Design,type StudioJob} from '../../packages/contracts/studio.ts'
import type {Edition} from '../../packages/contracts/publication.ts'

const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')
function setup(){
  const tmp=resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  const root=mkdtempSync(join(tmp,'studio-'))
  const open=()=>new PublicationService(root,resolve('workers/pdf_epub.py'))
  let db=open()
  const call=(command:string,params:object={})=>db.studio({type:'studio.v1',command,...params})
  const get=(id:string)=>call('get',{id}) as StudioJob
  const wait=async(id:string)=>{
    for(let i=0;i<300;i++){
      const job=get(id)
      if(job.state==='done')return job
      if(job.state!=='running')assert.fail(job.error??job.state)
      await delay(70)
    }
    throw Error('render timeout')
  }
  return {root,call,get,wait,db:()=>db,restart:async()=>{await db.close();db=open()},
    cleanup:async()=>{await db.close();rmSync(root,{force:true,recursive:true})}}
}
const input:Design={title:'春水',author:'试读',series:'选读',subtitle:'第三辑',format:'epub',
  settings:{...builtins[0].settings,rules:{...builtins[0].settings.rules,people:samplePeople},
    layout:{...builtins[0].settings.layout,cover:'none'}},
  source:{kind:'text',text:'# 山中\n\nNewton说: "第一句, 3.14."\n\n> 数学是语言。'}}

test('presets are append-only and jobs cannot be used for path access',async t=>{
  const f=setup();t.after(f.cleanup)
  const request={id:randomUUID(),name:'我的试读',settings:input.settings}
  const first=f.call('save',request)
  assert.deepEqual(f.call('save',request),first)
  assert.throws(()=>f.call('save',{...request,name:'改名'}))
  const next=f.call('save',{...request,id:randomUUID(),settings:builtins[2].settings})
  assert.equal((next as {revision:number}).revision,2)
  assert.throws(()=>f.call('start',{id:randomUUID(),input:{...input,tex:'\\input{stuff}'}}))
  assert.throws(()=>f.call('get',{id:'../x'}))
  assert.throws(()=>f.call('download',{file:'../../../..',offset:0,id:randomUUID()}))
  await f.restart()
  assert.deepEqual(f.call('save',request),first)
})
test('image import, digest and cancellation, no late or unverified downloads',async t=>{
  const f=setup();t.after(f.cleanup)
  const id=randomUUID(), photo=randomUUID(), bytes=Buffer.alloc(70,82)
  const image={id:photo,sha256:sha(bytes),size:bytes.length}
  f.call('image',image)
  const chunk={id:photo,data:bytes.subarray(0,30).toString('base64'),offset:0}
  const one=f.call('upload',chunk)
  assert.deepEqual(one,f.call('upload',chunk))
  assert.throws(()=>f.call('upload',{...chunk,data:'AA=='}))
  assert.throws(()=>f.call('original',{id:photo,offset:0}))
  const settings={...input.settings,layout:{...input.settings.layout,cover:'photo'}}
  assert.throws(()=>f.call('start',{id,input:{...input,settings,cover:{id:photo,sha256:image.sha256,crop:centered}}}))
  assert.throws(()=>f.call('upload',{id:photo,data:bytes.subarray(30).toString('base64'),offset:30}))
  f.call('start',{id,input})
  f.call('cancel',{id})
  await f.restart()
  assert.equal(f.get(id).state,'cancelled')
  assert.throws(()=>f.call('download',{id,file:'epub',offset:0}))
})
test('real publication, frozen options, download after restart and modified artifact detection',async t=>{
  const f=setup();t.after(f.cleanup)
  const id=randomUUID()
  f.call('start',{id,input})
  assert.equal((f.call('start',{id,input}) as StudioJob).id,id)
  assert.throws(()=>f.call('start',{id,input:{...input,title:'换书名'}}))
  const done=await f.wait(id)
  assert.equal(done.stats.replaced,1)
  assert.ok(done.result?.files.epub)
  await f.restart()
  assert.deepEqual(f.get(id),done)
  const dl=()=>f.call('download',{id,file:'epub',offset:0}) as {data:string}
  const b=Buffer.from(dl().data,'base64')
  assert.equal(sha(b),done.result.files.epub.sha256)
  b[4]^=1
  writeFileSync(join(f.root,'studio',id,'book.epub'),b)
  assert.throws(dl)
})
test('restyling a PDF binds the finished extraction, does not call recognition and detects stale structure',async t=>{
  const f=setup();t.after(f.cleanup)
  const src=join(f.root,'湖上.pdf'),id=randomUUID()
  execFileSync('python',['-E','-P','-B','-X','utf8','tests/export/mixed.py',src])
  const data=readFileSync(src)
  const pdf=(command:string,extra:object={})=>f.db().dispatch({type:'publication.v1',command,id,...extra}) as Edition
  pdf('begin',{name:'湖上.pdf',size:data.length,sha256:sha(data)})
  for(let i=0;i<data.length;i+=90000)pdf('append',{offset:i,data:data.subarray(i,i+90000).toString('base64')})
  pdf('inspect')
  for(let i=0;i<200&&pdf('get').state==='inspecting';i++)await delay(60)
  pdf('start',{options:{mode:'text',title:'湖上',author:'',pages:'1,4'}})
  for(let i=0;i<200&&pdf('get').state==='running';i++)await delay(60)
  assert.equal(pdf('get').state,'done')
  const peek=f.call('peek',{id}) as {title:string}
  assert.equal(peek.title,'湖上')
  const job=randomUUID()
  const book=join(f.root,id,'book.epub.work/book.json')
  const before=readFileSync(book)
  f.call('start',{id:job,input:{...input,source:{kind:'edition',id}}})
  await f.wait(job)
  assert.deepEqual(readFileSync(book),before)
  writeFileSync(book,Buffer.concat([before,Buffer.from('\n')]))
  assert.throws(()=>f.call('peek',{id}))
})
