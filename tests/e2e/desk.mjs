// DSH's real sidebar, session registry and draft editor in a disposable profile.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {appendFileSync,mkdirSync,writeFileSync,existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {withWeb,entry,evidence} from './host/harness.mjs'
import {root} from '../../tools/dev-host/build.mjs'
import {prepare} from '../../tools/dev-host/start.mjs'

const testId='desk-'+randomUUID(),options={port:17409,testId}
const workspace=join(root,'.local','e2e',testId),out=join(evidence,testId)
mkdirSync(out,{recursive:true})
console.log('DESK',testId)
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

preparePeer(options)
const base=join(workspace,'sandbox','deepseek-harness','default-workspace')
const peer=join(workspace,'sandbox','peer-check')
const src=join(peer,'翻译项目','星图','源文件')
mkdirSync(src,{recursive:true})
writeFileSync(join(src,'星图.txt'),'Two distinct stars.')
await withWeb(options,async page=>{
  const app=page.locator('.dwt:visible')
  const button=name=>app.getByRole('button',{name,exact:typeof name==='string'})
  const click=name=>button(name).click()
  const shot=name=>app.screenshot({path:join(out,name+'.png')})
  await openTab(page)
  await button('翻译').waitFor()
  page.setDefaultTimeout(12000)
  try{
    await button('初始化').waitFor()
    await app.getByText('default-workspace',{exact:true}).waitFor()
    assert.equal(await button(/星图/).count(),0)
    await click('初始化')
    await app.getByText(/已填入当前会话/).waitFor()
    const editor=page.locator('[contenteditable=true]:visible').filter({hasText:'翻译模组'})
    await editor.first().waitFor()
    const prompt=await editor.first().innerText()
    for(const name of ['AGENTS.md','翻译项目','本项目术语表','校润提示词','封面制作提示词','其他文件','cache.json'])assert.ok(prompt.includes(name))
    await click('初始化')
    await app.getByText(/已有草稿/).first().waitFor()
    assert.equal(await editor.first().innerText(),prompt)
    assert.ok(!existsSync(join(base,'翻译项目')))
    await shot('prompt')
    await click('排版')
    await app.getByLabel('文字稿或缓存文件').setInputFiles({name:'北极星.txt',mimeType:'text/plain',buffer:Buffer.from('A patient gaze.')})
    await button('输出为 EPUB').waitFor()
    assert.ok(existsSync(join(base,'翻译项目','北极星','工作文件','cache.json')))
    await click('返回主页')
    await button(/北极星/).waitFor()
    // A moved project can have two different snapshots, including a later
    // continuation. A sidebar refresh must not open or parse them.
    const migrated=join(peer,'翻译项目','云图','工作文件')
    const resume='续作-'+randomUUID()
    mkdirSync(join(migrated,resume),{recursive:true})
    const text=readFileSync(join(base,'翻译项目','北极星','工作文件','cache.json'),'utf8')
    writeFileSync(join(migrated,'cache.json'),text)
    writeFileSync(join(migrated,resume,'cache.json'),text)
    await addWorkspace(page)
    await useWorkspace(page,'peer-check')
    await button(/星图/).first().waitFor()
    assert.equal(await button(/北极星/).count(),0)
    assert.equal(await button(/云图/).count(),2)
    await button(/云图.*续稿/).waitFor()
    await button(/云图.*原缓存/).waitFor()
    const variants=app.locator('.flow-recent').filter({hasText:'云图'})
    await variants.first().getByRole('button',{name:'归档',exact:true}).click()
    await variants.first().waitFor({state:'hidden'})
    assert.equal(await button(/星图/).count(),1)
    await click('已归档项目')
    await variants.last().waitFor()
    assert.equal(await variants.count(),2)
    assert.equal(await button(/星图/).count(),0)
    await variants.last().getByRole('button',{name:'恢复',exact:true}).click()
    await variants.first().waitFor({state:'hidden'})
    await click('项目列表')
    await button(/云图.*续稿/).waitFor()
    await shot('other')
    await click(/云图.*续稿/)
    await app.getByText('工作文件/'+resume+'/cache.json',{exact:true}).waitFor()
    await click('返回主页')
    assert.equal(readFileSync(join(migrated,'cache.json'),'utf8'),text)
    assert.equal(readFileSync(join(migrated,resume,'cache.json'),'utf8'),text)
    await click(/星图/)
    await click('排版')
    await button('输出为 EPUB').waitFor()
    assert.ok(existsSync(join(peer,'翻译项目','星图','工作文件','cache.json')))
    assert.equal(readFileSync(join(src,'星图.txt'),'utf8'),'Two distinct stars.')
    await click('返回主页')
    await useWorkspace(page,'默认工作区')
    await button(/北极星/).waitFor()
    assert.equal(await button(/星图/).count(),0)
    assert.equal(await button(/云图/).count(),0)
    console.log('PASS current workspace, initialization draft, preservation, home index and two workspaces')
  }catch(e){
    console.error((await app.innerText().catch(()=>'' )).slice(0,450))
    await shot('error').catch(()=>{})
    throw e
  }
})
