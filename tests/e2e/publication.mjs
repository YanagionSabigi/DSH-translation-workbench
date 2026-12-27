import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {entry,evidence,withWeb} from './host/harness.mjs'

const testId='epub-'+randomUUID()
const dir=join(process.env.WORKBENCH_TEST_EVIDENCE || evidence,testId)
mkdirSync(dir,{recursive:true})
const external=process.env.WORKBENCH_TEST_PDF
const source=external ? resolve(external) : join(dir,'江南札记.pdf')
if (!external) execFileSync('python',['-E','-P','-B','-X','utf8','-c',
  'import sys,pathlib;sys.path.insert(0,"tests/export");from test_epub import fixture;fixture(pathlib.Path(sys.argv[1]))',source])
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const unchanged=digest(source)
console.log('Instance',testId)
await withWeb({port:Number(process.env.WORKBENCH_TEST_PORT||17367),testId},async page=>{
  const app=page.locator('.dwt:visible')
  const action=(name)=>app.getByRole('button',{name,exact:true})
  const open=async()=>{
    await entry(page).click()
    await action('排版').waitFor()
    await screenshot('entry')
    await action('排版').click()
    await action('导入 PDF').click({timeout:12000})
  }
  const screenshot=async name=>{await app.screenshot({path:join(dir,name+'.png')})}
  await open()
  await screenshot('choose')
  const input=app.locator('input[type=file]')
  if (!external) {
    await input.setInputFiles({name:'伪装.pdf',mimeType:'application/pdf',buffer:Buffer.from('definitely not a PDF')})
    await app.getByRole('alert').waitFor()
    await action('重新选择').click()
  }
  await input.setInputFiles(source)
  const title=app.getByLabel('书名',{exact:true})
  await title.waitFor({state:'attached'})
  const advanced=app.locator('.q-local-tools')
  assert.equal(await advanced.evaluate(e=>e.open),false)
  await advanced.locator('summary').first().click()
  if(!await title.isVisible())await app.getByText('书名、范围与识别设置',{exact:true}).click()
  await title.waitFor()
  if(!external) {
    assert.equal(await title.inputValue(),'江南札记')
    await title.fill('江南札记 & 重读')
    await app.getByLabel('作者',{exact:true}).fill('南风')
    await app.getByLabel('页码范围',{exact:true}).fill('4')
    assert.equal(await app.getByRole('button',{name:/^(识别|提取)(全书|所选页)$/}).isDisabled(),true)
    await app.getByLabel('页码范围',{exact:true}).fill('1-2')
  }
  if (process.env.WORKBENCH_TEST_ENGINE) {
    await app.getByLabel('本地识别器',{exact:true}).selectOption(process.env.WORKBENCH_TEST_ENGINE)
  }
  await screenshot('options')
  await app.getByRole('button',{name:/^(识别|提取)(全书|所选页)$/}).click()
  await app.locator('.q-chat-book').or(app.getByRole('alert')).first().waitFor({timeout:420000})
  if (await app.getByRole('alert').isVisible()) throw Error(await app.getByRole('alert').innerText())
  assert.equal(await action('下载 EPUB').count(),0)
  await screenshot('extracted')
  await action('返回主页').click()
  await action('排版').click()
  await action('导入 PDF').click()
  await app.locator('.ed-recent button').first().click()
  await action('使用原文排版').click()
  await action('规格检查').click()
  await action('生成检查提示词').waitFor()
  assert.equal(await action('保存检查表').count(),0)
  await action('排版').click()
  await action('输出为 EPUB').click()
  await app.getByText(/已填入当前会话/).waitFor()
  const editor=page.locator('[contenteditable=true]:visible').filter({hasText:'仅排版，不翻译'}).first()
  const draft=await editor.innerText()
  assert.match(draft,/输出为 EPUB/)
  assert.match(draft,/工作文件\/cache\.json/)
  if(!external){
    assert.match(draft,/只处理已提取的 PDF 物理页 1-2/)
    assert.match(draft,/源文件\/江南札记\.pdf/)
  }
  assert.equal(await action('下载 EPUB').count(),0)
  await screenshot('done')
  await action('返回主页').click()
  await app.locator('.flow-recents button').first().click()
  await action('输出为 EPUB').click()
  await app.getByText(/已有草稿/).waitFor()
  assert.equal(await editor.innerText(),draft)
  assert.equal(unchanged,digest(source))
  console.log('PASS DSH selected PDF pages, original preserved, reusing cached extraction for an editable EPUB draft')
})
