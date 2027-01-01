import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {existsSync,linkSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {PublicationService} from '../../packages/core/publication.ts'
import {saveMemory} from '../../packages/core/flow/workshop.ts'
import {randomUUID} from 'node:crypto'
import {composeBookPrompt} from '../../packages/contracts/compose-book.ts'
import {workshopRequest} from '../../packages/contracts/workshop.ts'
import {draftRequest} from '../../packages/contracts/book-draft.ts'

function setup(t:TestContext){
  const tmp=resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  const dir=mkdtempSync(join(tmp,'workshop-')),root=join(dir,'workspace')
  mkdirSync(root)
  const pub=new PublicationService(join(dir,'storage'),resolve('workers/pdf_epub.py'),{live:false},undefined,root)
  t.after(()=>pub.close())
  const list=()=>pub.workshop({type:'workshop.v1',command:'list'})
  return {pub,list,root}
}

test('workshop lists only validated local data and composes reusable modules with multiple source editions',async t=>{
  const {pub,list,root}=setup(t)
  assert.deepEqual(list(),{modules:[],memories:[],ignored:0})
  assert.ok(!existsSync(join(root,'预设配置')))
  const one=saveMemory(root,{name:'潮汐',rules:'术语按义项处理。'})
  const two=saveMemory(root,{name:'天文',rules:'星座用全名。'})
  assert.equal(list().memories.length,2)
  const recipe={name:'观测手册',instruction:'保留观测单位，区分经济与物理计量。',builtins:['math','general'],modules:[],memories:[one.key,two.key]}
  const compose=()=>pub.workshop({type:'workshop.v1',command:'compose',recipe})
  const result=compose()
  assert.match(result.prompt!,/translation-module\.v1/)
  for(const value of [one.path,one.sha,two.path,two.sha,'翻译模组/数学','翻译模组/通用',recipe.instruction,result.output!])
    assert.ok(result.prompt!.includes(value))
  assert.ok(!existsSync(join(root,result.output!)))
  assert.notEqual(result.output,compose().output)
  const data={type:'translation-module.v1',base:'math',name:recipe.name,rules:'译法区分观测与定义。',terms:[{source:'period',target:'周期'}]}
  const path=join(root,result.output!)
  writeFileSync(path,JSON.stringify(data))
  const selected=list().modules[0]
  assert.equal(selected.name,data.name)
  assert.equal(selected.base,'math')
  const other=pub.workshop({type:'workshop.v1',command:'compose',recipe:{...recipe,modules:[selected.key]}})
  assert.ok(other.prompt!.includes(selected.sha))
  const id=randomUUID()
  const book=await pub.books.dispatch({type:'flow.v1',command:'create',mode:'quick',id,input:{kind:'text',title:'观测',text:'Two waves.'}}) as {revision:number}
  const body={type:'book-draft.v1',source:{kind:'book',id,revision:book.revision},stage:'terms',domain:'math',customModule:selected.key,memories:[one.key]}
  const files=pub.prepareDraft(body)
  const prompt=composeBookPrompt({stage:'terms',format:'epub',template:'epub',domain:'math',article:false,white:false,checks:[]},files)
  assert.ok(prompt.includes(selected.path)&&prompt.includes(one.path)&&prompt.includes(one.sha))
  assert.ok(!prompt.includes(two.path))
  assert.match(prompt,/人工决定/)
  assert.throws(()=>pub.prepareDraft({...body,domain:'economics'}),/模组/)
  writeFileSync(path,JSON.stringify({...data,rules:'已变化'}))
  assert.throws(()=>pub.prepareDraft(body),/变化/)
  assert.throws(()=>pub.prepareDraft({...body,customModule:undefined,stage:'layout'}),/翻译/)
  assert.throws(()=>draftRequest.parse({...body,memories:[one.key,one.key]}))
  assert.throws(()=>workshopRequest.parse({type:'workshop.v1',command:'compose',recipe:{...recipe,output:'../x'}}))
})

test('invalid, oversized, duplicate-link and foreign resources cannot be selected as working memories',t=>{
  const {root,list,pub}=setup(t)
  const memory=saveMemory(root,{name:'示例',rules:'不擅改。'})
  const path=join(root,memory.path)
  linkSync(path,join(root,'alias'))
  assert.equal(list().memories.length,0)
  const folder=join(root,'预设配置','工作记忆')
  writeFileSync(join(folder,'invalid.json'),'{}')
  writeFileSync(join(folder,'bad.json'),JSON.stringify({type:'work-memory.v1',name:'错误',rules:'规则',run:'ignored'}))
  writeFileSync(join(folder,'huge.json'),'a'.repeat(1048577))
  assert.equal(list().memories.length,0)
  assert.throws(()=>pub.workshop({type:'workshop.v1',command:'compose',recipe:{
    name:'丢失',instruction:'试验',builtins:[],modules:[],memories:[memory.key]}}),/变化/)
})

test('a full collection still reuses an identical memory and never reports an invisible addition as saved',t=>{
  const {root,list}=setup(t)
  const data={name:'阅读记录',rules:'核对编号。'}
  const old=saveMemory(root,data)
  const dir=join(root,'预设配置','工作记忆')
  for(let i=0;i<511;i++)writeFileSync(join(dir,i+'.json'),JSON.stringify({type:'work-memory.v1',...data}))
  assert.equal(list().memories.length,512)
  assert.equal(saveMemory(root,data).key,old.key)
  assert.throws(()=>saveMemory(root,{...data,rules:'新写法。'}),/空间/)
  assert.equal(list().ignored,0)
})
