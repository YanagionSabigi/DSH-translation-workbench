// Optional offline acceptance. Expects local epubjs 0.3.93 and jszip 3.10.1.
import {chromium} from 'playwright'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'

const [modules,bookPath,dir]=process.argv.slice(2)
if (!dir) throw Error('usage: node tests/export/reader.mjs READER_NODE_MODULES BOOK.epub EVIDENCE_DIR')
mkdirSync(dir,{recursive:true})
const data=readFileSync(bookPath)
const report={sha256:createHash('sha256').update(data).digest('hex'),reader:'epubjs 0.3.93',cases:[]}
const browser=await chromium.launch({headless:true})
try {
  for (const width of [800,375]) {
    const page=await browser.newPage({viewport:{width,height:860},locale:'zh-CN'})
    await page.route('**/*',route=>route.request().url()==='http://localhost/' ?
      route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><style>body{margin:0}</style><main id="reader"></main>'}):route.abort())
    await page.goto('http://localhost/')
    page.on('pageerror',e=>console.error(e.message.slice(0,100)))
    await page.addScriptTag({path:resolve(modules,'jszip/dist/jszip.min.js')})
    await page.addScriptTag({path:resolve(modules,'epubjs/dist/epub.min.js')})
    const info=await page.evaluate(async ({base64,width})=>{
      window.readerBook=ePub(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)).buffer)
      const book=window.readerBook
      const fail=ms=>new Promise((_,reject)=>setTimeout(()=>reject(Error('reader timeout')),ms))
      await Promise.race([book.ready,fail(20000)])
      const rendition=window.rend=book.renderTo('reader',{width,height:860,flow:'scrolled-doc',spread:'none',manager:'default'})
      rendition.themes.fontSize(width===375?'140%':'115%')
      await Promise.race([rendition.display(),fail(10000)])
      const flatten=nodes=>nodes.flatMap(n=>[n.href,...flatten(n.subitems||[])])
      return {title:book.packaging.metadata.title,nav:flatten(book.navigation.toc),
        spine:book.spine.spineItems.map(s=>s.href)}
    },{base64:data.toString('base64'),width})
    assert.ok(info.spine.length && info.nav.length)
    const cases=[]
    const shotTables=new Set()
    const destinations=Array.from(new Set([...info.spine,...info.nav]))
    for (const [index,href] of destinations.entries()) {
      const view=await page.evaluate(async href=>{
        const wait=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
        await Promise.race([window.rend.display(href),new Promise((_,r)=>setTimeout(()=>r(Error('display timeout')),8000))])
        await wait()
        const data=window.rend.getContents()[0]
        const doc=data.document
        await doc.fonts.ready
        const imgs=[...doc.images]
        await Promise.all(imgs.map(img=>img.decode()))
        const target=href.split('#')[1]
        const all=[...doc.querySelectorAll('p, table, h1, h2, h3, figure, td, img')]
        const table=doc.querySelector('table.wide') || doc.querySelector('table.reflow') || doc.querySelector('table')
        const records=doc.querySelector('.records')
        const cell=table?.querySelector('td')
        const style=cell && doc.defaultView.getComputedStyle(cell)
        const mode=records ? 'records' : table ? table.classList.contains('wide')?'wide':table.classList.contains('reflow')?'reflow':'table' : null
        const rect=doc.documentElement.getBoundingClientRect()
        const proofs=[...doc.querySelectorAll('.page-link a')].map(a=>a.getAttribute('href'))
        const back=doc.querySelector('.facsimile a')?.getAttribute('href')
        const cut=all.filter(e=>e.scrollWidth>e.clientWidth+2 && e.clientWidth).length
        return {
          cover:doc.body.classList.contains('packaging-image')&&imgs[0]?
            [imgs[0].clientWidth,imgs[0].clientHeight,imgs[0].naturalWidth,imgs[0].naturalHeight,
              doc.defaultView.frameElement.clientHeight]:null,
          formulas:imgs.filter(img=>img.matches('.formula img,.formula-inline')).map(img=>({
            alt:img.alt,width:img.clientWidth,height:img.clientHeight,pixels:img.naturalWidth})),
          href,proofs,back,records:records?.querySelectorAll('dl').length,body:doc.body.textContent.trim().length,images:imgs.length,tables:doc.querySelectorAll('table').length,
          anchor:!target || !!doc.getElementById(decodeURIComponent(target)),
          visible:doc.body.clientWidth,overflow:doc.documentElement.scrollWidth-rect.width,cut,
          font:getComputedStyle(doc.querySelector('p')||doc.body).fontSize,
          firstTable:table?.getBoundingClientRect().top,mode,layout:style?.display,cellWidth:cell?.clientWidth,
        }
      },href)
      cases.push(view)
      if(view.cover)console.log('Cover viewport',view.cover)
      if(view.formulas.length){
        assert.ok(view.formulas.every(m=>m.width>0&&m.height>0&&m.pixels>16&&m.alt))
        if(index<info.spine.length)await page.screenshot({path:join(dir,width+'-math-'+index+'.png')})
      }
      // Include the opening body even when both cover and contents precede it.
      if(index<3) await page.screenshot({path:join(dir,width+'-'+index+'.png')})
      // A scrolled document can be taller than the viewport. Check the
      // lower edge in the actual reader instead of inferring a cropped image.
      if(view.cover&&view.cover[1]>860){
        view.coverEnd=await page.evaluate(async()=>{
          const doc=window.rend.getContents()[0].document
          const img=doc.images[0],frame=doc.defaultView.frameElement
          img.scrollIntoView({block:'end',behavior:'instant'})
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
          return Math.round(frame.getBoundingClientRect().top+img.getBoundingClientRect().bottom)
        })
        console.log('Cover bottom after scrolling',view.coverEnd)
        await page.screenshot({path:join(dir,width+'-cover-bottom-'+index+'.png')})
        assert.ok(view.coverEnd>0&&view.coverEnd<=862,'Cover bottom is not reachable')
      }
      if(view.mode && !shotTables.has(view.mode)) {
        await page.evaluate(mode=>window.rend.getContents()[0].document.querySelector(mode==='records'?'.records':mode==='table'?'table':'table.'+mode).scrollIntoView(),view.mode)
        await page.waitForTimeout(150)
        await page.screenshot({path:join(dir,width+'-'+view.mode+'.png')})
        shotTables.add(view.mode)
      }
    }
    const returns=[]
    for (const ref of cases.filter(c=>c.back)) {
      const [source,anchor]=ref.back.split('#')
      assert.ok(cases.find(c=>c.href===source)?.proofs.includes(ref.href))
      const check=await page.evaluate(async ({source,anchor})=>{
        const show=async (target)=>{
          await window.rend.display(target)
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
          return window.rend.getContents()[0].document
        }
        const original=await show(source+'#'+anchor)
        const next=original.getElementById(anchor).getAttribute('href')
        const proof=await show(next)
        const image=proof.querySelector('.facsimile img')
        await image.decode()
        const visible=image.clientWidth>20 && image.naturalWidth>20
        const returnHref=proof.querySelector('.facsimile a').getAttribute('href')
        const back=await show(returnHref)
        return {next,returnHref,visible,found:!!back.getElementById(anchor)}
      },{source,anchor})
      assert.ok(check.visible && check.found)
      returns.push(check)
    }
    if (returns.length) {
      await page.evaluate(async href=>{await window.rend.display(href)},returns[0].next)
      await page.waitForTimeout(180)
      const proofStyle=await page.evaluate(()=>{
        const doc=window.rend.getContents()[0].document
        const img=doc.querySelector('.facsimile img')
        const s=doc.defaultView.getComputedStyle(img)
        return [img.clientWidth,img.clientHeight,img.naturalWidth,img.naturalHeight,s.maxHeight,s.maxWidth,s.objectFit]
      })
      console.log('Proof viewport',proofStyle)
      await page.screenshot({path:join(dir,width+'-proof.png')})
    }
    report.cases.push({width,...info,views:cases,returns})
    console.log({width,returns:returns.length,spine:info.spine.length,links:info.nav.length,displays:cases.length,
      fonts:[...new Set(cases.map(v=>v.font))],missing:cases.filter(c=>!c.anchor).length,
      maxOverflow:Math.max(...cases.map(c=>c.overflow)),cut:cases.filter(c=>c.cut>0).length})
    await page.close()
  }
} finally {
  await browser.close()
  writeFileSync(join(dir,'reader.json'),JSON.stringify(report,null,2))
}
assert.ok(report.cases.every(c=>c.views.every(v=>!v.cover ||
  (v.cover[0]>150 && v.cover[1]>150 && v.cover[2]>100 && v.cover[3]>100 && v.cover[4]>150))),
  'A packaging image or its reading frame has collapsed')
assert.ok(report.cases.every(c=>c.views.every(v=>v.anchor && (v.body || v.images) && v.overflow<=2)))
