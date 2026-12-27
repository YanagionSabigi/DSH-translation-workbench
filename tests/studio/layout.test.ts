import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {coverPixels,cropBox, pages, builtins, profile, studioRequest} from '../../packages/contracts/studio.ts'
import {applyBook, fromText, excerpt} from '../../packages/core/rules/book.ts'

test('cover crop always fits, shares the selected page ratio, and can be panned to all four edges',()=>{
  for(const {width,height} of Object.values(pages)){
    for(const [w,h] of [[2400,1100],[800,2300],[1152,1152],[width,height],[107,92]]){
      for(const zoom of [1,1.73,4])for(const x of [0,.5,1])for(const y of [0,.5,1]){
        const r=cropBox(w,h,width,height,{x,y,zoom})
        assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=w+1e-6&&r.y+r.h<=h+1e-6)
        assert.ok(Math.abs(r.w/r.h-width/height)<1e-8)
        if(x===1)assert.ok(Math.abs(r.x+r.w-w)<1e-6)
        if(y===1)assert.ok(Math.abs(r.y+r.h-h)<1e-6)
        if(zoom===1)assert.ok(Math.abs(r.w-w)<1e-6||Math.abs(r.h-h)<1e-6)
      }
    }
  }
})
test('cover pixel targets follow trim size and custom heights do not change the print dimensions',()=>{
  const layout=builtins[0].settings.layout
  assert.deepEqual(coverPixels(layout),{width:1480,height:2100})
  assert.deepEqual(coverPixels({...layout,coverOutput:'print'}),{width:1748,height:2480})
  assert.deepEqual(coverPixels({...layout,paper:'reader',coverOutput:1920}),{width:1200,height:1920})
  for(const paper of Object.keys(pages) as Array<keyof typeof pages>) {
    for(const h of [640,2560,4800]){
      const target=coverPixels({...layout,paper,coverOutput:h})
      assert.equal(target.height,h)
      assert.ok(Math.abs(target.width-h*pages[paper].width/pages[paper].height)<=.5)
    }
  }
})
test('all presets validate, reject executable fields, malformed page sizes and unbounded parameters',()=>{
  for(const {settings} of builtins) assert.ok(profile.safeParse(settings).success)
  const p=builtins[0].settings
  for(const layout of [{paper:'../x'},{tex:'\\input{/private}'},{font:'Custom.ttf'},{leading:9},{size:0},{coverOutput:100},{coverOutput:4801},{coverOutput:1500.1}])
    assert.equal(profile.safeParse({...p,layout:{...p.layout,...layout}}).success,false)
  assert.equal(studioRequest.safeParse({type:'studio.v1',command:'read',id:randomUUID(),path:'../../file'}).success,false)
})
test('display formulas in typed copy remain literal, including multiline source punctuation',()=>{
  const input=String.raw`开头, Newton.
$$
Newton(a,b)
$$
\[
Newton(a,b)
\]
结尾, Newton.`
  const r={...builtins[0].settings.rules,people:[{source:'Newton',chinese:'牛顿',latin:'Newton',system:'latin' as const}]}
  const {book,stats}=applyBook(fromText(input,'测试',randomUUID),r)
  assert.equal(stats.replaced,2)
  const blocks=book.chapters[0].blocks
  assert.deepEqual(blocks.map(b=>b.kind),['paragraph','formula','formula','paragraph'])
  assert.equal(blocks[1].inline[0].text,'$$\nNewton(a,b)\n$$')
  assert.equal(blocks[2].inline[0].text,'\\[\nNewton(a,b)\n\\]')
})
test('image captions follow name rules while image metadata, formulas and code stay intact',()=>{
  const b=fromText('# 测试','测试',randomUUID)
  const slots=b.chapters[0].blocks
  slots.push({id:'figure',kind:'image',page:1,inline:[{text:'Newton, 1692.'},{asset:{alt:'Newton'}}]},
    {id:'formula',kind:'formula',page:1,inline:[{text:'Newton(a,b)'}]},
    {id:'plain',kind:'paragraph',page:1,inline:[{text:'Newton, 1692.',styles:['code']}]})
  const r={...builtins[0].settings.rules,people:[{source:'Newton',chinese:'牛顿',latin:'Newton',system:'latin' as const}]}
  const {book,stats}=applyBook(b,r)
  const output=book.chapters[0].blocks
  assert.equal(output[0].inline[0].text,'牛顿，1692。')
  assert.deepEqual(output[0].inline[1],slots[0].inline[1])
  assert.deepEqual(output.slice(1),slots.slice(1))
  assert.equal(stats.replaced,1)
})
test('body, headings, quote and tables use one rule snapshot, code and images are not changed',()=>{
  const raw=fromText('# Newton的手记\n\n> Newton说: "好!"\n\n## 往事\n\n正文以Newton结尾.\n\n~~~\n  Newton(a, b)\n~~~','试读',randomUUID)
  raw.chapters[0].blocks.push({id:'a',kind:'table',inline:[],page:1,
    column_labels:['Newton','时间'],rows:[['Newton','时间'],[{inline:[{text:'Newton'}]},'3.14']]})
  const source=JSON.stringify(raw)
  const r={...builtins[0].settings.rules,mode:'A' as const,people:[{source:'Newton',chinese:'牛顿',latin:'Newton',system:'latin' as const}]}
  const {book,stats}=applyBook(raw,r)
  assert.equal(JSON.stringify(raw),source)
  const c=book.chapters[0]
  assert.equal(c.title,'牛顿的手记')
  assert.equal(c.blocks[0].inline[0].text,'牛顿说：“好！”')
  assert.equal(c.blocks[0].kind,'quote')
  assert.equal(c.blocks[3].inline[0].text,'  Newton(a, b)')
  assert.deepEqual(c.blocks[4].column_labels,['牛顿','时间'])
  assert.equal(stats.replaced,5)
  assert.equal(stats.changed,5)
  assert.equal(applyBook(book,r).stats.changed,0)
  assert.ok(excerpt(book).some(x=>x.kind==='quote'&&x.text==='牛顿说：“好！”'))
})
