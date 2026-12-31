// Real owner services, in-process gateway fixture, no external network.
import {execFileSync} from 'node:child_process'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {mkdtempSync,mkdirSync,readFileSync} from 'node:fs'
import {fingerprint} from '../../packages/core/state.ts'
import {ExecutionService} from '../../packages/adapters/dsh/service.ts'
import {fixtureModel} from '../../packages/adapters/dsh/model.ts'
import {PublicationService} from '../../packages/core/publication.ts'
import {ToolEnvironment} from '../../packages/core/tool-environment.ts'

mkdirSync('.local/evidence',{recursive:true})
const dir=mkdtempSync(resolve('.local/evidence/quick-'))
console.log('Mobile',dir)
const {outputFiles}=await build({bundle:true,platform:'browser',write:false,target:'es2022',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import React from 'react'
    import {createRoot} from 'react-dom/client'
    import {WorkbenchPanel} from './packages/ui/Panel.tsx'
    import {createClient} from './packages/adapters/dsh/bridge.ts'
    import {BookComposer} from './packages/ui/flow/BookComposer.tsx'
    const root=createRoot(document.getElementById('main'))
    if(window.draftOutcomes){
      const session={
        materials:async()=>({items:[],truncated:false}),
        prepare:async()=>({input:'本书.pdf',project:'项目',work:'工作文件',edition:'翻译-'+window.draftOutcomes.length,
          domain:'通用',template:'EPUB',guide:'任务.md'}),
        draft:()=>window.draftOutcomes.shift(),
      }
      root.render(<BookComposer source={{kind:'pdf',id:'book'}} mode="quick" session={session}/>)
    }else root.render(<WorkbenchPanel client={createClient(window.rpc)} sessionId="test" active/>)
  `}})

const worker=resolve('tests/fixtures/scan/pdf_epub.py')
const scan=join(dir,'地月扫描件.pdf')
const python=(...args)=>execFileSync('python',['-E','-P','-B','-X','utf8',...args],{encoding:'utf8'})
python(worker,'--fixture',scan)
const epubText=file=>python('-c',`import zipfile,sys,xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as book:
    assert book.testzip() is None
    print(" ".join("".join(ET.fromstring(book.read(n)).itertext()) for n in book.namelist() if n.endswith(".xhtml")))`,file)
const browser=await chromium.launch({headless:true})
try{
  // Simulate a disappearing chat binding, including failed replace and append.
  const drafts=await browser.newPage()
  try{
    await drafts.setContent('<main id="main"></main>')
    await drafts.evaluate(()=>{window.draftOutcomes=['applied','blocked','preserved','blocked','preserved','blocked']})
    await drafts.addScriptTag({content:outputFiles[0].text})
    const click=name=>drafts.getByRole('button',{name,exact:true}).click()
    await click('生成翻译提示词')
    await drafts.getByText(/等待会话保存文件/).waitFor()
    for(const button of ['', '替换聊天框草稿', '追加到末尾']){
      await click('生成翻译提示词')
      if(button){
        await drafts.getByText(/已有草稿/).waitFor()
        assert.equal(await drafts.locator('.q-expectation').count(),0)
        await click(button)
      }
      await drafts.getByText(/会话暂时无法填入草稿/).waitFor()
      assert.equal(await drafts.locator('.q-expectation').count(),0)
    }
    assert.equal(await drafts.evaluate(()=>window.draftOutcomes.length),0)
    console.log('PASS blocked initial draft, replace and append never start or retain a pending return')
  }finally{await drafts.close()}

  for(const width of [375,1280]){
    const base=join(dir,String(width))
    const svc=new ExecutionService(join(base,'local'),'dsh-agent',fixtureModel,true)
    const latch=Promise.withResolvers()
    let batches=0
    const seen=[],actions=[]
    const uploadGate=Promise.withResolvers(),started=Promise.withResolvers()
    const pub=new PublicationService(join(base,'output'),worker,{live:true,model:async({prompt})=>{
      const data=JSON.parse(prompt)
      seen.push(data.task)
      if(data.task==='图书排版')return {reason:'依正文选段采用宋体。',layout:{font:'song',size:11,leading:1.85,palette:'lake',indent:true,quote:'rule'},marks:[]}
      if(data.task==='提取术语与人名'){
        const codes=data.segments.flatMap(s=>s.source_text.match(/ZX\d{4}/g)??[])
        if(codes.length)return {items:codes.map(source=>({source,target:source,kind:'term'}))}
        return {items:data.segments.some(s=>s.source_text.includes('orbit'))?
          [{source:'orbit',target:'轨道',kind:'term'}]:[]}
      }
      if(data.task==='校润'){
        if(width===1280&&seen.filter(t=>t==='校润').length===2)throw Error('interrupted second batch')
        assert.match(data.segments[1].target_text,/月球/)
        assert.equal(data.segments[1].annotations.length,0)
        return {items:data.segments.map(s=>({segment_id:s.segment_id,
          text:s.target_text.replace('沿轨道','沿着轨道'),reason:'【措辞】补足助词。'}))}
      }
      if(data.task==='初译'&&++batches===2)await latch.promise
      return {items:data.segments.map(s=>({segment_id:s.segment_id,text:s.source_text==='First'?'序章':
        s.source_text==='Second'?'第二章':'月球沿轨道运行。',reason:'核对语境'}))}
    }})
    const tools=new ToolEnvironment({PATH:'',WEREAD_API_KEY:'never-expose'})
    const page=await browser.newPage({viewport:{width,height:850},locale:'zh-CN'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.exposeFunction('rpc',async value=>{
      try{
        const r=JSON.parse(value)
        actions.push([r.type,r.command])
        if(r.type==='publication.v1'&&r.command==='append'){
          started.resolve()
          await uploadGate.promise
        }
        const data=await (r.type==='flow.v1'?pub.books.dispatch(r):r.type==='studio.v1'?pub.studio(r):
          r.type==='publication.v1'?pub.dispatch(r):r.type==='tools.v1'?tools.dispatch(r):svc.dispatch(r))
        return {ok:true,value:JSON.stringify({ok:true,data})}
      }catch(e){return {ok:true,value:JSON.stringify({ok:false,message:e.message})}}
    })
    page.setDefaultTimeout(12000)
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',
      body:'<!doctype html><html lang="zh-CN"><meta charset=utf-8><body style="margin:0"><main id="main" style="height:100vh"></main></body></html>'}))
    await page.goto('https://workbench.test')
    await page.addScriptTag({content:outputFiles[0].text})
    const app=page.locator('.dwt')
    const button=name=>app.getByRole('button',{name,exact:typeof name==='string'})
    const click=name=>button(name).click()
    const label=name=>app.getByLabel(name,{exact:true})
    const shot=async stage=>{
      await app.screenshot({path:join(dir,stage+'-'+width+'.png'),animations:'disabled'})
      const over=await app.evaluate(root=>[root,...root.querySelectorAll('nav,.scroll,.wrap,.flow-top,.flow-list,.flow-box,.flow-note,.s-controls,.flow-term,.stack,.flow-actions,.row')]
        .filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+3)
        .map(x=>[x.className,x.scrollWidth-x.clientWidth]))
      assert.equal(await app.locator('input[type=file][hidden]:visible').count(),0,stage+' duplicate file picker')
      assert.deepEqual(over,[],stage+' overflow '+width+' '+JSON.stringify(over))
      assert.deepEqual(await app.locator('.error[role=alert]').allInnerTexts(),[])
    }
    try{

      await button('翻译').waitFor()
      assert.equal(await app.getByText('微信读书',{exact:true}).isVisible(),false)
      await shot('home')
      assert.equal(await app.getByRole('link',{name:'做得满意？分享给更多人！',exact:true}).count(),0)
      await click('使用引导')
      while(await button('下一步').isVisible())await click('下一步')
      await click('完成引导')
      await click('翻译')
      await shot('start')
      assert.equal(await app.getByText('粘贴文字',{exact:true}).count(),0)
      assert.equal(await button('选择工作区').count(),0)
      assert.equal(await button(/载入样书/).count(),0)
      assert.equal(await button('返回主页').locator('svg').count(),1)
      await label('文字稿或缓存文件').setInputFiles({name:'月亮和轨道.md',mimeType:'text/markdown',buffer:Buffer.from('# First\nThe orbit.\n# Second\nAnother orbit.')})
      await click('生成术语表')
      await button('直接翻译').waitFor()
      assert.equal(batches,0)
      assert.equal(await app.locator('.quick button').count(),2)
      assert.doesNotMatch(await app.locator('.flow-top').innerText(),/v\d+/)
      await shot('decision')
      await click('审阅术语表')
      await app.getByText('orbit',{exact:true}).first().waitFor()
      await shot('glossary')
      await app.locator('.q-term').first().click()
      await label('译名').waitFor()
      await shot('term')
      await click('取消')
      await click('直接翻译')
      await button('暂停').waitFor()
      await app.getByText(/已译 2 \/ 4 段/).waitFor()
      assert.equal(await app.locator('.q-index,.q-toc').count(),0)
      assert.equal(await button('阅读序章').count(),0)
      assert.equal(await app.locator('.flow-toast').count(),0)
      assert.equal(await app.locator('.quick-summary').getByRole('button',{name:'暂停'}).count(),1)
      assert.doesNotMatch(await app.locator('.quick-summary').innerText(),/批|Second|第 3 段/)
      await shot('during')
      assert.equal(batches,2)
      latch.resolve()
      await button('下载 EPUB').waitFor()
      assert.equal(await app.locator('.q-index').count(),0)
      for(const name of ['下载 EPUB','输出为 PDF','输出为 LaTeX','复核一下术语表','再跑一轮润色','检查一下规则','调整一下排版'])await button(name).waitFor()
      await app.getByText(/AI 排版 · /).first().waitFor()
      assert.doesNotMatch(await app.innerText(),/优先沿用旧版方案/)
      await shot('complete')
      const [full]=await Promise.all([page.waitForEvent('download'),click('下载 EPUB')])
      assert.ok(full.suggestedFilename().includes('初译'))
      const original=epubText(await full.path())
      assert.match(original,/第二章/)
      assert.match(original,/月球沿轨道运行/)
      assert.doesNotMatch(original,/沿着轨道/)
      await app.getByText('下载工作台文件',{exact:true}).click()
      const [snap]=await Promise.all([page.waitForEvent('download'),click('下载双语缓存')])
      const cache=JSON.parse(readFileSync(await snap.path(),'utf8'))
      assert.equal(cache.items[1].initial,'月球沿轨道运行。')
      assert.equal(cache.items[1].target,cache.items[1].initial)
      await click('再跑一轮润色')
      await app.getByText('校润范围与提示词',{exact:true}).click()
      await label('校润提示词').fill('保留自然的科学文体。')
      await click('保存校润提示词')
      await app.getByText('已保存本书校润提示词。').waitFor()
      await app.getByText('校润范围与提示词',{exact:true}).click()
      await click('开始校润')
      if(width===1280){
        await click('继续未完成的校润（2 段）')
        await button('采用全书建议（2 项）').waitFor()
        assert.equal(seen.filter(t=>t==='校润').length,3)
      }
      await button('采用全书建议（2 项）').waitFor()
      await shot('polish')
      await click('校润选项')
      await button('开始新一轮校润（2 段）').waitFor()
      assert.equal(seen.filter(t=>t==='校润').length,width===1280?3:2)
      await click('校润选项')
      await click('查看第 2 段建议')
      await button('批准并应用').waitFor()
      await shot('detail')
      await click('返回列表')
      await label('按章节筛选建议').selectOption({index:1})
      await click('采用筛选结果（1 项）')
      await label('按章节筛选建议').selectOption({index:0})
      await click('采用全书建议（1 项）')
      await app.getByText(/当前没有待决定/).waitFor()
      await button('开始新一轮校润（4 段）').waitFor()
      await click('返回出书')
      await app.getByText('下载工作台文件',{exact:true}).click()
      await button('下载原初译版').waitFor()
      const [polished]=await Promise.all([page.waitForEvent('download'),click('下载双语缓存')])
      const revised=JSON.parse(readFileSync(await polished.path(),'utf8'))
      assert.equal(revised.items[1].initial,cache.items[1].initial)
      assert.equal(revised.items[1].target,'月球沿着轨道运行。')
      assert.equal(revised.roles.propose_revision,'保留自然的科学文体。')
      await click('返回主页')
      const share=app.getByRole('link',{name:'做得满意？分享给更多人！',exact:true})
      await share.waitFor()
      assert.equal(await share.count(),1,'polishing does not erase initial completion')
      assert.equal(await share.getAttribute('href'),'https://zh.fuckanthropic.ru/book-add')
      assert.equal(await share.evaluate(el=>!!el.closest('button')),false)
      await click('排版')
      await label('文字稿或缓存文件').setInputFiles({name:width===375?'cache (1).json':'月亮-已校润.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(revised))})
      await button('输出为 EPUB').waitFor()
      await app.getByText(/设计版式/).first().waitFor()
      await shot('layout')
      await click('输出为 EPUB')
      await button('下载 EPUB').waitFor()
      const [book]=await Promise.all([page.waitForEvent('download'),click('下载 EPUB')])
      assert.match(epubText(await book.path()),/月球沿着轨道运行/)
      const baseline=seen.length
      await click('输出为 LaTeX')
      await button('下载 LaTeX').waitFor()
      await app.getByText(/沿用上次方案/).waitFor()
      await click('返回主页')
      await share.nth(1).waitFor()
      assert.equal(await share.count(),2,'a finished reflow and the original translation each have their own link')
      assert.equal(await app.locator('.flow-recent').filter({has:page.locator('.q-project-mode.reflow')}).getByRole('link').count(),1)
      await app.locator('.flow-recents button').filter({hasText:'排版'}).first().click()
      await button('下载 EPUB').waitFor()
      await button('下载 LaTeX').waitFor()
      await label('排版底稿').selectOption('source')
      await button('输出为 EPUB').waitFor()
      await app.getByText(/设计版式/).waitFor()
      assert.equal(await app.locator('.q-receipt').count(),0)
      await label('排版底稿').selectOption('current')
      await click('调整一下排版')
      assert.equal(await label('正文行距').inputValue(),'1.85')
      await click('返回概览')
      assert.equal(seen.length,baseline,'reopening or viewing a layout must never submit another request')
      assert.deepEqual(errors,[])
      assert.deepEqual(seen,['提取术语与人名','提取术语与人名','初译','初译','图书排版','校润','校润',...width===1280?['校润']:[],'图书排版'])
      if(width===1280){
        await app.getByText('更多操作',{exact:true}).click()
        await click('阅读批注')
        await click('固定当前阅读版')
        await click('生成阅读 EPUB')
        await button('下载阅读 EPUB').waitFor()
        await app.getByText(/沿用上次方案/).waitFor()
        await click('返回概览')
        await button('下载 EPUB').waitFor({timeout:4000})
        assert.equal(seen.length,baseline,'switching to an annotation edition should reuse the layout')
      }
      if(width===375){
        page.setDefaultTimeout(45000)
        await click('返回主页')
        await click('翻译')
        await click('导入 PDF')
        await label('中文 PDF 文件').setInputFiles(scan)
        await started.promise
        await click('返回主页')
        const row=app.locator('.flow-recents button').filter({hasText:'地月扫描件'})
        await row.getByText(/上传中/).waitFor({timeout:5000})
        await shot('upload-home')
        uploadGate.resolve()
        await row.getByText(/待识别|待提取/).waitFor()
        await row.click()
        await button('识别全书并生成词表').waitFor()
        const chooser=label('本地识别器')
        assert.ok(await chooser.isVisible(),'non-chat PDF OCR picker stays visible')
        assert.equal(await chooser.inputValue(),'','saved loopback settings are not permission to use this service')
        assert.ok(await button('识别全书并生成词表').isDisabled())
        await chooser.selectOption('mineru-api')
        assert.ok(await button('识别全书并生成词表').isEnabled())
        await app.locator('.quick-summary').getByText(/127\.0\.0\.1:17099/).waitFor()
        await shot('scan')
        const before=seen.length
        await click('识别全书并生成词表')
        await click('返回主页')
        await app.locator('.flow-recents button').first().getByText(/识别中|整理中|提取术语|待确认术语/).waitFor()
        await shot('scan-home')
        await app.locator('.flow-recents button').first().click()
        await button('直接翻译').waitFor()
        assert.ok(seen.length>before&&seen.slice(before).every(v=>v==='提取术语与人名'))
        await app.getByText('选页试译',{exact:true}).click()
        await label('起始页').fill('3')
        await label('结束页').fill('2')
        assert.equal(await button('试译并排版').isEnabled(),false)
        await label('起始页').fill('1')
        await label('结束页').fill('1')
        await shot('pages')
        const staged=seen.length
        await click('试译并排版')
        await button('下载试译 EPUB').waitFor()
        assert.deepEqual(seen.slice(staged),['初译','图书排版'])
        await app.locator('.q-trial .q-receipt summary').click()
        assert.match(await app.locator('.q-trial .q-receipt').innerText(),/宋体/)
        await app.locator('.q-trial .q-receipt summary').click()
        const frame=app.frameLocator('iframe[title="试译 EPUB 正文"]')
        await frame.getByText(/月球沿轨道运行/).first().waitFor()
        await shot('read')
        const [download]=await Promise.all([page.waitForEvent('download'),click('下载试译 EPUB')])
        assert.match(download.suggestedFilename(),/试译/)
        const proof=epubText(await download.path())
        assert.match(proof,/a²/)
        assert.doesNotMatch(proof,/H₂O/)
        await click('返回主页')
        await app.locator('.flow-recents button').first().click()
        await button('下载试译 EPUB').waitFor()
        await click('继续翻译全书')
        await button('下载 EPUB').waitFor()
        assert.deepEqual(seen.slice(staged),['初译','图书排版','初译','初译','图书排版'])
        const [scanBook]=await Promise.all([page.waitForEvent('download'),click('下载 EPUB')])
        const printed=epubText(await scanBook.path())
        assert.match(printed,/月球沿轨道运行/)
        assert.match(printed,/a²/)
        assert.match(printed,/H₂O/)
        await app.getByText('更多操作',{exact:true}).click()
        await click(/校对原文与公式/)
        await app.getByText(/第 2 页公式暂用原图/).waitFor()
        await click('定位公式')
        await click('查看原页 2')
        await app.getByAltText('第 2 页原图').waitFor()
        await shot('errata')
        await click('补录公式')
        await label('TeX 数学式').fill('b^2')
        await click('保存公式')
        await app.getByText(/第 2 页公式暂用原图/).waitFor({state:'hidden'})
        await click('返回概览')
        await click('输出为 EPUB')
        const [corrected]=await Promise.all([page.waitForEvent('download'),click('下载 EPUB')])
        assert.match(epubText(await corrected.path()),/b²/)
        const submitted=seen.length,startCount=actions.filter(([route,action])=>route==='publication.v1'&&action==='start').length
        await click('返回主页')
        await click('排版')
        await click('导入 PDF')
        await app.locator('.ed-recent button').first().click()
        await click('使用原文排版')
        await click('输出为 EPUB')
        const [native]=await Promise.all([page.waitForEvent('download'),click('下载 EPUB')])
        assert.match(epubText(await native.path()),/Earth orbit/)
        assert.deepEqual(seen.slice(submitted),['图书排版'])
        assert.equal(actions.filter(([route,action])=>route==='publication.v1'&&action==='start').length,startCount)
        assert.deepEqual(errors,[])
        await click('返回主页')
        await click('翻译')
        await click('导入已有文件')
        await app.locator('.flow-resume .flow-recents button').first().click()
        await button('生成术语表').waitFor()
        assert.deepEqual(seen.slice(submitted),['图书排版'])
        assert.equal(actions.filter(([route,action])=>route==='publication.v1'&&action==='start').length,startCount)
        console.log('PASS scanned PDF → local wire → glossary → full EPUB → image erratum → reuse original with no second OCR')
      }
      await click('返回主页')
      await click('翻译')
      assert.equal(await app.getByText('粘贴文字',{exact:true}).count(),0)
      assert.equal(await button('选择工作区').count(),0)
      assert.equal(await button(/载入样书/).count(),0)
      assert.equal(await button('返回主页').locator('svg').count(),1)
      // Two 45-entry model responses, without the demo's regex-based term scanner.
      const codes=Array.from({length:90},(_,i)=>'ZX'+String(i+1).padStart(4,'0'))
      const terms='# Earth\n'+codes.slice(0,45).join(' ')+'\n# Sea\n'+codes.slice(45).join(' ')
      await label('文字稿或缓存文件').setInputFiles({name:'术语检索.md',mimeType:'text/markdown',buffer:Buffer.from(terms)})
      await click('生成术语表')
      await click('审阅术语表')
      await label('搜索词条').fill('ZX')
      await app.getByText('1–32 / 90',{exact:true}).waitFor()
      await click('下一页')
      await app.getByText('33–64 / 90',{exact:true}).waitFor()
      const termList=app.locator('.q-rows')
      await termList.getByText('ZX0061',{exact:true}).first().click()
      await label('译名').fill('第六十一')
      await click('保存词条')
      await termList.getByText('第六十一',{exact:true}).waitFor()
      assert.equal(await label('搜索词条').inputValue(),'ZX')
      assert.ok(await termList.evaluate(el=>el.scrollTop)>100,'lost list position after saving a term')
      await click('下一页')
      assert.equal(await termList.evaluate(el=>el.scrollTop),0)
      assert.deepEqual(errors,[])
      if(width===1280){
        // Finish a copied partial draft with a manual edit in its first chapter.
        const {checksum:_,...mixed}=structuredClone(cache)
        mixed.items[1].target='人工改稿。'
        mixed.items[1].status='edited'
        mixed.items[1].targetVersion++
        mixed.items[3].target=''
        delete mixed.items[3].initial
        delete mixed.items[3].initialGlossary
        mixed.items[3].status='pending'
        await click('返回主页')
        await click('翻译')
        await label('文字稿或缓存文件').setInputFiles({name:'补译.json',mimeType:'application/json',
          buffer:Buffer.from(JSON.stringify({...mixed,checksum:fingerprint(mixed)}))})
        await click('生成术语表')
        await click('直接翻译')
        const [edited]=await Promise.all([page.waitForEvent('download'),click('下载 EPUB')])
        assert.match(epubText(await edited.path()),/人工改稿/)
        assert.equal(await label('排版底稿').inputValue(),'current')
        await label('排版底稿').selectOption('initial')
        await click('输出为 EPUB')
        const [original]=await Promise.all([page.waitForEvent('download'),click('下载 EPUB')])
        assert.equal(await label('排版底稿').inputValue(),'initial')
        assert.doesNotMatch(epubText(await original.path()),/人工改稿/)
        await label('排版底稿').selectOption('current')
        await button('下载 EPUB').waitFor()
        await app.getByText('更多操作',{exact:true}).click()
        await click('阅读批注')
        await app.getByText('用这份整书 EPUB 的划线和想法核对译稿。').waitFor()
        assert.equal(await label('对照阅读版').locator('option').count(),1)
        assert.match(await label('对照阅读版').locator('option:checked').innerText(),/当前稿/)
        const [reader]=await Promise.all([page.waitForEvent('download'),click('下载双语阅读 HTML')])
        assert.match(readFileSync(await reader.path(),'utf8'),/人工改稿/)
      }
      console.log('PASS',width,'vocabulary → progress without a chapter list → EPUB + cache → whole-book polish → scoped adoption → AI layout via local gateway without translation')
    }catch(e){
      await app.screenshot({path:join(dir,'error-'+width+'.png')})
      console.error((await app.innerText()).slice(0,600))
      throw e
    }finally{
      latch.resolve()
      uploadGate.resolve()
      await page.close()
      await pub.close()
      await svc.idle()
    }
  }
}finally{await browser.close()}
