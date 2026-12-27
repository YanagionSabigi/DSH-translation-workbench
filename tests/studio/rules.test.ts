import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ruleSet, type RuleSet} from '../../packages/contracts/rules.ts'
import {formatter, resolveName} from '../../packages/core/rules/format.ts'
import {preview, begin} from '../../packages/core/runs.ts'
import {initial} from '../../packages/core/state.ts'
import {randomUUID} from 'node:crypto'

const people:RuleSet['people']=[
  {source:'Newton',chinese:'牛顿',latin:'Newton',system:'latin'},
  {source:'Soseki',chinese:'夏目漱石',latin:'Soseki',system:'han'},
  {source:'Анна',chinese:'安娜',latin:'Anna',system:'other'},
  {source:'Mia',chinese:'',latin:'',system:'unknown'},
]
const rules:RuleSet={punctuation:'full',quotes:'follow',spacing:true,mode:'D',people,extra:''}
const fmt=(settings:Partial<RuleSet>={})=>formatter({...rules,...settings})
test('explicit name systems, no guesses and no partial latin substitutions',()=>{
  for (const [mode,labels] of [
    ['A',['牛顿','夏目漱石','安娜','Mia']],['B',['Newton','Soseki','Anna','Mia']],
    ['C',['Newton','Soseki','Анна','Mia']],['D',['Newton','夏目漱石','Anna','Mia']],
  ] as const) assert.deepEqual(people.map(p=>resolveName(p,mode).target),labels)
  const out=fmt()('Soseki和Анна读过Mia的书, Newtonian与Newton不同.')
  assert.equal(out.text,'夏目漱石和 Anna 读过 Mia 的书，Newtonian 与 Newton 不同。')
  assert.deepEqual(out.missing,['Mia'])
  assert.equal(out.matches.length,4)
  assert.equal(fmt({mode:'A'})('Newtonian Newton–Leibniz').text,'Newtonian 牛顿–Leibniz')
})
test('longest literal wins, conflicting replacements cannot silently cascade',()=>{
  const extended=[...people,{...people[0],source:'Isaac Newton',chinese:'艾萨克·牛顿'}]
  assert.equal(fmt({people:extended,mode:'A'})('Isaac Newton说').text,'艾萨克·牛顿说')
  assert.equal(ruleSet.safeParse({...rules,people:[...people,people[0]]}).success,false)
  assert.equal(ruleSet.safeParse({...rules,mode:'A',people:[{...people[0],chinese:'Mia'},people[3]]}).success,false)
})
test('mode and quote conventions respect numbers, names, protected markup and non-cascading reruns',()=>{
  const code='⟦AT:math:m01⟧ $f(x,y)$ https://example.org/a.b?x=1&y=2 10.1000/abc.3 a@example.org v1.4.3'
  const content='他说: "好." 随后离开. 结果为3.14, 重50 kg. '+code
  const full=fmt()(content)
  assert.equal(full.text,'他说：“好。”随后离开。结果为 3.14，重 50kg。'+code)
  const half=fmt({punctuation:'half'})(full.text)
  assert.equal(half.text,'他说: "好." 随后离开. 结果为 3.14, 重 50kg. '+code)
  assert.equal(fmt({quotes:'corner'})('她说:“外层‘内层’。”').text,'她说：「外层『内层』。」')
  assert.equal(fmt({punctuation:'half'})('解释（附注）后继续。').text,'解释 (附注) 后继续.')
  assert.equal(fmt()("don't change O'Neil, 2026年8月.").text,"don't change O'Neil，2026 年 8 月。")
  for (const [mode,content] of [['full',full.text],['half',half.text]] as const)
    assert.equal(fmt({punctuation:mode})(content).text,content)
})
test('preserve mode, filenames, literal code, tokens and DOI survive',()=>{
  const code='“例”,  A. ' + String.fromCharCode(96)+'Newton,()'+String.fromCharCode(96)+' 版本a.pdf 和 10.11378/abc-1.2'
  assert.equal(fmt({punctuation:'source',mode:'C',spacing:false})(code).text,code)
  assert.ok(fmt({mode:'A'})(code).text.includes('Newton,()'))
  const sample='公式\\(a,b\\)和⟦AT:footnote:x⟧, 代码C:\\abc\\file.py, 见https://example.org/a.b。'
  const norm=fmt()(sample).text
  for(const term of ['\\(a,b\\)','⟦AT:footnote:x⟧','C:\\abc\\file.py','https://example.org/a.b'])assert.ok(norm.includes(term))
})
test('decimals, balanced link targets, file extensions, ellipsis and literal examples retain their meaning',()=>{
  const f=fmt({mode:'A'})
  const sentence='重１２.３kg, 体温３６．５℃, 共12,345.67元. 12:35后...'
  assert.equal(f(sentence).text,'重 12.3kg，体温 36.5℃，共 12,345.67 元。12:35 后...')
  assert.equal(fmt({punctuation:'source',mode:'C',spacing:false})(sentence).text,sentence)
  for(const term of ['A.JpG','Newton.PNG','abc.tar.GZ','https://example.org/a_(b)','https://example.org/a_(b_(c))',
    '10.1201/abc(foo)','⟦AT:figure:Newton⟧','Newton@example.org','3.14','a.b.EpUb']){
    assert.ok(f('见'+term+', 下一项.').text.includes(term),term)
  }
  const url='https://example.org/a_(b)'
  assert.equal(f('见('+url+').').text,'见（'+url+'）。')
  assert.equal(f('他说: "再见..."').text,'他说：“再见...”')
  assert.equal(f('今早1.25和 30 ℃.').text,'今早 1.25 和 30℃。')
})
test('a multi-line formula or literal block is never reparsed as names or punctuation',()=>{
  for(const raw of ['$$\nNewton(a,b)\n$$','$\nNewton(a,b)\n$','\\[\n Newton=1.2, a=3\n\\]',String.fromCharCode(96).repeat(3)+'\nNewton()\n'+String.fromCharCode(96).repeat(3)])
    assert.equal(fmt({mode:'A'})(raw).text,raw)
  const f=fmt({people:[{...people[0],source:'α',chinese:'不应替换'}],mode:'A'})
  assert.equal(f('α, 🙂').text,'α，🙂')
})
test('a preview only sends relevant names, freezes the selected policy and retains its project baseline',()=>{
  const p=initial({kind:'text',name:'规则试验',paragraphs:['Newton wrote this.'],project_id:randomUUID()}).state
  const req={operation:'translate' as const,segment_ids:[p.segments[0].segment_id],instruction:''}
  const old=preview(p,req,'dsh-agent')
  const plan=preview(p,{...req,rules:{...rules,mode:'A',extra:'简洁'}},'dsh-agent')
  assert.match(plan.prompt,/牛顿/)
  assert.match(plan.prompt,/简洁/)
  assert.doesNotMatch(plan.prompt,/安娜|Soseki/)
  assert.doesNotMatch(plan.system,/demo-v1/)
  assert.notEqual(plan.input_hash,old.input_hash)
  assert.throws(()=>begin(p,{command:'execute',project_id:p.project_id,idempotency_key:randomUUID(),
    input_hash:plan.input_hash,request:{...req,rules}},'dsh-agent'),/重新预览/)
  assert.equal(p.jobs.length,0)
  assert.equal(p.rule_snapshot_id,old.rule_snapshot_id)
})
