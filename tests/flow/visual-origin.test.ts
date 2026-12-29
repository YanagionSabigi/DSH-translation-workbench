import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {visualInventory} from '../../packages/core/flow/visual-inventory.ts'
import type {Origin} from '../../packages/core/flow/visual-origin.ts'
import {project} from './review-fixture.ts'

async function manuscript(t:TestContext,blocks:object[]|string,origin?:Origin){
  const p=await project(t)
  const home={root:p.cwd,dir:dirname(p.work),scope:'',common:undefined,work:p.work,input:join(p.work,'cache.json')}
  const name=typeof blocks==='string'?'稿.md':'book.json'
  mkdirSync(p.chat,{recursive:true})
  writeFileSync(join(p.chat,name),typeof blocks==='string'?blocks:JSON.stringify({
    metadata:{title:'图录'},chapters:[{id:'c',title:'图表',blocks}],
  }))
  const key=p.send({command:'visual_sources'}).items.find(row=>row.name===name)!.key
  return visualInventory(home,key,origin)
}

test('restoring figure text preserves the original caption formula and the following paragraph',async t=>{
  const caption='Description $x$'
  const inventory=await manuscript(t,[
    {kind:'figure',inline:[{text:caption}]},
    {kind:'paragraph',inline:[{text:'$y$'}]},
  ])
  assert.deepEqual(inventory.rows.map(row=>row.id),['img-0001','eq-0002','eq-0003'])
  const copy=inventory.render!(row=>row.kind==='image'?{text:{content:'A',caption}}:undefined)
  assert.deepEqual(copy.origin.numbers,[2,3])
})

test('a restored table gets new math IDs while preserved styled caption runs keep their translation history',async t=>{
  const inline=[{text:'Fig'},{text:' '},{text:'$x$ and $x$',styles:['italic']}]
  const inventory=await manuscript(t,[{kind:'table-image',inline}],{
    numbers:[4,8,6],highWater:10,previous:{8:'Old $x$',6:'Earlier $x$'},
  })
  const copy=inventory.render!(row=>row.kind==='image'?{text:{
    content:'',rows:[['$x$','$y$']],caption:row.caption,
  }}:undefined)
  assert.deepEqual(copy.origin.numbers,[11,12,8,6])
  const blocks=JSON.parse(copy.text).chapters[0].blocks
  assert.deepEqual(blocks[1].inline,inline)
  const reopened=await manuscript(t,blocks,copy.origin)
  assert.deepEqual(reopened.rows.map(row=>[row.id,row.current_translation,row.previous_translation]),[
    ['eq-0011',undefined,undefined],['eq-0012',undefined,undefined],
    ['eq-0008','$x$ and $x$','Old $x$'],['eq-0006','$x$ and $x$','Earlier $x$'],
  ])
})

test('removed, rewritten and metadata-only captions cannot lend an ID to identical math in another figure',async t=>{
  const caption='Description $x$'
  const figure=(page:number)=>({kind:'figure',page,inline:[{text:caption}]})
  const inventory=await manuscript(t,[
    figure(1),figure(2),{kind:'image',page:3,caption},figure(4),
  ],{numbers:[1,2,3,4,5,6,7],highWater:7,previous:{2:'Deleted',4:'Rewritten',7:'Preserved'}})
  const copy=inventory.render!(item=>{
    if(item.kind!=='image')return
    if(item.page===1)return {omit:true}
    if(item.page===2)return {text:{content:'$x$',caption:'New $x$'}}
    if(item.page===3)return {text:{content:'A',caption}}
    return {text:{content:'$$x$$',caption}}
  })
  assert.deepEqual(copy.origin,{numbers:[8,9,10,11,7],highWater:11,previous:{7:'Preserved'}})
})

test('restored Markdown math keeps literal image titles separate from existing caption paragraphs',async t=>{
  const inventory=await manuscript(t,'![Figure](media/chart.png "Description $x$")\n\nDescription $x$\n\n$y$\n')
  const copy=inventory.render!(item=>item.kind==='image'?{text:{content:'$x$',caption:item.caption}}:undefined)
  assert.equal(copy.text,'$x$\n\nDescription \\$x\\$\n\nDescription $x$\n\n$y$\n')
  assert.deepEqual(copy.origin.numbers,[4,2,3])
})
