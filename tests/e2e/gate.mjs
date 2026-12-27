import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {appendFileSync, mkdirSync, writeFileSync, existsSync} from 'node:fs'
import {join} from 'node:path'
import {interruptAndRecover} from './interruption.mjs'
import {withWeb,startStandaloneHost, entry, evidence} from './host/harness.mjs'
import {root} from '../../tools/dev-host/build.mjs'
import {prepare} from '../../tools/dev-host/start.mjs'
import {Library} from '../../packages/core/index.ts'
import seed from '../fixtures/case.json' with {type:'json'}
import mock from '../fixtures/mock-result.json' with {type:'json'}

const live = process.argv.includes('--live')
const port = Number(process.env.WORKBENCH_PORT ?? 17364)
const testId = (live ? 'live-' : 'demo-')+randomUUID()
const workspace = join(root,'.local','e2e',testId)
const out = join(evidence,testId)
const mode = live ? 'dsh-agent':'fixture'
if (live && !process.env.DEEPSEEK_API_KEY?.trim()) throw Error('实机验收需要 DEEPSEEK_API_KEY。')
mkdirSync(out,{recursive:true})
const db = new Library(join(workspace,'projects',live?'live':'demo'),mode,live)
const read = ()=>db.open(seed.project_id)
const save = (name,data)=>writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n')
const target = p=>p.segments.map(x=>x.target_text)
const hashMap = p=>p.segments.map(x=>({id:x.segment_id,source:x.source_version,target:x.target_version,hash:x.target_hash}))
const screenshot = (app,name)=>app.screenshot({path:join(out,name+'.png'),animations:'disabled'})
console.log('G1',testId)
const options = {port,live,testId,startHost:startStandaloneHost}
const tab = page=>page.getByRole('tab',{name:/翻译工作台/})
async function openTab(page){
  const toggle = page.getByRole('button',{name:'打开右侧边栏'})
  await toggle.or(entry(page)).or(tab(page)).first().waitFor()
  if(await toggle.isVisible()) await toggle.click()
  await entry(page).or(tab(page)).first().waitFor()
  if (await entry(page).isVisible()) await entry(page).click()
  else await tab(page).click()
  await page.locator('.dwt:visible').waitFor()
}
async function selectFirstWords(box) {
  return box.evaluate(node=>{
    const range = new Range(), text = node.firstChild
    const prefix = [...text.textContent].slice(0,6).join('')
    range.setStart(text,0)
    range.setEnd(text,prefix.length)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    node.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
    return prefix
  })
}
// For headless Chromium use DSH's own in-page folder picker in this one fresh
// test profile. The manual launcher keeps the user's platform defaults.
function preparePeer(options) {
  const {env}=prepare(options)
  const patch=join(env.DSH_HOME,'cordis.patch.yml')
  appendFileSync(patch,[
    '- id: directory-picker',
    '  disabled: true',
    '- insert:',
    '    - id: test-folder-backend',
    '      name: "@deepseek-ai/dsh-host-directory-picker-browse"',
    '    - id: test-folder-ui',
    '      name: "@deepseek-ai/dsh-client-ui-directory-picker-browse"',
    '',
  ].join('\n'))
  mkdirSync(join(workspace,'sandbox','peer-check'),{recursive:true})
}
async function addWorkspace(page) {
  await page.getByRole('button',{name:'添加工作区',exact:true}).click()
  const picker=page.getByRole('dialog',{name:'选择工作区目录'})
  await picker.getByRole('button',{name:'编辑路径',exact:true}).click()
  const input=picker.getByRole('textbox')
  await input.fill(join(workspace,'sandbox','peer-check'))
  await input.press('Enter')
  await input.waitFor({state:'hidden'})
  await picker.getByRole('button',{name:'peer-check',exact:true}).first().waitFor()
  await picker.getByRole('button',{name:'打开',exact:true}).click()
  await picker.waitFor({state:'hidden'})
  await page.getByRole('treeitem',{name:'peer-check'}).waitFor()
}
async function useWorkspace(page,name) {
  const row=page.getByRole('treeitem',{name:new RegExp('^'+name)})
  await row.hover()
  await row.getByRole('button',{name:'在“'+name+'”中新建会话',exact:true}).click()
  await page.getByRole('button',{name:'选择工作区',exact:true}).filter({hasText:name}).waitFor()
  await openTab(page)
}
async function switchChat(page,other){
  const {app,paragraph} = controls(page)
  await useWorkspace(page,'默认工作区')
  await app.getByRole('heading',{name:'本地阅读测试'}).waitFor()
  const atSwitch=read().jobs[0]
  if(live) assert.equal(atSwitch.state,'running','must switch sessions before the live result')
  await paragraph(2).waitFor()
  const keys=await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('dwt:project:')).length)
  assert.equal(keys,2,'the new DSH session needs a separate saved project')
  assert.equal(await paragraph(3).count(),0)
  const limit=Date.now()+170000
  while(read().jobs[0].state==='running' && Date.now()<limit) await new Promise(r=>setTimeout(r,250))
  const returned=read().jobs[0]
  assert.equal(returned.state,'succeeded',returned.error)
  const alternate=db.open(other.project_id)
  assert.deepEqual(alternate.jobs,[])
  assert.deepEqual(alternate.candidates,[])
  save('session-switch',{atSwitch:atSwitch.state,request:atSwitch.request_id,job:returned.job_id,
    result:returned.result_id,original:seed.project_id,other:other.project_id,
    alternateJobs:alternate.jobs,alternateCandidates:alternate.candidates})
  await useWorkspace(page,'peer-check')
  await paragraph(5).waitFor()
  console.log('T03 separate DSH session opened a different two-paragraph project without borrowing the job')
}
function controls(page){
  const app = page.locator('.dwt:visible')
  const button = (name,scope=app)=>scope.getByRole('button',{name,exact:true})
  const article = label=>app.getByRole('article',{name:label,exact:true})
  const paragraph = n=>article('第 '+n+' 段')
  const proposal = n=>article('第 '+n+' 段提案')
  const job = async (label, count, finish)=>{
    await button('预览'+label+'任务').click()
    const preview = app.getByRole('region',{name:'任务预览'})
    if (label==='校润' && count===1) {
      await preview.getByRole('checkbox',{name:'第 2 段'}).uncheck()
    }
    await preview.getByText('查看完整提示词与输入',{exact:true}).click()
    const snapshot = await preview.locator('pre').textContent()
    assert.equal((snapshot.match(/"source_text"/g)||[]).length,count)
    assert.equal((snapshot.match(/"segment_id": "[0-9a-f-]{36}"/g)||[]).length,count)
    await preview.getByText('查看完整提示词与输入',{exact:true}).click()
    const run = button(live?(label==='初译'?'执行初译':'生成校润提案'):'运行演示')
    await run.click()
    await preview.waitFor({state:'hidden'})
    if (finish) await finish()
  }
  async function done(buttonLocator){
    await buttonLocator.or(app.getByRole('alert')).or(app.locator('.notice')).first().waitFor({timeout:170000})
    const state = read()
    const j = state.jobs.at(-1)
    console.log('task',j?.plan.request.operation,j?.state,j?.error || '',j?.job_id)
    if (j?.state!=='succeeded') throw Error('Task did not complete: '+(j?.error??j?.state))
    assert.equal(j.plan.executor,mode)
    assert.equal(j.plan.model_id,live?'deepseek-v4-flash':'demo-v1')
    assert.ok(j.result_id)
    await buttonLocator.first().waitFor()
    return state
  }
  const note = async (n,text)=>{
    const item = paragraph(n)
    const quote = await selectFirstWords(item.locator('.target .copy'))
    const input = item.getByRole('textbox',{name:'批注内容'})
    await input.fill(text)
    await item.getByText(/已暂存/).waitFor()
    assert.equal(await item.locator('blockquote').first().textContent(),quote)
    await button('提交批注',item).click()
    await input.waitFor({state:'hidden'})
    await item.getByText(text,{exact:true}).waitFor()
    assert.equal(await item.locator('.target mark').first().textContent(),quote)
  }
  return {app,button,paragraph,proposal,job,done,note}
}
preparePeer(options)
await withWeb(options,async page=>{
  const {app,button,paragraph,proposal,job,done,note} = controls(page)
  await openTab(page)
  try {
    await button('使用引导').click()
    await button('跳过').click()
    await button('使用引导').click()
    const steps=await app.locator('.guide .steps button').count()
    assert.ok(steps>1)
    for(let i=1;i<steps;i++)await button('下一步').click()
    await button('完成引导').click()
    await app.locator('.flow-settings > summary').click()
    assert.equal(await app.locator('.flow-settings .env,.flow-legacy').count(),0)
    await app.getByRole('region',{name:'已加载工具'}).waitFor()
    assert.equal(db.catalog().capabilities.executor,mode)
    await screenshot(app,'home')
    if(!await app.locator('.flow-settings[open]').count())await app.locator('.flow-settings > summary').click()
    await button('新建文本项目').click()
    await app.getByLabel('项目名称').fill('本地阅读测试')
    await app.getByLabel('英文原文').fill(seed.segments.slice(0,2).map(s=>s.source_text).join('\n\n'))
    await button('创建并打开').click()
    await paragraph(2).waitFor()
    const other = db.catalog().projects.find(p=>p.kind==='text')
    assert.ok(other)
    const untouched = db.open(other.project_id)
    assert.equal(untouched.segments.length,2)
    // DSH can reuse a blank session in the same workspace. Use a separate,
    // disposable workspace and confirm that the two projects coexist.
    await addWorkspace(page)
    await page.getByRole('button',{name:'选择工作区',exact:true}).filter({hasText:'peer-check'}).waitFor()
    await openTab(page)
    if(!await app.locator('.flow-settings[open]').count())await app.locator('.flow-settings > summary').click()
    await button('打开五段样例').click()
    await paragraph(1).waitFor()
    assert.ok(existsSync(join(workspace,'sandbox','deepseek-harness','default-workspace')))
    const initial = read()
    assert.equal(initial.candidates.length,0)
    assert.equal(initial.project_revision,1)
    console.log('T02 isolated home, project creation, replay and independent capabilities passed')
    await job('初译',5,live?async()=>{
      // Close only the tab. The host, job and SQLite must outlive this React subtree.
      assert.equal(read().jobs[0].state,'running')
      await tab(page).getByRole('button',{name:'关闭'}).click()
      await tab(page).waitFor({state:'hidden'})
    }:undefined)
    await switchChat(page,other)
    const received = await done(button('采纳为初稿'))
    assert.equal(await button('采纳为初稿').count(),5)
    assert.deepEqual(received.candidates.map(c=>c.base.segment_id),seed.segments.map(s=>s.segment_id))
    assert.deepEqual(target(received),target(initial))
    assert.equal(received.candidates.every(c=>c.status==='pending'),true)
    if(live) assert.notDeepEqual(received.candidates.map(c=>c.text),mock.items.map(x=>x.text))
    await screenshot(app,'candidates')
    save('translation',{job:received.jobs[0],versions:hashMap(received),candidates:received.candidates})
    console.log('T03/T04 five candidates, fixed IDs, untouched target versions and a single executor')
    for(let n=1;n<=5;n++){
      const adopt = button('采纳为初稿',paragraph(n))
      await adopt.click()
      await adopt.waitFor({state:'hidden'})
    }
    await button('阅读批注').click()
    const drafts = read()
    assert.deepEqual(target(drafts),received.candidates.map(c=>c.text))
    await note(1,'请将首句明确改成“一个群未必是交换群。”，用更简洁的中文重述后文，保留小数和链接。')
    await note(2,'请将开头改为“这里受保护的是公式”，保留两个标记，精简句子。')
    await button('宽屏阅读').click()
    await button('退出宽屏').waitFor()
    await screenshot(app,'reader')
    await button('退出宽屏').click()
    await button('宽屏阅读').waitFor()
    await job('校润',2)
    const proposed = await done(button('批准并应用'))
    assert.deepEqual(target(proposed),target(drafts))
    assert.equal(proposed.proposals.length,2)
    assert.equal(await button('应用已批准修改').count(),0)
    for(let n=1;n<=2;n++){
      const {before,after} = proposed.proposals[n-1].patches[0]
      assert.equal(before,drafts.segments[n-1].target_text)
      assert.notEqual(before,after)
      assert.deepEqual(await proposal(n).locator('.diff p').allTextContents(),[before,after])
    }
    await screenshot(app,'proposal')
    await button('仅批准，稍后应用',proposal(1)).click()
    await button('应用已批准修改',proposal(1)).waitFor()
    await button('拒绝',proposal(2)).click()
    await proposal(2).getByText('已拒绝',{exact:true}).waitFor()
    const decided = read()
    assert.deepEqual(target(decided),target(drafts))
    const accepted=decided.decisions[0], seen=proposed.proposals[0]
    assert.equal(accepted.action,'accept')
    assert.equal(accepted.proposal_id,seen.proposal_id)
    assert.equal(accepted.proposal_version,seen.version)
    assert.equal(accepted.display_material_hash,seen.display_material_hash)
    assert.equal(accepted.patch_hash,seen.patch_hash)
    assert.deepEqual(accepted.final_content,seen.patches)
    assert.equal(decided.decisions[1].proposal_id,proposed.proposals[1].proposal_id)
    assert.equal(decided.decisions[1].action,'keep')
    assert.equal(await button('应用已批准修改').count(),1)
    await button('应用已批准修改',proposal(1)).click()
    await proposal(1).getByText('已应用',{exact:true}).waitFor()
    const applied = read()
    assert.deepEqual(target(applied),[seen.patches[0].after,...target(drafts).slice(1)])
    assert.equal(applied.applications.length,1)
    assert.equal(applied.applications[0].patch_hashes[0],decided.decisions[0].patch_hash)
    assert.equal(applied.segments[0].target_version,2)
    assert.deepEqual(hashMap(applied).slice(1),hashMap(drafts).slice(1))
    assert.deepEqual(db.open(other.project_id),untouched)
    save('revision',{job:applied.jobs[1],notes:applied.annotations,proposals:applied.proposals,decisions:applied.decisions,
      applications:applied.applications,before:target(drafts),beforeApply:target(decided),after:target(applied),
      versions:hashMap(applied),events:applied.events,receipts:applied.receipts})
    console.log('T05 two notes, exact approval, rejection and deferred application passed')
    await page.reload({waitUntil:'domcontentloaded'})
    await openTab(page)
    await button('阅读批注').click()
    assert.equal(await paragraph(1).locator('.target .copy').textContent(),target(applied)[0])
    assert.equal(await paragraph(2).locator('.target .copy').textContent(),target(drafts)[1])
    assert.deepEqual(read(),applied)
    console.log('T07 reader reopened at revision',applied.project_revision)
    if (live) {
      await note(1,'把第一句换作“群不必满足交换律。”，保持小数和链接不变。')
      await job('校润',1)
      const again=await done(button('批准并应用'))
      const fresh=again.proposals.at(-1)
      assert.equal(again.proposals.length,3)
      assert.notEqual(fresh.proposal_id,applied.proposals[0].proposal_id)
      assert.notEqual(fresh.patches[0].after,fresh.patches[0].before)
      assert.equal(fresh.patches[0].before,target(applied)[0])
      assert.equal(fresh.status,'proposed')
      assert.equal(again.decisions.length,2)
      assert.deepEqual(again.applications,applied.applications)
      assert.deepEqual(target(again),target(applied))
      assert.equal(await button('应用已批准修改').count(),0)
      save('next-proposal',{job:again.jobs.at(-1),fresh,applications:again.applications,versions:hashMap(again)})
      console.log('T05 subsequent AI revision requires a fresh decision')
    }
  } catch(e) {
    await screenshot(app,'failure').catch(()=>{})
    if(await app.isVisible()) console.log((await app.ariaSnapshot()).slice(0,950))
    throw e
  }
})

if (!live) await interruptAndRecover({options,read,save,screenshot,openTab})
