// Explicit local-only OCR acceptance. Both providers must already be installed with local data.
// Only synthetic pages go into the isolated profile. No messages, account access or remote OCR.
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,existsSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {entry,evidence,withWeb} from './host/harness.mjs'

for(const name of ['DSH_TRANSLATION_MINERU_API_URL','MINERU_API_URL','MINERU_API_BASE','WEREAD_API_KEY','DEEPSEEK_API_KEY',
  'DSH_TRANSLATION_TESSERACT_LANG'])delete process.env[name]
const testId='line-ocr-'+randomUUID(), out=join(evidence,testId)
const instance=join('.local','e2e',testId)
const library=join(instance,'publication','demo')
mkdirSync(out,{recursive:true})
console.log('Local OCR',testId)
const read=path=>JSON.parse(readFileSync(path,'utf8'))
await withWeb({port:17421,testId},async page=>{
  const app=page.locator('.dwt:visible')
  const field=name=>app.getByLabel(name,{exact:true})
  const button=name=>app.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await entry(page).click()
  await button('初始化').waitFor()
  const settings=app.locator('.flow-settings>summary')
  const shot=async name=>{
    await page.mouse.move(0,0)
    await app.screenshot({path:join(out,name+'.png'),animations:'disabled'})
    const over=await app.evaluate(el=>[el,...el.querySelectorAll('.scroll,.tg-tools,.tg-group,.tg-tool,.tg-install,.ed-scan,.ed-rescan,.q-rescan,.ed-discover,.q-local-tools,.tg-save')]
      .filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+3).map(x=>x.className))
    assert.deepEqual(over,[],name+' overflow')
  }
  try{
    await settings.click()
    const local=id=>app.locator('[data-tool="'+id+'"]')
    for(const id of ['paddle','tesseract']){
      await local(id).locator('[data-state=available],[data-state=configured]').waitFor()
    }
    await local('paddle').scrollIntoViewIfNeeded()
    await shot('tools')
    await local('paddle').locator('summary').click()
    assert.match(await field('PaddleOCR 识别模型').locator('option:checked').innerText(),/PP-OCR/)
    await click('PaddleOCR 保存到工作台')
    await local('paddle').getByText(/已保存到工作台/).waitFor()
    await local('paddle').locator('summary').click()
    await local('tesseract').locator('summary').click()
    const language=field('Tesseract 识别语言')
    await language.selectOption({label:'英文'})
    await click('Tesseract 仅本次使用')
    await local('tesseract').getByText(/本次会话已更新/).waitFor()
    const file=join(instance,'tool-environment.json')
    assert.ok(read(file).variables.DSH_TRANSLATION_PADDLEOCR_MODEL)
    assert.equal(read(file).variables.DSH_TRANSLATION_TESSERACT_LANG,undefined)
    await language.selectOption({label:'简体中文＋英文'})
    await click('Tesseract 保存到工作台')
    await local('tesseract').getByText(/已保存到工作台/).waitFor()
    assert.equal(read(file).variables.DSH_TRANSLATION_TESSERACT_LANG,'chi_sim+eng')
    await click('重新扫描')
    await app.getByText('已重新检查本机路径。').waitFor()
    assert.equal(await language.locator('option:checked').innerText(),'简体中文＋英文')
    await settings.click()
    for(const [id,n] of [['tesseract',2],['paddleocr',4]]){
      const input=join(out,'海岸记录-'+id+'.pdf')
      execFileSync('python',['-E','-P','-B','-X','utf8','tests/export/line_sample.py',input],{windowsHide:true})
      const source=readFileSync(input)
      await click('排版')
      await click('导入 PDF')
      await field('中文 PDF 文件').setInputFiles(input)
      const summary=app.locator('.q-local-tools>summary')
      await summary.waitFor({timeout:60000})
      assert.ok(await field('本地识别器').isVisible())
      if(!await app.locator('.q-local-tools').evaluate(el=>el.open))await summary.click()
      const choose=field('本地识别器')
      await choose.waitFor()
      const choices=await choose.locator('option').allTextContents()
      assert.ok(choices.some(s=>s.includes('PaddleOCR'))&&choices.some(s=>s.includes('Tesseract')))
      await choose.selectOption(id)
      assert.equal(await app.getByRole('checkbox',{name:/保留该页原图|复用上次/}).count(),0)
      const more=app.getByText('书名、范围与识别设置',{exact:true})
      if(!await field('页码范围').isVisible())await more.click()
      await field('页码范围').fill(String(n))
      await more.click()
      await choose.evaluate(el=>el.scrollIntoView({block:'center'}))
      await shot(id+'-options')
      await click('识别所选页')
      await app.locator('.q-chat-book').or(app.getByRole('alert')).first().waitFor({timeout:320000})
      assert.deepEqual(await app.getByRole('alert').allInnerTexts(),[])
      await button('输出为 EPUB').waitFor()
      const work=readdirSync(library).map(d=>join(library,d,'book.epub.work'))
        .find(d=>existsSync(join(d,'ocr-001','batch.json'))&&read(join(d,'ocr-001','batch.json')).engine===id)
      assert.ok(work)
      const {pages}=read(join(work,'raw.json'))
      assert.deepEqual(pages.map(p=>p.number),[n])
      const text=pages[0].blocks.map(b=>b.text).join(' ')
      assert.ok(text.includes('2026')&&text.includes(String(1700+n)))
      assert.equal(read(join(work,'summary.json')).proofs,1)
      assert.deepEqual(readFileSync(input),source)
      await shot(id+'-done')
      console.log('PASS',id,'physical page',n,text.slice(0,120))
      if(id==='paddleocr'){
        // Retain the original even when OCR is forced on a page with native text.
        const old=readFileSync(join(work,'raw.json'))
        const previous=new Set(readdirSync(library))
        await click('规格检查')
        await click('重新扫描')
        await app.getByText('重新扫描原 PDF',{exact:true}).waitFor({timeout:60000})
        assert.equal(await choose.inputValue(),'')
        assert.equal(await field('页码范围').inputValue(),String(n))
        assert.ok(await button('开始重扫 · 1 页').isDisabled())
        assert.equal(await app.getByRole('checkbox',{name:/复用上次/}).count(),0)
        await choose.selectOption('tesseract')
        await field('页码范围').fill('3')
        assert.ok(await button('开始重扫').isDisabled())
        await field('页码范围').fill('1,4')
        await shot('rescan-setup')
        await click('开始重扫 · 2 页')
        await button('打开新提取稿').or(app.getByRole('alert')).first().waitFor({timeout:220000})
        assert.deepEqual(await app.getByRole('alert').allInnerTexts(),[])
        await shot('rescan-result')
        const fresh=readdirSync(library).filter(d=>!previous.has(d)).map(d=>join(library,d,'book.epub.work'))
          .filter(d=>existsSync(join(d,'ocr-001','batch.json')))
        assert.equal(fresh.length,1)
        const newWork=fresh[0]
        assert.equal(read(join(newWork,'ocr-001','batch.json')).engine,'tesseract')
        const redo=read(join(newWork,'raw.json')).pages
        assert.deepEqual(redo.map(p=>p.number),[1,4])
        assert.match(redo[1].blocks.map(b=>b.text).join(' '),/1704/)
        assert.equal(read(join(newWork,'summary.json')).proofs,2)
        assert.deepEqual(readFileSync(join(work,'raw.json')),old)
        assert.deepEqual(readFileSync(input),source)
        await click('打开新提取稿')
        await button('输出为 EPUB').waitFor()
        assert.deepEqual(await app.locator('.q-tabs button').allTextContents(),['排版','规格检查'])
        console.log('PASS forced fresh Tesseract on pages 1 + 4, original PaddleOCR preserved, separate layout project opened')
      }
      await click('返回主页')
      if(id==='paddleocr'){
        const items=app.locator('.flow-recents button')
        await items.filter({hasText:'重扫稿'}).waitFor()
        assert.ok(await items.count()>=3,'both first-pass books must remain available after rescan')
        await shot('rescan-history')
      }
    }
    assert.deepEqual(errors,[])
  }catch(e){
    await shot('error').catch(()=>{})
    console.error((await app.innerText()).slice(-580))
    throw e
  }
})
