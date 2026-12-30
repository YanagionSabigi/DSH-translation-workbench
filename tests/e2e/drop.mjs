// Chromium file paths and synthetic drag events in a real Harness sidebar.
// The temporary workspace never submits a message to a model.
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {withWeb,entry,evidence} from './host/harness.mjs'

const testId='drop-'+randomUUID()
const out=join(evidence,testId)
mkdirSync(out,{recursive:true})
const file=join(out,'海水与潮汐.pdf')
execFileSync('python',['-E','-P','-B','-X','utf8','tests/export/mixed.py',file],{windowsHide:true})
const pdf={name:'海水与潮汐.pdf',media:'application/pdf',data:readFileSync(file).toString('base64')}
console.log('Drop',testId)
await withWeb({testId,port:17481},async page=>{
  const app=page.locator('.dwt:visible')
  const button=name=>app.getByRole('button',{name,exact:true})
  const editor=page.locator('[data-composer-card] [contenteditable=true]:visible').first()
  const shot=name=>app.screenshot({path:join(out,name+'.png'),animations:'disabled'})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await entry(page).click()
  await button('初始化').waitFor()
  await editor.waitFor()
  await editor.fill('保留这句，勿发送。')
  await page.evaluate(()=>{
    window.events=[]
    for(const type of ['dragenter','dragover','dragleave','drop'])
      document.addEventListener(type,e=>window.events.push([type,e.dataTransfer.types.includes('Files')]))
  })
  const collect=()=>page.evaluate(()=>window.events.splice(0))
  const drop=(target,items,leave=false,itemsOnly=false)=>target.evaluate((el,{items,leave,itemsOnly})=>{
    const dataTransfer=new DataTransfer()
    if(!items)dataTransfer.setData('text/plain','仅文字')
    else for(const item of items){
      const content=item.data?Uint8Array.from(atob(item.data),c=>c.charCodeAt(0)):item.text
      dataTransfer.items.add(new File([content],item.name,{type:item.media||'text/plain'}))
    }
    if(itemsOnly)Object.defineProperty(dataTransfer,'files',{value:[]})
    for(const type of ['dragenter','dragover',leave?'dragleave':'drop']){
      el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,composed:true,dataTransfer}))
    }
  },{items,leave,itemsOnly})
  const txt={name:'码头笔记.txt',text:'港口读书会。\n\n第一节  海水与潮汐。'}
  try{
    await drop(app.locator('.brand'),null,true)
    assert.deepEqual(await collect(),[['dragenter',false],['dragover',false],['dragleave',false]])
    await drop(app.locator('.brand'),[txt])
    await drop(button('翻译').locator('strong'),[txt],true)
    assert.equal(await app.locator('.dragging').count(),0)
    await drop(button('排版').locator('strong'),[txt],false,true)
    await button('输出为 EPUB').waitFor()
    assert.deepEqual(await app.locator('.q-tabs button').allTextContents(),['排版','规格检查'])
    await button('返回主页').click()
    for(const mode of ['排版','翻译']){
      await button(mode).click()
      await button('导入 PDF').waitFor()
      assert.ok(await app.evaluate(panel=>{
        const center=el=>{const r=el.getBoundingClientRect();return r.left+r.width/2}
        const title=panel.querySelector('.flow-title'),buttons=[...panel.querySelectorAll('.flow-import>button')]
        return Math.abs(center(buttons[0])+center(buttons[1])-2*center(title))<3&&
          Math.abs(center(title.querySelector('svg'))-center(title))<110
      }))
      if(mode==='排版')await button('返回主页').click()
    }
    await drop(button('导入 PDF'),[txt,pdf])
    await app.getByRole('alert').filter({hasText:'一个文件'}).waitFor()
    await button('导入 PDF').click()
    // Chromium loads a disk file and hit-tests each event, including the
    // protected pre-drop phase in which dataTransfer.files can be empty.
    const cdp=await page.context().newCDPSession(page)
    const box=await app.locator('.ed-drop h2').boundingBox()
    assert.ok(box)
    const point={x:Math.floor(box.x+box.width/2),y:Math.floor(box.y+box.height/2)}
    const data={items:[],files:[file],dragOperationsMask:1}
    for(const type of ['dragEnter','dragOver','drop'])await cdp.send('Input.dispatchDragEvent',{type,...point,data})
    await app.getByLabel('翻译模板',{exact:true}).waitFor({timeout:60000})
    await shot('pdf')
    await button('排版').click()
    await app.locator('summary').filter({hasText:'封面'}).first().click()
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="200" height="320"><rect width="200" height="320" fill="#205043"/></svg>'
    const area=app.locator('.q-add-file:visible')
    await drop(area.locator('small').first(),[{name:'潮汐.svg',media:'image/svg+xml',text:svg}])
    await app.getByText(/潮汐.*png/i).first().waitFor()
    await shot('cover')
    assert.equal((await editor.innerText()).trim(),'保留这句，勿发送。')
    assert.deepEqual(await collect(),[],'sidebar drops leaked to Harness')
    // Cross the real composer before releasing over the feedback target.
    await button('审校').click()
    await app.getByLabel('审校来源',{exact:true}).selectOption('weread')
    await button('导出文件').click()
    const feedback=app.locator('.q-add-file:visible:has(input[aria-label="上传微信读书导出文件"])')
    await feedback.scrollIntoViewIfNeeded()
    const note=join(out,'码头反馈.md')
    writeFileSync(note,'第一节 第 2 段，注意行序。')
    const noteData={items:[],files:[note],dragOperationsMask:1}
    for(const [target,types] of [[editor,['dragEnter','dragOver']],[feedback,['dragOver','drop']]]){
      const b=await target.boundingBox()
      assert.ok(b)
      const x=Math.floor(b.x+b.width/2),y=Math.floor(b.y+b.height/2)
      for(const type of types)await cdp.send('Input.dispatchDragEvent',{type,x,y,data:noteData})
    }
    await cdp.detach()
    assert.ok(!(await collect()).some(([kind])=>kind==='drop'),'a cross-panel drop became a chat attachment')
    await app.locator('select[aria-label="审校文件"] option:checked').filter({hasText:/微信读书/}).waitFor({state:'attached'})
    assert.equal((await editor.innerText()).trim(),'保留这句，勿发送。')
    await shot('feedback')
    await drop(editor,[{name:'outside-chat-only.txt',text:'单独的测试附件。'}])
    assert.deepEqual(await collect(),[['dragenter',true],['dragover',true],['drop',true]])
    await page.getByText(/outside-chat-only/).first().waitFor()
    assert.deepEqual(errors,[])
    console.log('PASS sidebar, cover and feedback own external files. Text drags pass through. Chat accepts its own file without sending.')
  }catch(error){
    await page.screenshot({path:join(out,'failure.png')}).catch(()=>{})
    throw error
  }
})
