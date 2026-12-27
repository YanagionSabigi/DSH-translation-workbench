import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles} = await build({bundle:true,platform:'browser',write:false,target:'es2022',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import React from 'react'
    import {createRoot} from 'react-dom/client'
    import {WorkbenchPanel} from './packages/ui/StandalonePanel.tsx'
    import seed from './tests/fixtures/case.json'
    const root = createRoot(document.getElementById('main'))
    const data = {...seed,kind:'demo',project_revision:1, annotations:[],decisions:[],applications:[],
      candidates:[],jobs:[],proposals:[],events:[],receipts:[],segments:seed.segments.map(s=>({...s,version:1,target_text:'',target_state:'empty'}))}
    window.attempts = []
    let failOpen = false
    const client = {
      catalog:async()=>({projects:[data],capabilities:{executor:'fixture',model:'demo-v1',translation:'demo',ocr:'unconfigured',pdf:'unconfigured'}}),
      init:async()=>structuredClone(data),
      open:async()=>{
        if (failOpen) {failOpen=false;throw Error('读取失败')}
        return structuredClone(data)
      },
      preview:async(id, request)=>({request, input_hash:'same-plan', executor:'fixture'}),
      write:async c=>{
        window.attempts.push(c.idempotency_key)
        const mode = window.fault
        window.fault = ''
        if (mode==='before') throw Error('写入未送达')
        if (mode==='delay') await new Promise(resolve => window.release = resolve)
        data.project_revision++
        data.events.push({command_id:c.idempotency_key,action:c.command,actor:'owner'})
        if (mode==='lost') throw Error('写入回执丢失')
        failOpen = mode==='refresh'
        return {status:'ok',resulting_revision:data.project_revision}
      }
    }
    window.change = id=>root.render(<WorkbenchPanel client={client} sessionId={id} active={true}/>)
    window.change('a')
  `}})
const browser = await chromium.launch()
try {
  const page = await browser.newPage({locale:'zh-CN'})
  page.setDefaultTimeout(26000)
  const errors = []
  page.on('pageerror', e=>errors.push(e.message))
  await page.route('**/*', r => r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><main id="main" style="height:100vh"></main>'}))
  await page.goto('https://workbench.test')
  await page.addScriptTag({content:outputFiles[0].text})
  const button = name => page.getByRole('button',{name,exact:true})
  const form = page.getByRole('textbox',{name:'批注内容'})
  const alert = page.getByRole('alert')
  await button('打开五段样例').click()
  await button('阅读批注').click()
  const annotate = async mode => {
    await button('整段批注').first().click()
    await form.fill('批注草稿 '+mode)
    await page.evaluate(s=>{window.fault=s},mode)
    await button('提交批注').click()
  }
  await annotate('before')
  await alert.waitFor()
  await button('提交批注').click()
  await form.waitFor({state:'hidden'})
  const attempts = await page.evaluate(()=>window.attempts)
  assert.equal(attempts.length,2)
  assert.equal(attempts[1],attempts[0],'a retry of the same note must use its original key')
  await annotate('lost')
  await form.waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>window.attempts.length),3,'a missing response is reconciled by command id')
  await button('翻译').click()
  await button('预览初译任务').click()
  await page.evaluate(()=>{window.fault='refresh'})
  await button('运行演示').click()
  await alert.waitFor()
  assert.match(await alert.innerText(),/已提交/)
  assert.equal(await button('运行演示').count(),0)
  assert.equal(await button('预览初译任务').isEnabled(),false)
  await button('重新加载').click()
  await alert.waitFor({state:'hidden'})
  await button('阅读批注').click()
  await annotate('delay')
  await page.waitForFunction(()=>!!window.release)
  assert.equal(await form.isEditable(),false)
  await page.evaluate(()=>window.change('b'))
  await button('打开五段样例').waitFor()
  await page.evaluate(()=>{
    const key = Object.keys(sessionStorage).find(k=>k.startsWith('dwt:note.'))
    if (!key) throw Error('missing temporary note')
    sessionStorage.setItem(key,'更新后的草稿')
    window.release()
  })
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  assert.equal(await page.evaluate(()=>Object.values(sessionStorage).includes('更新后的草稿')),true,
    'an earlier submission must not clear a newer note draft')
  assert.equal(await button('预览初译任务').count(),0,'late completion cannot leak across sessions')
  await page.evaluate(()=>window.change('a'))
  await button('预览初译任务').waitFor()
  assert.deepEqual(errors,[])
  console.log('Submission retry, lost receipt, failed refresh, in-flight note and session switch passed')
} finally {await browser.close()}
