import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {composeBookPrompt,type Choice} from '../../packages/contracts/compose-book.ts'
import {domains} from '../../packages/contracts/book-draft.ts'
import {guideFor} from '../../packages/contracts/book-manual.ts'
import {requestPrompt} from '../../packages/contracts/round-instructions.ts'
import {vocabulary} from '../../packages/contracts/vocabulary.ts'
import {vocabulary as preview} from '../../packages/ui/flow/vocabulary.ts'
import {initializeWorkspace} from '../../packages/contracts/initialize.ts'
import {active,allFields,checkIds,defaultOptions,type Check} from '../../packages/contracts/check-options.ts'
import manifest from '../../packages/core/flow/template-files.json' with {type:'json'}

const defaults:Choice={stage:'terms',domain:'math',format:'epub',template:'epub',checks:[],white:false,article:false,compatible:false}
const files={project:'课本',work:'课本/工作文件',input:'课本/原文.pdf',domain:'模组/数学',template:'输出模板/EPUB',lexicon:'词表.json'}

const moduleText=(domain:string,name:string)=>readFileSync('packages/core/flow/templates/'+domain+'/'+name,'utf8')
test('the referenced spacing rules in every translation module require an explicit request',()=>{
  for(const domain of Object.keys(domains)){
    const preset=moduleText(domain,'预设参数.md')
    const style=moduleText(domain,'语言风格.md')
    assert.match(preset,/## 标点符号与空格.*仅在本次任务明确要求自动添加空格时.*U\+0020.*行内公式.*数字与单位/s)
    assert.doesNotMatch(preset+style,/默认中西文混排|默认在汉字与英文|选用紧排或原样/)
    assert.match(style,/自动添加空格.*预设参数/)
  }
})

test('each shipped domain is self-contained and matches the current stages and workspace initializer',()=>{
  for(const domain of ['general','math','economics','marxism'] as const){
    const config=JSON.parse(moduleText(domain,'module.json'))
    for(const key of ['settings','style','glossary_guide','glossary_locked','glossary_policy','glossary_schema','translate_prompt','polish_prompt']){
      assert.ok(Object.hasOwn(manifest[domain],config[key]),domain+' '+key)
      assert.ok(initializeWorkspace.includes(config[key]))
    }
    for(const file of Object.values(config))if(typeof file==='string'&&/\.(md|json)$/.test(file))
      assert.ok(Object.hasOwn(manifest[domain],file),domain+' '+file)
    const read=(key:string)=>moduleText(domain,config[key])
    const all=['settings','style','glossary_guide','translate_prompt','polish_prompt'].map(read).join('\n')
    assert.doesNotMatch(all,/\{(source|target)_language\}|references\/|scripts\/|style\.md|polish write|模组管理\.py|唯一正式词表|冻结术语表|不逐处等待|直接纠正|批次输出|translated_text|polished_text/)
    assert.match(read('glossary_guide'),/category_ids.*note/s)
    assert.match(read('glossary_guide'),/同形异义/)
    assert.match(read('settings'),/标点符号模式：full/)
    assert.match(read('settings'),/人名翻译模式：D/)
    assert.match(read('settings'),/unknown.*待核实/s)
    assert.match(read('settings'),/规格检查.*勾选/s)
    assert.match(read('style'),/ta 们/)
    assert.match(read('style'),/首现.*正文/s)
    assert.match(read('translate_prompt'),/选页试译.*cache\.json/s)
    assert.match(read('translate_prompt'),/旧段号.*新段号/)
    assert.match(read('polish_prompt'),/润色校对.*审校.*审校建议\.json.*逐项/s)
    assert.match(read('polish_prompt'),/没有建议.*items.*空数组/)
    if(domain==='math')assert.match(read('translate_prompt'),/量词.*证明/s)
    if(domain==='economics')assert.match(read('translate_prompt'),/名义.*百分点/s)
  }
  assert.doesNotMatch(initializeWorkspace,/初翻提示词\.md|术语提取提示词\.md|(?:规则|规格)检查提示词\.md|校润提示词\.md/)
})

test('built-in previews explain mode D, use resolved names in templates and retain stored translations',()=>{
  const file='glossary.locked.json'
  const text=moduleText('economics',file)
  const parsed=preview(text,file,true)
  const term=(source:string)=>parsed.terms.find(t=>t.source===source)!
  assert.equal(term("Brouwer's fixed point theorem").target,'Brouwer 不动点定理')
  assert.match(term('Bayes information criterion').labels,/冠名/)
  assert.match(term('Bayes').labels,/D 模式.*Bayes/)
  assert.equal(term('Bayes').target,'贝叶斯')
  assert.match(term('置塩信雄').labels,/D 模式.*置塩信雄/)
  assert.equal(term('置塩信雄').target,'置盐信雄')
  assert.equal(term('置塩信雄').latin,'Nobuo Okishio')
  assert.match(term('BIC').labels,/保留原文/)
  assert.match(term('置塩信雄').labels,/仅供识别.*Okishio Nobuo/s)
  assert.match(term('graph').labels,/仅供识别.*图/s)
  const noether=preview(moduleText('math',file),file,true).terms.find(t=>t.id==='person.noether')!
  assert.equal(noether.target,'诺特')
  assert.match(noether.labels,/待核实/)
  assert.match(noether.labels,/派生.*Noetherian/s)
  // Copying the file name cannot activate built-in rendering in a project.
  assert.equal(preview(text,file).terms.find(t=>t.id===term('Bayes information criterion').id)?.target,'')
})

test('real glossary entries keep independent senses and include clues beyond categories',()=>{
  const file='glossary.locked.json'
  const math=preview(moduleText('math',file),file,true)
  const econ=preview(moduleText('economics',file),file,true)
  const domains=math.terms.filter(t=>t.original==='domain')
  assert.deepEqual(domains.map(t=>t.target),['出发域','定义域'])
  assert.ok(domains.every(t=>t.labels.includes('领域')&&/整环|integral domain/.test(t.note)))
  const pdf=math.terms.find(t=>t.original==='PDF')!
  assert.match(pdf.labels,/probability density function/)
  assert.match(pdf.note,/文件格式/)
  assert.match(math.terms.find(t=>t.original==='path connected')!.labels,/一般拓扑/)
  assert.match(math.terms.find(t=>t.original==='Rees')!.note,/Riesz/)
  assert.equal(math.terms.filter(t=>t.original==='s.t.').length,2)
  const union=econ.terms.find(t=>t.original==='union')!
  assert.match(union.labels,/数学相关术语/)
  assert.match(union.note,/工会/)
  const people=econ.terms.filter(t=>t.original==='Population')
  assert.deepEqual(people.map(t=>t.target),['人口','总体'])
  assert.ok(people.every(t=>t.note.includes('总体')&&t.note.includes('人口')&&!t.dispute))
  assert.match(econ.terms.find(t=>t.original==='Dynamic inconsistency')!.note,/不一致/)
  assert.match(econ.terms.find(t=>t.original==='domain')!.note,/定义域|输入的集合/)
  assert.equal(math.terms.length,1677)
  assert.equal(econ.terms.length,2054)
  const bills=econ.terms.find(t=>t.source==='Treasury bills')!
  assert.equal(bills.target,'国债')
  assert.match(bills.aliases,/Treasury bill\b/)
  assert.match(bills.labels,/仅供识别.*T-bills/)
  assert.match(bills.note,/bills.*国债.*bill rate.*国债利率/)
  assert.equal(econ.terms.find(t=>t.source==='Government debt')?.target,'政府债务')
  assert.equal(econ.terms.find(t=>t.source==='Bonds')?.target,'债券')
})

test('Marxism keeps conditional translations distinct and maps every sense to the supplied sources',()=>{
  const read=(file:string)=>moduleText('marxism',file)
  const config=JSON.parse(read('module.json'))
  assert.equal(config.glossary_sources,'glossary.sources.json')
  const refs=JSON.parse(read(config.glossary_sources))
  const file=config.glossary_locked
  const raw=read(file)
  const {terms,divergences,skipped}=preview(raw,file,true)
  assert.equal(skipped,0)
  assert.deepEqual(divergences,[])
  assert.equal(terms.length,105)
  assert.ok(terms.every(t=>!t.state&&!t.dispute&&!t.truncated&&t.scope.category&&t.target))
  const records=JSON.parse(raw).terminology
  const notes=terms.filter(t=>t.note)
  assert.equal(notes.length,29)
  assert.doesNotMatch(raw,/原表首选语境|条件译法 · 适用语境|词头来源|仅供关联检索|另有 [0-9] 个条件译法/)
  assert.deepEqual(Object.keys(refs.contexts),terms.map(t=>t.id))
  for(const [i,t] of terms.entries()){
    assert.equal(t.note,records[i].note??'')
    if(!t.note)assert.ok(!Object.hasOwn(records[i],'note'))
    assert.ok(refs.contexts[t.id]?.length)
    assert.match(t.labels,/领域/)
  }
  const find=(s:string)=>terms.filter(t=>t.source===s)
  assert.equal(new Set(terms.map(t=>t.source)).size,83)
  assert.deepEqual(find('Aufhebung').map(t=>t.target),['扬弃','废除','取消'])
  assert.deepEqual(find('Privateigentum').map(t=>t.target),['私人所有','私有财产','私有制'])
  assert.match(refs.contexts[find('Aufhebung')[1].id],/共产党宣言/)
  assert.match(find('Aufhebung')[1].note,/制度|纲领/)
  assert.match(find('Subsumtion')[1].note,/黑格尔/)
  assert.equal(find('Privateigentum')[0].note,'')
  assert.match(find('Privateigentum')[1].note,/财物/)
  assert.match(find('Privateigentum')[2].note,/制度/)
  assert.equal(find('Sache selbst')[0].aliases,'die Sache selbst')
  assert.equal(find('absolute Grundrente')[0].aliases,'absolute Rente')
  assert.deepEqual(terms.filter(t=>t.recognition.includes('thing')).map(t=>t.source),['Ding','Sache'])
  assert.deepEqual(terms.filter(t=>t.recognition.includes('community')).map(t=>t.source),['Gemeinschaft','Gemeinwesen'])
  assert.deepEqual(terms.filter(t=>t.recognition.includes('alienation')).map(t=>t.target),['让与','异化'])
  assert.ok(terms.every(t=>!t.aliases.includes('alienation')))
  const byId=new Map(terms.map(t=>[t.id,t]))
  const ids:string[]=[],sources:string[]=[]
  let changed=0
  assert.equal(Object.keys(refs.headwords).length,83)
  for(const [id,{variants,sources:keys}] of Object.entries<{variants:string[],sources:string[]}>(refs.headwords)){
    const main=byId.get(id)!
    assert.ok(main)
    if(variants.length)changed++
    for(const child of variants){
      const item=byId.get(child)!
      assert.equal(item.source,main.source)
      assert.ok(item.note,child)
      assert.notEqual(item.target,main.target)
    }
    ids.push(id,...variants)
    assert.ok(keys.length>0)
    for(const key of keys)assert.ok(refs.sources[key]?.reference)
    sources.push(...keys)
  }
  assert.equal(changed,16)
  assert.deepEqual(ids,terms.map(t=>t.id))
  assert.equal(sources.length,199)
  assert.equal(new Set(sources).size,55)
  assert.equal(Object.keys(refs.sources).length,55)
  const style=read(config.style),guide=read(config.glossary_guide)
  assert.match(style,/Konjunktiv/)
  assert.match(style,/may not/)
  assert.match(style,/ne…que/)
  assert.match(guide,/recognition_only.*反查/)
  assert.match(guide,/旧项目.*人工决定/)
  assert.match(guide,/contexts/)
  assert.match(guide,/note.*可省略/)
  assert.match(read(config.translate_prompt),/劳动.*劳动力/)
  assert.match(read(config.polish_prompt),/原文.*中文.*回对/s)
  assert.doesNotMatch([style,guide,read(config.translate_prompt),read(config.polish_prompt)].join('\n'),/自动启用|补编解答|直接写回终稿|RESEARCH-NOTES|modules\/|languages\//)
})

test('Marxism lists seven top-level fields, including empty ones, and classifies each sense independently',()=>{
  const raw=moduleText('marxism','glossary.locked.json')
  const data=JSON.parse(raw)
  const fields=[
    ['philosophy','哲学',30],['economy','政治经济学',55],['politics','政治',8],
    ['sociology','社会学',9],['history','历史',3],
    ['soviet','苏联马克思主义术语',0],['china','中国马克思主义术语',0],
  ] as const
  assert.equal(data.schema_version,'1.0.0')
  assert.equal(data.taxonomy_version,'2.0.0')
  assert.deepEqual(data.categories,fields.map(([key,name])=>({id:'marxism.'+key,name})))
  const {terms}=preview(raw,'glossary.locked.json',true)
  for(const [key,name,count] of fields){
    const rows=terms.filter(t=>t.scope.category===name)
    assert.equal(rows.length,count,name)
    for(const t of rows){
      assert.deepEqual(t.scope.category_ids,['marxism.'+key],t.id)
      assert.ok(t.labels.includes('领域　'+name),t.id)
    }
  }
  const categories=(source:string)=>terms.filter(t=>t.original===source).map(t=>t.scope.category)
  assert.deepEqual(categories('Mehrwert'),['政治经济学'])
  assert.deepEqual(categories('Aufhebung'),['哲学','政治','政治'])
  assert.deepEqual(categories('Gemeinwesen'),['社会学','哲学','政治'])
  assert.deepEqual(categories('bürgerliche Gesellschaft'),['社会学','历史'])
  assert.deepEqual(categories('Subsumtion'),['政治经济学','哲学'])
  assert.deepEqual(categories('Verkehr'),['社会学','政治经济学'])
})

test('reference data has unique IDs, defined non-cyclic categories and valid links and person templates',()=>{
  type Row={id:string,category_ids?:string[],common?:boolean,references?:string[],target_form?:unknown,target_template?:string}
  for(const domain of ['general','math','economics','marxism']){
    const data=JSON.parse(moduleText(domain,'glossary.locked.json'))
    const categories=new Map<string,string|undefined>(data.categories.map((c:{id:string,parent_id?:string})=>[c.id,c.parent_id]))
    assert.equal(categories.size,data.categories.length)
    for(const id of categories.keys()){
      const seen=new Set<string>()
      for(let k:string|undefined=id;k;k=categories.get(k)){
        assert.ok(categories.has(k)&&!seen.has(k),id)
        seen.add(k)
      }
    }
    const people=new Set(data.persons.map((p:Row)=>p.id))
    const entries:Row[]=[...data.persons,...data.terminology,...data.abbreviations,...data.non_translate]
    const ids=new Set(entries.map(r=>r.id))
    assert.equal(ids.size,entries.length)
    for(const entry of entries){
      const fields=entry.category_ids??[]
      assert.ok(fields.length||entry.common===true,entry.id)
      assert.ok(fields.every(k=>categories.has(k)),entry.id)
      assert.equal(new Set(fields).size,fields.length,entry.id)
      assert.ok((entry.references??[]).every(k=>ids.has(k)),entry.id)
      if(entry.target_template){
        assert.equal(entry.target_form,undefined)
        const slots=[...entry.target_template.matchAll(/<<person:([^<>]+)>>/g)]
        assert.ok(slots.length&&slots.every(([,id])=>people.has(id)&&entry.references?.includes(id)),entry.id)
      }
    }
    if(domain==='math')for(const id of Object.keys(JSON.parse(moduleText(domain,'glossary.metadata.json'))))
      assert.ok(ids.has(id),id)
    assert.equal(JSON.parse(moduleText(domain,'glossary.locked.policy.json')).person_name_mode,'D')
  }
})

test('term extraction distinguishes senses in both the chat draft and the actual saved guide',()=>{
  for(const stage of ['terms','quick'] as const){
    const draft=composeBookPrompt({...defaults,stage},{...files,guide:'任务指南.md'})
    assert.match(draft,/选定词表只作参考/)
    assert.match(draft,/同形异义.*不列.*分歧/)
    assert.doesNotMatch(draft,/列出冲突/)
    const guide=guideFor(stage)
    assert.match(guide,/同一.*义项.*互斥/)
    assert.match(guide,/category_ids.*sense.*context/)
    assert.match(guide,/note.*可省略/)
    assert.match(draft,/note.*省略/)
    const sample=guide.match(/\x60{3}json\n([\s\S]*?)\n\x60{3}/)?.[1]
    assert.ok(sample)
    const parsed=vocabulary(sample,'词表.json')
    assert.deepEqual(parsed.terms.map(t=>t.original),['domain','domain'])
    assert.deepEqual(parsed.terms.map(t=>t.target),['定义域','领域'])
    assert.equal(new Set(parsed.terms.map(t=>t.id)).size,2)
    assert.ok(parsed.terms.every(t=>t.state==='candidate'&&t.location&&t.context&&!t.dispute))
    assert.deepEqual(parsed.divergences,[])
    assert.equal(draft.includes('采用并开始初翻'),stage==='quick')
  }
})

test('module glossary comparison delegates same-sense review and records traceable candidates',()=>{
  const draft=composeBookPrompt({...defaults,stage:'terms'},{
    ...files,domain:'预设配置/翻译模组/数学',lexicon:'翻译项目/课本/本项目术语表/当前词表.json',guide:'任务指南.md',
  })
  for(const text of [draft,guideFor('terms')]){
    assert.match(text,/当前会话[^\n]*子智能体/)
    assert.match(text,/glossary\.locked\.json/)
    assert.match(text,/本书(?:现词表|当前词表|实际当前词表)[^\n]*逐项对照|逐项对照[^\n]*本书(?:现词表|当前词表|实际当前词表)/)
    assert.match(text,/同范围人工决定[\s\S]*本书定义\/语境[\s\S]*义项吻合的模组译名[\s\S]*旧未确认候选/)
    assert.match(text,/module_ref/)
    assert.match(text,/预设配置\/翻译模组\/<领域>\/glossary\.locked\.json#<稳定条目id>/)
    assert.match(text,/state[^\n]*candidate/)
    assert.match(text,/不自动批准|不得自动批准/)
    assert.match(text,/不同义项[^\n]*(?:分别|分开|不得|不)/)
  }
  assert.ok(draft.includes('翻译项目/课本/本项目术语表/当前词表.json'))
  assert.ok(draft.includes('预设配置/翻译模组/数学'))
})

test('module comparison is exclusive to explicit terms prompts and their saved guide',()=>{
  const comparison=/当前会话派子智能体读取本次指定翻译模组/
  const quick=composeBookPrompt({...defaults,stage:'quick'},files)
  assert.doesNotMatch(quick,comparison)
  assert.doesNotMatch(guideFor('quick'),comparison)
  assert.match(quick,/提取候选术语/)
  assert.match(quick,/如已有已确认词表，跳过提词/)
  assert.match(guideFor('quick'),/顶层包含 candidates 和 divergences/)
  for(const stage of ['resume','trial'] as const){
    const draft=composeBookPrompt({...defaults,stage,pages:{first:1,last:2}},files)
    assert.doesNotMatch(draft,comparison)
    assert.doesNotMatch(guideFor(stage),comparison)
  }
  const explicit=composeBookPrompt({...defaults,stage:'terms'},{...files,guide:'任务指南.md'})
  assert.match(explicit,comparison)
  assert.match(explicit,/module_ref/)
  assert.match(guideFor('terms'),comparison)
  assert.match(guideFor('terms'),/顶层包含 candidates 和 divergences/)
})

test('same-sense scope survives translation, temporary trials, feedback and individual questions',()=>{
  for(const stage of ['trial','resume','polish','review'] as const){
    const draft=composeBookPrompt({...defaults,stage,pages:{first:2,last:3},review:'account'},
      {...files,guide:'本轮.md',reviewedGlossary:'e'.repeat(64)})
    assert.match(draft,/SHA-256.*adopted.*义项/)
    assert.doesNotMatch(draft,/提取候选术语/)
    if(stage==='trial')assert.match(draft,/仅供试读/)
    if(stage==='polish'||stage==='review')assert.match(draft,/审校建议\.json/)
  }
  assert.doesNotMatch(composeBookPrompt({...defaults,stage:'resume'},files),/采用已向我展示/)
  assert.match(requestPrompt('terms',2,'a','b','c'),/义项.*同形/)
  assert.doesNotMatch(requestPrompt('review',2,'a','b','c'),/category_ids/)
})

test('rule checks stay structural even with all options and delegation, including the saved guide',()=>{
  const options=defaultOptions()
  assert.equal(Object.values(options.fields).flat().length,22)
  assert.equal(Object.values(allFields()).flat().length,30)
  assert.ok(options.fields.images.includes('imagePosition')&&options.fields.notes.includes('notePosition'))
  assert.ok(!options.fields.punctuation.includes('pauses'))
  const semantic=/观点归属|转述范围|论敌|反讽|情态与|证据强度|可能与许可|原书疑误|版本异文|施受关系|语义与逻辑|学科概念|因果|拆合句|语气强度|翻译腔|核实代词所指|论证力度|剩余价值|百分点|量词次序/
  const all={...options,fields:allFields()}
  for(const domain of Object.keys(domains) as Choice['domain'][]){
    for(const delegate of [false,true]){
      const stage='checks'
      const draft=composeBookPrompt({...defaults,stage,domain,delegate,checks:checkIds,options:all},
        {...files,domain:'模组/'+domains[domain],guide:'核查.md'})
      assert.doesNotMatch(draft,semantic)
      assert.match(draft,/分号/)
      for(const id of checkIds)for(const key of all.fields[id]){
        const pick=defaultOptions()
        for(const k of checkIds)pick.fields[k]=k===id?[key]:[]
        const one=composeBookPrompt({...defaults,stage,domain,delegate,checks:[id],options:pick},
          {...files,domain:'模组/'+domains[domain],guide:'核查.md'})
        assert.doesNotMatch(one,semantic)
        if(key==='render')assert.match(one,/分段函数.*分号/)
        else if(key!=='pauses')assert.doesNotMatch(one,/分号/)
        if(key!=='pauses')assert.doesNotMatch(one,/句末点号的漏用|分项列举/)
      }
    }
  }
  assert.doesNotMatch(guideFor('checks'),semantic)
  assert.match(guideFor('checks'),/不改书/)
  const polish=composeBookPrompt({...defaults,stage:'polish',domain:'marxism'},{...files,domain:'模组/马克思主义',guide:'校润.md'})
  assert.match(polish,/润色校对\.md.*观点归属.*情态.*版本/s)
  const text=moduleText('marxism','润色校对.md')
  for(const check of [/观点归属与转述/,/情态与证据强度/,/版本与原文疑点/,/拆合句/,/财物归属.*私有制/,/原书疑误/,/劳动与劳动力/])assert.match(text,check)
})

test('only selected surface checks use their modes, reference glossary or image inventory',()=>{
  const options=defaultOptions()
  const one=(id:Check,field:string)=>{
    for(const k of checkIds)options.fields[k]=[]
    options.fields[id]=[field]
    assert.deepEqual(active(options),[id])
    return composeBookPrompt({...defaults,stage:'checks',checks:[id],options},{...files,guide:'核查.md'})
  }
  const cases:[Check,string,RegExp][]=[
    ['names','pronouns',/ta 们/],['punctuation','pauses',/分号/],
    ['scholar','abbreviations',/expansion/],['scholar','citations',/ibid\./],['scholar','markers',/⟦AT/],
  ]
  for(const [id,field,required] of cases){
    const draft=one(id,field)
    assert.match(draft,required)
    assert.match(draft,/不改书/)
    assert.doesNotMatch(draft,/核查清单|人名翻译模式|全角|采用并开始初翻|同形异义分开处理/)
    for(const [,other,unexpected] of cases)if(field!==other)assert.doesNotMatch(draft,unexpected)
  }
  const punct=one('punctuation','pauses')
  assert.match(punct,/句末点号.*分号.*分项.*代码.*公式/s)
  assert.doesNotMatch(punct,/词表\.json|adopted|同一义项/)
  assert.match(one('names','term'),/同形异义.*不报错/)
  assert.match(one('names','first'),/目录.*标题/)
  assert.match(one('accuracy','missing'),/原语括注.*不算漏译/)
  assert.match(one('accuracy','data'),/精度.*不确定度/)
  assert.match(one('punctuation','quotes'),/独立引文.*嵌入.*句末点号/)
  options.modes.quotes='corner'
  assert.doesNotMatch(one('punctuation','marks'),/「」|ta 们|expansion/)
  options.modes.spacing='source'
  assert.doesNotMatch(one('punctuation','spacing'),/紧排|半角空格|规则替换/)
  const verified={...files,guide:'检查.md',reviewedGlossary:'d'.repeat(64)}
  const draft=(check:Check)=>composeBookPrompt({...defaults,stage:'checks',checks:[check],options},verified)
  assert.doesNotMatch(draft('punctuation'),/词表\.json|adopted|互斥/)
  one('names','term')
  assert.match(draft('names'),/核验选定词表的 SHA-256.*adopted/)
  one('scholar','abbreviations')
  assert.match(draft('scholar'),/核验选定词表的 SHA-256.*adopted/)
  one('names','pronouns')
  assert.doesNotMatch(draft('names'),/词表\.json|adopted/)
  one('scholar','markers')
  assert.doesNotMatch(draft('scholar'),/adopted|互斥/)
})

test('delegated tasks stay within the selected stage, fields and confirmation points',()=>{
  const options=defaultOptions()
  options.fields.punctuation=['marks']
  const draft=(stage:Choice['stage'])=>composeBookPrompt({...defaults,stage,review:'account',pages:{first:1,last:2},checks:['punctuation'],options,delegate:true},
    {...files,guide:'本次任务.md'}).split('## 分工')[1]?.split('## 另存位置')[0]
  assert.match(draft('checks'),/勾选.*核查报告/s)
  assert.doesNotMatch(draft('checks'),/词表|用词|合稿|漏重|初翻/)
  for(const stage of ['polish','review'] as const){
    assert.match(draft(stage),/建议.*逐项选择/s)
    assert.doesNotMatch(draft(stage),/统一合稿|直接写回/)
  }
  assert.match(draft('review'),/指定.*意见/)
  assert.match(draft('trial'),/选页.*临时译名/s)
  assert.match(draft('quick'),/没有已确认.*确认.*初翻/s)
  assert.match(draft('resume'),/义项.*进度/)
  assert.equal(draft('terms'),undefined)
})
