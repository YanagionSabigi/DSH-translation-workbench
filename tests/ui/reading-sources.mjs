import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {sample,renderer} from '../../tools/ui-preview/workbench.mjs'

let preview
before(async()=>{preview=await renderer()})
after(async()=>{await preview?.close()})

test('reading feedback exposes only PDF, WeRead and Zotero and preserves the chat draft',async t=>{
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
  assert.deepEqual(await source.locator('option').allTextContents(),['批注 PDF','微信读书','Zotero'])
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
