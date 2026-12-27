import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {project} from './review-fixture.ts'
import {composeBookPrompt} from '../../packages/contracts/compose-book.ts'
import type {ZoteroOperation,ZoteroResult} from '../../packages/contracts/reader-sources.ts'

test('Zotero · only the selected attachment is read, confirmed and linked to the draft as its own source',async t=>{
  const {send,prepare,cwd,work}=await project(t)
  const calls:string[]=[]
  const book='BOOK1234',attachment='EPUB1234'
  let comment='图中的高度应为潮差。'
  t.mock.method(globalThis,'fetch',async (input:URL,init:RequestInit)=>{
    const url=new URL(input)
    assert.equal(url.origin,'http://127.0.0.1:23119')
    assert.equal(init.redirect,'error')
    assert.equal(init.method,'GET')
    const path=url.pathname.replace('/api/users/0/items','')
    calls.push(path)
    const row=(key:string,data:object)=>({key,version:1,data:{key,version:1,...data}})
    const parent=row(book,{itemType:'book',title:'灯塔与海浪',date:'2021',creators:[{lastName:'Lee'}]})
    const file=row(attachment,{itemType:'attachment',parentItem:book,title:'通读版',contentType:'application/epub+zip'})
    if(path==='/top')assert.equal(url.searchParams.get('q'),'灯塔')
    const data:Record<string,unknown>={
      '/top':[parent],['/'+book]:parent,['/'+book+'/children']:[file,row('LINK1234',{itemType:'attachment',parentItem:book,contentType:'text/html'})],
      ['/'+attachment]:file,['/'+attachment+'/children']:[
        row('HIGH1234',{parentItem:attachment,itemType:'annotation',annotationType:'highlight',
          annotationPageLabel:'ii',annotationText:'潮水高度',annotationComment:comment,annotationColor:'#eee',annotationSortIndex:'00002|000010|00100',
          annotationPosition:'{"pageIndex":3}',tags:[{tag:'校译'}]}),
        row('HIGH1235',{parentItem:attachment,itemType:'annotation',annotationType:'underline',annotationText:'只收藏',annotationSortIndex:'00001|000020|00050'}),
      ],
    }
    assert.ok(Object.hasOwn(data,path),path)
    return Response.json(data[path])
  })
  const zotero=async(operation:ZoteroOperation)=>await send({command:'zotero',operation}) as ZoteroResult
  const results=await zotero({kind:'search',query:'灯塔'})
  assert.ok(results.kind==='books'&&results.books[0].title==='灯塔与海浪')
  assert.deepEqual(calls,['/top'])
  const files=await zotero({kind:'attachments',book})
  assert.ok(files.kind==='files'&&files.files.length===1&&files.files[0].key===attachment)
  const query={book,attachment,filter:'comments'} as const
  const all=await zotero({...query,kind:'inspect',filter:'all'})
  assert.ok(all.kind==='notes'&&all.total===2&&all.count===2)
  assert.equal(all.sample[0].quote,'只收藏')
  const notes=await zotero({...query,kind:'inspect'})
  assert.ok(notes.kind==='notes'&&notes.count===1&&notes.sample[0].quote==='潮水高度')
  assert.equal(existsSync(join(work,'审校反馈')),false)
  const save={...query,kind:'save',token:notes.token} as const
  comment='本条已更新'
  await assert.rejects(()=>zotero(save),/变化/)
  assert.equal(existsSync(join(work,'审校反馈')),false)
  comment='图中的高度应为潮差。'
  const saved=await zotero(save)
  assert.ok(saved.kind==='saved')
  const again=await zotero(save)
  assert.deepEqual(saved,again)
  const file=saved.file
  const text=readFileSync(join(cwd,file.path),'utf8')
  for(const s of ['EPUB1234','HIGH1234','潮水高度','校译','图中的高度应为潮差。','pageIndex'])assert.ok(text.includes(s),s)
  assert.ok(!text.includes('只收藏'))
  assert.ok(send({command:'list'}).items.some(v=>v.key===file.key&&v.group==='feedback'))
  const draft=prepare(file.key)
  assert.equal(draft.attachmentKind,'zotero')
  const prompt=composeBookPrompt({stage:'review',review:'zotero',domain:'math',format:'epub',template:'epub',
    checks:[],article:false,compatible:false,white:false},draft)
  assert.ok(prompt.includes('Zotero')&&prompt.includes(file.path)&&!prompt.includes('浅蓝色'))
  await assert.rejects(()=>zotero({...query,book:'OTHER123',kind:'inspect'}),/附件|书籍|不匹配/)
})

test('Zotero · invalid keys and arbitrary URLs are rejected, errors explain the local-only fallback',async t=>{
  const {send}=await project(t)
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:403}))
  for(const operation of [{kind:'search',query:' '},{kind:'search',query:'A',url:'file:///c:/'},{kind:'attachments',book:'../other'}])
    assert.throws(()=>send({command:'zotero',operation} as never))
  assert.equal(mock.mock.callCount(),0)
  await assert.rejects(async()=>send({command:'zotero',operation:{kind:'search',query:'Lighthouse'}}),/高级/)
})

test('Zotero reads the next page and refuses to combine annotation pages from different library versions',async t=>{
  const {send}=await project(t)
  let changed=false
  const book='SELF0001',starts:string[]=[]
  t.mock.method(globalThis,'fetch',async(input:URL)=>{
    const url=new URL(input)
    if(url.pathname.endsWith('/'+book))return Response.json({key:book,
      data:{itemType:'attachment',title:'独立附件',contentType:'application/pdf'}})
    assert.equal(url.searchParams.get('itemType'),'annotation')
    const start=url.searchParams.get('start')!
    starts.push(start)
    const data=Array.from({length:start==='0'?100:3},(_,i)=>({
      key:'A'+String(Number(start)+i).padStart(7,'0'),
      data:{itemType:'annotation',parentItem:book,annotationType:'highlight',annotationText:'摘录 '+(Number(start)+i)}
    }))
    return Response.json(data,{headers:{'Total-Results':'103','Last-Modified-Version':changed&&start!=='0'?'2':'1'}})
  })
  const inspect=async()=>await send({command:'zotero',operation:{kind:'inspect',book,attachment:book,filter:'all'}})
  const info=await inspect()
  assert.ok(info.kind==='notes'&&info.total===103&&info.sample.length===5)
  assert.deepEqual(starts,['0','100'])
  changed=true
  await assert.rejects(inspect,/文库已变化/)
})
