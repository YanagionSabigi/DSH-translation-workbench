import {test} from 'node:test'
import assert from 'node:assert/strict'
import {composeBookPrompt,type Choice} from '../../packages/contracts/compose-book.ts'
import {defaultOptions,restoreTranslation,selectedSpecs,writingStyle,type TranslationSpecs} from '../../packages/contracts/check-options.ts'
import {forOtherAgent} from '../../packages/contracts/portable.ts'

const files={project:'书',work:'书/稿',input:'书/原件.pdf',domain:'模组',template:'版式',guide:'任务指南.md'}
const choice:Choice={stage:'quick',domain:'general',format:'epub',template:'epub',article:false,white:false,checks:[]}
const custom:TranslationSpecs={person:'A',marks:'half',quotes:'corner',spacing:'off'}

test('translation specs follow the supplied defaults and restore only known choices',()=>{
  const expected={person:'D',marks:'full',quotes:'follow',spacing:'mixed'}
  assert.deepEqual(restoreTranslation(null),expected)
  assert.deepEqual(restoreTranslation({person:'constructor',marks:['half'],quotes:'follow\nother',spacing:'source',other:'text'}),
    {...expected,spacing:'off'})
  assert.deepEqual(restoreTranslation({person:'B',marks:'source',quotes:'preserve',spacing:'compact'}),
    {...expected,person:'B',spacing:'off'})
  assert.deepEqual(restoreTranslation({marks:'half',quotes:'corner',spacing:'unknown'}),
    {...expected,marks:'half',quotes:'corner'})
  assert.deepEqual(restoreTranslation(Object.create(custom)),expected)
  assert.deepEqual(restoreTranslation(custom),custom)
  const text=composeBookPrompt(choice,files)
  assert.match(text,/规格设定.*人名翻译模式 D.*自动识别.*已核实的姓名体系.*标点模式.*全角.*引号.*跟随标点模式.*标点符号与空格.*自动添加空格.*U\+0020/s)
  assert.match(text,/优先于模组默认/)
  assert.match(text,/采用并开始初翻/)
  assert.throws(()=>composeBookPrompt({...choice,translation:{...custom,person:'bad'} as unknown as TranslationSpecs},files),/翻译规格/)
})

test('plain text and wrapped previews agree on nested half-width quotes and name boundaries',()=>{
  const style=writingStyle(restoreTranslation({marks:'half'}))
  assert.equal(style.example,`编辑说: "第 3 期的 '经典选读' 收录了芥川龍之介、Pushkin (Пушкин)、鲁迅和 Cicero 的作品."`)
  assert.equal(style.phrases.join(''),style.example)
  for(const name of ['芥川龍之介','Pushkin (Пушкин)','鲁迅','Cicero']){
    assert.ok(style.phrases.some(part=>part.includes(name)))
  }
})

test('five translation tasks use the book selection even if a one-off check disagrees or is empty',()=>{
  const options=defaultOptions()
  options.fields.names=[]
  options.fields.punctuation=[]
  assert.deepEqual(selectedSpecs(options),{imagePosition:'afterParagraph',notePosition:'chapter'})
  for(const stage of ['quick','trial','terms','resume','polish'] as const){
    const text=composeBookPrompt({...choice,stage,pages:{first:1,last:2},options,translation:custom},files)
    assert.match(text,/人名翻译模式 A.*完全汉化.*标点模式.*半角.*直角引号.*「」.*『』/s)
    assert.doesNotMatch(text,/人名翻译模式 D|全角引号|跟随标点|U\+0020|空格|间距|留空|紧排|只做核查/)
    assert.ok(forOtherAgent(text).includes(text))
    assert.doesNotMatch(composeBookPrompt({...choice,stage,pages:{first:1,last:2},translation:custom},{...files,guide:undefined}),
      /U\+0020|中西文间距|空格规则|紧排|模组预设仅补缺项/)
  }
})

test('translation specs resolve quote pairs from punctuation and reject unsupported raw choices',()=>{
  const draft=(patch:Partial<TranslationSpecs>)=>composeBookPrompt({...choice,translation:{...custom,...patch}},files)
  assert.match(draft({person:'B',quotes:'follow'}),/人名翻译模式 B.*拉丁转写.*半角.*直引号/s)
  assert.match(draft({marks:'full',quotes:'follow'}),/全角.*“…”.*‘…’/s)
  assert.match(draft({person:'C',marks:'full',quotes:'follow'}),/人名翻译模式 C.*保留源语言.*全角.*跟随标点模式/s)
  for(const legacy of [{marks:'source'},{quotes:'preserve'},{spacing:'compact'}]){
    assert.throws(()=>draft(legacy as Partial<TranslationSpecs>),/翻译规格/)
  }
  assert.doesNotMatch(draft({marks:'half',quotes:'corner'}),/直引号|外双内单/)
})

test('translation specs keep checks selective, including quotes alone, and stay out of publishing and review',()=>{
  const options=defaultOptions()
  options.fields.punctuation=['quotes']
  const text=composeBookPrompt({...choice,stage:'checks',checks:['punctuation'],options,translation:custom},files)
  assert.match(text,/只做核查，不改书.*半角引号.*直引号/s)
  assert.doesNotMatch(text,/规格设定|人名翻译模式|使用半角标点|中西文紧排/)
  const check:Choice={...choice,stage:'checks',checks:['names','punctuation'],translation:custom}
  const groups=composeBookPrompt(check,{...files,glossary:'词表.json'})
  assert.match(groups,/人名翻译模式 A.*使用半角标点.*「」和『』/s)
  assert.doesNotMatch(groups,/U\+0020|跨斜体|中西文之间不额外|保留原有间距|标点和横线、空格/)
  const on=composeBookPrompt({...check,translation:{...custom,spacing:'mixed'}},{...files,glossary:'词表.json'})
  assert.match(on,/U\+0020.*跨斜体.*标点和横线、空格/s)
  for(const stage of ['layout','repair','cover','review'] as const){
    const other=composeBookPrompt({...choice,stage,review:'account',translation:custom,options},files)
    assert.doesNotMatch(other,/规格设定|人名翻译模式 A|中西文紧排/)
  }
  const layout=composeBookPrompt({...choice,stage:'checks',layoutOnly:true,checks:['punctuation'],options,translation:custom},files)
  assert.match(layout,/引号沿用原稿/)
  assert.doesNotMatch(layout,/直引号|人名翻译模式/)
})

test('turning spacing off also omits implicit spacing rules from punctuation and number checks',()=>{
  for(const marks of ['full','half'] as const){
    const check:Choice={...choice,stage:'checks',checks:['accuracy','punctuation'],translation:{...custom,marks}}
    const draft=composeBookPrompt(check,files)
    assert.match(draft,/正负号.*精度.*使用[全半]角标点.*顿号.*连字符.*「」和『』/s)
    assert.doesNotMatch(draft,/每三位|标点前不留空|不另加空格|不额外加空格|整组后接正文|U\+0020|跨斜体/)
    const explicit=composeBookPrompt({...check,options:defaultOptions()},files)
    assert.match(explicit,/每三位.*不另加空格.*U\+0020/s)
    const options=defaultOptions()
    options.fields.punctuation=['marks']
    const unchecked=composeBookPrompt({...check,options,translation:{...custom,marks,spacing:'mixed'}},files)
    assert.doesNotMatch(unchecked,/每三位|不另加空格|不额外加空格|U\+0020/)
  }
})
