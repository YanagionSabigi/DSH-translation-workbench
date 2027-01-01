// Render one offline reader view per bundled stylesheet. Inputs come from render.py.
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'

const pages=JSON.parse(readFileSync(0,'utf8'))
const origin='https://preview.invalid/'
const browser=await chromium.launch()
try{
  console.log('Chromium',browser.version())
  for(const [name,[xhtml,css]] of Object.entries(pages)){
    if(!/^epub(?:\.(?:manuscript|essays|academic))?$/.test(name))throw Error('Unexpected EPUB preset')
    const width=470
    const viewport={width,height:Math.round(width*Math.SQRT2)}
    const page=await browser.newPage({viewport,deviceScaleFactor:2,locale:'zh-CN',
      offline:true,javaScriptEnabled:false,serviceWorkers:'block'})
    await page.route('**/*',route=>{
      const url=route.request().url()
      if(url===origin+'chapter.xhtml')return route.fulfill({contentType:'application/xhtml+xml;charset=utf-8',body:xhtml})
      if(url===origin+'book.css')return route.fulfill({contentType:'text/css;charset=utf-8',body:css})
      return route.abort()
    })
    await page.goto(origin+'chapter.xhtml')
    const valid=await page.evaluate(async()=>{
      await document.fonts.ready
      return document.styleSheets.length===1&&document.querySelector('h1')?.textContent==='海潮之前'&&
        document.querySelector('h2')?.textContent==='潮线的刻度'&&document.querySelector('blockquote')&&
        document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight
    })
    if(!valid)throw Error('Missing or clipped EPUB content in '+name)
    await page.screenshot({path:name+'.png'})
    console.log(name+'.webp',viewport)
    await page.close()
  }
}finally{
  await browser.close()
}
