import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkText,defaultOptions,policies,type Check} from '../../packages/contracts/check-options.ts'
import {vocabulary} from '../../packages/ui/flow/vocabulary.ts'
import {guideFor} from '../../packages/contracts/book-manual.ts'
import {composeBookPrompt,type Choice} from '../../packages/contracts/compose-book.ts'

function select(group:Check,...fields:string[]){
  const options=defaultOptions()
  options.fields[group]=fields
  return {modes:options.modes,draft:(layoutOnly=false)=>checkText(group,options,layoutOnly)}
}

test('person checks select only one mode, distinguish identity from script and preserve fixed terms',()=>{
  const {modes,draft}=select('names','person')
  assert.equal(modes.person,'D')
  assert.match(draft(),/人名翻译模式 D.*name_system.*不能按国籍、输入字符或文件语言猜测/)
  assert.match(draft(),/han.*原有汉字姓名.*latin.*源文拼写.*other.*latin_form\.text.*unknown.*暂留源文.*待核实/)
  assert.match(draft(),/缺少所需写法.*不能算作已确认.*target_template.*target_form/)
  assert.match(draft(),/Levi-Civita.*庞-巴维克.*Newton–Leibniz/)
  assert.doesNotMatch(draft(),/chinese_translation|ta 们|术语一致性/)
  for(const [mode,field] of [['A','chinese_translation'],['B','latin_form.text'],['C','source_form.text']]){
    modes.person=mode
    assert.ok(draft().includes(field))
    assert.doesNotMatch(draft(),/人名翻译模式 D|name_system|其他体系/)
  }
  assert.throws(()=>draft(true),/勾选/)
})

test('an unverified or missing representation is never silently used for an eponym',()=>{
  const persons=[
    ['p1','Mori','unknown','森','Mori'],
    ['p2','Ленин','other','列宁','Lenin'],
    ['p3','Ленин','other','列宁',''],
    ['p4','Levi-Civita','latin','列维-奇维塔','different spelling'],
  ].map(([id,text,name_system,chinese_translation,latin])=>({id,source_form:{text},name_system,chinese_translation,latin_form:{text:latin}}))
  const terminology=persons.map(({id})=>({id:'t'+id,source_form:{text:'concept '+id},target_template:'<<person:'+id+'>> 定理'}))
  const original=JSON.stringify({persons,terminology})
  const {terms}=vocabulary(original,'glossary.locked.json',true)
  const entry=(id:string)=>terms.find(t=>t.id===id)!
  for(const id of ['p1','p3']){
    assert.match(entry(id).labels,/暂留原文.*待核实/)
    assert.equal(entry('t'+id).target,'')
    assert.match(entry('t'+id).labels,/待核实/)
  }
  assert.equal(entry('tp2').target,'Lenin 定理')
  assert.equal(entry('tp4').target,'Levi-Civita 定理')
  assert.equal(entry('p2').target,'列宁')
})

test('punctuation has its own full and half forms, quote overrides and source-preserving variants',()=>{
  const {draft,modes}=select('punctuation','marks','quotes')
  assert.equal(modes.marks,'full')
  assert.match(draft(),/标题.*注释.*图注.*LaTeX 不会自动改用半角.*全角标点.*不另加空格.*顿号.*——.*中括号.*全角引号/)
  modes.marks='half'
  assert.match(draft(),/半角标点.*标点组内不插空.*段末不补空格.*内缘不留空.*------.*反引号.*撇号/)
  assert.doesNotMatch(draft(),/全角引号|U\+0020|人名翻译模式/)
  modes.quotes='corner'
  assert.match(draft(),/「」.*『』/)
  assert.doesNotMatch(draft(),/反引号|外双内单/)
  modes.quotes='preserve'
  assert.match(draft(),/保留原有引号/)
  modes.marks='source'
  modes.quotes='follow'
  assert.match(draft(),/保留原有标点.*引号沿用原稿/)
  assert.doesNotMatch(draft(),/标点组内|中括号|反引号/)
  assert.match(select('punctuation','quotes').draft(true),/沿用原稿/)
  assert.doesNotMatch(select('punctuation','marks').draft(),/全角引号|直角引号|U\+0020/)
  assert.deepEqual(Object.keys(policies.marks),['source','full','half'])
})

test('spacing, grouping and formula punctuation are scoped to the selected row',()=>{
  const {draft,modes}=select('punctuation','spacing')
  assert.match(draft(),/行内公式.*U\+0020.*紧邻标点.*50kg.*跨斜体.*公式图片/)
  modes.spacing='source'
  assert.doesNotMatch(draft(),/U\+0020|50kg/)
  assert.match(select('accuracy','data').draft(),/每三位.*年份、页码、编号/)
  assert.match(select('math','render').draft(),/内部语义标点用半角.*行间公式.*多行推导.*分段函数/)
  assert.doesNotMatch(select('math','chemistry').draft(),/行间公式/)
})

test('layout and repair guides do not request vocabulary, including fallback inline instructions',()=>{
  for(const stage of ['layout','repair'] as const){
    assert.doesNotMatch(guideFor(stage),/复用[^。]*词表|读取所选目录|加载.+翻译模板/)
  }
  assert.match(guideFor('quick'),/复用本书已确认的词表/)
  assert.match(guideFor('checks'),/仅在本次材料明确列出翻译模组路径时.*不自行加载/)
  const choice:Choice={stage:'checks',layoutOnly:true,domain:'general',format:'epub',template:'epub',
    white:false,article:false,compatible:false,checks:['punctuation']}
  const draft=composeBookPrompt(choice,{project:'书',input:'书/原件',work:'书/稿件'})
  assert.match(draft,/仅在本次材料明确列出翻译模组路径时.*不自行加载/)
  assert.doesNotMatch(draft,/加载通用翻译模板|复用本书已确认的词表|按需查阅所选模组/)
})

test('only attached dictionaries inherit checked typography and compact spacing preserves lexical spaces',()=>{
  const options=defaultOptions()
  options.fields.punctuation=['marks','spacing']
  options.fields.names=['term','pronouns']
  options.modes.spacing='compact'
  const choice:Choice={stage:'checks',domain:'general',format:'epub',template:'epub',options,
    white:false,article:false,compatible:false,checks:['names','punctuation']}
  const files={project:'书',input:'书/原件',work:'书/稿件',domain:'通用',guide:'核查.md',glossary:'本书词表.json'}
  const text=composeBookPrompt(choice,files)
  assert.match(text,/ta 们 中的词内空格不受中西文间距设置影响.*保留约定的词内空格/s)
  assert.match(text,/核查所列词表中译名、说明与术语组合的标点和横线、空格.*源文识别字段保留实际原文/)
  for(const draft of [composeBookPrompt({...choice,layoutOnly:true},files),
    composeBookPrompt({...choice,checks:['punctuation']},files),
    composeBookPrompt(choice,{...files,glossary:undefined})]){
    assert.doesNotMatch(draft,/核查所列词表/)
  }
  options.fields.punctuation=['quotes']
  assert.doesNotMatch(composeBookPrompt(choice,files),/核查所列词表/)
})
