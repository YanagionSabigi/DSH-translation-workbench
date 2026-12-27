import {build} from 'esbuild'
import {chromium} from 'playwright'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'

mkdirSync('.local/evidence',{recursive:true})
const {outputFiles} = await build({bundle:true,platform:'browser',write:false,target:'es2022',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import React from 'react'
    import {createRoot} from 'react-dom/client'
    import {WorkbenchPanel} from './packages/ui/StandalonePanel.tsx'
    import seed from './tests/fixtures/case.json'
    const data = {...seed,kind:'demo',project_revision:1, annotations:[],decisions:[],applications:[],
      candidates:[],jobs:[],proposals:[],events:[],receipts:[],segments:seed.segments.map(s=>({...s,version:1,target_text:'',target_state:'empty'}))}
    const client = {catalog:async()=>({projects:[],capabilities:{executor:'fixture',model:'demo-v1',translation:'demo',ocr:'unconfigured',pdf:'unconfigured'}}),
      init:async()=>data,open:async()=>data}
    createRoot(document.getElementById('main')).render(<WorkbenchPanel client={client} sessionId="browser-test" active={true}/>)
  `}})
const browser = await chromium.launch({headless:true})
try {
  for (const width of [375,1280]) {
    const page = await browser.newPage({viewport:{width,height:880},locale:'zh-CN'})
    const errors = []
    page.on('pageerror', e => {errors.push(e.message); console.log(e.message)})
    page.setDefaultTimeout(26000)
    await page.route('**/*', r => r.fulfill({contentType:'text/html', body:'<!doctype html><html lang="zh-CN"><meta charset=utf-8><body style="margin:0"><main id="main" style="height:100vh"></main></body></html>'}))
    await page.goto('https://workbench.test')
    await page.addScriptTag({content:outputFiles[0].text})
    const button = name => page.getByRole('button',{name,exact:true})
    await button('跳过').click()
    await button('使用引导').click()
    await button('下一步').click()
    await button('跳过').click()
    await page.screenshot({path:'.local/evidence/home-'+width+'.png'})
    await button('打开五段样例').click()
    await page.getByText(/A group need not/).first().waitFor()
    await page.screenshot({path:'.local/evidence/reader-'+width+'.png'})
    assert.equal(await page.locator('.dwt').evaluate(el=>el.scrollWidth<=el.clientWidth),true)
    assert.deepEqual(errors,[])
    await page.close()
    console.log('UI guide, skip, replay and demo layout passed at',width)
  }
} finally {await browser.close()}
