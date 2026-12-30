// An invented book and highlights. The test uses the isolated DSH owner
// channel, browser folder selection, a local JSON snapshot and no model.
import {prepareArchive} from './legacy-book.mjs'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {entry,evidence,withWeb} from './host/harness.mjs'

const testId='volume-'+randomUUID(),dir=join(evidence,testId)
const folder=join(dir,'archive'),work=join(folder,'work')
const images='mineru/imports/synthetic/originals/images'
mkdirSync(join(work,images),{recursive:true})
console.log('VOLUME',testId)
const png=execFileSync('python',['-E','-P','-B','-X','utf8','-c',
  "import sys;from PIL import Image;Image.new('RGB',(360,180),'#186975').save(sys.stdout.buffer,'PNG')"])
const items=[],chapters=[],notes=[]
function add(slot_path,source_text,translated_text,keep=false){
  items.push({source_text,translated_text:keep?'':translated_text,translation_status:keep?7:1,
    extra:{ainiee_pdf:{slot_path,translation_policy:keep?'preserve_source':'translate',
      source_refs:[{page:Math.ceil((items.length+1)/5)}]}}})
  return source_text
}
const title=add(['metadata','title'],'Field book','沿海观测簿')
let serial=0
const unique=n=>'潮位观测第 '+n+' 号。'
for(let i=0;i<17;i++){
  const c={id:'chapter'+i,title:add(['chapters',i,'title'],'Section '+(i+1),'第 '+(i+1)+' 章'),blocks:[]}
  chapters.push(c)
  const path=(n)=>['chapters',i,'blocks',n,'inline',0,'text']
  for(let j=0;j<(i<5?88:87);j++){
    const n=++serial
    const keep=n>1484-177
    const text=add(path(j),'Field measurement '+n+'. '+('Confirm the time and height of the tide at each station. ').repeat(8),
      unique(n)+'记录清晰。'+('同一位观测员在涨潮与退潮时各走一次木栈道，读出标尺上的水位。').repeat(7),keep)
    const inline=[{text}]
    if(n<=69){
      const index=notes.length,id='note'+index,label=String(n)
      inline.push({id:'r'+index,note:id,label})
      const foot=add(['notes',index,'blocks',0,'inline',0,'text'],'An annotation '+n+'.','站点说明 '+n+'。')
      notes.push({id,chapter:c.id,label,blocks:[{kind:'paragraph',inline:[{text:foot}]}]})
    }
    const asset=j===0?{path:images+'/map'+i+'.png',alt:'测站图'}:undefined
    if(asset)writeFileSync(join(work,asset.path),png)
    c.blocks.push({kind:asset?'figure':'paragraph',inline,asset,page:Math.ceil(n/5)})
  }
  if(i<11)c.blocks.push({kind:'formula',inline:[],asset:{page:i+1,candidate_tex:String.raw`T=\frac{${i+1}}{24}`,tex_verified:false}})
}
assert.equal(items.length,1571)
assert.equal(items.filter(x=>x.translation_status===7).length,177)
const book=JSON.stringify({metadata:{title,creator:'样书组'},chapters,notes})
const cache=JSON.stringify({files:{synthetic:{items}}},null,2)
writeFileSync(join(work,'book.json'),book)
writeFileSync(join(work,'cache.json'),cache)
writeFileSync(join(folder,'unrelated.txt'),'unrelated-file-marker')
const updated=Array.from({length:368},(_,i)=>({
  chapterUid:1,bookmarkId:'b'+i,colorStyle:i===367?4:3,type:1,range:String(i)+'-'+String(i+1),
  markText:i<268?unique(i+1):i<349?'记录清晰。':'不存在的地名'
}))
const reviews=updated.slice(0,287).map((m,i)=>({review:{chapterUid:1,range:m.range,reviewId:'r'+i,
  abstract:m.markText,content:'复核水位记录。'}}))
const annotations=JSON.stringify({schema:'weread-snapshot/1',book_id:'fixture',
  responses:{highlights:{updated},reviews:[{reviews,totalCount:287,hasMore:0}]}})
console.log('Folder bytes',Buffer.byteLength(cache),Buffer.byteLength(book))
const archive=await prepareArchive(testId,[['book.json',book],['cache.json',cache],
  ...Array.from({length:17},(_,i)=>[images+'/map'+i+'.png',png])].map(([name,data])=>({name,file:new File([data],name)})))
await withWeb({port:17379,testId},async page=>{
  const app=page.locator('.dwt:visible')
  const button=name=>app.getByRole('button',{name,exact:typeof name==='string'})
  const click=name=>button(name).click()
  const label=name=>app.getByLabel(name,{exact:true})
  const ready=async name=>{
    await button(name).or(app.getByRole('alert')).first().waitFor()
    assert.deepEqual(await app.locator('.error[role=alert]').allInnerTexts(),[])
    await button(name).waitFor()
  }
  const problem=[]
  page.on('pageerror',e=>problem.push(e.name))
  await entry(page).click()
  page.setDefaultTimeout(60000)
  try{
    const begin=Date.now()
    await app.locator('.flow-recents button').filter({hasText:archive}).first().click()
    await ready('确认源文并提取词表')
    assert.match(await app.innerText(),/17 章\s*·\s*1581 个单元/)
    assert.match(await app.innerText(),/17 张图\s*·\s*11 处公式\s*·\s*69 条注释/)
    assert.doesNotMatch(await app.innerText(),/unrelated-file-marker/)
    console.log('17 chapters, 17 illustrations, 69 notes, 11 display expressions. Reopen ms',Date.now()-begin)
    await click('确认源文并提取词表')
    await click('确认词表并锁定')
    await ready('进入阅读批注')
    assert.equal(await button('预览初译任务').count(),0)
    await click('进入阅读批注')
    await click('固定当前阅读版')
    await ready('生成阅读 EPUB')
    await click('生成阅读 EPUB')
    await ready('下载阅读 EPUB')
    const file=page.waitForEvent('download')
    await click('下载阅读 EPUB')
    await (await file).saveAs(join(dir,'volume.epub'))
    const then=Date.now()
    await label('批注 JSON').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(annotations)})
    await ready('确认导入批注')
    const preview=await app.innerText()
    assert.match(preview,/唯一定位 268\s*·\s*待确认 81\s*·\s*未找到 18/)
    assert.match(preview,/匹配想法 287 条/)
    assert.ok(await button('确认导入批注').isDisabled())
    await app.locator('.flow-check input').check()
    await click('确认导入批注')
    await ready('预览反馈审校任务')
    assert.match(await app.innerText(),/待核对 268\s*·\s*待关联 99/)
    console.log('368 synthetic marks, 287 thoughts, 268 matched, 99 to verify. Scan and import ms',Date.now()-then)
    await click('预览反馈审校任务')
    await ready('执行反馈审校')
    assert.equal(await button('执行反馈审校').isDisabled(),true)
    await click('收起任务')
    await click(/^待关联/)
    await app.getByText('1–24 / 99',{exact:true}).waitFor()
    await click('查看第 1 条意见')
    await button('核对位置').first().click()
    await button(/确认关联第/).first().click()
    await app.getByText(/待核对 269\s*·\s*待关联 98/).waitFor()
    await click('返回主页')
    await app.locator('.flow-recents button').first().click()
    await app.getByText(/待核对 269\s*·\s*待关联 98/).waitFor()
    assert.equal(readFileSync(join(work,'cache.json'),'utf8'),cache)
    assert.equal(readFileSync(join(work,'book.json'),'utf8'),book)
    await click('返回主页')
    await click('排版')
    await label('工作区文件夹').setInputFiles(folder)
    await ready('输出为 EPUB')
    await click('历史版本')
    await app.locator('.q-archive > summary').click()
    await ready('下载双语缓存')
    assert.deepEqual(problem,[])
    console.log('PASS | folder unchanged, no retranslation, review preview, manual alignment, reopen.')
  }catch(e){
    console.error((await app.innerText().catch(()=>'' )).slice(0,680),problem)
    await app.screenshot({path:join(dir,'error.png')}).catch(()=>{})
    throw e
  }
})
