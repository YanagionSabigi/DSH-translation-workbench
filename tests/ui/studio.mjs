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
    const presets=[]
    const client={
      catalog:async()=>({projects:[],capabilities:{executor:'fixture'}}),
      publication:async req=>[],
      studio:async req=>{
        if(req.command==='list')return {presets,jobs:[],xelatex:true}
        if(req.command==='save'){ const p={...req,revision:1};presets.unshift(p);return p }
        throw Error('unexpected command')
      }
    }
    createRoot(document.getElementById('main')).render(<WorkbenchPanel client={client} sessionId="studio-ui" active/>)
  `}})
const browser=await chromium.launch({headless:true})
try {
 for(const width of [1280,650,375,320]) {
  const page=await browser.newPage({viewport:{width,height:880},locale:'zh-CN'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(5500)
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="zh-CN"><meta charset=utf-8><body style="margin:0"><main id="main" style="height:100vh"></main></body></html>'}))
  await page.goto('https://workbench.test')
  await page.addScriptTag({content:outputFiles[0].text})
  const btn=name=>page.getByRole('button',{name,exact:true})
  const label=name=>page.getByLabel(name,{exact:true})
  async function shot(name){
    await page.evaluate(()=>document.fonts.ready)
    const overflow=await page.locator('.dwt .studio, .dwt .s-controls, .dwt .s-board,.dwt .s-actions,.dwt .s-head').evaluateAll(
      elements=>elements.filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>el.className))
    assert.deepEqual(overflow,[],name+' at '+width+' '+String(overflow))
    await page.screenshot({path:'.local/evidence/studio-'+name+'-'+width+'.png'})
  }
  await btn('跳过').click()
  await shot('home')
  await btn('规则与排版').click()
  await label('预设方案').waitFor()
  await shot('draft')
  if(width<820)await btn('看预览').click()
  await label('预览章节').selectOption('1')
  const eq=page.locator('.s-contents .s-equation img')
  await eq.first().waitFor()
  assert.equal(await eq.count(),2)
  for(const image of await eq.all()) {
    assert.ok(await image.evaluate(async img=>{await img.decode();return img.naturalHeight>60&&img.naturalWidth>150}))
  }
  assert.doesNotMatch(await page.locator('.s-contents').innerText(),/\$\$|\\frac/)
  await shot('formula')
  await label('预览章节').selectOption('0')
  if(width<820)await btn('继续编辑').click()
  await btn('仅版式').click()
  await label('预设方案').selectOption('base-1')
  await btn('排版').click()
  assert.equal(await btn('楷体').getAttribute('aria-pressed'),'true')
  await btn('规则').click()
  assert.equal(await label('人名模式').inputValue(),'A')
  await btn('仅规则').click()
  await label('预设方案').selectOption('base-2')
  assert.equal(await label('人名模式').inputValue(),'B')
  assert.equal(await page.locator('.s-name').count(),3)
  await btn('排版').click()
  assert.equal(await btn('楷体').getAttribute('aria-pressed'),'true')
  await btn('全部').click()
  await label('预设方案').selectOption('base-0')
  await btn('规则').click()
  await label('人名模式').selectOption('D')
  await btn('半角').click()
  await btn('粘贴表格').click()
  await label('粘贴人名表').fill('Newton\t牛顿先生\tNewton\t拉丁\nАнна\t安娜\tAnna\t其他')
  assert.ok(await btn('确认追加').isDisabled())
  await label('导入方式').selectOption('replace')
  await shot('names')
  await btn('确认替换').click()
  assert.equal(await page.locator('.s-name').count(),2)
  await btn('撤回导入').click()
  assert.equal(await page.locator('.s-name').count(),3)
  await shot('rules')
  if(width<820)await btn('看预览').click()
  await btn('对照').click()
  await page.locator('.s-board').getByText(/Anna/).first().waitFor()
  const first=page.locator('.s-change').first()
  assert.ok(await first.locator('mark').count()>2)
  assert.ok(!(await first.locator('mark').allTextContents()).some(s=>s.includes('白石')))
  await shot('diff')
  if(width<820)await btn('继续编辑').click()
  await btn('排版').click()
  await btn('楷体').click()
  await label('页码位置').selectOption('outer')
  await label('页眉内容').selectOption('custom')
  await label('自定义页眉').fill('工作台的页眉')
  await label('引用框').selectOption('frame')
  if(width>=820){
    const head=page.locator('.s-runhead')
    assert.equal(await head.evaluate(el=>getComputedStyle(el).justifyContent),'center')
    await label('页码位置').selectOption('top')
    await label('起始页码').fill('4')
    assert.equal(await head.evaluate(el=>getComputedStyle(el).flexDirection),'row-reverse')
  }
  await shot('layout')
  await btn('封面').click()
  await btn('星轨图鉴').click()
  await fieldSize()
  async function fieldSize(){
    await label('封面分辨率').selectOption('print')
    await page.getByText(/输出 1748 × 2480/).waitFor()
    await label('封面分辨率').selectOption('custom')
    await label('封面长边').fill('20')
    await btn('生成试样').click()
    await page.getByText(/封面长边必须/).waitFor()
    await label('封面长边').fill('2560')
    await label('成品尺寸').selectOption('reader')
    await page.getByText(/输出 1600 × 2560/).waitFor()
  }
  await shot('cover')
  await btn('上传图片').click()
  await page.locator('input[accept*="image/png"]').setInputFiles({name:'破损.png',mimeType:'image/png',buffer:Buffer.from('abc')})
  await page.getByRole('alert').first().waitFor()
  await btn('不加封面').click()
  await btn('保存预设').click()
  await label('预设名称').fill('阅读版')
  await btn('确认保存').click()
  await page.locator('option').filter({hasText:'阅读版'}).first().waitFor({state:'attached'})
  await btn('返回主页').click()
  await btn('规则与排版').click()
  await label('书名').fill('未完成的修改')
  await btn('返回主页').click()
  await btn('继续试排').click()
  assert.equal(await label('书名').inputValue(),'未完成的修改')
  await btn('返回主页').click()
  await btn('放弃改动').click()
  await btn('规则与排版').waitFor()
  assert.deepEqual(errors,[])
  await page.close()
  console.log('Studio controls and proof layout passed',width)
 }
} finally {await browser.close()}
