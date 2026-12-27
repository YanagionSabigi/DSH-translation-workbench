import {test} from 'node:test'
import assert from 'node:assert/strict'
import {composeBookPrompt,type Choice} from '../../packages/contracts/compose-book.ts'
import {defaultOptions,restoreTranslation,selectedSpecs,type TranslationSpecs} from '../../packages/contracts/check-options.ts'
import {forOtherAgent} from '../../packages/contracts/portable.ts'

const files={project:'书',work:'书/稿',input:'书/原件.pdf',domain:'模组',template:'版式',guide:'任务指南.md'}
const choice:Choice={stage:'quick',domain:'general',format:'epub',template:'epub',article:false,white:false,checks:[]}
const custom:TranslationSpecs={person:'A',marks:'half',quotes:'corner',spacing:'compact'}

test('translation specs follow the supplied defaults and restore only known choices',()=>{
  const expected={person:'D',marks:'full',quotes:'follow',spacing:'mixed'}
  assert.deepEqual(restoreTranslation(null),expected)
  assert.deepEqual(restoreTranslation({person:'constructor',marks:['half'],quotes:'follow\nother',spacing:'source',other:'text'}),
    {...expected,spacing:'source'})
  assert.deepEqual(restoreTranslation(Object.create(custom)),expected)
  assert.deepEqual(restoreTranslation(custom),custom)
  const text=composeBookPrompt(choice,files)
  assert.match(text,/规格设定.*人名模式 D.*按姓名体系.*标点模式.*全角.*引号.*跟随标点.*中西文.*U\+0020/s)
  assert.match(text,/优先于模组默认/)
  assert.match(text,/采用并开始初翻/)
  assert.throws(()=>composeBookPrompt({...choice,translation:{...custom,person:'bad'} as unknown as TranslationSpecs},files),/翻译规格/)
})

test('five translation tasks use the book selection even if a one-off check disagrees or is empty',()=>{
  const options=defaultOptions()
  options.fields.names=[]
  options.fields.punctuation=[]
  assert.deepEqual(selectedSpecs(options),{})
  for(const stage of ['quick','trial','terms','resume','polish'] as const){
    const text=composeBookPrompt({...choice,stage,pages:{first:1,last:2},options,translation:custom},files)
    assert.match(text,/人名模式 A.*完全汉化.*标点模式.*半角.*直角引号.*「」.*『』.*中西文紧排/s)
    assert.doesNotMatch(text,/人名模式 D|全角引号|跟随标点|U\+0020|只做核查/)
    assert.ok(forOtherAgent(text).includes(text))
  }
})

test('translation specs resolve quote pairs from punctuation and preserve explicit exceptions',()=>{
  const draft=(patch:Partial<TranslationSpecs>)=>composeBookPrompt({...choice,translation:{...custom,...patch}},files)
  assert.match(draft({person:'B',quotes:'follow'}),/人名模式 B.*拉丁转写.*半角.*直引号/s)
  assert.match(draft({marks:'full',quotes:'follow'}),/全角.*“…”.*‘…’/s)
  assert.match(draft({person:'C',marks:'source',quotes:'follow'}),/人名模式 C.*保留源语言.*保留原样.*引号沿用原稿/s)
  assert.match(draft({marks:'full',quotes:'preserve',spacing:'source'}),/保留原有引号.*保留原有间距/s)
  assert.doesNotMatch(draft({marks:'half',quotes:'corner'}),/直引号|外双内单/)
})

test('translation specs keep checks selective, including quotes alone, and stay out of publishing and review',()=>{
  const options=defaultOptions()
  options.fields.punctuation=['quotes']
  const text=composeBookPrompt({...choice,stage:'checks',checks:['punctuation'],options,translation:custom},files)
  assert.match(text,/只做核查，不改书.*半角引号.*直引号/s)
  assert.doesNotMatch(text,/规格设定|人名模式|使用半角标点|中西文紧排/)
  const groups=composeBookPrompt({...choice,stage:'checks',checks:['names','punctuation'],translation:custom},files)
  assert.match(groups,/人名模式 A.*使用半角标点.*「」和『』.*中西文之间不额外加空格/s)
  for(const stage of ['layout','repair','cover','review'] as const){
    const other=composeBookPrompt({...choice,stage,review:'account',translation:custom,options},files)
    assert.doesNotMatch(other,/规格设定|人名模式 A|中西文紧排/)
  }
  const layout=composeBookPrompt({...choice,stage:'checks',layoutOnly:true,checks:['punctuation'],options,translation:custom},files)
  assert.match(layout,/引号沿用原稿/)
  assert.doesNotMatch(layout,/直引号|人名模式/)
})
