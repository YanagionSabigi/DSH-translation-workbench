import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {coverPixels} from '../../packages/contracts/studio.ts'

// Use the exact packaged XHTML, CSS, font and cover bytes in a fresh browser
// tab. Do not extract arbitrary ZIP paths or allow external requests.
export async function readEpub(browser,file,l,dir,tag) {
  const fetch=String.raw`
import base64, json, zipfile, sys
with zipfile.ZipFile(sys.argv[1]) as z:
    def val(name): return base64.b64encode(z.read(name)).decode('ascii')
    entries=[n for n in z.namelist() if n.endswith('.xhtml')]
    first=next(n for n in entries if b'class="chapter"' in z.read(n))
    data={'chapter.xhtml':val(first), 'book.css':val('EPUB/book.css')}
    for name in ['Fandol.otf','cover.xhtml','assets/studio-cover.jpg']:
        if 'EPUB/'+name in z.namelist(): data[name]=val('EPUB/'+name)
    for name in z.namelist():
        if name.startswith('EPUB/assets/math-') and name.endswith('.png'):
            data[name[5:]]=val(name)
    print(json.dumps(data))
`
  const data=JSON.parse(execFileSync('python',['-E','-P','-B','-X','utf8','-c',fetch,file],
    {maxBuffer:32*1024*1024,encoding:'utf8'}))
  const types={xhtml:'application/xhtml+xml',css:'text/css',otf:'font/otf',jpg:'image/jpeg',png:'image/png'}
  const page=await browser.newPage({viewport:{width:375,height:820},locale:'zh-CN'})
  const origin='https://reader.test/'
  try{
    await page.route('**/*',route=>{
      const url=route.request().url(),name=url.slice(origin.length)
      if(!url.startsWith(origin)||!Object.hasOwn(data,name))return route.abort()
      return route.fulfill({body:Buffer.from(data[name],'base64'),contentType:types[name.split('.').at(-1)]})
    })
    await page.goto(origin+'chapter.xhtml')
    const view=await page.evaluate(async()=>{
      await document.fonts.ready
      for (const img of document.querySelectorAll('.formula img,.formula-inline')) await img.decode()
      const body=getComputedStyle(document.body)
      const block=document.querySelector('blockquote')
      const q=block&&getComputedStyle(block)
      return {family:body.fontFamily,font:parseFloat(body.fontSize),line:parseFloat(body.lineHeight),
        fonts:Array.from(document.fonts,f=>f.status),overflow:document.documentElement.scrollWidth-innerWidth,
        q:q&&[parseFloat(q.borderLeftWidth),parseFloat(q.borderRightWidth),q.backgroundColor]}
    })
    assert.ok(Math.abs(view.font-16*l.size/12)<.01)
    assert.ok(Math.abs(view.line/view.font-l.leading)<.002)
    assert.match(view.family,new RegExp({kai:'KaiTi',song:'SimSun',hei:'Microsoft YaHei',fang:'FangSong'}[l.font]))
    assert.ok(view.overflow<=1)
    if(l.embed)assert.deepEqual(view.fonts,['loaded'])
    assert.ok(view.q)
    const [left,right,bg]=view.q
    assert.equal(left>0,l.quote!=='plain')
    assert.equal(right>0,l.quote==='frame')
    assert.equal(bg!=='rgba(0, 0, 0, 0)',l.quote==='tint')
    await page.screenshot({path:join(dir,tag+'.png')})
    if(l.cover!=='none'){
      await page.goto(origin+'cover.xhtml')
      const info=await page.locator('img').evaluate(async el=>{
        await el.decode()
        return {width:el.naturalWidth,height:el.naturalHeight}
      })
      assert.deepEqual(info,coverPixels(l))
    }
    console.log('EPUB narrow reader:',tag,l.font,l.size,l.leading,l.quote,view.fonts.join(','))
  }finally{await page.close()}
}
