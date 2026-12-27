import {test,type TestContext} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {crc32,deflateSync} from 'node:zlib'
import type {VisualOperation,VisualState} from '../../packages/contracts/visual-review.ts'
import {project} from './review-fixture.ts'
import {checkVector} from '../../packages/core/flow/visual-vector.ts'
import {receiveVisual,type StoredRound} from '../../packages/core/flow/visual-files.ts'
import {visualInventory} from '../../packages/core/flow/visual-inventory.ts'
import {readStructure,visitBook,visitMarkdown} from '../../packages/core/flow/visual-document.ts'
import {fingerprint} from '../../packages/core/state.ts'

function pixel(color:number){
  function chunk(name:string,content:Buffer){
    const data=Buffer.concat([Buffer.from(name),content])
    const size=Buffer.alloc(4),crc=Buffer.alloc(4)
    size.writeUInt32BE(content.length);crc.writeUInt32BE(crc32(data))
    return Buffer.concat([size,data,crc])
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.from('00000001000000010802000000','hex')),
    chunk('IDAT',deflateSync(Buffer.from([0,color,20,30]))),chunk('IEND',Buffer.alloc(0))])
}

function chartSVG(x:number){
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120">'+
    '<path d="M0 100 L'+x+' 12" fill="none" stroke="#175264"/><text x="55" y="111">时间（时）</text></svg>'
}
function htmlChart(dir:string,id:string,x:number){
  writeFileSync(join(dir,'重绘',id+'.html'),'<meta charset="utf-8">\n'+chartSVG(x))
}
const tikz=String.raw`\documentclass[tikz]{standalone}
\begin{document}
\begin{tikzpicture}\draw (0,0) -- (1.6,1);\end{tikzpicture}
\end{document}`
const sha=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
const json=(path:string)=>JSON.parse(readFileSync(path,'utf8'))
async function book(t:TestContext){
  const p=await project(t)
  const dir=join(p.chat,'第1版')
  mkdirSync(join(dir,'media'),{recursive:true})
  const file=join(dir,'book.json'),original=join(dir,'media','chart.png')
  writeFileSync(original,pixel(100))
  writeFileSync(join(dir,'media','dirt.png'),pixel(120))
  const data={metadata:{title:'灯塔'},chapters:[{id:'c1',title:'近海',first_page:5,blocks:[
    {kind:'image',page:5,asset:{path:'media/dirt.png',alt:'页眉花纹'}},
    {kind:'figure',page:6,asset:{path:'media/chart.png',alt:'Tide chart'},inline:[{text:'Fig 1. Tide'}]},
    {kind:'formula',page:7,inline:[{text:'\\[\\mathtt{a+b}\\]'}]},
    {kind:'paragraph',page:8,inline:[{text:'先算 $x$，价格 $10。再算 $x$。'}]},
    {kind:'table',page:9,rows:[['$m$',{inline:[{text:'$z$'}]}]]},
  ]}],notes:[{id:'n1',chapter:'c1',label:'1',blocks:[{kind:'paragraph',inline:[{text:'$k$'}]}]}]}
  writeFileSync(file,JSON.stringify(data))
  const sources=()=>p.send({command:'visual_sources'}).items
  const key=sources().find(row=>row.name==='book.json'&&row.path.endsWith('第1版/book.json'))!.key
  const run=(operation:VisualOperation):VisualState=>p.send({command:'visual',key,operation})
  const open=()=>run({kind:'open'})
  return {...p,dir,file,original,data,sources,key,run,open}
}

test('formula replacements never consume a separate label, note, image or adjacent text',()=>{
  for(const inline of [[{text:'公式（1）'},{note:'n1'}],[{note:'n1'}],[{asset:{path:'media/label.png'}}],[{text:'说明'}]]){
    const block={kind:'formula',asset:{math_source:'x+1'},inline}
    const data=readStructure({metadata:{title:'灯塔'},chapters:[{id:'c',title:'',blocks:[block]}]})
    const original=structuredClone(block)
    assert.throws(()=>visitBook(data,()=>({tex:'x+2'})),/题注|复合|附属/)
    assert.deepEqual(block,original)
  }
  const part={text:'独立说明',asset:{math_source:'x'}}
  const data=readStructure({metadata:{title:'灯塔'},chapters:[{id:'c',title:'',blocks:[{kind:'paragraph',inline:[part]}]}]})
  assert.throws(()=>visitBook(data,()=>({tex:'y'})),/复合|附属/)
  assert.equal(part.text,'独立说明')
})

test('revisiting a multiline single-dollar expression keeps it in display mode',()=>{
  for(const newline of ['\n','\r\n']){
    const shown:boolean[]=[]
    const source=['$','x','$'].join(newline)
    const output=visitMarkdown(source,()=>({tex:'z'}))
    visitMarkdown(output,row=>{shown.push(row.display);return undefined})
    assert.deepEqual(shown,[true])
    assert.equal(output,source.replace('x','z'))
  }
})

test('only approved redrawn vectors can confer review status on a mixed manuscript',async t=>{
  const p=await book(t)
  const file=join(p.dir,'带图.md')
  writeFileSync(join(p.dir,'media','raw.svg'),chartSVG(65))
  writeFileSync(file,'![原图](media/raw.svg)\n![重绘](media/chart.png)\n$x$')
  const key=p.sources().find(r=>r.name==='带图.md')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const initial=run({kind:'open'}),[,chart,math]=initial.rows
  const edit=run({kind:'mark',token:initial.token,id:math.id,choice:{mode:'edit',syntax:'tex',expression:'y'}})
  const saved=run({kind:'publish',token:edit.token})
  assert.equal(p.layout(saved.published!.file!.key).reviewedVectors,undefined)
  const waiting=run({kind:'request',token:saved.token,items:[{id:chart.id,note:''}]})
  const dir=join(p.cwd,waiting.current!.directory)
  htmlChart(dir,chart.id,140)
  writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:waiting.current!.requestId,
    items:[{kind:'image',id:chart.id,drawing:'html',caption:'图二',reason:'重绘'}]}))
  const compare=run({kind:'receive',token:waiting.token})
  const approved=run({kind:'decide',token:compare.token,id:chart.id,vote:'approve'})
  const published=run({kind:'publish',token:approved.token}).published!
  const layout=p.layout(published.file!.key)
  assert.equal(layout.reviewedVectors,true)
  assert.equal(layout.reviewedVectorManifest,sha(readFileSync(join(p.cwd,published.directory,'图文决定.json'))))
  writeFileSync(join(p.cwd,published.file!.path),'outside')
  const updated=p.sources().find(r=>r.path===published.file!.path)!
  assert.throws(()=>p.layout(updated.key),/变化|核对/)
})

test('a failed SQLite commit never exposes an unregistered visual draft, retry exposes just one',async t=>{
  const p=await book(t),start=p.open()
  const changed=p.run({kind:'mark',token:start.token,id:start.rows[0].id,choice:{mode:'omit'}})
  const db=new DatabaseSync(join(p.cwd,'..','store','publication.sqlite'))
  t.after(()=>db.close())
  db.exec("CREATE TRIGGER reject_visual BEFORE INSERT ON visual_history BEGIN SELECT RAISE(ABORT, 'fixture'); END")
  const op={kind:'publish',token:changed.token} as const
  const copies=()=>p.sources().filter(f=>f.path.includes('/图文修订-'))
  assert.throws(()=>p.run(op),/文件|原稿/)
  assert.equal(copies().length,0)
  assert.equal(p.open().published,undefined)
  db.exec('DROP TRIGGER reject_visual')
  const saved=p.run(op)
  assert.deepEqual(copies().map(f=>f.key),[saved.published!.file!.key])
  assert.deepEqual(p.run(op).published,saved.published)
  // Simulate interruption after DB commit and before the marker is cleared.
  const marker=join(p.cwd,saved.published!.directory,'.图文待登记')
  const {registration}=JSON.parse(String(db.prepare('SELECT data FROM visual_outputs').get()!.data))
  writeFileSync(marker,registration,{flag:'wx'})
  assert.equal(copies().length,0)
  await p.resume()
  assert.deepEqual(p.open().published,saved.published)
  assert.equal(existsSync(marker),false)
  assert.deepEqual(copies().map(f=>f.key),[saved.published!.file!.key])
  // A transferred project may contain only a chat edition. Do not discover
  // an unfinished copy as the project's initial book in a different profile.
  const partial=join(p.cwd,'翻译项目','临时孤本','工作文件','会话稿','图文修订-测试')
  mkdirSync(partial,{recursive:true})
  writeFileSync(join(partial,'book.json'),JSON.stringify(p.data))
  writeFileSync(join(partial,'.图文待登记'),registration)
  assert.ok(!p.index().some(v=>v.title==='临时孤本'))
})

test('composite math can be kept but is blocked before any manual or AI replacement',async t=>{
  const p=await book(t)
  const structure=json(p.file)
  structure.chapters[0].blocks[2]={kind:'formula',asset:{math_source:'x'},inline:[{text:'（1）'},{note:'n1'}]}
  const path=join(p.dir,'结构稿.json')
  writeFileSync(path,JSON.stringify(structure))
  const key=p.sources().find(f=>f.name==='结构稿.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'open'}),row=start.rows[2],{id}=row
  assert.ok(row.suspect&&row.editIssue)
  assert.throws(()=>run({kind:'mark',token:start.token,id,choice:{mode:'edit',syntax:'tex',expression:'z'}}),/复合公式/)
  assert.throws(()=>run({kind:'request',token:start.token,items:[{id,note:''}]}),/复合公式/)
  const kept=run({kind:'mark',token:start.token,id,choice:{mode:'keep'}})
  const changed=run({kind:'mark',token:kept.token,id:start.rows[3].id,choice:{mode:'edit',syntax:'tex',expression:'z'}})
  const saved=run({kind:'publish',token:changed.token})
  const output=json(join(p.cwd,saved.published!.file!.path))
  assert.deepEqual(output.chapters[0].blocks[2],structure.chapters[0].blocks[2])
})

test('an explicit keep on a caption formula conflicts with replacing or omitting the figure',async t=>{
  const p=await book(t),doc=json(p.file)
  doc.chapters[0].blocks[1].inline=[{text:'Plot $x$'}]
  const file=join(p.dir,'结构稿.json')
  writeFileSync(file,JSON.stringify(doc))
  const key=p.sources().find(f=>f.name==='结构稿.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'open'}),[,chart,formula]=start.rows
  const kept=run({kind:'mark',token:start.token,id:formula.id,choice:{mode:'keep'}})
  const omit=run({kind:'mark',token:kept.token,id:chart.id,choice:{mode:'omit'}})
  assert.throws(()=>run({kind:'publish',token:omit.token}),/图注/)
  const reset=run({kind:'mark',token:omit.token,id:chart.id,choice:null})
  const waiting=run({kind:'request',token:reset.token,items:[{id:chart.id,note:''}]})
  const dir=join(p.cwd,waiting.current!.directory)
  htmlChart(dir,chart.id,140)
  writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:waiting.current!.requestId,
    items:[{kind:'image',id:chart.id,drawing:'html',caption:'Plot y',reason:'重绘'}]}))
  const compare=run({kind:'receive',token:waiting.token})
  const accepted=run({kind:'decide',token:compare.token,id:chart.id,vote:'approve'})
  assert.throws(()=>run({kind:'publish',token:accepted.token}),/图注/)
  assert.equal(run({kind:'open'}).choices[formula.id].mode,'keep')
  assert.deepEqual(json(file),doc)
  const cleared=run({kind:'mark',token:accepted.token,id:formula.id,choice:null})
  const result=run({kind:'publish',token:cleared.token})
  assert.equal(json(join(p.cwd,result.published!.file!.path)).chapters[0].blocks[1].inline[0].text,'Plot y')
})

test('an unchanged formula image in a caption can be copied with an approved drawing',async t=>{
  const p=await book(t),doc=json(p.file)
  const label='Fig 1. Tide'
  doc.chapters[0].blocks[1].inline=[{text:label},{asset:{path:'media/dirt.png',math_source:'x'}}]
  const file=join(p.dir,'结构稿.json')
  writeFileSync(file,JSON.stringify(doc))
  const key=p.sources().find(f=>f.name==='结构稿.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'open'}),[,chart,formula]=start.rows
  const waiting=run({kind:'request',token:start.token,items:[{id:chart.id,note:''}]})
  const dir=join(p.cwd,waiting.current!.directory)
  htmlChart(dir,chart.id,140)
  writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:waiting.current!.requestId,
    items:[{kind:'image',id:chart.id,drawing:'html',caption:label,reason:'重绘主图'}]}))
  const compare=run({kind:'receive',token:waiting.token})
  const accepted=run({kind:'decide',token:compare.token,id:chart.id,vote:'approve'})
  const published=run({kind:'publish',token:accepted.token}).published!.file!
  const output=join(p.cwd,published.path),figure=json(output).chapters[0].blocks[1]
  assert.match(figure.asset.path,/\.svg$/)
  assert.equal(figure.inline[0].text,label)
  assert.equal(figure.inline[1].asset.math_source,'x')
  assert.deepEqual(readFileSync(join(dirname(output),figure.inline[1].asset.path)),pixel(120))
  const reopened=p.send({command:'visual',key:published.key,operation:{kind:'open'}})
  assert.ok(reopened.rows.some(row=>row.id===formula.id&&row.quote==='x'&&!row.missing))
  assert.deepEqual(json(file),doc)
})

test('edited caption formulas refresh their mirrors and cannot diverge from an approved caption',()=>{
  const original='Plot $x$',target='Plot $z$'
  const make=(alt=original)=>readStructure({metadata:{title:'海潮'},chapters:[{id:'c',title:'',blocks:[
    {kind:'figure',caption:original,image_caption:original,inline:[{text:original}],asset:{alt,path:'media/plot.png'}},
  ]}]})
  const data=make()
  visitBook(data,row=>row.kind==='formula'?{tex:'z'}:undefined)
  const block=data.chapters[0].blocks[0]
  assert.equal(block.inline[0].text,target)
  assert.equal(block.asset?.alt,target)
  assert.equal(Reflect.get(block,'caption'),target)
  assert.equal(Reflect.get(block,'image_caption'),target)
  const other=make('潮位折线图')
  visitBook(other,row=>row.kind==='formula'?{tex:'z'}:undefined)
  assert.equal(other.chapters[0].blocks[0].asset?.alt,'潮位折线图')
  assert.throws(()=>visitBook(make(),row=>row.kind==='image'?{caption:original}:{tex:'z'}),/图注/)
  assert.doesNotThrow(()=>visitBook(make(),row=>row.kind==='image'?{caption:original}:{keep:true}))
})

test('compound formula attachments travel with the copy and the chapter title stays in sync',async t=>{
  const p=await book(t),doc=json(p.file),chapter=doc.chapters[0]
  chapter.title='Chapter $x$'
  chapter.title_inline=[{text:'Chapter '},{text:'$x$'}]
  chapter.blocks[2]={kind:'formula',asset:{math_source:'x'},inline:[{asset:{path:'media/chart.png'}}]}
  writeFileSync(join(p.dir,'结构稿.json'),JSON.stringify(doc))
  const key=p.sources().find(f=>f.name==='结构稿.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'open'})
  assert.equal(start.rows.filter(r=>r.kind==='image').length,3)
  assert.equal(start.rows[4].quote,'x')
  const keep=run({kind:'mark',token:start.token,id:start.rows[3].id,choice:{mode:'keep'}})
  const change=run({kind:'mark',token:keep.token,id:start.rows[0].id,choice:{mode:'edit',syntax:'tex',expression:'z'}})
  const copy=run({kind:'publish',token:change.token}).published!.file!
  const path=join(p.cwd,copy.path),out=json(path).chapters[0]
  assert.equal(out.title,'Chapter $z$')
  assert.equal(out.title_inline[1].text,'$z$')
  const image=out.blocks[2].inline[0].asset
  assert.equal(image.sha256,sha(pixel(100)))
  assert.deepEqual(readFileSync(join(dirname(path),image.path)),pixel(100))
  writeFileSync(join(dirname(path),image.path),pixel(1))
  assert.throws(()=>p.layout(copy.key),/变化/)
})

test('an older composite candidate can be explicitly kept after a redo without losing other choices',async t=>{
  const p=await book(t),doc=json(p.file)
  doc.chapters[0].blocks[2]={kind:'formula',asset:{math_source:'x'},inline:[{note:'n1'}]}
  writeFileSync(join(p.dir,'结构稿.json'),JSON.stringify(doc))
  const key=p.sources().find(f=>f.name==='结构稿.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'open'}),[image,,formula,other]=start.rows
  const saved=run({kind:'mark',token:start.token,id:image.id,choice:{mode:'omit'}})
  const db=new DatabaseSync(join(p.cwd,'..','store','publication.sqlite'))
  const row=db.prepare('SELECT scope,state FROM visual_reviews').get()!
  const candidate={kind:'formula',syntax:'tex',expression:'z',tex:'z',reason:'旧答复'}
  const current={number:1,requestId:'legacy',status:'compare',items:[
    {id:formula.id,candidate,note:'',vote:'redo',feedback:'重写'},{id:other.id,candidate,note:''}]}
  db.prepare('UPDATE visual_reviews SET state=? WHERE scope=?')
    .run(JSON.stringify({...JSON.parse(String(row.state)),number:1,current}),row.scope)
  db.close()
  await p.resume()
  const active=run({kind:'open'})
  assert.equal(active.token,saved.token)
  assert.equal(active.current!.items[0].vote,'redo')
  const op={kind:'mark',token:active.token,id:formula.id,choice:{mode:'keep'}} as const
  const kept=run(op)
  assert.deepEqual(run(op),kept)
  assert.equal(kept.current!.items[0].vote,'keep')
  assert.equal(kept.choices[image.id].mode,'omit')
  assert.throws(()=>run({kind:'publish',token:kept.token}),/完成/)
  const accepted=run({kind:'decide',token:kept.token,id:other.id,vote:'approve'})
  const copy=run({kind:'publish',token:accepted.token}).published!.file!
  const blocks=json(join(p.cwd,copy.path)).chapters[0].blocks
  assert.deepEqual(blocks[1],doc.chapters[0].blocks[2])
  assert.match(blocks[2].inline[0].text,/先算 \$z\$/)
})

test('visual inventory covers captions, repeated occurrences, cell and note formulas, durable exclusion and Typst edits',async t=>{
  const p=await book(t)
  const initial=p.open()
  assert.equal(initial.coverage,'structure')
  assert.deepEqual(initial.rows.map(r=>r.kind),['image','image',...Array(6).fill('formula')])
  const [dirt,chart,formula,x1,x2]=initial.rows
  assert.equal(new Set(initial.rows.map(r=>r.id)).size,initial.rows.length)
  assert.equal(dirt.suspect,true)
  assert.match(dirt.reason,/页眉/)
  assert.equal(chart.caption,'Fig 1. Tide')
  assert.equal(formula.suspect,true)
  assert.equal(x1.quote,'x')
  assert.notEqual(x1.id,x2.id)
  assert.equal(x2.display,false)
  assert.equal(initial.rows.at(-1)?.page,null)
  const read=p.send({command:'read',key:chart.original!.key,offset:0})
  assert.deepEqual(Buffer.from(read.data,'base64'),pixel(100))
  const omit={kind:'mark',token:initial.token,id:dirt.id,choice:{mode:'omit'}} as const
  const after=p.run(omit)
  assert.equal(p.run(omit).token,after.token)
  assert.throws(()=>p.run({...omit,choice:{mode:'keep'}}),/变化|刷新|过期/)
  assert.throws(()=>p.run({...omit,token:after.token,id:x1.id}),/图片/)
  assert.throws(()=>p.run({kind:'mark',token:after.token,id:x1.id,choice:{mode:'edit',syntax:'typst',expression:'#read("a")'}}),/Typst/)
  const manual=p.run({kind:'mark',token:after.token,id:x2.id,choice:{mode:'edit',syntax:'typst',expression:'frac(a,b)'}})
  await p.resume()
  assert.deepEqual(p.open().choices,manual.choices)
  const save={kind:'publish',token:manual.token} as const
  const saved=p.run(save)
  assert.deepEqual(p.run(save).published,saved.published)
  assert.ok(saved.published?.file)
  const output=join(p.cwd,saved.published.file.path),revised=json(output)
  const blocks=revised.chapters[0].blocks
  assert.equal(blocks.length,4)
  assert.equal(blocks[0].inline[0].text,'Fig 1. Tide')
  assert.deepEqual(readFileSync(join(output,'..',blocks[0].asset.path)),pixel(100))
  assert.equal(blocks[2].inline[0].text,'先算 $x$，价格 $10。再算 $\\frac{a}{b}$。')
  assert.deepEqual(json(p.file),p.data)
  assert.deepEqual(readFileSync(join(output,'..','原图',dirt.id+'.png')),pixel(120))
  assert.ok(p.sources().some(row=>row.key===saved.published?.file?.key))
})

test('request and comparison are exact, redo includes only rejected rows, publication copies the approved bytes and the original',async t=>{
  const p=await book(t)
  const initial=p.open(),[,chart,formula]=initial.rows
  const request={kind:'request',token:initial.token,items:[{id:chart.id,note:'用黑白线型'},{id:formula.id,note:''}]} as const
  const waiting=p.run({...request,items:[...request.items]})
  assert.equal(waiting.current?.status,'waiting')
  const first=waiting.current!
  assert.match(first.prompt,/翻译/)
  assert.match(first.prompt,/重绘/)
  assert.match(first.prompt,/HTML.*SVG/)
  assert.match(first.prompt,/TeX.*TikZ/)
  assert.match(first.prompt,/禁止调用.*生图模型/)
  assert.doesNotMatch(first.prompt,/重绘\/<id>\.png/)
  assert.match(first.prompt,/重绘\/<id>\.html/)
  assert.match(first.prompt,/重绘\/<id>\.tex/)
  assert.match(first.prompt,/重绘\/<id>\.svg/)
  const dir=join(p.cwd,first.directory),task=json(join(dir,'本轮任务.json'))
  assert.equal(task.items.length,2)
  assert.equal(task.items[0].note,'用黑白线型')
  assert.deepEqual(readFileSync(join(dir,'原图',chart.id+'.png')),pixel(100))
  assert.equal(task.drawing,'svg-v1')
  const image={kind:'image',id:chart.id,drawing:'html',caption:'图 1　潮汐',reason:'翻译图例'}
  const math={kind:'formula',id:formula.id,syntax:'tex',expression:'a+b',reason:'恢复数学字体'}
  const receive={kind:'receive',token:waiting.token} as const
  const respond=(items:unknown[],request_id=task.request_id)=>writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id,items}))
  respond([image])
  assert.throws(()=>p.run(receive),/一一|齐|完整/)
  respond([image,math],'00000000-0000-4000-8000-000000000000')
  assert.throws(()=>p.run(receive),/轮|请求/)
  respond([image,{...math,approved:true}])
  assert.throws(()=>p.run(receive))
  respond([image,math])
  const png=join(dir,'重绘',chart.id+'.png')
  writeFileSync(png,pixel(140))
  assert.throws(()=>p.run(receive),/HTML|html|矢量/)
  respond([{...image,drawing:undefined},math])
  assert.throws(()=>p.run(receive),/drawing|矢量|图片/)
  respond([image,math])
  htmlChart(dir,chart.id,140)
  const ready=p.run(receive)
  assert.equal(ready.current?.status,'compare')
  assert.deepEqual(ready.current?.items.map(r=>r.id),[chart.id,formula.id])
  await p.resume()
  const approve={kind:'decide',token:ready.token,id:formula.id,vote:'approve'} as const
  const approved=p.run(approve)
  assert.throws(()=>p.run({kind:'retry',token:approved.token}),/完成|决定/)
  assert.throws(()=>p.run({kind:'decide',token:approved.token,id:chart.id,vote:'redo',note:'  '}),/建议|意见/)
  const redo=p.run({kind:'decide',token:approved.token,id:chart.id,vote:'redo',note:'横轴时间标成中文'})
  assert.throws(()=>p.run({kind:'publish',token:redo.token}),/打回|待|完成/)
  const again=p.run({kind:'retry',token:redo.token})
  assert.deepEqual(again.current?.items.map(r=>r.id),[chart.id])
  assert.equal(again.current?.number,2)
  const dir2=join(p.cwd,again.current!.directory),newTask=json(join(dir2,'本轮任务.json'))
  assert.equal(newTask.items[0].note,'横轴时间标成中文')
  assert.equal(newTask.items.length,1)
  assert.deepEqual(readFileSync(join(dir2,'原图',chart.id+'.png')),pixel(100))
  assert.match(again.current!.prompt,/禁止调用.*生图模型/)
  assert.match(again.current!.prompt,/上一版.*源码/)
  assert.equal(readFileSync(join(dir2,'上一版',chart.id+'.svg'),'utf8'),chartSVG(140))
  assert.equal(newTask.items[0].previous.source,'上一版/'+chart.id+'.html')
  assert.ok(readFileSync(join(dir2,newTask.items[0].previous.source),'utf8').includes(chartSVG(140)))
  writeFileSync(join(dir2,'重绘',chart.id+'.tex'),tikz)
  writeFileSync(join(dir2,'重绘',chart.id+'.svg'),chartSVG(160))
  writeFileSync(join(dir2,'图文答复.json'),JSON.stringify({request_id:newTask.request_id,items:[{...image,drawing:'tex',caption:'图 1　潮汐变化'}]}))
  const check=p.run({kind:'receive',token:again.token})
  assert.equal(check.current?.items.length,1)
  const final=p.run({kind:'decide',token:check.token,id:chart.id,vote:'approve'})
  assert.equal(final.choices[formula.id].mode,'accepted')
  assert.equal(final.choices[chart.id].mode,'accepted')
  writeFileSync(join(dir2,'重绘',chart.id+'.svg'),chartSVG(190))
  writeFileSync(join(dir2,'重绘',chart.id+'.tex'),'modified')
  const done=p.run({kind:'publish',token:final.token})
  const output=join(p.cwd,done.published!.file!.path),blocks=json(output).chapters[0].blocks
  assert.equal(blocks[1].inline[0].text,'图 1　潮汐变化')
  assert.equal(blocks[1].asset.sha256,sha(Buffer.from(chartSVG(160))))
  assert.equal(blocks[1].asset.path,'media/'+chart.id+'.svg')
  assert.equal(readFileSync(join(output,'..',blocks[1].asset.path),'utf8'),chartSVG(160))
  assert.equal(readFileSync(join(output,'..','源码',chart.id+'.tex'),'utf8'),tikz)
  const reopened=p.send({command:'visual',key:done.published!.file!.key,operation:{kind:'open'}})
  assert.equal(reopened.rows[1].original?.name,chart.id+'.svg')
  assert.equal(reopened.rows[1].missing,false)
  assert.ok(!p.send({command:'visual_sources'}).items.some(x=>x.path.includes('/源码/')))
  assert.equal(p.layout(done.published!.file!.key).basis,done.published!.file!.path)
  assert.equal(p.layout(done.published!.file!.key).reviewedVectors,true)
  writeFileSync(join(output,'..','源码',chart.id+'.tex'),'changed')
  assert.throws(()=>p.layout(done.published!.file!.key),/变化|核对/)
  assert.equal(blocks[2].inline[0].text,'\\[a+b\\]')
  assert.deepEqual(readFileSync(p.original),pixel(100))
  assert.deepEqual(json(p.file),p.data)
  assert.deepEqual(readFileSync(join(output,'..','原图',chart.id+'.png')),pixel(100))
})

test('reject stale media, duplicate selections, cancelled answers and out-of-scope evidence',async t=>{
  const p=await book(t)
  const first=p.open(),item={id:first.rows[1].id,note:''}
  assert.throws(()=>p.run({kind:'request',token:first.token,items:[item,item]}),/重复/)
  const active=p.run({kind:'request',token:first.token,items:[item]})
  const cancelled=p.run({kind:'cancel',token:active.token})
  assert.equal(cancelled.current,undefined)
  assert.throws(()=>p.run({kind:'receive',token:active.token}))
  writeFileSync(p.original,pixel(80))
  assert.throws(()=>p.run({kind:'request',token:cancelled.token,items:[item]}),/刷新|过期|变化/)
  const file=join(p.dir,'核查清单.json')
  const row={kind:'image',page:8,quote:'Chart',caption:'图 2',reason:'有污渍',suspect:true}
  writeFileSync(file,JSON.stringify({inventory:'suspects',items:[{...row,id:'one'},{...row,id:'bad'},
    {...row,id:'BAD'},{...row,id:'../../elsewhere'}]}))
  const key=p.sources().find(row=>row.group==='issues')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const list=run({kind:'open'})
  assert.equal(list.coverage,'suspects')
  assert.equal(list.skipped,3)
  assert.deepEqual(list.rows.map(r=>r.id),['one'])
  assert.equal(list.rows[0].original,undefined)
  assert.throws(()=>run({kind:'request',token:list.token,items:[{id:'one',note:''}]}),/原图|证据/)
  assert.ok(existsSync(file))
})

test('Markdown preserves line endings, code and nearby math, and blocks unrelated image paths',async t=>{
  const p=await book(t)
  const file=join(p.dir,'对照.md'),tick=String.fromCharCode(96)
  const text=['# 实验','![图一](media/chart.png)','正文 $a$ 与 $b$。',tick+'$x$'+tick,
    '~~~tex','$$x$$','![示例](media/chart.png)','~~~','![越界](../../media/other.png)'].join('\r\n')
  writeFileSync(file,text)
  const key=p.sources().find(i=>i.name==='对照.md')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const initial=run({kind:'open'})
  assert.equal(initial.coverage,'markdown')
  assert.deepEqual(initial.rows.map(r=>r.quote),['图一','a','b','越界'])
  assert.equal(initial.rows[3].original,undefined)
  assert.equal(initial.rows[3].missing,true)
  const edit=run({kind:'mark',id:initial.rows[1].id,token:initial.token,choice:{mode:'edit',syntax:'tex',expression:'x_0'}})
  assert.throws(()=>run({kind:'publish',token:edit.token}),/原图/)
  const omit=run({kind:'mark',id:initial.rows[3].id,token:edit.token,choice:{mode:'omit'}})
  const output=run({kind:'publish',token:omit.token}).published!.file!
  const compiled=readFileSync(join(p.cwd,output.path),'utf8')
  assert.equal(compiled,text.replace('chart.png','img-0001.png').replace('$a$','$x_0$').replace('![越界](../../media/other.png)',''))
  assert.equal(readFileSync(file,'utf8'),text)
})

test('a saved translation keeps its target prose on export and rejects a damaged snapshot',async t=>{
  const p=await project(t,'The tide rose. $x$')
  const cache=join(p.work,'cache.json'),source=json(cache)
  const unit=source.items.find((u:{source:string})=>u.source.includes('tide'))
  unit.target='潮水上涨。$x$'
  unit.status='edited'
  unit.targetVersion=2
  const {checksum,...body}=source
  source.checksum=fingerprint(body)
  writeFileSync(cache,JSON.stringify(source))
  const run=(operation:VisualOperation)=>{
    const key=p.send({command:'visual_sources'}).items.find(v=>v.name==='cache.json')!.key
    return p.send({command:'visual',key,operation})
  }
  const initial=run({kind:'open'})
  assert.equal(initial.rows.length,1)
  const changed=run({kind:'mark',token:initial.token,id:initial.rows[0].id,choice:{mode:'edit',syntax:'tex',expression:'h_1'}})
  const output=run({kind:'publish',token:changed.token}).published!.file!
  assert.match(readFileSync(join(p.cwd,output.path),'utf8'),/潮水上涨。\$h_1\$/)
  assert.deepEqual(json(cache),source)
  writeFileSync(cache,JSON.stringify({...source,checksum:'0'.repeat(64)}))
  assert.throws(()=>run({kind:'open'}),/快照校验/)
})

test('only a checklist is available: evidence and decisions are exported, never reported as a bound manuscript',async t=>{
  const p=await book(t)
  const proof=join(p.dir,'证据')
  mkdirSync(proof)
  writeFileSync(join(proof,'ex1.png'),pixel(55))
  writeFileSync(join(p.dir,'核查清单.json'),JSON.stringify({inventory:'all',items:[
    {id:'ex1',kind:'image',page:6,reason:'页脚',caption:'',suspect:true},
    {id:'ex2',kind:'formula',page:9,quote:'x',reason:'',suspect:false},
  ]}))
  const key=p.sources().find(i=>i.group==='issues')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const first=run({kind:'open'})
  assert.equal(first.coverage,'all')
  const decision=run({kind:'mark',token:first.token,id:'ex1',choice:{mode:'omit'}})
  const result=run({kind:'publish',token:decision.token}).published!
  assert.equal(result.file,undefined)
  assert.match(result.prompt!,/图文决定.json/)
  const folder=join(p.cwd,result.directory)
  assert.deepEqual(readFileSync(join(folder,'原图','ex1.png')),pixel(55))
  assert.equal(json(join(folder,'图文决定.json')).decisions.length,1)
  assert.deepEqual(json(p.file),p.data)
})

test('candidate tampering after approval prevents publication, independently of changes to the chat file',async t=>{
  const p=await book(t)
  const start=p.open(),row=start.rows[1]
  const request=p.run({kind:'request',token:start.token,items:[{id:row.id,note:''}]})
  const round=request.current!,base=join(p.cwd,round.directory)
  htmlChart(base,row.id,95)
  const reply={request_id:round.requestId,items:[{kind:'image',id:row.id,drawing:'html',caption:'图一',reason:'译出图注'}]}
  writeFileSync(join(base,'图文答复.json'),JSON.stringify(reply))
  const compare=p.run({kind:'receive',token:request.token})
  const candidate=compare.current!.items[0].candidate
  assert.ok(candidate?.kind==='image')
  const final=p.run({kind:'decide',token:compare.token,id:row.id,vote:'approve'})
  writeFileSync(join(p.cwd,candidate.image.path),pixel(88))
  assert.throws(()=>p.run({kind:'publish',token:final.token}),/图片|变化/)
  assert.deepEqual(json(p.file),p.data)
  assert.equal(p.open().published,undefined)
})

test('a changed published copy is not silently reused, and a user may regenerate it without replacing anything',async t=>{
  const p=await book(t)
  const start=p.open()
  const changed=p.run({kind:'mark',token:start.token,id:start.rows[0].id,choice:{mode:'omit'}})
  const saved=p.run({kind:'publish',token:changed.token})
  const file=saved.published!.file!,path=join(p.cwd,file.path)
  writeFileSync(path,'edited outside')
  const after=p.open()
  assert.equal(after.published,undefined)
  const renewed=p.run({kind:'publish',token:after.token})
  assert.ok(renewed.published?.file)
  assert.notEqual(file.path,renewed.published.file.path)
  assert.equal(readFileSync(path,'utf8'),'edited outside')
  const next=renewed.published.file
  assert.equal(p.layout(next.key).basis,next.path)
  assert.equal(p.layout(next.key).reviewedVectors,undefined)
  const media=json(join(p.cwd,next.path)).chapters[0].blocks[0].asset.path
  writeFileSync(join(p.cwd,next.path,'..',media),pixel(55))
  assert.throws(()=>p.layout(next.key),/变化|核对/)
  assert.equal(p.open().published,undefined)
})

test('per-row decisions recheck their source and selected picture and cannot silently override exclusions',async t=>{
  const p=await book(t)
  const opened=p.open(),chart=opened.rows[1]
  writeFileSync(p.original,pixel(133))
  assert.throws(()=>p.run({kind:'mark',token:opened.token,id:chart.id,choice:{mode:'keep'}}),/变化|刷新/)
  const latest=p.open()
  const saved=p.run({kind:'mark',token:latest.token,id:chart.id,choice:{mode:'omit'}})
  assert.throws(()=>p.run({kind:'request',token:saved.token,items:[{id:chart.id,note:'忽略决定'}]}),/决定|撤销/)
  writeFileSync(p.file,JSON.stringify({...p.data,metadata:{title:'修改稿'}}))
  assert.throws(()=>p.run({kind:'mark',token:saved.token,id:chart.id,choice:null}),/变化|刷新/)
})

test('a moved save can read its own media without reading the media of a sibling save',async t=>{
  const p=await project(t)
  const base=join(p.cwd,'翻译项目','外来图文','工作文件')
  for(const [index,last] of ['0001','0002'].entries()){
    const dir=join(base,'续作-01234567-0000-4000-8000-00000000'+last)
    mkdirSync(join(dir,'media'),{recursive:true})
    writeFileSync(join(dir,'media','chart.png'),pixel(120+index))
    writeFileSync(join(dir,'book.json'),JSON.stringify({metadata:{title:'外来图文'},chapters:[
      {id:'c1',title:'潮水',blocks:[{kind:'image',page:6,asset:{path:'media/chart.png'}}]},
    ]}))
  }
  const sources=p.index().filter(v=>v.title==='外来图文')
  assert.equal(sources.length,2)
  const [a,b]=sources
  const items=p.another(a.key,{command:'visual_sources'}).items
  assert.equal(items.length,1)
  const opened=p.another(a.key,{command:'visual',key:items[0].key,operation:{kind:'open'}})
  const image=opened.rows[0].original
  assert.ok(image)
  assert.ok(p.another(a.key,{command:'read',key:image.key,offset:0}).data)
  assert.throws(()=>p.another(b.key,{command:'read',key:image.key,offset:0}),/变化|本书|刷新/)
})

test('a damaged frozen picture cannot be approved, but the reviewer can reject and restart from the original',async t=>{
  const p=await book(t)
  const start=p.open(),id=start.rows[1].id
  const request=p.run({kind:'request',token:start.token,items:[{id,note:''}]})
  const round=request.current!,base=join(p.cwd,round.directory)
  htmlChart(base,id,96)
  writeFileSync(join(base,'图文答复.json'),JSON.stringify({request_id:round.requestId,
    items:[{kind:'image',id,drawing:'html',caption:'图一',reason:'译出图注'}]}))
  const ready=p.run({kind:'receive',token:request.token})
  const candidate=ready.current!.items[0].candidate
  assert.ok(candidate?.kind==='image')
  writeFileSync(join(p.cwd,candidate.image.path),pixel(88))
  assert.throws(()=>p.run({kind:'decide',token:ready.token,id,vote:'approve'}),/图片|变化/)
  const reject=p.run({kind:'decide',token:ready.token,id,vote:'redo',note:'根据原图重新绘制'})
  const retry=p.run({kind:'retry',token:reject.token})
  const next=join(p.cwd,retry.current!.directory)
  assert.equal(json(join(next,'本轮任务.json')).items[0].previous.unavailable,true)
  assert.equal(existsSync(join(next,'上一版',id+'.svg')),false)
  assert.equal(existsSync(join(next,'上一版',id+'.html')),false)
  assert.deepEqual(readFileSync(join(next,'原图',id+'.png')),pixel(100))
})

test('static SVG permits local TeX glyphs and rejects active, linked, bitmap or unbounded content',()=>{
  const svg=(body:string)=>'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 20 20">'+body+'</svg>'
  checkVector(chartSVG(16))
  for(const tag of ['<rect/>','<circle r="0"/>','<path d="x"/>','<path d="M0 0"/>',
    '<ellipse rx="2"/>','<polygon points="0 0 1 1"/>','<g opacity="0"><circle r="2"/></g>'])
    assert.throws(()=>checkVector(svg(tag)),/SVG/,tag)
  checkVector(svg('<!-- 纵轴 --><path d="M0 0L1 1"><title>潮位</title></path>'))
  checkVector(svg('<defs><path id="font_1_1238" d="M0 0L1 1"/></defs><use data-text="&#x6f6e;" xlink:href="#font_1_1238" transform="matrix(10,0,0,-10,6,14)"/>'))
  checkVector(svg('<defs><marker id="start"><path d="M0 0L1 1"/></marker></defs><path d="M0 0L1 1" marker-start="url(#start)"/>'))
  for(const tag of [
    '<script/>','<image href="data:image/png;base64,AA=="/>','<image href="chart.png"/>',
    '<rect onload="void(0)"/>','<style/>','<foreignObject/>','<rect style="fill:red"/>',
    '<use href="https://example.invalid/figure.svg#x"/>','<use href="#not_found"/>',
    '<use id="loop" href="#loop"/>','<g id="g"><use href="#g"/></g>',
    '<path fill="url(https://example.invalid)"/>','<rect stroke="ur&#x6c;(file:///tmp/x)"/>',
    '<path fill="url(#missing)"/>','<rect xmlns="urn:other"/>','<animate/>',
    '<path/>','<polyline/>','<svg/>','<g>'.repeat(55)+'</g>'.repeat(55),'<path></g>','</svg><svg>',
  ])assert.throws(()=>checkVector(svg('<circle r="2"/>'+tag)),/SVG/)
  for(const value of [svg(''),svg('<defs><path d="M0 0L1 1"/></defs>'),chartSVG(15).replace('200 120','0 120'),
    '<!DOCTYPE svg>'+chartSVG(10),'<?xml-stylesheet href="bad"?>'+chartSVG(20)])assert.throws(()=>checkVector(value),/SVG/)
})

test('incomplete or unsafe source fails the whole round, damaged source cannot travel to a redo',async t=>{
  const p=await book(t),initial=p.open(),id=initial.rows[1].id
  const waiting=p.run({kind:'request',token:initial.token,items:[{id,note:''}]})
  const round=waiting.current!,base=join(p.cwd,round.directory),path=join(base,'重绘',id)
  const receive=()=>p.run({kind:'receive',token:waiting.token})
  const reply=(drawing:string)=>writeFileSync(join(base,'图文答复.json'),JSON.stringify({
    request_id:round.requestId,items:[{kind:'image',id,drawing,caption:'图一',reason:'核实标签'}]}))
  reply('tex')
  writeFileSync(path+'.tex',tikz)
  assert.throws(receive,/svg/)
  writeFileSync(path+'.svg',chartSVG(150))
  writeFileSync(path+'.tex','No diagram here.')
  assert.throws(receive,/源码/)
  reply('html')
  writeFileSync(path+'.html','<script>bogus</script>'+chartSVG(150))
  assert.throws(receive,/SVG/)
  writeFileSync(path+'.html',chartSVG(150).replace('<path','<image href="bitmap.png"/><path'))
  assert.throws(receive,/SVG/)
  writeFileSync(path+'.html',' '.repeat(2*1024**2+1))
  assert.throws(receive,/2 MiB/)
  assert.equal(p.open().current?.status,'waiting')
  assert.equal(existsSync(join(base,'候选')),false)
  htmlChart(base,id,170)
  const ready=receive(),art=ready.current!.items[0].candidate
  assert.ok(art?.kind==='image'&&art.drawing)
  writeFileSync(join(p.cwd,art.drawing.source.path),chartSVG(180))
  assert.throws(()=>p.run({kind:'decide',id,token:ready.token,vote:'approve'}),/源码|变化/)
  const no=p.run({kind:'decide',id,token:ready.token,vote:'redo',note:'重新核对刻度'})
  const next=p.run({kind:'retry',token:no.token})
  const folder=join(p.cwd,next.current!.directory)
  assert.equal(json(join(folder,'本轮任务.json')).items[0].previous.unavailable,true)
  assert.equal(existsSync(join(folder,'上一版')),false)
})

test('formula-only requests do not ask for vector art and reruns keep approved SVGs in Markdown',async t=>{
  const p=await book(t)
  const md=join(p.dir,'有插图.md')
  writeFileSync(md,'![Tide](media/chart.png)\n\n$x$')
  const key=p.sources().find(i=>i.name==='有插图.md')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const s=run({kind:'open'}),id=s.rows[0].id
  const wait=run({kind:'request',token:s.token,items:[{id,note:''}]})
  const round=wait.current!,dir=join(p.cwd,round.directory)
  assert.doesNotMatch(round.prompt,/公式答复/)
  htmlChart(dir,id,100)
  writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:round.requestId,
    items:[{id,kind:'image',drawing:'html',caption:'潮位',reason:'核对图例'}]}))
  const review=run({kind:'receive',token:wait.token})
  const ok=run({kind:'decide',token:review.token,id,vote:'approve'})
  const math=run({kind:'request',token:ok.token,items:[{id:s.rows[1].id,note:'修正打字机体'}]})
  assert.doesNotMatch(math.current!.prompt,/HTML|SVG|生图模型|TikZ/)
  assert.match(math.current!.prompt,/公式答复/)
  const cancel=run({kind:'cancel',token:math.token})
  const output=run({kind:'publish',token:cancel.token}).published!,file=join(p.cwd,output.file!.path)
  assert.equal(readFileSync(file,'utf8'),'![潮位](media/'+id+'.svg)\n\n$x$')
  const decision=json(join(dirname(file),'图文决定.json')).decisions[0]
  assert.equal(decision.drawing.path,'源码/'+id+'.html')
  assert.equal(decision.drawing.sha256,sha(readFileSync(join(dirname(file),decision.drawing.path))))
  assert.equal(readFileSync(join(dirname(file),'media',id+'.svg'),'utf8'),chartSVG(100))
  assert.equal(readFileSync(md,'utf8'),'![Tide](media/chart.png)\n\n$x$')
})

test('pre-vector pending requests still accept only verified legacy PNGs',async t=>{
  const p=await book(t),start=p.open(),id=start.rows[1].id
  const current=p.run({kind:'request',token:start.token,items:[{id,note:''}]}).current!
  const dir=join(p.cwd,current.directory),path=join(dir,'本轮任务.json')
  // Reproduce the on-disk request and persisted round shape of 449bd45.
  const old=json(path)
  delete old.drawing
  writeFileSync(path,JSON.stringify(old))
  const legacy:StoredRound={...current,drawing:undefined,taskSha:sha(readFileSync(path)),prompt:'重绘/<id>.png'}
  const home={root:p.cwd,dir:dirname(p.work),scope:'',common:undefined,work:p.work,input:join(p.work,'cache.json')}
  const inventory=visualInventory(home,p.key)
  writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:current.requestId,
    items:[{kind:'image',id,caption:'潮位',reason:'旧版答复'}]}))
  const png=join(dir,'重绘',id+'.png')
  writeFileSync(png,pixel(140).subarray(0,27))
  assert.throws(()=>receiveVisual(home,inventory,legacy),/PNG/)
  writeFileSync(png,pixel(140))
  receiveVisual(home,inventory,legacy)
  assert.equal(legacy.status,'compare')
  const image=legacy.items[0].candidate
  assert.ok(image?.kind==='image'&&!image.drawing&&image.image.name.endsWith('.png'))
})
