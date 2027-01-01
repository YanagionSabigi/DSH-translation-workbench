// Run with node --test tests/ui/lexicon.mjs. No live book or host is involved.
import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {sample,renderer,termName,prepareQuestions} from '../../tools/ui-preview/workbench.mjs'

let preview
before(async()=>{preview=await renderer()})
after(async()=>{await preview?.close()})

async function open(t,setup,options={}){
  const book=await sample()
  t.after(()=>book.pub.close())
  setup?.(book)
  const u=await preview.mount(book,{width:1280,height:900,snapshot:true,...options})
  t.after(async()=>{
    await u.page.close()
    assert.deepEqual(u.errors,[])
  })
  await u.openBook()
  await u.click('术语表')
  await u.page.locator('.q-round-tools:enabled').waitFor()
  return {...u,book,rows:u.page.locator('.q-pairs .q-row-toggle')}
}

function open45(t){
  return open(t,b=>{
    const candidates=Array.from({length:45},(_,i)=>({source:'Beacon '+(i+1),target:'航标 '+(i+1),kind:'term'}))
    writeFileSync(join(b.terms,termName),JSON.stringify({candidates}))
    b.term=b.list().find(m=>m.name===termName)
  })
}

test('the glossary page chooser jumps across 622 terms and keeps checks and the return page',async t=>{
  const {page,rows,label,button,click}=await open(t,b=>{
    const candidates=Array.from({length:622},(_,i)=>({source:'Beacon '+(i+1),target:'航标 '+(i+1),kind:'term'}))
    writeFileSync(join(b.terms,termName),JSON.stringify({candidates}))
  },{width:375,height:750})
  const picker=label('术语表页码')
  assert.equal(await picker.locator('option').count(),32)
  assert.ok(await button('上一页').isDisabled())
  await picker.selectOption('3')
  assert.equal(await rows.first().locator('.q-term-number').textContent(),'41')
  const check=label('选择第 41 项 Beacon 41')
  await check.check()
  await page.locator('.q-term-list').evaluate(el=>{el.scrollTop=el.scrollHeight})
  await picker.selectOption('32')
  assert.equal(await rows.count(),2)
  assert.ok(await button('下一页').isDisabled())
  assert.ok(await button('批量通过 1 项').isEnabled())
  await rows.last().click()
  await click('返回列表')
  assert.equal(await picker.inputValue(),'32')
  await click('上一页')
  assert.equal(await picker.inputValue(),'31')
  await picker.selectOption('3')
  assert.equal(await page.locator('.q-term-list').evaluate(el=>el.scrollTop),0)
  assert.ok(await check.isChecked())
  await label('搜索术语').fill('Beacon 6')
  assert.equal(await picker.inputValue(),'1')
  assert.equal(await picker.locator('option').count(),2)
  assert.ok(await button('批量通过').isDisabled())
  await label('搜索术语').fill('Beacon 622')
  assert.equal(await picker.count(),0)
  assert.equal(await rows.count(),1)
})

test('glossary wheel chains from the last table row to the page and pager',async t=>{
  const {page,button}=await open45(t)
  await page.setViewportSize({width:620,height:550})
  const list=page.locator('.q-term-list')
  const point=await list.evaluate(el=>{
    el.scrollIntoView({block:'start'})
    const outer=el.closest('.scroll')
    outer.scrollTop-=112
    el.scrollTop=el.scrollHeight
    const r=el.getBoundingClientRect()
    return {x:r.x+64,y:r.y+120,outer:outer.scrollTop,inner:el.scrollTop,remaining:outer.scrollHeight-outer.clientHeight-outer.scrollTop}
  })
  assert.ok(point.inner>0&&point.remaining>0)
  await page.mouse.move(point.x,point.y)
  await page.mouse.wheel(0,500)
  await page.waitForFunction(top=>document.querySelector('.q-term-list').closest('.scroll').scrollTop>top,point.outer,{timeout:3000})
  assert.ok(await button('下一页').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
  await button('下一页').click()
  assert.equal(await list.evaluate(el=>el.scrollTop),0)
})

test('linked disputes retain the open issue, query, page and scroll, and show saved translations',async t=>{
  const candidates=[{id:'t1',source:'Treasury bills',target:'短期国债',kind:'term'},
    {id:'t2',source:'bill rate',target:'国债利率',kind:'term'}]
  const divergences=Array.from({length:37},(_,i)=>({id:'d'+i,title:'范围复核 '+i,issue:'核对语境。'}))
  Object.assign(divergences[36],{related_candidates:['t1','t2'],issue:'覆盖两个章节。',draft:'国债',recommendation:'区分不同债券。'})
  const {page,label,click}=await open(t,b=>writeFileSync(join(b.terms,termName),JSON.stringify({candidates,divergences})),{width:420,height:690})
  await click('重点分歧 37')
  await label('搜索分歧').fill('范围')
  await label('重点分歧页码').selectOption('2')
  const issue=page.locator('.q-issue').filter({hasText:'范围复核 36'})
  await issue.click()
  const body=page.locator('.q-dispute-body')
  assert.equal(await body.getByText('范围复核 36',{exact:true}).count(),0)
  assert.doesNotMatch(await body.innerText(),/未列出/)
  assert.equal(await body.getByText('本轮建议',{exact:true}).count(),1)
  const link=page.locator('.q-link-term').filter({hasText:'Treasury bills'})
  const list=page.locator('.q-term-list')
  await link.scrollIntoViewIfNeeded()
  const top=await list.evaluate(el=>el.scrollTop)
  assert.ok(top>0)
  await link.click()
  await click('手动改译名')
  await label('我的译名').fill('国债')
  await click('返回重点分歧')
  await page.locator('.q-dirty-guard').waitFor()
  await click('保存并继续')
  await link.waitFor()
  assert.equal(await label('搜索分歧').inputValue(),'范围')
  assert.equal(await label('重点分歧页码').inputValue(),'2')
  assert.equal(await issue.getAttribute('aria-expanded'),'true')
  assert.ok(Math.abs((await list.evaluate(el=>el.scrollTop))-top)<=2)
  assert.equal(await link.locator('.q-live-term').innerText(),'国债')
  assert.match(await link.innerText(),/已修改/)
  assert.match(await link.innerText(),/短期国债/)
  assert.match(await issue.innerText(),/已修改 1/)
  assert.equal(await page.locator('.q-link-term').filter({hasText:'已修改'}).count(),1)
  assert.ok(await link.evaluate(el=>el===document.activeElement))
  for(const width of [320,640,1480]){
    await page.setViewportSize({width,height:740})
    assert.ok(await list.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  }
  await link.click()
  await click('撤销选择')
  await page.locator('.q-choice-note').waitFor({state:'hidden'})
  await click('重点分歧 37')
  await link.waitFor()
  assert.equal(await link.locator('.q-live-term').innerText(),'短期国债')
  assert.doesNotMatch(await link.innerText(),/已修改/)
  assert.doesNotMatch(await issue.innerText(),/已修改/)
})

test('quick selection is separate from opening a term, survives paging and saves only after confirmation',async t=>{
  const u=await open(t,b=>{
    const candidates=Array.from({length:22},(_,i)=>({source:'Beacon '+(i+1),target:'航标 '+(i+1)}))
    writeFileSync(join(b.terms,termName),JSON.stringify({candidates}))
    b.term=b.list().find(m=>m.name===termName)
  })
  const {book,page,click,button}=u
  const choices=()=>book.round(book.term).choices
  const first=page.getByRole('checkbox',{name:/选择第 1 项/})
  assert.ok(await first.isVisible())
  await first.focus()
  await page.keyboard.press('Space')
  assert.equal(await page.locator('.q-term-detail').count(),0)
  await click('下一页')
  await page.getByRole('checkbox',{name:/选择第 22 项/}).check()
  await click('批量通过 2 项')
  const dialog=page.getByRole('dialog')
  await dialog.getByText(/其他页.*1 项/).waitFor()
  await page.keyboard.press('Escape')
  assert.deepEqual(choices(),{})
  await click('上一页')
  assert.ok(await first.isChecked())
  await click('批量通过 2 项')
  await click('确认通过 2 项')
  await page.getByRole('status').filter({hasText:/已通过 2 项/}).waitFor()
  assert.deepEqual(choices(),{t1:{mode:'accept'},t22:{mode:'accept'}})
  assert.doesNotMatch(await page.locator('.q-glossary').innerText(),/只把路径加入提示词|有未另存决定|引用的是原文件/)
  assert.ok(await first.isDisabled())
  assert.ok(await button('批量通过').isDisabled())
  await checkLayout(u,1280)
})

test('returning from a page-bottom term restores its filtered page and list scroll position',async t=>{
  const u=await open(t,b=>{
    const candidates=Array.from({length:45},(_,i)=>({source:'Beacon '+(i+1),target:'航标 '+(i+1),kind:'term'}))
    writeFileSync(join(b.terms,termName),JSON.stringify({candidates}))
    b.term=b.list().find(m=>m.name===termName)
  })
  const {page,rows,label,click}=u
  await label('搜索术语').fill('Beacon')
  await label('词条类型').selectOption({label:'术语'})
  await label('按审阅状态筛选').selectOption('pending')
  await click('下一页')
  const list=page.locator('.q-term-list')
  const scrollTop=await list.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop})
  assert.ok(scrollTop>0,'the second page must have a scrollable bottom')
  const bottom=rows.last()
  assert.equal(await bottom.locator('.q-term-number').innerText(),'40')
  await bottom.click()
  await page.locator('.q-term-detail').waitFor()
  assert.match(await page.locator('.q-term-list .q-row-toggle').innerText(),/Beacon 40/)
  await page.locator('.q-back-list').click()
  await rows.last().waitFor()
  assert.equal(await rows.first().locator('.q-term-number').innerText(),'21')
  assert.match(await rows.last().innerText(),/Beacon 40/)
  assert.equal(await label('搜索术语').inputValue(),'Beacon')
  assert.equal(await label('词条类型').locator('option:checked').innerText(),'术语')
  assert.equal(await label('按审阅状态筛选').inputValue(),'pending')
  assert.ok(Math.abs(await list.evaluate(el=>el.scrollTop)-scrollTop)<=1,'list scrollTop must survive the detail round trip')
  await click('上一页')
  await click('下一页')
  assert.equal(await list.evaluate(el=>el.scrollTop),0,'explicit paging must not reuse the consumed detail position')
})

test('explicit detail navigation across pages invalidates the previous list scroll position',async t=>{
  const {page,rows,click}=await open45(t)
  await click('下一页')
  const list=page.locator('.q-term-list')
  await list.evaluate(el=>{el.scrollTop=el.scrollHeight})
  await rows.last().click()
  await click('下一条')
  assert.match(await page.locator('.q-term-list .q-row-toggle').innerText(),/Beacon 41/)
  await page.locator('.q-back-list').click()
  assert.equal(await rows.first().locator('.q-term-number').innerText(),'41')
  await click('上一页')
  assert.equal(await rows.first().locator('.q-term-number').innerText(),'21')
  assert.equal(await list.evaluate(el=>el.scrollTop),0,'explicit detail navigation must not restore page 2 after returning from page 3')
})

test('changing review filters in detail invalidates the previous list scroll position',async t=>{
  const {page,rows,label,click}=await open45(t)
  await label('按审阅状态筛选').selectOption('pending')
  await click('下一页')
  const list=page.locator('.q-term-list')
  await list.evaluate(el=>{el.scrollTop=el.scrollHeight})
  await rows.last().click()
  await label('按审阅状态筛选').selectOption('all')
  await label('按审阅状态筛选').selectOption('pending')
  await click('下一页')
  assert.equal(await rows.first().locator('.q-term-number').innerText(),'21')
  assert.equal(await list.evaluate(el=>el.scrollTop),0,'a new filter and explicit page must not reuse the pre-detail position')
})

test('select all affects only the filtered page and batch approval counts all eligible checks across pages',async t=>{
  const u=await open(t,b=>{
    const candidates=Array.from({length:45},(_,i)=>({
      source:(i%2?'Buoy ':'Beacon ')+(i+1),target:i===4?'':'标志 '+(i+1)
    }))
    writeFileSync(join(b.terms,termName),JSON.stringify({candidates}))
    b.term=b.list().find(m=>m.name===termName)
    const saved=b.round(b.term,{kind:'choose',token:b.round(b.term).token,id:'t1',choice:{mode:'edit',text:'塔标'}})
    b.round(b.term,{kind:'choose',token:saved.token,id:'t3',choice:{mode:'ask',comment:'核对位置。'}})
  })
  const {book,page,click,label,button}=u
  const box=n=>page.getByRole('checkbox',{name:new RegExp('选择第 '+n+' 项')})
  assert.equal(await page.getByRole('button',{name:/批准本页/}).count(),0)
  await box(2).check()
  await label('搜索术语').fill('Beacon')
  assert.ok(await button('批量通过').isDisabled())
  for(const n of [1,2,3])assert.ok(await box(n).isDisabled())
  const all=label('全选本页')
  assert.ok(await all.isVisible())
  await box(4).check()
  assert.ok(await all.evaluate(el=>el.indeterminate))
  await all.check()
  assert.ok(await button('批量通过 17 项').isEnabled())
  await all.uncheck()
  assert.ok(await button('批量通过').isDisabled())
  await click('下一页')
  await box(23).check()
  await click('上一页')
  await all.check()
  assert.ok(await button('批量通过 18 项').isEnabled())
  await all.uncheck()
  assert.ok(await button('批量通过 1 项').isEnabled())
  await all.check()
  await click('批量通过 18 项')
  const dialog=page.getByRole('dialog')
  await dialog.getByText(/本页 17 项，其他页 1 项/).waitFor()
  assert.equal(await dialog.getByRole('listitem').count(),18)
  await click('取消')
  assert.equal(Object.keys(book.round(book.term).choices).length,2)
  assert.ok(await all.isChecked())
  await click('批量通过 18 项')
  await click('确认通过 18 项')
  await button('另存修订词表').waitFor()
  await page.getByRole('status').filter({hasText:/已通过 18 项/}).waitFor()
  assert.ok(await all.isDisabled()&&await button('批量通过').isDisabled())
  const {choices}=book.round(book.term)
  assert.deepEqual(choices.t1,{mode:'edit',text:'塔标'})
  assert.deepEqual(choices.t3,{mode:'ask',comment:'核对位置。'})
  assert.deepEqual(Object.keys(choices).filter(id=>choices[id].mode==='accept'),
    ['t7','t9','t11','t13','t15','t17','t19','t21','t23','t25','t27','t29','t31','t33','t35','t37','t39','t45'])
  await click('下一页')
  assert.ok(await box(23).isDisabled())
  await all.check()
  await click('清空勾选')
  assert.ok(!await all.isChecked()&&await button('批量通过').isDisabled())
  await all.check()
  await click('批量通过 2 项')
  await click('确认通过 2 项')
  await page.getByRole('status').filter({hasText:/已通过 2 项/}).waitFor()
  assert.deepEqual(book.round(book.term).choices,{...choices,t41:{mode:'accept'},t43:{mode:'accept'}})
})

test('confirmation lists every checked pair across pages and submits one bounded batch',async t=>{
  const long='Intertidal'.repeat(30)
  const u=await open(t,b=>{
    const candidates=Array.from({length:22},(_,i)=>({source:i===0?long:'Cape '+(i+1),target:'海岬 '+(i+1)}))
    writeFileSync(join(b.terms,termName),JSON.stringify({candidates}))
    b.term=b.list().find(m=>m.name===termName)
  })
  const {page,label,click,book,requests}=u
  await label('全选本页').check()
  await click('下一页')
  await label('全选本页').check()
  await click('批量通过 22 项')
  const dialog=page.getByRole('dialog')
  await dialog.waitFor()
  assert.ok(await dialog.getByRole('button',{name:'下一页'}).isVisible())
  assert.ok(await dialog.getByText(long).isVisible())
  assert.ok(await dialog.locator('ul').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await dialog.getByLabel('批量通过页码').selectOption('2')
  assert.ok(await dialog.getByText('海岬 22',{exact:true}).isVisible())
  assert.equal(await dialog.getByRole('listitem').count(),2)
  assert.deepEqual(book.round(book.term).choices,{})
  await click('确认通过 22 项')
  await dialog.waitFor({state:'hidden'})
  assert.equal(Object.keys(book.round(book.term).choices).length,22)
  assert.equal(requests.filter(q=>q.action?.operation?.kind==='accept_terms').length,1)
})

test('a failed save keeps the checks for retry and concurrent choices are never overwritten',async t=>{
  let fail=true
  const {page,book,button,click,label}=await open(t,undefined,{before:q=>{
    if(fail&&q.action?.operation?.kind==='accept_terms'){fail=false;throw Error('模拟保存失败')}
  }})
  const first=label('选择第 1 项 Grey Cape')
  const second=label('选择第 2 项 harbour')
  await first.check()
  await second.check()
  await click('批量通过 2 项')
  await click('确认通过 2 项')
  await page.getByRole('alert').filter({hasText:'模拟保存失败'}).waitFor()
  assert.deepEqual(book.round(book.term).choices,{})
  assert.ok(await first.isChecked()&&await second.isChecked())
  await click('批量通过 2 项')
  await click('确认通过 2 项')
  await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.deepEqual(book.round(book.term).choices,{t1:{mode:'accept'},t2:{mode:'accept'}})
  await label('全选本页').check()
  await click('批量通过 3 项')
  const saved=book.round(book.term,{kind:'choose',token:book.round(book.term).token,id:'t4',choice:{mode:'edit',text:'潮位差'}})
  await click('确认通过 3 项')
  await page.getByRole('alert').filter({hasText:'文件或选择已变化'}).waitFor()
  assert.deepEqual(book.round(book.term).choices,saved.choices)
  assert.equal(await page.locator('.q-term-batch [role=status]').innerText(),'已勾选 3 项')
  await click('刷新')
  await page.getByRole('checkbox',{name:'选择第 4 项 tidal range',disabled:true}).waitFor()
  await label('全选本页').check()
  assert.ok(await button('批量通过 2 项').isEnabled())
})

test('detail edits retire a check, filters and source changes clear checks, whole-file adoption stays explicit',async t=>{
  const {page,rows,label,button,click,book}=await open(t)
  const first=label('选择第 1 项 Grey Cape')
  const second=label('选择第 2 项 harbour')
  await first.check()
  await second.check()
  await rows.first().click()
  assert.equal(await page.locator('.q-term-batch,.q-term-check').count(),0)
  await click('手动改译名')
  await label('我的译名').fill('灰岬')
  await click('保存译名')
  await click('撤销选择')
  await page.locator('.q-choice-note').waitFor({state:'hidden'})
  await click('返回列表')
  assert.ok(!await first.isChecked()&&await second.isChecked())
  await label('按审阅状态筛选').selectOption('pending')
  assert.ok(await button('批量通过').isDisabled())
  await first.check()
  await label('词条类型').selectOption({index:1})
  assert.ok(await button('批量通过').isDisabled())
  await click('采取余下全部条目（5 项）')
  await page.getByText(/对整份词表中尚未处理的 5 项/).waitFor()
  await click('取消')
  await label('全选本页').check()
  const source=label('词表来源')
  const key=await source.inputValue()
  await source.selectOption('math')
  await label('搜索术语').waitFor()
  assert.equal(await page.locator('.q-term-batch,.q-term-check').count(),0)
  await source.selectOption(key)
  await first.waitFor()
  assert.ok(!await first.isChecked()&&await button('批量通过').isDisabled())
  assert.deepEqual(book.round(book.term).choices,{})
})

async function checkLayout(u,width){
  if(u.page.viewportSize().width!==width)await u.page.setViewportSize({width,height:900})
  await u.ready()
  const geometry=await u.page.locator('.q-pairs').evaluate(list=>{
    const bounds=el=>el.getBoundingClientRect()
    const axes=el=>{
      const {left,width}=bounds(el)
      return [...el.querySelectorAll(':scope > :is(small:not(.q-term-number),.q-term-source,.q-term-arrow,.q-term-target)')]
        .map(node=>{
          const rect=bounds(node)
          return (rect.left+rect.width/2-left)/width
        })
    }
    const items=[...list.querySelectorAll('.q-row-toggle')]
    return {
      heading:axes(list.querySelector('.q-term-heading')),
      rows:items.map(row=>axes(row)),
      centered:items.every(row=>['.q-term-source','.q-term-target'].every(s=>getComputedStyle(row.querySelector(s)).textAlign==='center')),
      covered:items.some(row=>bounds(row.querySelector('.q-term-state')).left<bounds(row.querySelector('.q-term-target')).right),
      overflow:[...document.querySelectorAll('.wrap,.q-glossary,.q-round,.q-term-list,.q-term-notes,.q-term-detail,.q-row-toggle,.q-decide')]
        .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>el.className),
      width:list.clientWidth
    }
  })
  const match=(actual,expected)=>assert.ok(actual.length===expected.length&&actual.every((v,i)=>Math.abs(v-expected[i])<.005),
    width+'px, expected '+expected+', got '+actual)
  assert.ok(geometry.rows.length)
  match(geometry.heading,[.25,.75])
  for(const row of geometry.rows)match(row,[.25,.5,.75])
  assert.ok(geometry.centered)
  assert.equal(geometry.covered,false,'status overlaps the translation at '+width)
  assert.deepEqual(geometry.overflow,[])
  if(width>=1280)assert.ok(geometry.width>=960)
}

test('round replies have a distinct source quote, personal question and AI response',async t=>{
  const u=await open(t,b=>{prepareQuestions(b);b.reply()})
  await u.click('载入第 2 轮答复')
  await u.page.getByText('第 2 轮',{exact:true}).waitFor()
  await u.rows.first().press('Enter')
  const {page}=u
  await page.locator('.q-reply').waitFor()
  const quote=page.locator('.q-excerpts blockquote'),reply=page.locator('.q-reply')
  assert.equal(await quote.locator('p').textContent(),'The gulls returned to Grey Cape.')
  assert.equal(await quote.locator('mark').textContent(),'Grey Cape')
  assert.match(await reply.innerText(),/AI 答复与理由/)
  assert.equal(await page.locator('.q-term-discussion.q-chat-group').evaluate(el=>getComputedStyle(el).borderLeftWidth),'2px')
  assert.equal(await page.locator('.q-detail-head button').count(),1)
  assert.equal(await page.getByRole('progressbar',{name:'本轮审校进度'}).getAttribute('aria-valuenow'),'0')
  assert.match(await reply.locator('p').textContent(),/已命名的地标/)
  assert.equal(await page.locator('.q-term-discussion').getByText('我的意见',{exact:true}).count(),1)
  assert.equal(await page.locator('.q-compare del').textContent(),'色海')
  const left=await quote.boundingBox(),right=await reply.boundingBox()
  assert.ok(left.x+left.width<right.x)
  await u.click('采用本轮')
  await page.locator('.q-choice-note').waitFor()
  assert.equal(await u.rows.locator('i').textContent(),'已选')
  for(const w of [320,375,800,960,1280,1920])await checkLayout(u,w)
  await u.click('返回列表')
  await checkLayout(u,1280)
})

test('long pairs are bounded in the list, readable on expansion and clear of status badges',async t=>{
  const source='Intertidal'.repeat(24),target='潮间带'.repeat(50)
  const u=await open(t,b=>writeFileSync(join(b.terms,termName),JSON.stringify({candidates:[
    {source,target,note:'由编辑导入的注释。',context:'The shore at low tide.'},
    {source:'bank',target:'河岸'}
  ]})))
  const {page,rows}=u
  await rows.first().click()
  await page.locator('.q-decide:enabled').waitFor()
  assert.equal(await page.locator('.q-reply,.q-excerpts mark').count(),0)
  await page.getByText('译名说明',{exact:true}).waitFor()
  await u.click('提问或建议')
  await u.label('给 AI 的意见').fill('请核实缩写。')
  await u.click('保存意见')
  await page.locator('.q-choice-note').waitFor()
  await checkLayout(u,1280)
  for(const selector of ['.q-term-source','.q-term-target']){
    const word=rows.first().locator(selector)
    assert.equal(await word.textContent(),selector.endsWith('source')?source:target)
    assert.ok(await word.evaluate(el=>el.scrollHeight<=el.clientHeight+1))
  }
  await u.click('返回列表')
  assert.equal(await rows.first().locator('i').textContent(),'待答')
  for(const w of [320,375,570,600,685,780,960,1280]){
    await checkLayout(u,w)
    assert.ok((await rows.first().boundingBox()).height<85)
  }
})

test('actual source, initial translation and independent evidence survive subsequent rounds',async t=>{
  const context='The heron waited on the bank.'
  const revision={turn:3,before:'河边',baseline:'银行',question:'指岸边吗？',rationale:'苍鹭在水边。',evidence:context}
  const u=await open(t,b=>writeFileSync(join(b.terms,termName),JSON.stringify({profile:'terms',round:3,candidates:[
    {source_display:'river bank',source:'bank',target:'河岸',context,note:'保留地貌用语。',revision},
    {source:'bank',target:'堤岸',context,revision:{...revision,evidence:'a bank of earth'}}
  ]})))
  const {page,rows}=u
  await rows.first().click()
  await page.getByText('实际原词',{exact:true}).waitFor()
  assert.equal(await page.locator('.q-excerpts blockquote').count(),1)
  assert.equal(await page.locator('.q-excerpts mark').textContent(),'bank')
  await page.getByText(/最初译名.*银行/).waitFor()
  await page.getByText('保留地貌用语。',{exact:true}).waitFor()
  await u.click('下一条')
  assert.deepEqual(await page.locator('.q-excerpts p').allTextContents(),[context,'a bank of earth'])
})

test('module provenance appears as a traceable source in term detail',async t=>{
  const ref='预设配置/翻译模组/数学/glossary.locked.json#domain.definition'
  const u=await open(t,b=>writeFileSync(join(b.terms,termName),JSON.stringify({candidates:[
    {source:'domain',target:'定义域',kind:'term',sense:'函数的输入集合',module_ref:'  '+ref+'  '},
  ]})))
  await u.rows.first().click()
  const source=u.page.locator('.q-term-module-ref')
  await source.waitFor()
  assert.match(await source.innerText(),/模组来源/)
  assert.equal(await source.locator('code').textContent(),ref)
  assert.equal(await u.page.locator('.q-choice-note').count(),0)
})

test('returning to reader feedback unmounts the glossary and keeps the reading discussion',async t=>{
  const u=await open(t)
  await u.rows.first().click()
  await u.click('返回任务')
  await u.click('审校')
  await u.click('查看审校建议')
  await u.label('搜索审校建议').waitFor()
  await u.page.locator('.q-row-toggle').first().click()
  await u.page.locator('.q-chat-group .q-reply').waitFor()
  assert.equal(await u.page.locator('.q-glossary,.q-term-notes,.q-term-heading').count(),0)
  assert.ok(!(await u.page.locator('.q-chat-group').innerText()).includes('🤖'))
  assert.equal(await u.page.locator('.q-context blockquote').textContent(),'潮水退了。一艘小船驶进港湾。')
})

test('read-only reference shows one aligned pair with its selected source and no decision controls',async t=>{
  const u=await open(t)
  const source=u.label('词表来源')
  await source.selectOption('math')
  await u.label('搜索术语').fill('Noether')
  await u.rows.filter({hasText:'Noether'}).first().click()
  await u.page.locator('.q-term-list .q-file-body').getByText('诺特',{exact:true}).waitFor()
  assert.equal(await u.page.locator('.q-detail-source').innerText(),await source.locator('option:checked').textContent())
  assert.equal(await u.page.locator('.q-glossary .q-decide,.q-glossary .q-round').count(),0)
  await checkLayout(u,1280)
})

test('fullscreen keeps headings aligned across pages, filtering and linked disputes',async t=>{
  const candidates=Array.from({length:40},(_,i)=>({source:'Beacon '+i,target:'航标 '+i}))
  candidates.push({id:'t41',source:'art',target:'艺术',kind:'term',context:'The chart is a work of art.'})
  const divergences=[{id:'d',title:'用词待定',related_candidates:['t41'],recommendation:'保留名词。'}]
  const u=await open(t,b=>writeFileSync(join(b.terms,termName),JSON.stringify({candidates,divergences})))
  const {page,click,rows}=u
  await page.setViewportSize({width:1920,height:1080})
  await click('宽屏工作台')
  await u.button('退出宽屏').waitFor()
  assert.ok(await page.evaluate(()=>document.fullscreenElement?.classList.contains('dwt')))
  await checkLayout(u,1920)
  assert.ok((await page.locator('.q-pairs').boundingBox()).width>=1200)
  await click('下一页')
  assert.equal(await rows.first().locator('.q-term-number').innerText(),'21')
  await u.label('搜索术语').fill('art')
  assert.equal(await rows.count(),1)
  await click('重点分歧 1')
  await page.locator('.q-issue').click()
  await page.locator('.q-link-term').click()
  await page.locator('.q-term-detail').waitFor()
  assert.equal(await page.locator('blockquote mark').evaluate(el=>el.previousSibling.textContent),'The chart is a work of ')
  await page.getByText('保留名词。',{exact:true}).waitFor()
  await checkLayout(u,1920)
  await click('退出宽屏')
  await u.button('宽屏工作台').waitFor()
})
