import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Material} from '../../packages/contracts/book-material.ts'
import {termSheet} from '../../packages/contracts/round-sheet.ts'
import {preferredTerms,vocabulary} from '../../packages/ui/flow/vocabulary.ts'

const candidate={kind:'place',group:'places_events',source:'harbor',source_display:'Harbor',target:'港口',
  id:'T1',priority:'high',note:'地理语境',aliases:['harbour'],divergence_id:'分-1',occurrences:{total:8},
  positions:[{pdf_page:22,printed_page:14,chapter:'海岸',context:'At the harbor.'}]}
const issue={id:'分-1',title:'地名用词',issue:'沿用哪一个译法',approved:'港湾',draft:'港口',recommendation:'回看原页'}
const entry=JSON.stringify(candidate)
test('model outputs can have a candidates envelope with positions, optional divergence links and separate non-term rows',()=>{
  const parsed=vocabulary(JSON.stringify({human_approved:false,candidates:[candidate],divergences:[issue],hygiene:[{id:'1'}]}),'候选.json')
  assert.equal(parsed.terms.length,1)
  const word=parsed.terms[0]
  assert.equal(word.source,'Harbor')
  assert.equal(word.target,'港口')
  assert.equal(word.kind,'place')
  assert.equal(word.state,'candidate')
  assert.match(word.location,/22/)
  assert.equal(word.count,'8')
  assert.equal(word.divergenceId,'分-1')
  assert.equal(parsed.divergences[0].title,'地名用词')
  assert.equal(parsed.divergences[0].recommendation,'回看原页')
})
test('several Markdown sections are read with their own translated column names, ignoring alignment, notes and report tables',()=>{
  const text=['# 提取词表','有注释, 有表格。','| 优先级 | 原词 | 建议译法 | 次数 | 位置 | 与已采用词表关系 | 说明 |',
    '|---|---|---|---|---|---|---|','| 高 | light | 光 | 12 | p. 1 | 新增 | 保留 |',
    '## 其他','| 序号 | 结果 |','|---|---|','| 2 | 正常 |','原文 | 译名 | 类型','--- | --- | ---','sea | 海洋 | 术语',
    '## 人名','| 原词 | 建议译法 |','|:---|---:|','| Li | 李 |'].join('\n')
  const {terms,skipped}=vocabulary(text,'候选.md')
  assert.deepEqual(terms.map(w=>[w.source,w.target]),[['light','光'],['sea','海洋'],['Li','李']])
  assert.equal(terms[0].note,'保留')
  assert.equal(terms[0].count,'12')
  assert.equal(skipped,0)
  assert.throws(()=>vocabulary('# 分歧结果\n姓名, 存疑\n地点, 不用','分歧说明.md'))
})
test('JSON Lines supports one object per line, BOM, empty lines and malformed records without shifting other rows',()=>{
  const rows=['\ufeff'+entry,'',JSON.stringify({term:'level',suggested_translation:'水平'}),'{bad',JSON.stringify({原词:'time',建议译法:'时间'}),JSON.stringify({status:'progress'})]
  for(const name of ['草稿.jsonl','terms.ndjson','terms.json']){
    const result=vocabulary(rows.join('\r\n'),name)
    assert.deepEqual(result.terms.map(t=>t.target),['港口','水平','时间'])
    assert.equal(result.skipped,2)
    assert.ok(!result.terms.some(t=>t.state==='adopted'))
  }
  assert.throws(()=>vocabulary('{bad}\nnot terms','bad.jsonl'))
  assert.throws(()=>vocabulary('{"status":"ok","project":"not a glossary"}','校验.json'))
})
test('bare arrays, typed glossary objects, simple dictionaries and escaped separators keep existing behavior',()=>{
  assert.equal(vocabulary('{"water":"水"}','word.json').terms[0].target,'水')
  assert.equal(vocabulary('{"terms":[{"source":"water","target":"水"}]}','terms.json').terms[0].source,'water')
  assert.equal(vocabulary('| 原词 | 中文译名 |\n| --- | --- |\n| a\\|b | 整除 |','word.md').terms[0].source,'a|b')
})

test('the latest edition can be named for the task, not for the glossary, and reports are supplementary',()=>{
  const file=(name:string,updated:number,dir='本项目术语表'):Material=>({
    key:dir+name,group:'terms',path:'翻译项目/书/'+dir+'/'+name,name,size:90,updated})
  const report=file('重点分歧.md',6),summary=file('初翻-今天.md',5)
  const current=file('初翻-今天.json',4),older=file('术语表.json',2)
  const same=file(current.name,4,'工作文件/会话稿/本轮/out')
  const later=file('terms-明天.jsonl',10,'工作文件/会话稿/下一轮')
  assert.equal(preferredTerms([report,summary,current,older]),current)
  assert.equal(preferredTerms([report,same,current,older]),current)
  assert.equal(preferredTerms([{...same,updated:7},report,current,older]),current)
  assert.equal(preferredTerms([later,report,summary,current,older]),later)
  assert.equal(preferredTerms([report,summary,older]),summary)
  assert.equal(preferredTerms([{...current,size:2},older]),older)
  assert.equal(preferredTerms([]),undefined)
})
test('candidate records remain proposals even if an AI marked them approved',()=>{
  const text=JSON.stringify({candidates:[{source:'beacon',target:'航标',state:'approved'}]})
  assert.equal(vocabulary(text,'候选.json').terms[0].state,'candidate')
})

test('glossary module references are traceable and malformed provenance fails closed',()=>{
  const ref='预设配置/翻译模组/数学/glossary.locked.json#domain.definition'
  const valid=vocabulary(JSON.stringify({candidates:[
    {source:'domain',target:'定义域',state:'approved',module_ref:'  '+ref+'  '},
    {source:'legacy',target:'旧译名',state:'approved'},
  ]}),'候选.json').terms
  assert.equal(valid[0].module_ref,ref)
  assert.equal(valid[0].state,'candidate')
  assert.equal(valid[0].truncated,false)
  assert.equal(valid[1].module_ref,undefined)
  assert.equal(valid[1].state,'candidate')
  assert.equal(valid[1].truncated,false)
  const invalid=[
    42,null,'预设配置/翻译模组/数学/other.json#domain.definition',
    '预设配置/翻译模组/数学/glossary.locked.json',
    '../预设配置/翻译模组/数学/glossary.locked.json#domain.definition',
    ref+'\n','预设配置/翻译模组/'+'数'.repeat(513)+'/glossary.locked.json#domain.definition',
  ]
  const parsed=vocabulary(JSON.stringify({candidates:invalid.map((module_ref,i)=>({
    id:'bad-'+i,source:'term-'+i,target:'候选-'+i,state:'approved',module_ref,
  }))}),'候选.json')
  assert.equal(parsed.terms.length,invalid.length)
  for(const [i,term] of parsed.terms.entries()){
    assert.equal(term.source,'term-'+i)
    assert.equal(term.state,'candidate')
    assert.equal(term.module_ref,undefined)
    assert.equal(term.truncated,true)
  }
})

test('glossary module references reject Unicode format controls without dropping candidates',()=>{
  const controls=['\u200e','\u200f','\u2060']
  const parsed=vocabulary(JSON.stringify({candidates:controls.map((control,i)=>({
    id:'format-'+i,source:'format-'+i,target:'候选-'+i,state:'approved',
    module_ref:'预设配置/翻译模组/数'+control+'学/glossary.locked.json#domain.definition',
  }))}),'候选.json')
  assert.deepEqual(parsed.terms.map(term=>[term.source,term.state,term.module_ref,term.truncated]),
    controls.map((_,i)=>['format-'+i,'candidate',undefined,true]))
})

test('legacy flat dictionaries keep a word named module_ref without rebinding rows',()=>{
  const value={source:'源头',target:'目标',module_ref:'模组引用'}
  const parsed=vocabulary(JSON.stringify(value),'terms.json')
  assert.deepEqual(parsed.terms.map(term=>[term.source,term.target]),Object.entries(value))
})

test('domain metadata is searchable in the preview and does not replace a term type or a real dispute',()=>{
  const rows={categories:[{id:'sets',name:'集合论'}],candidates:[
    {source:'domain',target:'定义域',sense:'函数输入',category_ids:['sets'],note:'依据原句',divergence_id:'分-1'},
    {source:'domain',target:'领域',category:'知识表示',Note:'语境不同',reason:'模型理由',comment:'候选备注'},
    {source:'domain',target:'区域',category_ids:['other']},
  ],divergences:[issue]}
  const parsed=vocabulary(JSON.stringify(rows),'词表.json')
  const {terms}=parsed
  assert.match(terms[0].labels,/集合论.*函数输入/s)
  assert.deepEqual(terms.map(t=>t.note),['依据原句','语境不同',''])
  assert.deepEqual(termSheet(parsed).rows.map(r=>r.rationale),['依据原句','语境不同',''])
  assert.equal(terms[0].dispute?.id,'分-1')
  assert.equal(terms[1].kind,'term')
  assert.match(terms[1].labels,/知识表示/)
  assert.ok(!terms[1].dispute&&!terms[2].dispute)
  assert.match(terms[2].labels,/other/)
  const csv=vocabulary('source,target,category,sense,expansion,Note\nP,概率,概率论,事件,probability,参见定义','词表.csv')
  assert.match(csv.terms[0].labels,/概率论.*事件.*probability/s)
  assert.equal(csv.terms[0].note,'参见定义')
  assert.equal(vocabulary('{"source":"a","target":"乙","category":"name"}','旧文件.json').terms[0].kind,'name')
})

test('category lookups keep unambiguous evidence and flag long labels before a decision',()=>{
  const rows={
    categories:[{id:'a',name:'甲'},{id:'a',name:'乙'},{id:'huge',name:'丙'.repeat(4001)}],
    terms:[{source:'bank',category_ids:['a']},{source:'domain',category_ids:['huge']}],
  }
  const {terms}=vocabulary(JSON.stringify(rows),'terms.json')
  assert.equal(terms[0].scope.category,'a')
  assert.ok(terms[1].truncated)
})

test('ordinary dictionary keys that resemble metadata or column names are not lost',()=>{
  const plain={source:'源头',water:'水',air:'空气',type:'类型',error:'错误',version:'版本'}
  const {terms}=vocabulary(JSON.stringify(plain),'术语表.json')
  assert.deepEqual(terms.map(t=>[t.source,t.target]),Object.entries(plain))
  const single=vocabulary('{"source":"水","target":"water"}','单条.json')
  assert.equal(single.terms[0].target,'water')
})
test('words resembling field names inside a Markdown table cannot change the column mapping',()=>{
  const text='| 原词 | 译名 | 类型 |\n| --- | --- | --- |\n| translation | 翻译 | 术语 |\n| rotation | 转动 | 术语 |'
  const {terms}=vocabulary(text,'术语表.md')
  assert.deepEqual(terms.map(t=>[t.source,t.target]),[['translation','翻译'],['rotation','转动']])
})
test('an unapproved file or line cannot claim that a term has already been accepted',()=>{
  const row={source:'beacon',target:'航标',state:'approved'}
  const examples=['entries','terms'].map(key=>JSON.stringify({[key]:[row],human_approved:false}))
  for(const text of [...examples,JSON.stringify({...row,human_approved:false})])
    assert.equal(vocabulary(text,'terms.jsonl').terms[0].state,'candidate')
})
test('forward links win and conflicting or non-unique links must not be guessed',()=>{
  const first={...issue,id:'D1',title:'First',related_candidates:['T1','T2']}
  const second={...issue,id:'D2',title:'Second',related_candidates:['T2']}
  const records=[{...candidate,id:'T1',divergence_id:'D2'},{...candidate,id:'T2',divergence_id:null}]
  const doc=JSON.stringify({candidates:records,divergences:[first,second]})
  const resolved=vocabulary(doc,'terms.json').terms
  assert.equal(resolved[0].dispute?.title,'Second')
  assert.equal(resolved[1].dispute,undefined)
  assert.ok(resolved[1].unresolved)
  const repeated=vocabulary([doc,doc].join('\n'),'terms.jsonl').terms
  assert.ok(repeated.every(t=>!t.dispute&&t.unresolved))
})

test('a string dictionary containing both source and target alongside other words keeps every pair',()=>{
  const plain={source:'源头',target:'目标',stream:'水流'}
  const dict=vocabulary(JSON.stringify(plain),'术语表.json')
  assert.deepEqual(dict.terms.map(t=>[t.source,t.target]),Object.entries(plain))
  const single={source:'stream',target:'水流',note:'地理',kind:'term'}
  const row=vocabulary(JSON.stringify(single),'单条.json')
  assert.equal(row.terms.length,1)
  assert.equal(row.terms[0].note,'地理')
  assert.equal(vocabulary(JSON.stringify(plain),'terms.jsonl').terms.length,1)
})

test('new metadata keys never renumber an existing top-level dictionary or rebind an earlier choice',()=>{
  for(const key of ['sense','义项','领域','全称','expansion','category_ids','Note']){
    const value={source:'A',target:'B',[key]:'C'}
    const parsed=vocabulary(JSON.stringify(value),'terms.json')
    assert.deepEqual(parsed.terms.map(t=>[t.source,t.target]),Object.entries(value),key)
    for(const row of [vocabulary(JSON.stringify(value),'terms.jsonl'),vocabulary(JSON.stringify({candidates:[value]}),'terms.json')]){
      assert.equal(row.terms.length,1)
      assert.equal(row.terms[0].source,'A')
      assert.equal(row.terms[0].target,'B')
      assert.equal(row.terms[0].note,key==='Note'?'C':'')
      if(key!=='Note')assert.match(row.terms[0].labels,/C/)
    }
  }
})
