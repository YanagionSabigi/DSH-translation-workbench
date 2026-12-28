import {build} from 'esbuild'
import {chromium} from 'playwright'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'

mkdirSync('.local/evidence',{recursive:true})
const {outputFiles}=await build({bundle:true,platform:'browser',write:false,target:'es2022',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import React from 'react'
    import {createRoot} from 'react-dom/client'
    import {WorkbenchPanel} from './packages/ui/StandalonePanel.tsx'
    import {Publication} from './packages/ui/Publication.tsx'
    const inspection={pages:4,routes:['native','ocr','blank','native'],title:'江南札记',ocrAvailable:true,
      engines:[{id:'a',label:'版面识别'},{id:'b',label:'简体中文行识别'}]}
    let job
    const client={catalog:async()=>({projects:[],capabilities:{executor:'fixture'}}),publication:async req=>{
      if(req.command==='list') return job?[job]:[]
      if(req.command==='begin') job={...req,received:0,state:'uploading'}
      if(req.command==='append') job={...job,received:req.offset+atob(req.data).length}
      if(req.command==='inspect') job={...job,state:'ready',inspection}
      if(req.command==='start') job={...job,state:'running',options:req.options,
        progress:{stage:'ocr',done:0,total:1}}
      if(req.command==='cancel') job={...job,state:'cancelled'}
      return job
    }}
    const root=createRoot(document.getElementById('main'))
    root.render(<WorkbenchPanel client={client} sessionId="pdf-ui" active/>)
    window.legacy=()=>{
      const ready={...job,state:'ready',inspection:{...inspection,engines:[
        {id:'mineru-api',label:'MinerU',apiPort:17099},{id:'tesseract',label:'Tesseract'}]}}
      root.render(<Publication key="legacy" initialId={job.id} chat={{}} send={async()=>ready} back={()=>{}}/>)
    }
    window.reuse=()=>{
      const done={...job,state:'done',options:{title:'旧稿'},rescan:true,project:'translation',intent:'quick',next:'quick',
        result:{ocr:1,pages:1,issues:[]}}
      const send=async q=>{
        if(q.command==='list')return [done,{...done,id:'pending',state:'ready'}]
        if(q.command==='get')return done
        throw Error('unexpected '+q.command)
      }
      root.render(<Publication key="reuse" compact="reflow" send={send} back={()=>{}} openProject={async()=>{}}
        styleBook={async id=>{window.reused=id===job.id}}/>)
    }
  `}})
const browser=await chromium.launch({headless:true})
try {
  for (const width of [1280,375]) {
    const page=await browser.newPage({viewport:{width,height:900},locale:'zh-CN'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(10000)
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="zh-CN"><meta charset=utf-8><body style="margin:0"><main id="main" style="height:100vh"></main></body></html>'}))
    await page.goto('https://workbench.test')
    await page.addScriptTag({content:outputFiles[0].text})
    const btn=name=>page.getByRole('button',{name,exact:true})
    const shot=async name=>{
      const scroll=page.locator('.dwt .library')
      assert.equal(await scroll.evaluate(el=>el.scrollWidth<=el.clientWidth),true)
      await page.screenshot({path:'.local/evidence/edition-'+name+'-'+width+'.png'})
    }
    await btn('跳过').click()
    await shot('home')
    await btn('PDF 转 EPUB').click()
    await shot('choose')
    await page.locator('input[type=file]').setInputFiles({name:'江南游记（文字与扫描混合）.pdf',mimeType:'application/pdf',
      buffer:Buffer.alloc(350000,33)})
    await page.getByLabel('本地识别器').selectOption('b')
    await shot('options')
    assert.deepEqual(await page.getByLabel('提取方式').locator('option').allTextContents(),['自动识别','仅适用文本层','全部 OCR'])
    const field=page.getByLabel('页码范围')
    await field.fill('3')
    await page.getByRole('alert').getByText(/空白/).or(page.getByText(/所选页均为空白/)).first().waitFor()
    assert.equal(await btn('开始提取').isDisabled(),true)
    await field.fill('1,4')
    assert.equal(await page.getByLabel('本地识别器').count(),0)
    await field.fill('1-2，4')
    await page.getByLabel('提取方式').selectOption('text')
    assert.equal(await btn('开始提取').isDisabled(),true)
    await page.getByLabel('提取方式').selectOption('auto')
    await btn('开始提取').click()
    await btn('取消任务').waitFor()
    await btn('返回主页').click()
    await btn('PDF 转 EPUB').click()
    await page.locator('.ed-recent button').click()
    await btn('取消任务').click()
    await page.getByText(/已取消本次任务/).waitFor()
    await btn('重新选择').click()
    await btn('选择 PDF').waitFor()
    await page.evaluate(()=>window.legacy())
    const engine=page.getByLabel('本地识别器')
    await engine.waitFor()
    assert.equal(await engine.inputValue(),'')
    assert.ok(await btn('开始提取').isDisabled())
    await engine.selectOption('mineru-api')
    const keep=page.getByRole('checkbox',{name:'保留空白页原图',exact:true})
    assert.equal(await keep.isChecked(),false)
    await keep.check()
    assert.equal(await page.getByText(/适用于空白夹页/).count(),0)
    await engine.selectOption('tesseract')
    assert.ok(await btn('开始提取').isEnabled())
    await page.evaluate(()=>window.reuse())
    await page.locator('.ed-recent button').click()
    assert.equal(await btn('打开新提取稿').count(),0)
    await btn('使用原文排版').click()
    assert.ok(await page.evaluate(()=>window.reused))
    assert.deepEqual(errors,[])
    console.log('PDF UI, range, engine, reopening, cancel passed',width)
    await page.close()
  }
} finally {await browser.close()}
