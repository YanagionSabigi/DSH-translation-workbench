import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {sample,renderer} from '../../tools/ui-preview/workbench.mjs'

let preview
before(async()=>{preview=await renderer()})
after(async()=>{await preview?.close()})

test('reading feedback and full-book review sources preserve the chat draft',async t=>{
  const b=await sample()
  t.after(()=>b.pub.close())
  const inbox=join(b.project,'工作文件','审校反馈')
  mkdirSync(inbox)
  writeFileSync(join(inbox,'微信读书.txt'),'划线')
  const calls=[]
  const book='BOOK1234',attachment='FILE1234'
  t.mock.method(globalThis,'fetch',async input=>{
    const path=new URL(input).pathname.split('/items')[1]
    calls.push(path)
    const header={key:book,data:{itemType:'book',title:'灯塔与潮汐',date:'2023'}}
    const file={key:attachment,data:{parentItem:book,itemType:'attachment',contentType:'application/pdf',title:'三校版'}}
    const note={key:'NOTE1234',data:{itemType:'annotation',parentItem:attachment,annotationType:'highlight',
      annotationText:'海鸥飞回灰岬。',annotationComment:'请检查地名。',annotationPageLabel:'7'}}
    return Response.json(({'/top':[header],['/'+book]:header,['/'+attachment]:file,
      ['/'+book+'/children']:[file],['/'+attachment+'/children']:[note]})[path])
  })
  const u=await preview.mount(b,{width:1280,snapshot:true,zotero:q=>b.pub.materials(q)})
  const {page,label,click,button,chat}=u
  t.after(async()=>{await page.close();assert.deepEqual(u.errors,[])})
  await u.openBook()
  await click('审校')
  const source=label('审校来源')
  assert.deepEqual(await source.locator('option').allTextContents(),['批注 PDF','微信读书','Zotero','全书素材与引用','按词表复审全书'])
  await label('上传批注 PDF').waitFor({state:'attached'})
  await source.selectOption('weread')
  await label('审校文件').selectOption({index:1})
  await click('生成审校提示词')
  await page.getByText(/提示词已填入当前会话/).waitFor()
  assert.match(await chat.inputValue(),/微信读书\.txt/)
  await click('让会话读取')
  await label('微信读书书名或编号').fill('灯塔第 3 版')
  await chat.fill('')
  await click('生成审校提示词')
  await page.getByText(/提示词已填入当前会话/).waitFor()
  assert.match(await chat.inputValue(),/灯塔第 3 版/)
  assert.match(await chat.inputValue(),/chapterUid.*range/)
  assert.match(await chat.inputValue(),/weread-skills/)
  await source.selectOption('zotero')
  assert.ok(await button('生成审校提示词').isDisabled())
  assert.equal(calls.length,0)
  await label('Zotero 书名或作者').fill('灯塔')
  await click('搜索本机文库')
  await label('Zotero 书籍').selectOption(book)
  await label('Zotero 附件').selectOption(attachment)
  await click('预览批注')
  await page.getByText('请检查地名。',{exact:true}).waitFor()
  assert.ok(await button('生成审校提示词').isDisabled())
  await click('导入 1 条批注')
  await page.getByText(/已导入 1 条/).waitFor()
  assert.equal(await label('审校文件').locator('option').count(),2)
  await chat.fill('我的原有输入')
  await click('生成审校提示词')
  await button('追加到末尾').waitFor()
  assert.equal(await chat.inputValue(),'我的原有输入')
  await click('追加到末尾')
  const text=await chat.inputValue()
  assert.ok(text.includes('Zotero批注-')&&!text.includes('微信读书.txt')&&!text.includes('浅蓝色'))
  assert.ok(!text.includes('请检查地名。'))
  await source.selectOption('weread')
  assert.equal(await label('审校文件').locator('option').count(),2)
  await source.selectOption('zotero')
  await page.getByText(/灯塔与潮汐 · 三校版 · 1 条/).waitFor()
})

test('weread selector admits text exports but never visual replacement images',async t=>{
  const b=await sample()
  t.after(()=>b.pub.close())
  const inbox=join(b.project,'工作文件','审校反馈')
  mkdirSync(inbox)
  for(const name of ['摘录.json','摘录.md','微信读书.txt'])writeFileSync(join(inbox,name),name.endsWith('.json')?'{}':'划线')
  const images=['替代图-1.png','替代图-2.jpg'].map((name,index)=>({
    key:String(index+1).repeat(64),name,path:'翻译项目/灯塔与潮汐/工作文件/审校反馈/'+name,
    group:'feedback',size:8,updated:Date.now(),
  }))
  const u=await preview.mount(b,{width:1280,snapshot:true,after(q,data){
    if(q.type==='book-material.v1'&&q.action.command==='list')data.items.push(...images)
  }})
  const {page,label,click}=u
  t.after(async()=>{await page.close();assert.deepEqual(u.errors,[])})
  await u.openBook()
  await click('审校')
  await label('审校来源').selectOption('weread')
  const options=label('审校文件').locator('option')
  const text=(await options.allTextContents()).join('\n')
  assert.equal(await options.count(),4)
  for(const name of ['摘录.json','摘录.md','微信读书.txt'])assert.ok(text.includes(name),name)
  assert.doesNotMatch(text,/替代图|\.png|\.jpe?g/i)
})

test('weread previews only the last choice while the draft keeps every selected combination',async t=>{
  const b=await sample()
  t.after(()=>b.pub.close())
  const u=await preview.mount(b,{width:1280,snapshot:true})
  const {page,label,click,button,chat}=u
  t.after(async()=>{await page.close();assert.deepEqual(u.errors,[])})
  await u.openBook()
  await click('审校')
  await label('审校来源').selectOption('weread')
  await click('让会话读取')
  const requests=[]
  page.on('request',request=>requests.push(request.url()))
  const custom=page.getByRole('radio',{name:'自定义',exact:true})
  const all=page.getByRole('radio',{name:'全部划线与想法',exact:true})
  await custom.waitFor()
  assert.equal(await custom.isChecked(),true)
  const kinds=page.getByRole('group',{name:'线型',exact:true})
  const colors=page.getByRole('group',{name:'颜色',exact:true})
  assert.equal(await kinds.getByRole('checkbox',{name:'波浪线',exact:true}).isChecked(),true)
  assert.equal(await colors.getByRole('checkbox',{name:'浅蓝色',exact:true}).isChecked(),true)
  const previews=page.locator('.q-weread-preview')
  assert.equal(await previews.count(),0)
  await kinds.getByRole('checkbox',{name:'下划线',exact:true}).check()
  assert.deepEqual(await previews.locator('figcaption').allTextContents(),['下划线 × 浅蓝色'])
  await colors.getByRole('checkbox',{name:'黄色',exact:true}).check()
  assert.deepEqual(await previews.locator('figcaption').allTextContents(),['下划线 × 黄色'])
  assert.equal(await previews.locator('svg').count(),1)
  assert.equal(await previews.locator('img').count(),0)
  await kinds.getByRole('checkbox',{name:'高亮',exact:true}).press('Space')
  for(const name of ['红色','绿色','紫色'])await colors.getByRole('checkbox',{name,exact:true}).check()
  assert.deepEqual(await previews.locator('figcaption').allTextContents(),['高亮 × 紫色'])
  assert.equal(await previews.locator('svg rect').count(),1)
  await click('生成审校提示词')
  await page.waitForFunction(()=>document.getElementById('chat').value.includes('高亮 × 紫色'))
  assert.equal(new Set((await chat.inputValue()).match(/(?:下划线|波浪线|高亮) × (?:浅蓝色|黄色|红色|绿色|紫色)/g)).size,15)
  await kinds.getByRole('checkbox',{name:'高亮',exact:true}).uncheck()
  for(const name of ['红色','绿色','紫色'])await colors.getByRole('checkbox',{name,exact:true}).uncheck()
  assert.deepEqual(await previews.locator('figcaption').allTextContents(),['下划线 × 黄色'])
  for(const name of ['下划线','波浪线'])await kinds.getByRole('checkbox',{name,exact:true}).uncheck()
  assert.equal(await previews.count(),0)
  await kinds.getByRole('alert').waitFor()
  assert.match(await kinds.getByRole('alert').innerText(),/至少.*线型/)
  assert.equal(await button('生成审校提示词').isDisabled(),true)
  await kinds.getByRole('checkbox',{name:'波浪线',exact:true}).check()
  for(const name of ['浅蓝色','黄色'])await colors.getByRole('checkbox',{name,exact:true}).uncheck()
  await colors.getByRole('alert').waitFor()
  assert.match(await colors.getByRole('alert').innerText(),/至少.*颜色/)
  assert.equal(await button('生成审校提示词').isDisabled(),true)
  await kinds.getByRole('checkbox',{name:'波浪线',exact:true}).uncheck()
  await kinds.getByRole('checkbox',{name:'下划线',exact:true}).check()
  await colors.getByRole('checkbox',{name:'红色',exact:true}).check()
  await all.check()
  assert.equal(await kinds.count(),0)
  assert.equal(await previews.count(),0)
  assert.equal(await button('生成审校提示词').isDisabled(),false)
  await chat.fill('')
  await click('生成审校提示词')
  await page.waitForFunction(()=>document.getElementById('chat').value.includes('核对全部划线与想法。'))
  await custom.check()
  assert.equal(await previews.count(),0)
  assert.equal(await kinds.getByRole('checkbox',{name:'下划线',exact:true}).isChecked(),true)
  assert.equal(await kinds.getByRole('checkbox',{name:'波浪线',exact:true}).isChecked(),false)
  assert.equal(await colors.getByRole('checkbox',{name:'红色',exact:true}).isChecked(),true)
  await chat.fill('')
  await click('生成审校提示词')
  await page.getByText(/提示词已填入当前会话/).waitFor()
  assert.match(await chat.inputValue(),/下划线 × 红色/)
  assert.doesNotMatch(await chat.inputValue(),/核对全部划线与想法。/)
  assert.deepEqual(requests,[])
  await label('审校来源').selectOption('pdf')
  assert.equal(await custom.count(),0)
  assert.deepEqual(requests,[])
  await label('审校来源').selectOption('zotero')
  assert.equal(await custom.count(),0)
  assert.deepEqual(requests,[])
})

test('weread every character hits its own label, including narrow sidebar widths',async t=>{
  for(const width of [320,443,519,656,692]){
    const b=await sample()
    t.after(()=>b.pub.close())
    const u=await preview.mount(b,{width,snapshot:true})
    const {page,label,click}=u
    t.after(async()=>{await page.close();assert.deepEqual(u.errors,[])})
    await u.openBook()
    await click('审校')
    await label('审校来源').selectOption('weread')
    const labels=page.locator('.q-weread-mode label,.q-weread-options label')
    const metrics=await labels.evaluateAll(nodes=>nodes.map(label=>{
      const text=[...label.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.trim())
      const range=document.createRange()
      range.selectNode(text)
      const rect=range.getBoundingClientRect(),control=label.querySelector('input').getBoundingClientRect(),style=getComputedStyle(label)
      const bounds=label.getBoundingClientRect()
      return {name:text.textContent.trim(),flex:style.flex,whiteSpace:style.whiteSpace,lines:range.getClientRects().length,
        contained:rect.left>=bounds.left-1&&rect.right<=bounds.right+1,
        horizontal:rect.left>=control.left+control.width&&rect.top<control.bottom&&rect.bottom>control.top}
    }))
    assert.equal(metrics.length,10)
    for(const metric of metrics){
      assert.equal(metric.flex,'0 0 auto',width+' '+metric.name)
      assert.equal(metric.whiteSpace,'nowrap',width+' '+metric.name)
      assert.equal(metric.lines,1,width+' '+metric.name)
      assert.equal(metric.horizontal,true,width+' '+metric.name)
      assert.equal(metric.contained,true,width+' '+metric.name)
    }
    assert.deepEqual(await page.locator('.q-weread-mode,.q-weread-options').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).flexWrap)),
      ['wrap','wrap','wrap'])
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    assert.equal(await page.getByRole('radio',{name:'自定义',exact:true}).count(),1)
    assert.equal(await page.getByRole('radio',{name:'全部划线与想法',exact:true}).count(),1)
    assert.equal(await page.locator('.q-weread-preview').count(),0)
    for(const item of await labels.all()){
      await item.scrollIntoViewIfNeeded()
      const name=await item.innerText()
      const glyphs=await item.evaluate(label=>{
        const text=[...label.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.trim())
        const range=document.createRange()
        return [...text.textContent].map((glyph,index)=>{
          range.setStart(text,index)
          range.setEnd(text,index+1)
          const rect=range.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2
          return {glyph,x,y,matched:document.elementFromPoint(x,y)?.closest('label')===label}
        })
      })
      for(const {glyph,x,y,matched} of glyphs){
        assert.equal(matched,true,width+' '+name+' '+glyph)
        if((glyph==='划'&&name==='下划线')||glyph==='黄')await page.mouse.click(x,y)
      }
    }
    for(const name of ['下划线','波浪线','浅蓝色','黄色'])assert.equal(await label(name).isChecked(),true,width+' '+name)
    assert.equal(await label('高亮').isChecked(),false)
    assert.deepEqual(await page.locator('.q-weread-preview figcaption').allTextContents(),['下划线 × 黄色'])
    assert.equal(await page.locator('.q-weread-preview svg').count(),1)
    assert.equal(await page.locator('.q-weread-preview img').count(),0)
  }
})

test('weread malformed and null scopes show a scope error and keep generation disabled',async t=>{
  for(const wereadScope of [null,{kinds:'wave',colors:['blue']}]){
    const b=await sample()
    t.after(()=>b.pub.close())
    const u=await preview.mount(b,{width:1280,snapshot:true,wereadScope})
    const {page,label,click,button}=u
    t.after(async()=>{await page.close();assert.deepEqual(u.errors,[])})
    await u.openBook()
    await click('审校')
    await label('审校来源').selectOption('weread')
    await click('让会话读取')
    const custom=page.locator('.q-weread-custom')
    const alert=custom.getByRole('alert').filter({hasText:'微信读书反馈范围无效。'})
    await alert.waitFor()
    assert.equal(await alert.isVisible(),true)
    assert.equal(await custom.getByRole('checkbox',{name:'波浪线',exact:true}).isChecked(),false)
    assert.equal(await button('生成审校提示词').isDisabled(),true)
  }
})
