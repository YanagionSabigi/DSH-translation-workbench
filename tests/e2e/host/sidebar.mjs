import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {start} from '../../../tools/dev-host/start.mjs'
import {withWeb, entry, evidence} from './harness.mjs'

const port = Number(process.env.WORKBENCH_PORT ?? 17361)
const testId = 'sidebar-'+randomUUID()
await withWeb({port, testId, enabled: false}, async page => {
  await page.getByRole('button', {name: /^任务管理/}).waitFor()
  assert.equal(await entry(page).count(), 0)
  console.log('T01 disabled: sidebar present, workbench absent')
})
await withWeb({port, testId}, async page => {
  await assert.rejects(async()=>{
    // This must fail before a second process can edit or recover the same profile.
    const other = await start({port, testId, stdio:'ignore'})
    other.kill()
  }, /已在运行/)
  const tab = page.getByRole('tab', {name: /翻译工作台/})
  for (let i = 0; i < 2; i++) {
    await entry(page).waitFor()
    assert.equal(await entry(page).count(), 1)
    if (!i) await page.screenshot({path: join(evidence, 'guide.png')})
    await entry(page).click()
    await page.getByRole('button',{name:'翻译',exact:true}).waitFor()
    assert.equal(await tab.count(), 1)
    if (!i) {
      await tab.getByRole('button', {name:'关闭'}).click()
      const open = page.getByRole('button', {name: '打开右侧边栏'})
      await open.or(entry(page)).first().waitFor()
      if (await open.isVisible()) await open.click()
    }
  }
  await page.reload({waitUntil:'domcontentloaded'})
  const toggle = page.getByRole('button',{name:'打开右侧边栏'})
  await toggle.or(tab).or(entry(page)).first().waitFor()
  if (await toggle.isVisible()) await toggle.click()
  await entry(page).or(tab).first().waitFor()
  if (await entry(page).isVisible()) await entry(page).click()
  await page.getByRole('button',{name:'翻译',exact:true}).waitFor()
  assert.equal(await tab.count(), 1)
  console.log('T01 refresh: single tab and owner RPC')
  await page.locator('.dwt').getByRole('button',{name:'使用引导'}).click({trial:true})
  await page.screenshot({path: join(evidence, 'connected.png'),animations:'disabled'})
  console.log('T01 enabled: unique tab and owner RPC reached before and after reopen')
})
