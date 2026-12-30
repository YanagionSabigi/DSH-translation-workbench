// Exercise the real DSH conversation input in a new, isolated profile.
// Never press Enter in the editor or submit a book to a provider.
import {randomUUID,createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {root} from '../../tools/dev-host/build.mjs'
import {withWeb,entry,evidence} from './host/harness.mjs'

const testId='roundtrip-'+randomUUID()
const out=join(evidence,testId), dir=join(root,'.local','e2e',testId)
const cwd=join(dir,'sandbox','deepseek-harness','default-workspace')
const source=join(out,'海岸札记.pdf')
mkdirSync(out,{recursive:true})
execFileSync('python',['-E','-P','-B','-X','utf8','tests/export/mixed.py',source])
console.log('Roundtrip',testId)
await withWeb({testId,port:17432},async page=>{
  const app=page.locator('.dwt:visible')
  const button=name=>app.getByRole('button',{name,exact:typeof name==='string'})
  const click=name=>button(name).click()
  const label=name=>app.getByLabel(name,{exact:true})
  const prompt=page.locator('[contenteditable=true]:visible').filter({hasText:/# (术语复核|应用审校决定|译文审校)|请在当前会话完成/}).first()
  const shot=async name=>{
    await app.evaluate(el=>el.querySelectorAll('.scroll').forEach(x=>x.scrollTop=0))
    await app.screenshot({path:join(out,name+'.png'),animations:'disabled'})
    const over=await app.evaluate(el=>[el,...el.querySelectorAll('.flow,.stack,fieldset,.q-compose,.q-tabs,.wrap,.scroll,.row,.q-library,.q-tools-row,.q-preview-grid,.q-rule-chunk,.q-controls,.q-rule,.q-fold,.q-covers,.q-lexicon,.q-term-list,.q-row-toggle,.q-file-body,.q-pair,.q-views,.q-compare,.q-review-detail,.q-round,.q-options,.q-move,.q-decide,.q-round-status,.q-note')]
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
  try{
  await entry(page).click()
  await button('初始化').waitFor()
  page.setDefaultTimeout(16000)
  await click('翻译')
  await click('导入 PDF')
  await label('中文 PDF 文件').setInputFiles(source)
  await label('翻译模板').waitFor({timeout:50000})
  const path=join(cwd,'翻译项目','海岸札记')
  const chat=join(path,'工作文件','会话稿'),terms=join(path,'本项目术语表')
  const list=app.locator('.q-term-list'),row=list.locator('button.q-row-toggle')
  const expectText=(s,area=app)=>area.getByText(s,{exact:typeof s==='string'}).first().waitFor()
  const capture=async name=>{
    await expectText(/已填入当前会话/)
    await prompt.waitFor()
    const draft=await prompt.innerText()
    writeFileSync(join(out,name+'.md'),draft)
    await prompt.click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
    await prompt.waitFor({state:'hidden'})
    return draft
  }
  const draft=async(name,file)=>{await click(name);return capture(file)}
  async function inspect(name){
    await shot(name)
    await narrow(name)
    await narrow(name,375)
    await app.locator('.q-review-detail').screenshot({path:join(out,name+'-detail.png'),animations:'disabled'})
  }
  function request(prefix,round){
    for(const file of readdirSync(chat)){
      const input=join(chat,file,'我的意见.json')
      if(file.startsWith(prefix)&&existsSync(input)){
        const v=JSON.parse(readFileSync(input,'utf8'))
        if(v.round===round)return v
      }
    }
    throw Error('Missing request')
  }
  function reply(q,items){
    writeFileSync(join(cwd,q.output),JSON.stringify({request_id:q.request_id,items}))
  }
  const original=JSON.stringify({candidates:[
    {source:'bank',target:'银行',context:'The heron waited on the bank.',location:'PDF 第 6 页',note:'请核对语境。'},
    {source:'bank',target:'银行',location:'PDF 第 18 页'},
    {source:'Grey Cape',source_display:'Grey Head',target:'灰色海岬',kind:'place',location:'PDF 第 7 页'},
    ...Array.from({length:300},(_,i)=>({source:'Beacon '+(i+1),target:'第 '+(i+1)+' 号航标'})),
  ]})
  const file=join(terms,'岸线词表.json')
  writeFileSync(file,original)
  await page.evaluate(()=>sessionStorage.setItem('dwt:round:auto-next','1'))
  await click('术语表')
  await expectText('303 / 303 项')
  await label('搜索术语').fill('Grey Cape')
  await expectText('1 / 303 项')
  await row.first().click()
  await expectText('实际原词')
  await expectText('Grey Cape',list)
  await click('手动改译名')
  // Untouched edit drawer must not lock navigation or other controls
  assert.equal(await button('刷新').isDisabled(),false)
  await label('我的译名').fill('灰岬')
  await expectText('请保存或取消编辑')
  for(const action of ['刷新','返回任务','采取余下全部条目（303 项）'])assert.ok(await button(action).isDisabled())
  await inspect('term-edit')
  // Verify top return-to-list header in 320px narrow view and dirty guard on accidental move
  await button(/回列表（1 \/ 1）/).click()
  await expectText('当前输入尚未保存。')
  assert.equal(await label('我的译名').inputValue(),'灰岬')
  await click('保存并继续')
  // Returned to list after saving '灰岬'; reopen row to verify saved state
  await row.first().click()
  await expectText('手动修改 · 已保存')
  await click('提问或建议')
  await label('给 AI 的意见').fill('有更好的译法吗？')
  await click('保存意见')
  await expectText('已选版本　灰岬')
  await click('撤回提问')
  await expectText('手动修改 · 已保存')
  await click('返回任务')
  await click('术语表')
  await expectText('已选 1 · 提问 0')
  await expectText(/灰岬/,list)
  await row.first().click()
  // Open edit drawer without typing -> direct click '下一条' moves immediately without lock
  await click('手动改译名')
  await click('下一条')
  await click('上一条')
  await click('提问或建议')
  await label('给 AI 的意见').fill('这里有苍鹭，bank 指河岸吗？')
  // Use '保存并下一条' to save and jump to item 2 in one step
  await click('保存并下一条')
  await click('提问或建议')
  await label('给 AI 的意见').fill('请检查这里是否指金融机构。')
  await click('保存意见')
  await expectText('已选 1 · 提问 2')
  const second=await draft('生成第 2 轮提示词 · 2 项','terms-question')
  assert.ok(second.includes('我的意见.json')&&second.includes('AI答复.json')&&!second.includes('苍鹭'))
  const q=request('译名复核',2)
  assert.equal(q.items.length,2)
  const answer=[{id:q.items[1].id,proposal:'银行',rationale:'此处出现了存款一词。'},
    {id:q.items[0].id,proposal:'河岸',rationale:'前文写的是浅滩，苍鹭停在水边。',evidence:'The heron waited on the bank.'}]
  reply(q,answer.slice(0,1))
  await click('刷新')
  await expectText(/漏项/)
  assert.equal(await button('载入第 2 轮答复').count(),0)
  await expectText(new RegExp(q.items[0].id))
  await button('生成差量补全提示词').waitFor()
  await button('重新生成第 2 轮提示词').waitFor()
  await page.locator('[contenteditable=true]:visible').first().focus()
  reply(q,answer)
  await label('搜索术语').focus()
  await click('载入第 2 轮答复')
  await expectText('第 2 轮')
  await expectText('2 / 303 项')
  await row.first().click()
  await expectText('这里有苍鹭，bank 指河岸吗？')
  await expectText(answer[1].rationale)
  assert.equal(await list.locator('del').first().textContent(),'银行')
  assert.equal(await list.locator('ins').first().textContent(),'河岸')
  await inspect('term-diff')
  // A legacy auto-next preference must not move term decisions; explicit navigation still works.
  assert.equal(await app.getByLabel('选后自动下一条').count(),0)
  await click('采用本轮')
  await expectText(answer[1].rationale)
  await click('下一条')
  await expectText('此处出现了存款一词。')
  await click('保留上一版')
  await expectText('此处出现了存款一词。')
  await click('采取余下全部条目（300 项）')
  await click('确认采用')
  await expectText('已选 303 · 提问 0')
  await click('另存修订词表')
  await click('用修订词表继续翻译')
  assert.equal(await label('翻译任务').inputValue(),'resume')
  const picked=readdirSync(terms).find(v=>v.startsWith('修订词表-'))
  const saved=JSON.parse(readFileSync(join(terms,picked),'utf8'))
  assert.deepEqual(saved.entries.slice(0,3).map(r=>r.target),['河岸','银行','灰岬'])
  assert.equal(readFileSync(file,'utf8'),original)
  const resume=await draft('采用词表并继续翻译','use-terms')
  assert.ok(resume.includes(picked)&&resume.includes('SHA-256')&&resume.includes('人工修订词表'))
  await click('术语表')
  await expectText('已选 303 · 提问 0')
  await expectText('303 / 303 项')
  assert.equal(await label('按审阅状态筛选').inputValue(),'all')
  await click('返回任务')
  console.log('Glossary edits, questions, invalid reply recovery, explicit decisions and reuse passed')

  await click('审校')
  await label('审校来源').selectOption('pdf')
  await app.locator('input[aria-label="上传批注 PDF"]').setInputFiles(source)
  await app.locator('select[aria-label="审校文件"] option:checked').filter({hasText:/批注稿/}).waitFor({state:'attached'})
  const proposal=await draft('生成审校提示词','review-first')
  for(const s of ['一个完整句子','一个自然段','上下文','审校建议.json'])assert.ok(proposal.includes(s))
  const report=proposal.match(/翻译项目\/海岸札记\/工作文件\/会话稿\/[^/\n]+\/审校建议\.json/)?.[0]
  assert.ok(report)
  mkdirSync(join(cwd,report,'..'),{recursive:true})
  const check={id:'r1',target_id:'s8',location:'第 2 章 · 第 12 页第 3 段',before:'我们抵达港口时，天色已晚。',
    proposal:'我们抵达港口时，天刚破晓。',context:'海雾还未散去，远处的灯塔仍亮着。',
    comment:'这里应是清晨吧？',evidence:'We reached the harbour at dawn.',rationale:'原文 dawn 指破晓，原译把清晨误作了傍晚。'}
  const raw=JSON.stringify({basis:'翻译项目/海岸札记/源文件/海岸札记.pdf',
    basis_sha256:createHash('sha256').update(readFileSync(source)).digest('hex'),items:[check,{...check,id:'r2',target_id:'s9',location:'第 13 页',before:'小船才到埠。',
    proposal:'小船刚刚靠岸。',comment:'能否保留书里的用词？'}]})
  writeFileSync(join(cwd,report),JSON.stringify({round:2,items:[{...check,baseline:'外部伪造的底稿'}]}))
  await click('查看审校建议')
  await expectText(/无法核实这份审校文件/)
  await button('生成补全提示词').waitFor()
  writeFileSync(join(cwd,report),raw)
  await click('刷新')
  await app.locator('.q-note').first().click()
  for(const part of [check.context,check.comment,check.evidence,check.rationale])await expectText(part)
  assert.ok(await app.locator('.q-compare del').count()>0&&await app.locator('.q-compare ins').count()>0)
  await inspect('review-first')
  await click('提问或建议')
  await label('给 AI 的意见').fill('保留黎明这个词，更贴近前一页。')
  await click('保存意见')
  await expectText('待答复 · 已保存')
  await click('下一条')
  await click('手动改译文')
  await label('我的译文').fill('小船刚到埠。')
  await expectText('请保存或取消编辑')
  assert.ok(await button('刷新').isDisabled())
  assert.ok(await label('审校版本').isDisabled())
  await click('取消编辑')
  await click('手动改译文')
  assert.equal(await label('我的译文').inputValue(),'小船刚刚靠岸。')
  await label('我的译文').fill('小船刚到埠。')
  await click('保存译文')
  await expectText('手动修改 · 已保存')
  const ask=await draft('生成第 2 轮提示词 · 1 项','review-question')
  assert.ok(ask.includes('一个自然段')&&!ask.includes(check.comment))
  const next=request('审校复核',2)
  assert.equal(next.items[0].context,check.context)
  assert.equal(next.items[0].comment,check.comment)
  const reply2={id:'r1',proposal:'我们抵达港口时，正值黎明。',rationale:'黎明与前一页的意象呼应，也符合 dawn 的含义。',evidence:check.evidence}
  reply(next,[reply2])
  await click('刷新')
  await click('载入第 2 轮答复')
  await expectText('第 2 轮')
  await app.locator('.q-note').first().click()
  for(const s of [check.comment,next.items[0].question,reply2.rationale])await expectText(s)
  await inspect('review-next')
  await app.getByLabel('选后自动下一条').uncheck()
  await click('采用本轮')
  await expectText('已选 2 · 提问 0')
  const accepted=await draft('保存决定并生成应用提示词','apply')
  assert.ok(accepted.includes('审校决定.json')&&accepted.includes('SHA-256')&&!accepted.includes(check.comment))
  const decisions=readdirSync(chat).find(n=>n.startsWith('审校决定-'))
  const applied=JSON.parse(readFileSync(join(chat,decisions,'审校决定.json'),'utf8'))
  assert.ok(accepted.includes('basis_sha256'))
  assert.equal(applied.items[0].baseline,check.before)
  assert.equal(applied.items[0].before,check.proposal)
  assert.deepEqual(applied.items.map(v=>v.final),[reply2.proposal,'小船刚到埠。'])
  assert.equal(readFileSync(join(cwd,report),'utf8'),raw)
  const previousDecision=join(chat,decisions,'审校决定.json')
  writeFileSync(previousDecision,'{}')
  await click('再填入应用提示词')
  await expectText(/审校决定文件已变化/)
  assert.equal(await app.locator('.q-audit-panel').count(),0)
  const recovered=await draft('重新另存决定','new-decision')
  const fresh=readdirSync(chat).find(n=>n!==decisions&&n.startsWith('审校决定-'))
  assert.ok(fresh&&recovered.includes(fresh))
  assert.deepEqual(JSON.parse(readFileSync(join(chat,fresh,'审校决定.json'),'utf8')),applied)
  assert.equal(readFileSync(previousDecision,'utf8'),'{}')
  await click('返回任务')
  await click('历史版本')
  await label('版本类型').selectOption('审校')
  await app.locator('.q-editions .q-row-toggle').filter({hasText:'审校建议.json'}).first().click()
  await click('逐条对照审校')
  await expectText('第 2 轮')
  await expectText('已选 2 · 提问 0')
  // Verify Phase 4 local exact revision generation & deterministic deviation audit on a plain-text basis
  const mdBasisDir=join(chat,'初翻-20261225-090000-112233')
  const mdReviewDir=join(chat,'审校-20261225-091500-445566')
  mkdirSync(mdBasisDir,{recursive:true});mkdirSync(mdReviewDir,{recursive:true})
  const mdBasisText='海雾还未散去，远处的灯塔仍亮着。\n\n我们抵达港口时，天色已晚。小船才到埠。\n\n尾声：潮水退去。'
  const mdBasisPath=join(mdBasisDir,'初翻稿.md')
  writeFileSync(mdBasisPath,mdBasisText)
  writeFileSync(join(mdReviewDir,'审校建议.json'),JSON.stringify({
    basis:'翻译项目/海岸札记/工作文件/会话稿/初翻-20261225-090000-112233/初翻稿.md',
    basis_sha256:createHash('sha256').update(Buffer.from(mdBasisText,'utf8')).digest('hex'),
    items:[
      {...check,before:'我们抵达港口时，天色已晚。',proposal:'我们抵达港口时，正值黎明。'},
      {...check,id:'r2',target_id:'s9',location:'第 13 页',before:'小船才到埠。',proposal:'小船刚刚靠岸。'},
    ],
  }))
  await click('刷新')
  const revSelect=label('审校版本')
  await revSelect.locator('option').filter({hasText:'09:15:00'}).waitFor({state:'attached'})
  await revSelect.selectOption(await revSelect.locator('option').filter({hasText:'09:15:00'}).getAttribute('value'))
  await app.locator('.q-note').first().click()
  await click('采用本轮')
  await click('下一条')
  await click('保留上一版')
  await click('本机精确生成修订稿')
  await expectText(/已落实全部 2 项决定 · 0 处计划外改动/)
  assert.equal(readFileSync(mdBasisPath,'utf8'),mdBasisText)
  const tamperedMd=join(mdReviewDir,'模型越界润色稿.md')
  writeFileSync(tamperedMd,'海雾早已散尽，灯塔熄灭了。\n\n我们抵达港口时，正值黎明。小船才到埠。\n\n尾声：潮水退去。')
  await click('刷新')
  const tamperedVal=await label('选择待核验修订稿').locator('option').filter({hasText:'模型越界润色稿.md'}).getAttribute('value')
  await label('选择待核验修订稿').selectOption(tamperedVal)
  await click('核验此稿')
  await expectText(/检出修订偏差.*1 处计划外删改/)
  await button('生成偏差修正提示词').waitFor()
  // Even after a green check, a rewrite on disk before the next catalog refresh
  // must not promote an unrelated version to the typesetting task.
  const exact=mdBasisText.replace('天色已晚','正值黎明')
  const selectCandidate=async()=>{
    const option=label('选择待核验修订稿').locator('option').filter({hasText:'模型越界润色稿.md'})
    await option.waitFor({state:'attached'})
    await label('选择待核验修订稿').selectOption(await option.getAttribute('value'))
    await click('核验此稿')
    await expectText(/已落实全部 2 项决定/)
  }
  writeFileSync(tamperedMd,exact)
  await click('刷新')
  await selectCandidate()
  writeFileSync(tamperedMd,'同名文件，未经核验的新内容。')
  await click('设为排版底稿 →')
  await button('设为排版底稿 →').waitFor({state:'hidden'})
  assert.equal(await label('审校版本').count(),1,'a replacement cannot become the layout basis')
  await click('刷新')
  await button('本机精确生成修订稿').or(button('查看本机精确修订稿')).first().waitFor()
  assert.equal(await app.locator('.q-audit-report.is-ok').count(),0)
  writeFileSync(tamperedMd,exact)
  await click('刷新')
  await selectCandidate()
  await click('设为排版底稿 →')
  await button('输出为 EPUB').waitFor()
  await expectText(/模型越界润色稿/)
  await click('移除底稿选择')
  await click('审校')
  const legacy=[['昨日译名.md','| 原词 | 建议译法 |\n| --- | --- |\n| Cape | 岬 |\n| Bay | 湾 |'],
    ['昨日词表.jsonl','{"source":"Cape","target":"岬"}\n{"source":"Bay","target":"湾"}']]
  for(const [name,text] of legacy)writeFileSync(join(terms,name),text)
  await click('术语表')
  for(const [name,text] of legacy){
    const input=label('词表来源')
    await input.locator('option').filter({hasText:name}).waitFor({state:'attached'})
    await input.selectOption({label:name})
    await expectText('2 / 2 项')
    await row.first().click()
    await click('手动改译名')
    const target=name.endsWith('.md')?'海岬':'岬角'
    await label('我的译名').fill(target)
    await click('保存译名')
    await expectText('手动修改 · 已保存')
    await click('另存修订词表')
    const info=await app.locator('.q-round-tools [role=status]').innerText()
    const save=info.match(/已另存 (.+?\.json)/)[1]
    const copy=JSON.parse(readFileSync(join(terms,save),'utf8'))
    assert.deepEqual(copy.entries.map(x=>x.target),[target,'湾'])
    assert.deepEqual(copy.entries.map(x=>x.state),['adopted','candidate'])
    assert.equal(readFileSync(join(terms,name),'utf8'),text)
    await click('刷新')
    await expectText('已选 1 · 提问 0')
  }
  console.log('Markdown and JSONL both edited, reopened and saved as distinct project files')
  assert.deepEqual(errors,[])
  console.log('Review context, full previous wording, second opinion, manual text, decision-only prompt, history passed. No submission.')
  }catch(e){
    await app.screenshot({path:join(out,'failure.png')}).catch(()=>{})
    console.error((await app.innerText()).slice(0,520))
    throw e
  }
})
