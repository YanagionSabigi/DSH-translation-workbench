import {test} from 'node:test'
import assert from 'node:assert/strict'
import {difference, compare, highlight, jobNotice} from '../../packages/ui/reading.ts'

test('show the exact edited middle and never split an emoji or HTML-like manuscript text', () => {
  assert.deepEqual(difference('甲🙂<script>甲','甲🙌<script>甲'),
    {same:'甲',removed:'🙂',inserted:'🙌',tail:'<script>甲'})
  assert.deepEqual(difference('abc','ab'),{same:'ab',removed:'c',inserted:'',tail:''})
  assert.deepEqual(difference('','稿'),{same:'',removed:'',inserted:'稿',tail:''})
})
test('overlapping notes highlight a single span without changing the text', () => {
  assert.deepEqual(highlight('甲🙂abc', [{start:1,end:3},{start:2,end:4}]),
    [{value:'甲',marked:false},{value:'🙂ab',marked:true},{value:'c',marked:false}])
})
test('failed, interrupted and partial requests have distinct explanations', () => {
  assert.match(jobNotice('MISSING_ID'), /缺少/)
  assert.match(jobNotice('EXTERNAL_STATE_UNKNOWN'), /未知/)
  assert.notEqual(jobNotice('AUTH'),jobNotice('TIMEOUT'))
})

test('multiple edits leave unchanged links and protected markers readable in the review',()=>{
  const shared = '1.25 和 https://example.org/a.b 与 ⟦AT:math:m01⟧'
  const left = '前。'+shared+'。旧', right='首。'+shared+'。新'
  const diff = compare(left,right)
  assert.ok(diff.some(part=>part.kind==='equal' && part.text.includes(shared)))
  for(const [a,b] of [[left,right],['',''],['测试🙂换行\n','测乙🙂分行\n'],['甲'.repeat(900),'乙'.repeat(900)]]){
    const chunks = compare(a,b)
    assert.equal(chunks.filter(x=>x.kind!=='add').map(x=>x.text).join(''),a)
    assert.equal(chunks.filter(x=>x.kind!=='remove').map(x=>x.text).join(''),b)
  }
})

test('long review diffs leave distant equal material intact and never separate a grapheme',()=>{
  const shared='潮位观测结束后。'.repeat(1200)+' ⟦AT:math:m01⟧ '
  const a='👨‍👩‍👦 一定'+shared+'a\u0308结尾', b='👨‍👩‍👧 未必'+shared+'a\u0301结尾'
  const chunks=compare(a,b)
  const collect=(kind:string)=>chunks.filter(x=>x.kind===kind).map(x=>x.text).join('')
  assert.equal(collect('equal')===' '+shared+'结尾',true,'unchanged material was highlighted')
  assert.equal(collect('remove'),'👨‍👩‍👦一定a\u0308')
  assert.equal(collect('add'),'👨‍👩‍👧未必a\u0301')
  assert.equal(difference('🌊👩🏽‍💻x','🌊👩🏻‍💻x').same,'🌊')
  assert.equal(difference('a\u0301','a\u0300').removed,'a\u0301')
})

test('bounded long diffs reconstruct both sides for sparse changes, large insertions and full rewrites',()=>{
  const common='风浪变幻，潮水退去。'.repeat(120)
  for(const [a,b] of [
    [common+'终','·'+common],['前'+common+'末',common+'末注'],
    ['👩🏽‍💻'+common,'👩🏻‍💻'+'乙'.repeat(1100)],
    [common+'.'.repeat(500),common+'a'.repeat(510)],
    [common,common.slice(5)],['甲'.repeat(11000),'乙'.repeat(11000)],
    [common.replaceAll('。','!'),common.replaceAll('，','；')],
    [common+'甲',common+'乙'],[common,'始'+common+'终'],
  ]){
    const edits=compare(a,b)
    assert.equal(edits.filter(x=>x.kind!=='add').map(x=>x.text).join('')===a,true,'missing original')
    assert.equal(edits.filter(x=>x.kind!=='remove').map(x=>x.text).join('')===b,true,'missing suggestion')
    assert.ok(edits.every((c,i)=>c.text.length&&c.text.isWellFormed()&&c.kind!==edits[i-1]?.kind))
  }
})

test('sparse long reviews agree on edit cost with the short exact comparison',()=>{
  const pad='潮'.repeat(760)
  let seed=421
  const next=()=>seed=seed*48271%2147483647
  const random=()=>Array.from({length:next()%38},()=>'甲乙丙丁'[next()%4]).join('')
  const cost=(changes:ReturnType<typeof compare>)=>changes.reduce((sum,c)=>sum+(c.kind==='equal'?0:c.text.length),0)
  for(let i=0;i<120;i++){
    const left=random(),right=random()
    const script=compare(pad+left,pad+right)
    assert.equal(cost(script),cost(compare(left,right)))
    assert.equal(script.filter(c=>c.kind!=='add').map(c=>c.text).join(''),pad+left)
    assert.equal(script.filter(c=>c.kind!=='remove').map(c=>c.text).join(''),pad+right)
  }
})
