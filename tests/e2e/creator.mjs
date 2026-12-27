// Local disposable DSH profile. No submission, model, account, or book files.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,readdirSync} from 'node:fs'
import {root} from '../../tools/dev-host/build.mjs'
import {join} from 'node:path'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {entry,evidence,withWeb} from './host/harness.mjs'

const listener=createServer()
listener.listen(0,'127.0.0.1')
await once(listener,'listening')
const {port}=listener.address()
listener.close()
await once(listener,'close')
const testId='creator-'+randomUUID()
const dir=join(evidence,testId)
mkdirSync(dir,{recursive:true})
console.log('Creator mode',testId,port)
for(const key of ['WEREAD_API_KEY','DEEPSEEK_API_KEY','WORKBENCH_TEST_EVIDENCE','DSH_TRANSLATION_MINERU_API_URL','MINERU_API_URL','MINERU_API_BASE'])
  delete process.env[key]

await withWeb({port,testId},async page=>{
  const app=page.locator('.dwt:visible')
  const button=name=>app.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const shot=async name=>{
    await app.screenshot({path:join(dir,name+'.png')})
    await page.screenshot({path:join(dir,name+'-host.png')})
  }
  await entry(page).click()
  await button('初始化').waitFor()
  await page.getByRole('button',{name:'标准模式',exact:true}).waitFor()
  const textLibrary=join(root,'.local','e2e',testId,'projects','demo')
  assert.deepEqual(readdirSync(textLibrary),[])
  await app.locator('.flow-settings>summary').click()
  await app.getByRole('region',{name:'已加载工具'}).waitFor()
  assert.equal(await app.locator('.flow-settings .env,.flow-legacy').count(),0)
  assert.doesNotMatch(await app.locator('.flow-settings').textContent(),/旧版工具|当前环境|短文项目|打开审校样例/)
  await app.locator('.tg-creator>summary').click()
  await app.getByLabel('工具与用途（选填）',{exact:true}).fill('为合成样书配置一个本地目录检查工具。')
  await shot('before')
  const target=button('切换到创造模式并填入')
  if(!await target.isVisible())throw Error('Blank session switch unavailable: '+await app.locator('.tg-creator').innerText())
  await target.click()
  await app.getByText(/工具接入提示词已填入当前会话/).waitFor({timeout:12000})
  await page.getByRole('button',{name:'创造模式',exact:true}).waitFor({timeout:12000})
  const editor=page.locator('[contenteditable=true]:visible').filter({hasText:'合成样书配置一个本地目录检查工具'}).first()
  await editor.waitFor()
  const text=await editor.innerText()
  assert.match(text,/DeepSeek Harness/)
  assert.match(text,/dsh-doc/)
  await shot('selected')
  // A second action must not clear the existing unsent input.
  await app.locator('.tg-creator>summary').click()
  await app.locator('.tg-creator>summary').click()
  await click('填入创造模式提示词')
  await app.getByText(/已有草稿，已保留原内容/).first().waitFor()
  assert.equal(await editor.innerText(),text)
  await click('使用引导')
  const title=app.getByRole('heading',{name:'首次使用？初始化工作区',exact:true})
  assert.equal(await title.innerText(),'首次使用？初始化工作区')
  await click('填入初始化方案')
  const dialog=app.getByRole('dialog',{name:'使用引导'})
  await dialog.getByText(/已有草稿，已保留原内容/).waitFor()
  await dialog.getByRole('button',{name:'追加到末尾'}).click()
  await dialog.getByRole('button',{name:'返回会话'}).click()
  assert.ok((await editor.innerText()).startsWith(text))
  assert.match(await editor.innerText(),/初始化翻译工作区/)
  assert.deepEqual(readdirSync(textLibrary),[])
  console.log('PASS session launch, tools and drafts left the standalone project directory empty')
  console.log('PASS blank session switched in place, editable creator draft, keep previous, explicitly append initialization')
})
