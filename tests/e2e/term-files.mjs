// Exercise the real DSH conversation input in a new, isolated profile.
// Never press Enter in the editor or submit a book to a provider.
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {root} from '../../tools/dev-host/build.mjs'
import {withWeb,entry,evidence} from './host/harness.mjs'

const testId='lexicon-'+randomUUID()
const out=join(evidence,testId), dir=join(root,'.local','e2e',testId)
const cwd=join(dir,'sandbox','deepseek-harness','default-workspace')
const source=join(out,'海岸札记.pdf')
mkdirSync(out,{recursive:true})
execFileSync('python',['-E','-P','-B','-X','utf8','tests/export/mixed.py',source])
console.log('Lexicon',testId)
await withWeb({testId,port:17430},async page=>{
  const app=page.locator('.dwt:visible')
  const button=name=>app.getByRole('button',{name,exact:typeof name==='string'})
  const click=name=>button(name).click()
  const label=name=>app.getByLabel(name,{exact:true})
  const primary=app.locator('.q-compose .primary')
  const prompt=page.locator('[contenteditable=true]:visible').filter({hasText:'请在当前会话完成'}).first()
  const shot=async name=>{
    await app.evaluate(el=>el.querySelectorAll('.scroll').forEach(x=>x.scrollTop=0))
    await app.screenshot({path:join(out,name+'.png'),animations:'disabled'})
    const over=await app.evaluate(el=>[el,...el.querySelectorAll('.flow,.stack,fieldset,.q-compose,.q-tabs,.wrap,.scroll,.row,.q-library,.q-tools-row,.q-preview-grid,.q-rule-chunk,.q-controls,.q-rule,.q-fold,.q-covers,.q-lexicon,.q-term-list,.q-row-toggle,.q-file-body,.q-pair,.q-views')]
      .filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+3).map(x=>x.className))
    assert.deepEqual(over,[],name+' overflow')
  }
  const narrow=async(name,width=320)=>{
    const prior=await app.evaluate((el,n)=>{
      const before=el.style.cssText
      el.style.setProperty('width',n+'px','important')
      el.style.setProperty('max-width',n+'px','important')
      el.style.setProperty('min-width','0','important')
      return before
    },width)
    try{
      assert.ok(Math.abs((await app.boundingBox()).width-width)<1)
      await shot(name+'-'+width)
    }finally{await app.evaluate((el,css)=>{el.style.cssText=css},prior)}
  }
  const errors=[]
  page.on('pageerror',e=>errors.push(e.name))
  await entry(page).click()
  await button('初始化').waitFor()
  page.setDefaultTimeout(16000)
  await click('翻译')
  await click('导入 PDF')
  await label('中文 PDF 文件').setInputFiles(source)
  await label('翻译模板').waitFor({timeout:50000})
  await click('术语表')
  const glossary=label('词表来源')
  await glossary.waitFor()
  const project=join(cwd,'翻译项目','海岸札记')
  const folder=join(project,'本项目术语表')
  const chat=join(project,'工作文件','会话稿','早期提取')
  mkdirSync(join(chat,'out'),{recursive:true})
  const row={id:'T1',kind:'place',source:'Cape Grey',target:'灰岬',occurrences:{total:8},priority:'high',
    divergence_id:'D1',aliases:['Grey Head'],note:'地名，见航海图。',positions:[{pdf_page:22,chapter:'抵达',context:'The ship sailed past Cape Grey.'}]}
  const candidates=[row,{id:'T2',kind:'name',source:'Ellen Grey',target:'埃伦·格雷',note:'人名，避免与地名混淆。'},
    {id:'T3',kind:'term',source:'tidal flat',target:'潮滩'},...Array.from({length:86},(_,i)=>({
      id:'T'+(i+4),source:'Beacon '+(i+1),target:'第 '+(i+1)+' 号航标',kind:'term',priority:'low',
    }))]
  const divergences=[{id:'D1',title:'海岬地名的译法',approved:'灰色海岬',draft:'灰岬',priority:'high',issue:'原译和地图标注不一致。',
    recommendation:'建议沿用书中地图的简称。',related_candidates:['T1']},
    ...Array.from({length:12},(_,i)=>({id:'D'+(i+2),title:'航标名称 '+(i+1),priority:'medium',issue:'航标名称需统一。'}))]
  const data=JSON.stringify({candidates,divergences,human_approved:false})
  const rows=candidates.map(v=>'| '+v.source+' | '+v.target+' |')
  const table='| 原词 | 建议译法 |\n| --- | --- |\n'
  const md='# 地名\n'+table+rows[0]+'\n\n# 其他\n'+table+rows.slice(1).join('\n')
  const json='术语表_候选_20261223.json'
  const lines=candidates.map(v=>JSON.stringify(v)).join('\n')
  writeFileSync(join(chat,'terms.jsonl'),lines+'\n{"incomplete"')
  writeFileSync(join(chat,'out','other.ndjson'),lines)
  writeFileSync(join(chat,'术语表核查报告.md'),'# 核查报告')
  writeFileSync(join(folder,'增补词条.ndjson'),lines)
  writeFileSync(join(folder,json),data)
  writeFileSync(join(folder,'术语表_候选_20261223.md'),md)
  writeFileSync(join(folder,'重点分歧.md'),'# 单独的分歧说明\n\n核对地图和原书。<script>alert(1)</script>')
  writeFileSync(join(chat,'out',json),data)
  await click('刷新')
  await button('词条 89').waitFor()
  assert.equal(await glossary.locator('option:checked').innerText(),json)
  assert.equal(await glossary.locator('option').filter({hasText:'other.ndjson'}).count(),0)
  assert.equal(await glossary.locator('option').filter({hasText:'术语表核查报告.md'}).count(),0)
  const list=app.locator('.q-term-list')
  const first=list.locator('button').first()
  await first.click()
  await list.getByText('地名，见航海图。',{exact:true}).waitFor()
  await list.getByText(/出现 8 次/).waitFor()
  await list.getByText(/PDF 第 22 页/).waitFor()
  await list.getByText(row.positions[0].context,{exact:true}).waitFor()
  await list.getByText('灰色海岬',{exact:true}).waitFor()
  await shot('term')
  await narrow('term')
  await first.click()
  await click('下一页')
  await list.getByText('Beacon 18',{exact:true}).waitFor()
  await label('搜索术语').fill('Grey Head')
  assert.equal(await list.locator('button').count(),1)
  await label('搜索术语').clear()
  await label('词条类型').selectOption({label:'人名'})
  await list.getByText('Ellen Grey',{exact:true}).waitFor()
  await click('重点分歧 13')
  assert.equal(await list.locator('button').count(),13)
  await first.click()
  await list.locator('.q-difference').getByText('灰岬',{exact:true}).waitFor()
  const linked=list.getByRole('button',{name:/Cape Grey.*灰岬/})
  await linked.waitFor()
  await list.getByText('建议沿用书中地图的简称。',{exact:true}).waitFor()
  await shot('differences')
  await narrow('differences',375)
  await linked.click()
  await click('返回重点分歧')
  await linked.waitFor()
  assert.equal(await first.getAttribute('aria-expanded'),'true')
  await label('搜索分歧').fill('地图')
  assert.equal(await list.locator('.q-issue').count(),1)
  await glossary.selectOption({label:'术语表_候选_20261223.md'})
  await app.getByText('89 / 89 项',{exact:true}).waitFor()
  assert.equal(await label('搜索术语').count(),1)
  await list.getByText('灰岬',{exact:true}).waitFor()
  await glossary.selectOption({label:'重点分歧.md'})
  await app.locator('.q-lexicon pre').getByText(/核对地图和原书/).waitFor()
  assert.equal(await app.locator('.q-lexicon script').count(),0)
  assert.equal(await list.count(),0)
  await glossary.selectOption({label:'增补词条.ndjson'})
  await app.getByText('89 / 89 项',{exact:true}).waitFor()
  await glossary.selectOption({label:'早期提取/terms.jsonl'})
  await app.getByText(/89 \/ 89 项.*未识别 1 项/).waitFor()
  assert.equal(await label('搜索术语').count(),1)
  assert.equal(await list.count(),1)
  await label('搜索术语').fill('Beacon 86')
  await list.getByText('第 86 号航标',{exact:true}).waitFor()
  await shot('jsonlines')
  await click('选作任务参考词表')
  await primary.click()
  await prompt.waitFor()
  const draft=await prompt.innerText()
  assert.match(draft,/早期提取\/terms\.jsonl/)
  assert.match(draft,/选定词表只作参考/)
  assert.match(draft,/本项目术语表\/初翻-.*\.json/)
  assert.ok(!draft.includes(row.source)&&!draft.includes(row.target))
  assert.equal(readFileSync(join(folder,json),'utf8'),data)
  assert.deepEqual(errors,[])
  console.log('Opened 89 terms, 13 disputes, linked details, groups, notes, JSONL/NDJSON, refresh and draft. No submission.')
})
