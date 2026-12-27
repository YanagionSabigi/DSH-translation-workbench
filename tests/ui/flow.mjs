// Real owner services, in-process gateway fixture, no external network.
import {randomUUID} from 'node:crypto'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {ExecutionService} from '../../packages/adapters/dsh/service.ts'
import {fixtureModel} from '../../packages/adapters/dsh/model.ts'
import {PublicationService} from '../../packages/core/publication.ts'
import {ToolEnvironment} from '../../packages/core/tool-environment.ts'

mkdirSync('.local/evidence',{recursive:true})
const dir=mkdtempSync(resolve('.local/evidence/mobile-'))
console.log('Mobile',dir)
const {outputFiles}=await build({bundle:true,platform:'browser',write:false,target:'es2022',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import React from 'react'
    import {createRoot} from 'react-dom/client'
    import {WorkbenchPanel} from './packages/ui/Panel.tsx'
    import {createClient} from './packages/adapters/dsh/bridge.ts'
    const client=createClient(window.rpc)
    createRoot(document.getElementById('main')).render(<WorkbenchPanel client={client} sessionId="test" active/>)
  `}})
const folder=join(dir,'mock','work')
mkdirSync(join(folder,'images'),{recursive:true})
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
writeFileSync(join(folder,'images/one.png'),image)
writeFileSync(join(folder,'book.json'),JSON.stringify({metadata:{title:'山间水文与天文观测报告的重排测试'},chapters:[
  {id:'intro',title:'序章',blocks:[{kind:'paragraph',inline:[{text:'山间钟声响起。'}]},
    {kind:'formula',page:3,inline:[],asset:{path:'images/one.png'}}]},
  {id:'last',title:'附录',blocks:[{kind:'paragraph',inline:[{text:'山间钟声响起。'}]}]}]}))
const browser=await chromium.launch({headless:true})
try{
  for(const width of [320,375,650,1280]){
    const base=join(dir,String(width))
    const svc=new ExecutionService(join(base,'local'),'fixture',fixtureModel,true)
    const calls=[]
    const gateway=async(name,req)=>{
      calls.push(name)
      switch(name){
        case '/shelf/sync':return {books:[{bookId:'one',title:'山间笔记'},{bookId:'two',title:'无关'}]}
        case '/book/bookmarklist':
          assert.equal(req.bookId,'one')
          return {chapters:[{chapterUid:15,title:'附录'}],updated:[
            {chapterUid:15,bookmarkId:'1',markText:'山间钟声',colorStyle:3,style:2,type:1},
            {chapterUid:15,bookmarkId:'2',markText:'起',colorStyle:3,style:0,type:1},
            {chapterUid:15,bookmarkId:'3',markText:'起',colorStyle:4,style:2,type:1},
            ...(width===320?Array.from({length:11},(_,i)=>({chapterUid:15,bookmarkId:'extra'+i,markText:'暂不导入',colorStyle:3,type:1})):[])]}
        case '/review/list/mine':
          assert.equal(req.bookid,'one')
          return {totalCount:1,reviews:[{review:{chapterUid:15,abstract:'山间钟声',reviewId:5,content:'考虑节奏。'}}]}
        default:throw Error('Unexpected gateway call')
      }
    }
    const pub=new PublicationService(join(base,'output'),resolve('workers/pdf_epub.py'),{live:false},gateway)
    const tools=new ToolEnvironment({PATH:'',WEREAD_API_KEY:'never-expose'})
    const page=await browser.newPage({viewport:{width,height:850},locale:'zh-CN'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.exposeFunction('rpc',async value=>{
      try{
        const r=JSON.parse(value)
        const data=await (r.type==='flow.v1'?pub.books.dispatch(r):r.type==='studio.v1'?pub.studio(r):
          r.type==='publication.v1'?pub.dispatch(r):r.type==='tools.v1'?tools.dispatch(r):svc.dispatch(r))
        return {ok:true,value:JSON.stringify({ok:true,data})}
      }catch(e){return {ok:true,value:JSON.stringify({ok:false,message:e.message})}}
    })
    page.setDefaultTimeout(6500)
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
      await shot('home')
      assert.equal(await app.getByText('微信读书',{exact:true}).isVisible(),false)
      await app.getByText('设置与接口',{exact:true}).click()
      await app.getByText('微信读书',{exact:true}).waitFor()
      await click('排版')
      await shot('import')
      await label('工作区文件夹').setInputFiles(join(dir,'mock'))
      await button('输出为 EPUB').waitFor()
      await app.getByText('更多操作',{exact:true}).click()
      await click(/校对原文与公式/)
      await app.getByText(/第 3 页公式暂用原图/).waitFor()
      await click('定位公式')
      await button('补录公式').waitFor()
      await click('原文')
      await label('筛选段落').selectOption('formula')
      await click('查看公式原图')
      await app.getByAltText('扫描公式原图').waitFor()
      assert.ok(await app.getByAltText('扫描公式原图').evaluate(el=>el.naturalWidth)>0)
      await click('补录公式')
      await label('TeX 数学式').fill('E=mc^{2')
      await app.getByText(/公式还不能排版/).waitFor()
      assert.equal(await button('保存公式').isDisabled(),true)
      await label('TeX 数学式').fill(String.raw`$$\begin{matrix}a\\[13pt]b\end{matrix}$$`)
      assert.equal(await button('保存公式').isDisabled(),true)
      await label('TeX 数学式').fill(String.raw`$$\begin{matrix}a\\[2pt]b\end{matrix}$$`)
      assert.equal(await button('保存公式').isEnabled(),true)
      await label('公式类型').selectOption('chemistry')
      await label('化学式内容').fill('SO42-')
      assert.equal(await button('保存公式').isDisabled(),true)
      await label('化学式内容').fill('SO4^2-')
      await app.getByText('SO₄²⁻',{exact:true}).waitFor()
      await shot('chemistry')
      await click('保存公式')
      await click('修正公式')
      assert.equal(await label('公式类型').inputValue(),'chemistry')
      assert.equal(await label('化学式内容').inputValue(),'SO4^2-')
      await label('公式类型').selectOption('math')
      await label('TeX 数学式').fill('\\(E=mc^2\\)')
      await app.getByText('E=mc²',{exact:true}).waitFor()
      assert.equal(await button('保存公式').isEnabled(),true)
      await shot('formula')
      await click('保存公式')
      await button('修正公式').waitFor()
      await click('返回概览')
      await click('调整一下排版')
      await click('设置封面')
      await click('生成封面提示词')
      assert.match(await label('封面提示词').inputValue(),/附录/)
      await shot('cover')
      await click('返回概览')
      await app.getByText('更多操作',{exact:true}).click()
      await click('阅读批注')
      await click('固定当前阅读版')
      await label('书架书名').fill('山间')
      assert.deepEqual(calls,[])
      await click('查找书架')
      await button(/扫描此书/).waitFor()
      assert.deepEqual(calls,['/shelf/sync'])
      await click(/扫描此书/)
      await button('确认导入批注').waitFor()
      assert.deepEqual(calls,['/shelf/sync','/book/bookmarklist','/review/list/mine'])
      assert.match(await app.innerText(),/唯一定位 1/)
      assert.doesNotMatch(await app.innerText(),/never-expose/)
      if(width===320){
        await click(/逐条选取蓝色划线/)
        await label('选取第 1 条蓝色划线').check()
        await click('下一页')
        await label('选取第 11 条蓝色划线').waitFor()
        await click('上一页')
        assert.equal(await label('选取第 1 条蓝色划线').isChecked(),true)
        await shot('candidate')
        await label('选取第 1 条蓝色划线').uncheck()
        await click(/收起候选/)
        assert.match(await app.innerText(),/待导入 1 \/ 12 条/)
      }else assert.equal(await app.locator('.flow-check input').count(),0)
      await button('确认导入批注').evaluate(el=>el.scrollIntoView({block:'center'}))
      await shot('phone')
      await click('确认导入批注')
      await click('查看第 1 条意见')
      await click('对照原文和译稿')
      await click('手动修订')
      await label('批注修订稿').fill('钟声在山间响起。')
      await shot('manual')
      await click('批准手改并应用')
      await click('导出审校表')
      await button('下载审校表 HTML').waitFor()
      await click('规格检查')
      await button('保存检查表').waitFor()
      assert.equal(await button('确认检查结果').count(),0)
      await shot('check')
      const archive=await pub.books.dispatch({type:'flow.v1',command:'create',mode:'pro',id:randomUUID(),input:{kind:'sample'}})
      await click('返回主页')
      await app.locator('.flow-recents button').filter({hasText:archive.title}).first().click()
      await click('确认源文并提取词表')
      await button('确认词表并锁定').waitFor()
      await shot('glossary')
      await click('规则')
      await label('规则预设').waitFor()
      await shot('rules')
      assert.deepEqual(errors,[])
      console.log('PASS',width,'formula, cover, shelf, wave, chapter, manual decision, checks, terms and rules')
    }catch(e){
      await app.screenshot({path:join(dir,'error-'+width+'.png')})
      console.error((await app.innerText()).slice(0,450))
      throw e
    }finally{
      await page.close()
      await pub.close()
      await svc.idle()
    }
  }
}finally{await browser.close()}
