import {chromium} from 'playwright'
import {randomUUID} from 'node:crypto'
import {mkdirSync, mkdtempSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {library} from '../core/helpers.ts'
import {feedback} from '../../packages/contracts/index.ts'
import {readingPage} from '../../packages/ui/agents/offline.ts'

mkdirSync('.local/evidence',{recursive:true})
const out=mkdtempSync('.local/evidence/offline-feedback-')
const {db}=library()
const initial=db.init({kind:'text',project_id:randomUUID(),name:'<script>window.bad=1</script> 测试',
  paragraphs:['First <img src=x onerror="window.bad=1"> 🙂 repeat','Second repeat','Read nothing else.']})
const {project_id}=initial
const read=()=>db.open(project_id)
const write=intent=>db.write({project_id,idempotency_key:randomUUID(),...intent})
for (const [i,text] of ['第一次🙂这里重复。','第二次这里重复。','范围外的隐私文字'].entries())
  write({command:'edit',layer:'target',segment_id:initial.segments[i].segment_id,expected_version:1,text})
write({command:'create_reading',expected_revision:read().project_revision,segment_ids:initial.segments.slice(0,2).map(s=>s.segment_id)})
const packet=read().readings[0]
const html=readingPage(packet)
assert.doesNotMatch(html,/范围外|Read nothing else|[A-Z]:\\|<img src=x|<script>window/)
const file=join(out,'独立 阅读.html')
writeFileSync(file,html)
const browser=await chromium.launch({headless:true})
try{
  const context=await browser.newContext({offline:true,locale:'zh-CN',viewport:{width:1280,height:880}})
  const errors=[]
  context.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Network request')})
  const open=async()=>{
    const a=await context.newPage()
    a.on('pageerror',e=>errors.push(e.message))
    a.setDefaultTimeout(6500)
    await a.goto(pathToFileURL(file).href)
    assert.equal(await a.locator('[data-layer=target]').count(),2)
    assert.equal(await a.evaluate(()=>window.bad),undefined)
    return a
  }
  let page=await open()
  const click=name=>page.getByRole('button',{name,exact:true}).first().click()
  const range=async(a,b,from,to)=>{
    await page.evaluate(({a,b,from,to})=>{
      const blocks=document.querySelectorAll('[data-layer=target]')
      const range=new Range()
      range.setStart(blocks[a].firstChild,from)
      range.setEnd(blocks[b].firstChild,to)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
      blocks[b].dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
    },{a,b,from,to})
  }
  const save=async(label,name)=>{
    const wait=page.waitForEvent('download')
    await click(label)
    await (await wait).saveAs(join(out,name))
    return JSON.parse(readFileSync(join(out,name),'utf8'))
  }
  await page.getByLabel('读者署名',{exact:true}).fill('试读者')
  await range(0,1,3,3)
  await page.getByLabel('阅读想法',{exact:true}).fill('检查两处重复。')
  await click('加入反馈')
  await range(1,1,3,7)
  await page.getByLabel('阅读想法',{exact:true}).fill('同一句的第二处。')
  await page.getByLabel('建议替换为',{exact:true}).fill('这处重复')
  await click('加入反馈')
  const draft=await save('下载草稿','draft.json')
  assert.equal(draft.state,'draft')
  assert.ok(!feedback.safeParse(draft).success)
  await page.close()
  page=await open()
  await page.locator('input[type=file]').setInputFiles(join(out,'draft.json'))
  await page.getByText('检查两处重复。',{exact:true}).waitFor()
  for(const width of [1280,375,320]){
    await page.setViewportSize({width,height:900})
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
    await page.screenshot({path:join(out,'reader-'+width+'.png'),fullPage:true})
  }
  const f=feedback.parse(await save('下载正式反馈','feedback.json'))
  assert.equal(f.entries[0].spans[0].start,3)
  assert.equal(f.entries[0].spans[0].exact,'🙂这里重复。')
  assert.equal(f.entries[0].spans[1].exact,'第二次')
  assert.equal(f.entries[1].spans[0].exact,'这里重复')
  const result=write({command:'import_feedback',feedback:f})
  assert.deepEqual(write({command:'import_feedback',feedback:f}),result)
  assert.equal(read().annotations.length,2)
  assert.equal(read().proposals.length,0)
  assert.deepEqual(await save('下载正式反馈','feedback-again.json'),f)
  const longer=join(out,'six-readable.html')
  writeFileSync(longer,readingPage({...packet,rows:Array.from({length:6},(_,i)=>({
    ...packet.rows[0],number:i+1,segment_id:randomUUID()}))}))
  await page.goto(pathToFileURL(longer).href)
  await page.getByLabel('读者署名',{exact:true}).fill('试读者')
  await range(0,5,0,3)
  assert.match(await page.locator('#message').innerText(),/最多跨 5 段/)
  assert.equal(await page.getByRole('button',{name:'加入反馈'}).isDisabled(),true)
  await range(0,4,0,3)
  await page.getByLabel('阅读想法',{exact:true}).fill('五段。')
  await click('加入反馈')
  const valid=feedback.parse(await save('下载正式反馈','five-valid.json'))
  assert.equal(valid.entries[0].spans.length,5)
  assert.deepEqual(errors,[])
  console.log('file:// offline reading, Unicode and cross-paragraph selection, restore, duplicate submission and scope passed',out)
}finally{await browser.close()}
