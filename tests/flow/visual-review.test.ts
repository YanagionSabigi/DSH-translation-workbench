import {test,type TestContext} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {crc32,deflateSync} from 'node:zlib'
import type {VisualOperation,VisualState} from '../../packages/contracts/visual-review.ts'
import {project} from './review-fixture.ts'
import {checkVector} from '../../packages/core/flow/visual-vector.ts'
import {publishVisual,receiveVisual,reviewedOutput,storedAnswerDigest,visualAnswerDigest,type StoredRound} from '../../packages/core/flow/visual-files.ts'
import {visualInventory} from '../../packages/core/flow/visual-inventory.ts'
import {readStructure,visitBook,visitMarkdown} from '../../packages/core/flow/visual-document.ts'
import {fingerprint} from '../../packages/core/state.ts'
import {diagnoseFindings,parseVisualChecklist,readFindings} from '../../packages/contracts/findings.ts'
import {visualAnswer} from '../../packages/contracts/visual-review.ts'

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
  const upload=(bytes:Buffer,kind:'png'|'jpg'|'txt'='png')=>{
    const {id}=p.send({command:'begin',kind,size:bytes.length,sha256:sha(bytes),...(kind==='txt'?{}:{purpose:'visual' as const})})
    p.send({command:'append',id,offset:0,data:bytes.toString('base64')})
    return p.send({command:'finish',id})
  }
  return {...p,dir,file,original,data,sources,key,run,open,upload}
}

const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxuiiitjI//9k=','base64')

test('visual upload candidates bind PNG and JPEG bytes, replay idempotently and publish only after approval',async t=>{
  for(const [kind,bytes] of [['png',pixel(55)],['jpg',jpeg]] as const){
    const p=await book(t),initial=p.open(),row=initial.rows[1],original=readFileSync(p.original)
    const uploaded=p.upload(bytes,kind),op={kind:'upload',token:initial.token,id:row.id,key:uploaded.key} as const
    const compared=p.run(op),task=compared.current!.items[0]
    assert.equal(compared.current!.status,'compare')
    assert.equal(compared.current!.prompt,'')
    assert.equal(compared.current!.items.length,1)
    assert.equal(task.id,row.id)
    assert.equal(task.vote,undefined)
    assert.equal(compared.choices[row.id],undefined)
    assert.ok(task.candidate?.kind==='image')
    assert.equal(task.candidate.origin,'user_upload')
    assert.equal(task.candidate.sha,sha(bytes))
    assert.notEqual(task.candidate.image.key,uploaded.key)
    const frozen=p.send({command:'read',key:task.candidate.image.key,offset:0})
    assert.deepEqual(Buffer.from(frozen.data,'base64'),bytes)
    assert.deepEqual(readFileSync(p.original),original)
    if(kind==='jpg')continue
    const db=new DatabaseSync(join(p.cwd,'..','store','publication.sqlite'))
    t.after(()=>db.close())
    const revision=()=>db.prepare('SELECT revision FROM visual_reviews').get()!.revision
    const history=()=>db.prepare('SELECT count(*) AS n FROM visual_history').get()!.n
    const files=()=>readdirSync(p.chat,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).length
    const before={revision:revision(),history:history(),files:files()}
    assert.deepEqual(p.run(op),compared)
    assert.deepEqual({revision:revision(),history:history(),files:files()},before)
    assert.equal(p.open().current!.items[0].candidate!.kind,'image')
    const accepted=p.run({kind:'decide',token:compared.token,id:row.id,vote:'approve'})
    const published=p.run({kind:'publish',token:accepted.token}).published!
    const output=json(join(p.cwd,published.file!.path))
    const asset=output.chapters[0].blocks[1].asset.path
    assert.deepEqual(readFileSync(join(p.cwd,dirname(published.file!.path),asset)),bytes)
    assert.deepEqual(readFileSync(join(p.cwd,published.directory,'原图',row.id+'.png')),original)
    assert.deepEqual(readFileSync(p.original),original)
  }

})

test('visual upload rejects missing, stale and wrong-group proofs, malicious SVG and decided rounds',async t=>{
  const p=await book(t),initial=p.open(),row=initial.rows[1]
  const upload=(key:string,token=initial.token,id=row.id)=>p.run({kind:'upload',token,id,key})
  assert.throws(()=>upload('a'.repeat(64)),/刷新|核验|上传/)
  const text=p.upload(Buffer.from('not an image'),'txt')
  assert.throws(()=>upload(text.key),/刷新|核验|上传/)
  const malicious=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>')
  const begin=p.send({command:'begin',kind:'png',size:malicious.length,sha256:sha(malicious),purpose:'visual'})
  p.send({command:'append',id:begin.id,offset:0,data:malicious.toString('base64')})
  assert.throws(()=>p.send({command:'finish',id:begin.id}),/PNG|无效/)
  assert.equal(p.open().current,undefined)
  const stale=p.upload(pixel(56))
  writeFileSync(join(p.cwd,stale.path),pixel(57))
  assert.throws(()=>upload(stale.key),/变化|刷新|核验/)
  const uploaded=p.upload(pixel(58)),other=p.upload(pixel(59)),op={kind:'upload',token:initial.token,id:row.id,key:uploaded.key} as const
  const compared=p.run(op),candidate=compared.current!.items[0].candidate
  assert.throws(()=>upload(other.key,compared.token),/完成|撤回|待|决定/)
  assert.deepEqual(p.open().current!.items[0].candidate,candidate)
  const accepted=p.run({kind:'decide',token:compared.token,id:row.id,vote:'approve'})
  assert.throws(()=>upload(other.key,accepted.token),/完成|撤回|待|决定/)
  const preserved=p.open()
  assert.equal(preserved.current!.items[0].vote,'approve')
  assert.deepEqual(preserved.current!.items[0].candidate,candidate)
  assert.deepEqual(preserved.choices[row.id],accepted.choices[row.id])
})

test('consecutive uploads preserve earlier approvals and block only unfinished work or an already chosen target',async t=>{
  const p=await book(t),initial=p.open(),[a,b]=initial.rows
  const first=p.run({kind:'upload',token:initial.token,id:a.id,key:p.upload(pixel(51)).key})
  const key=p.upload(pixel(52)).key
  const upload=(token:string)=>p.run({kind:'upload',token,id:b.id,key})
  assert.throws(()=>upload(first.token),/完成/)
  const approved=p.run({kind:'decide',token:first.token,id:a.id,vote:'approve'})
  assert.throws(()=>p.run({kind:'upload',token:approved.token,id:a.id,key}),/决定/)
  const second=upload(approved.token)
  assert.deepEqual(upload(approved.token),second)
  assert.deepEqual(second.choices,approved.choices)
  assert.equal(second.current?.number,2)
  assert.throws(()=>p.run({kind:'publish',token:second.token}),/完成/)
  const final=p.run({kind:'decide',token:second.token,id:b.id,vote:'approve'})
  const published=p.run({kind:'publish',token:final.token}).published!
  for(const [row,color,original] of [[a,51,120],[b,52,100]] as const){
    assert.deepEqual(readFileSync(join(p.cwd,published.directory,'media',row.id+'.png')),pixel(color))
    assert.deepEqual(readFileSync(join(p.cwd,published.directory,'原图',row.id+'.png')),pixel(original))
  }
})

test('default image instructions can recover a table only with approval, while explicit redraw and legacy remain image only',async t=>{
  const p=await book(t),initial=p.open(),[row]=initial.rows
  const id=row.id,note='本项是误判的表格'
  const first=p.run({kind:'request',token:initial.token,items:[{id,note,mode:'redraw'}]})
  const reply=(state:VisualState)=>{
    const {directory,requestId}=state.current!
    writeFileSync(join(p.cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
      {id,kind:'text',content:'',caption:'',rows:[['00','A'],['01','B']],reason:'改回表格'},
    ]}))
  }
  reply(first)
  assert.throws(()=>p.run({kind:'receive',token:first.token}),/一一/)
  const cancelled=p.run({kind:'cancel',token:first.token})
  const wait=p.run({kind:'request',token:cancelled.token,items:[{id,note}]})
  const task=wait.current!,item=json(join(p.cwd,task.directory,'本轮任务.json')).items[0]
  assert.equal(item.mode,'auto')
  assert.equal(item.note,note)
  assert.match(task.prompt,/修改说明.*正文.*表格.*公式.*字形/)
  assert.match(task.prompt,/编号.*交叉引用/)
  assert.match(task.prompt,/行内.*单行.*content/)
  assert.match(task.prompt,/不.*删除/)
  reply(wait)
  const home={root:p.cwd,dir:dirname(p.work),scope:'',common:undefined,work:p.work,input:join(p.work,'cache.json')}
  const legacy=structuredClone(task) as StoredRound
  delete legacy.items[0].mode
  assert.throws(()=>receiveVisual(home,visualInventory(home,p.key),legacy),/一一/)
  const compared=p.run({kind:'receive',token:wait.token})
  assert.equal(compared.current!.items[0].candidate?.kind,'text')
  assert.equal(compared.choices[id],undefined)
  assert.throws(()=>p.run({kind:'publish',token:compared.token}),/完成/)
  const accepted=p.run({kind:'decide',token:compared.token,id,vote:'approve'})
  const published=p.run({kind:'publish',token:accepted.token}).published!
  const copy=json(join(p.cwd,published.file!.path))
  assert.deepEqual(copy.chapters[0].blocks[0].rows,[['00','A'],['01','B']])
  assert.deepEqual(json(p.file),p.data)
  assert.deepEqual(readFileSync(join(p.cwd,published.directory,'原图',id+'.png')),pixel(120))
})

test('visual upload receive rejects the absent session answer without changing decisions',async t=>{
  const p=await book(t),initial=p.open(),row=initial.rows[1],uploaded=p.upload(pixel(61))
  const compared=p.run({kind:'upload',token:initial.token,id:row.id,key:uploaded.key})
  const accepted=p.run({kind:'decide',token:compared.token,id:row.id,vote:'approve'})
  const db=new DatabaseSync(join(p.cwd,'..','store','publication.sqlite'))
  t.after(()=>db.close())
  const revision=()=>db.prepare('SELECT revision FROM visual_reviews').get()!.revision
  const history=()=>db.prepare('SELECT count(*) AS n FROM visual_history').get()!.n
  const before={revision:revision(),history:history()}
  assert.throws(()=>p.run({kind:'receive',token:accepted.token}),/上传.*没有会话答复|没有会话答复/)
  const preserved=p.open()
  assert.deepEqual(preserved.current,accepted.current)
  assert.deepEqual(preserved.choices,accepted.choices)
  assert.deepEqual({revision:revision(),history:history()},before)
})

test('visual checklist sources strictly accept legacy inventories and reject unrelated or malformed JSON',async t=>{
  const p=await book(t),file=join(p.dir,'核查清单.json')
  const row={id:'legacy',kind:'formula',page:3,quote:'x',reason:'核对译文',
    current_translation:'现成译文',previous_translation:'之前译文'}
  const cases:[unknown,'all'|'suspects'|'unknown'][]=[
    [[row],'unknown'],[{items:[row]},'unknown'],[{inventory:'all',items:[row]},'all'],
    [{inventory:'suspects',items:[row]},'suspects'],[{inventory:'partial',items:[row]},'unknown'],
  ]
  for(const [data,coverage] of cases){
    writeFileSync(file,JSON.stringify(data))
    const source=p.sources().find(row=>row.group==='issues')
    assert.ok(source)
    const opened=p.send({command:'visual',key:source.key,operation:{kind:'open'}})
    assert.equal(opened.coverage,coverage)
    assert.equal(opened.skipped,0)
    assert.equal(opened.rows[0].current_translation,'现成译文')
    assert.equal(opened.rows[0].previous_translation,'之前译文')
  }
  const invalid=[
    {kind:'review',items:[row]},
    {inventory:'all',items:[{...row,kind:'paragraph'}]},
    {inventory:'all',items:[row,{...row,id:'LEGACY'}]},
    {inventory:'all',items:[row,{id:'broken',kind:'formula'}]},
    {inventory:'all',items:[row,null]},
  ]
  for(const data of invalid){
    const text=JSON.stringify(data)
    assert.throws(()=>parseVisualChecklist(text),/清单|条目|编号/)
    writeFileSync(file,text)
    assert.equal(p.sources().find(row=>row.group==='issues'),undefined)
  }
  const unrelated=join(p.chat,'其他','book.json')
  mkdirSync(dirname(unrelated),{recursive:true})
  writeFileSync(unrelated,JSON.stringify({kind:'review',items:[]}))
  assert.ok(!p.sources().some(row=>row.path.endsWith('其他/book.json')))
  const listed=p.send({command:'list'}).items.find(row=>row.path.endsWith('其他/book.json'))
  assert.ok(listed)
  assert.throws(()=>p.send({command:'visual',key:listed.key,operation:{kind:'open'}}),/图文底稿|核查清单|结构稿/)
  assert.deepEqual(parseVisualChecklist('[]').rows,[])
})

test('invalid explicit sources never fall back, and repair coordinates survive an all-invalid inventory',async t=>{
  const p=await book(t),row={kind:'formula',id:'EqA',quote:'x',reason:'检查公式'}
  const text=JSON.stringify({items:[row,{...row,id:'eQA'},null,{kind:'image',id:'bad'}]})
  writeFileSync(join(p.dir,'核查清单.json'),text)
  assert.deepEqual(diagnoseFindings(text),{duplicateIds:['eQA'],badIndices:[3,4]})
  assert.throws(()=>readFindings(text),/无法识别/)
  const ignored=['NOTICE.md','待核实事项.md','工作台说明.md','没有图文.md','代码片段.md']
  for(const name of ignored)writeFileSync(join(p.dir,name),name==='没有图文.md'?'只有文字。':
    name==='代码片段.md'?'~~~\n![示例](media/dirt.png)\n~~~\n'+String.fromCharCode(96)+'$x$'+String.fromCharCode(96):'记录 $x$')
  writeFileSync(join(p.dir,'译稿.md'),'正文 $x$。')
  const files=p.sources()
  assert.ok(files.some(f=>f.name==='译稿.md'))
  assert.ok(files.some(f=>f.key===p.key))
  for(const name of [...ignored,'核查清单.json']){
    const selected=p.send({command:'list'}).items.find(f=>f.name===name)!
    assert.ok(selected)
    assert.ok(!files.some(f=>f.key===selected.key))
    assert.throws(()=>p.send({command:'visual',key:selected.key,operation:{kind:'open'}}),
      name==='核查清单.json'?/重复编号/:/图文底稿/)
  }
  assert.deepEqual(p.open().choices,{})
})

test('only a requested, matching checklist version can return bounded repair hints',async t=>{
  const p=await book(t),file=join(p.dir,'核查清单.json')
  const row={id:'x',kind:'formula',quote:'never stream this quote',reason:'核对'}
  const key=()=>p.send({command:'list'}).items.find(item=>item.name==='核查清单.json')!.key
  const list=(diagnose?:string)=>p.send({command:'visual_sources',diagnose})
  writeFileSync(file,JSON.stringify([row,row,...Array(30).fill(null)]))
  const original=key()
  assert.equal(list().diagnosis,undefined)
  assert.equal(list(p.key).diagnosis,undefined)
  const result=list(original)
  assert.ok(!result.items.some(f=>f.key===original))
  assert.deepEqual(result.diagnosis,{key:original,badIndices:Array.from({length:20},(_,i)=>i+3),duplicateIds:['x']})
  assert.doesNotMatch(JSON.stringify(result),/never stream this quote/)
  writeFileSync(file,'{"items":')
  assert.equal(list(original).diagnosis,undefined)
  assert.deepEqual(list(key()).diagnosis,{key:key(),badIndices:[],duplicateIds:[]})
  writeFileSync(file,JSON.stringify([row]))
  const repaired=list(key())
  assert.equal(repaired.diagnosis,undefined)
  assert.ok(repaired.items.some(f=>f.key===key()))
})

test('visual translation comparisons carry only checklist evidence and reject forged current text',async t=>{
  const p=await book(t),file=join(p.dir,'核查清单.json')
  writeFileSync(file,JSON.stringify({inventory:'partial',items:[
    {id:'with-current',kind:'formula',page:3,quote:'x',reason:'核对译文',
      current_translation:'现成译文',previous_translation:'之前译文'},
    {id:'without-current',kind:'formula',page:4,quote:'y',reason:'缺少译文'},
  ]}))
  const key=p.sources().find(row=>row.group==='issues')!.key
  const run=(operation:VisualOperation):VisualState=>p.send({command:'visual',key,operation})
  const opened=run({kind:'open'})
  const waiting=run({kind:'request',token:opened.token,items:[{id:'with-current',note:''},{id:'without-current',note:''}]})
  const round=waiting.current!,dir=join(p.cwd,round.directory),task=json(join(dir,'本轮任务.json'))
  assert.equal(task.items[0].current_translation,'现成译文')
  assert.equal(task.items[0].previous_translation,'之前译文')
  assert.equal(task.items[1].current_translation,undefined)
  assert.match(round.prompt,/current_translation|previous_translation/)
  assert.match(round.prompt,/translation_proposal/)
  assert.match(round.prompt,/translation_proposal.*只改文字.*公式.*顺序/)
  const answer=(forged=false)=>writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:round.requestId,items:[
    {id:'with-current',kind:'formula',syntax:'tex',expression:'x+1',reason:'核对变化',translation_proposal:'本轮建议',
      ...(forged?{current_translation:'伪造现成译文'}:{})},
    {id:'without-current',kind:'formula',syntax:'tex',expression:'y+1',reason:'核对变化',translation_proposal:'不能伪造成对照'},
  ]}))
  answer(true)
  assert.throws(()=>run({kind:'receive',token:waiting.token}),/格式|字段/)
  answer()
  const compared=run({kind:'receive',token:waiting.token})
  assert.deepEqual(compared.current!.items[0].candidate!.translation,
    {current:'现成译文',previous:'之前译文',proposal:'本轮建议'})
  assert.equal(compared.current!.items[1].candidate!.translation,undefined)
})

async function translationReview(t:TestContext){
  const p=await book(t),id='item'
  writeFileSync(join(p.dir,'核查清单.json'),JSON.stringify({inventory:'all',items:[
    {id,kind:'formula',page:3,quote:'x',location:'第 1 章',reason:'核对译文',
      current_translation:'现成译文',previous_translation:'之前译文'},
    {id:'other',kind:'formula',page:4,quote:'y',reason:'另一条'},
  ]}))
  const key=p.sources().find(r=>r.group==='issues')!.key
  const run=(operation:VisualOperation):VisualState=>p.send({command:'visual',key,operation})
  const open=()=>run({kind:'open'})
  const waiting=run({kind:'request',token:open().token,items:[{id,note:''}]})
  const answer=(state:VisualState,translation_proposal='建议改写')=>{
    const {directory,requestId}=state.current!
    writeFileSync(join(p.cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
      {id,kind:'formula',syntax:'tex',expression:'x+1',reason:'核对变化',translation_proposal},
    ]}))
    return run({kind:'receive',token:state.token})
  }
  return {...p,run,open,id,answer,waiting}
}

test('graphic approval never approves translation and pending translation cannot be displaced',async t=>{
  const {run,open,id,cwd,waiting,answer}=await translationReview(t)
  assert.equal(waiting.current?.translationReview,true)
  const compared=answer(waiting)
  const approved=run({kind:'decide',token:compared.token,id,vote:'approve'})
  assert.equal(approved.translations?.[id],undefined)
  const choice=approved.choices[id]
  assert.ok(choice.mode==='accepted'&&!choice.candidate.translation)
  assert.equal(approved.current?.items[0].candidate?.translation?.proposal,'建议改写')
  const token=approved.token
  assert.throws(()=>run({kind:'publish',token}),/完成/)
  assert.throws(()=>run({kind:'request',token,items:[{id:'other',note:''}]}),/完成/)
  assert.throws(()=>run({kind:'translation',token,id:'other',vote:'approve'}),/译文/)
  assert.throws(()=>run({kind:'translation',token:compared.token,id,vote:'approve'}),/刷新/)
  const undone=run({kind:'mark',token,id,choice:null})
  assert.equal(undone.current?.items[0].vote,undefined)
  const restored=run({kind:'decide',token:undone.token,id,vote:'approve'})
  const keep={kind:'translation',token:restored.token,id,vote:'keep'} as const
  const kept=run(keep)
  assert.deepEqual(run(keep),kept)
  assert.equal(open().translations?.[id].vote,'keep')
  const publication=run({kind:'publish',token:kept.token}).published!
  const manifest=json(join(cwd,publication.directory,'图文决定.json'))
  assert.equal(manifest.decisions[0].choice.mode,'accepted')
  assert.ok(!JSON.stringify(manifest).includes('建议改写'))
  assert.ok(!JSON.stringify(manifest).includes('translation_proposal'))
})

test('translation-only approval protects rereads, survives a retry and requires exact matching on a new copy',async t=>{
  const {run,open,id,cwd,waiting,answer}=await translationReview(t)
  const compared=answer(waiting)
  const approved=run({kind:'translation',token:compared.token,id,vote:'approve'})
  assert.equal(approved.choices[id],undefined)
  assert.throws(()=>run({kind:'translation',token:approved.token,id,vote:'keep'}),/撤销/)
  assert.throws(()=>answer(approved,'另一建议'),/人工决定/)
  assert.deepEqual(open(),approved)
  const redo=run({kind:'decide',token:approved.token,id,vote:'redo',note:'重做公式'})
  const next=run({kind:'retry',token:redo.token})
  const task=json(join(cwd,next.current!.directory,'本轮任务.json')).items[0]
  assert.equal(task.translation_decided,true)
  assert.equal(task.previous.translation,undefined)
  const again=answer(next,'未经批准的另一建议')
  assert.deepEqual(again.translations,approved.translations)
  const kept=run({kind:'decide',token:again.token,id,vote:'keep'})
  const saved=run({kind:'publish',token:kept.token})
  const manifest=json(join(cwd,saved.published!.directory,'图文决定.json'))
  assert.equal(manifest.decisions[0].choice.mode,'keep')
  assert.deepEqual(manifest.decisions[0].translation,
    {current:'现成译文',previous:'之前译文',proposal:'建议改写',round:1,vote:'approve'})
  assert.doesNotMatch(JSON.stringify(manifest),/未经批准/)
  assert.match(saved.published!.prompt!,/translation.*current.*proposal/)
  assert.match(saved.published!.prompt!,/唯一/)
  assert.match(saved.published!.prompt!,/改动前.*translation\.current.*原稿.*唯一.*固定.*位置/)
  assert.match(saved.published!.prompt!,/回读.*只改.*文字.*保留.*公式/)
  assert.doesNotMatch(saved.published!.prompt!,/translation_target/)
  const undone=run({kind:'translation',id,token:saved.token,vote:null})
  assert.equal(undone.published,undefined)
  assert.equal(undone.translations?.[id],undefined)
  assert.deepEqual(undone.choices,kept.choices)
  assert.throws(()=>run({kind:'publish',token:undone.token}),/完成|还没有/)
})

test('pre-readback translation handoffs can be republished without reusing the old prompt or losing votes',async t=>{
  const {run,open,id,cwd,waiting,answer,resume}=await translationReview(t)
  const compared=answer(waiting)
  const approved=run({kind:'translation',token:compared.token,id,vote:'approve'})
  const kept=run({kind:'decide',token:approved.token,id,vote:'keep'})
  const saved=run({kind:'publish',token:kept.token})
  const previous=join(cwd,saved.published!.directory,'图文决定.json'),bytes=readFileSync(previous)
  const db=new DatabaseSync(join(cwd,'..','store','publication.sqlite'))
  try{
    const output=JSON.parse(String(db.prepare('SELECT data FROM visual_outputs').get()!.data))
    delete output.translationReview
    db.prepare('UPDATE visual_outputs SET data=?').run(JSON.stringify(output))
  }finally{db.close()}
  await resume()
  const reopened=open()
  assert.equal(reopened.published,undefined)
  assert.deepEqual(reopened.translations,kept.translations)
  assert.deepEqual(reopened.choices,kept.choices)
  const fresh=run({kind:'publish',token:reopened.token}).published!
  assert.notEqual(fresh.directory,saved.published!.directory)
  assert.match(fresh.prompt!,/回读.*公式/)
  assert.deepEqual(open().published,fresh)
  assert.deepEqual(readFileSync(previous),bytes)
})

test('a bound manuscript exports a verified copy plus a separate exact-match instruction for approved prose',async t=>{
  const p=await book(t)
  const home={root:p.cwd,dir:dirname(p.work),scope:'',common:undefined,work:p.work,input:join(p.work,'cache.json')}
  const inventory=visualInventory(home,p.key),row=inventory.rows[3]
  row.current_translation='先算 $x$，价格 $10。再算 $x$。'
  const decision={vote:'approve' as const,round:1,current:row.current_translation,previous:row.previous_translation,
    proposal:'首先计算 $x$，价格 $10。再算 $x$。'}
  assert.throws(()=>publishVisual(home,inventory,{},{
    [row.id]:{...decision,current:'错版译文'},
  }),/变化/)
  const record=publishVisual(home,inventory,{[inventory.rows[0].id]:{mode:'omit'},[row.id]:{mode:'keep'}},{[row.id]:decision})
  assert.ok(reviewedOutput(home,record))
  const {file,prompt,directory}=record.publication
  assert.ok(file&&prompt?.includes(file.path))
  const copy=readFileSync(join(p.cwd,file.path))
  assert.ok(prompt!.includes(sha(copy)))
  assert.match(prompt!,/仅对 translation.vote.*唯一.*translation.current.*translation.proposal/)
  assert.ok(copy.toString().includes(decision.current))
  assert.ok(!copy.toString().includes(decision.proposal))
  const manifest=json(join(p.cwd,directory,'图文决定.json'))
  const approved=manifest.decisions[1]
  assert.equal(approved.translation.proposal,decision.proposal)
  assert.deepEqual(approved.translation_target.path,['chapters',0,'blocks',2,'inline',0,'text'])
  assert.equal(json(join(p.cwd,file.path)).chapters[0].blocks[2].inline[0].text,approved.translation_target.current)
  assert.deepEqual(json(p.file),p.data)
})

test('unchanged, blank and pre-upgrade comparison proposals cannot silently become approved edits',async t=>{
  const {run,id,waiting,answer,cwd,open}=await translationReview(t)
  let state=waiting
  for(const proposal of [' 现成译文 ','  ']){
    state=answer(state,proposal)
    assert.equal(state.current?.items[0].candidate?.translation,undefined)
    assert.throws(()=>run({kind:'translation',token:state.token,id,vote:'approve'}),/译文/)
  }
  state=answer(state)
  const db=new DatabaseSync(join(cwd,'..','store','publication.sqlite'))
  try{
    const legacy=JSON.parse(String(db.prepare('SELECT state FROM visual_reviews').get()!.state))
    delete legacy.current.translationReview
    db.prepare('UPDATE visual_reviews SET state=?').run(JSON.stringify(legacy))
  }finally{db.close()}
  const graphic=run({kind:'decide',token:open().token,id,vote:'approve'})
  const saved=run({kind:'publish',token:graphic.token}).published!
  const manifest=json(join(cwd,saved.directory,'图文决定.json'))
  assert.equal(manifest.decisions[0].tex,'x+1')
  assert.doesNotMatch(JSON.stringify(manifest),/建议改写/)
})

test('visual answer digest binds failed retry, changed reread, replay and decided conflicts',async t=>{
  const p=await book(t),start=p.open(),id=start.rows[2].id
  const waiting=p.run({kind:'request',token:start.token,items:[{id,note:''}]}),round=waiting.current!
  const dir=join(p.cwd,round.directory),receive={kind:'receive',token:waiting.token} as const
  const db=new DatabaseSync(join(p.cwd,'..','store','publication.sqlite'))
  t.after(()=>db.close())
  const revision=()=>db.prepare('SELECT revision FROM visual_reviews').get()!.revision
  const history=()=>db.prepare('SELECT count(*) AS n FROM visual_history').get()!.n
  const answer=(expression:string,reason='核对公式')=>writeFileSync(join(dir,'图文答复.json'),JSON.stringify({
    request_id:round.requestId,items:[{id,kind:'formula',syntax:'tex',expression,reason}],
  }))
  answer('a+b','')
  assert.throws(()=>p.run(receive),/格式/)
  assert.equal(revision(),1)
  assert.equal(history(),1)
  answer('a+b')
  const first=p.run(receive),firstSha=sha(readFileSync(join(dir,'图文答复.json')))
  assert.equal(first.current!.items[0].candidate!.kind,'formula')
  const replayed={revision:revision(),history:history()}
  assert.deepEqual(p.run(receive),first)
  assert.deepEqual(p.run({kind:'receive',token:first.token}),first)
  assert.deepEqual({revision:revision(),history:history()},replayed)
  assert.equal((first.current as StoredRound).answerSha,firstSha)
  assert.equal(visualAnswerDigest({root:p.cwd,dir:dirname(p.work),scope:'',common:undefined,work:p.work,input:join(p.work,'cache.json')},first.current as StoredRound),firstSha)
  answer('a-b')
  const changed=p.run(receive)
  assert.notEqual((changed.current as StoredRound).answerSha,firstSha)
  assert.equal(changed.current!.items[0].candidate!.kind,'formula')
  assert.equal(changed.current!.items[0].candidate!.expression,'a-b')
  const decided=p.run({kind:'decide',token:changed.token,id,vote:'approve'})
  answer('c')
  assert.throws(()=>p.run(receive),/人工决定/)
  const preserved=p.open()
  assert.deepEqual(preserved.current,decided.current)
  assert.deepEqual(preserved.choices,decided.choices)
  assert.equal(revision(),4)
  assert.equal(history(),4)
  const reconsider={kind:'decide',token:preserved.token,id,vote:null} as const
  const pending=p.run(reconsider)
  assert.deepEqual(p.run(reconsider),pending)
  assert.equal(pending.choices[id],undefined)
  assert.equal(pending.current?.requestId,decided.current?.requestId)
  assert.equal(pending.current?.items[0].vote,undefined)
  const fresh=p.run({kind:'receive',token:pending.token})
  assert.equal(fresh.current!.items[0].candidate!.kind,'formula')
  assert.equal(fresh.current!.items[0].candidate!.expression,'c')
  assert.equal(fresh.choices[id],undefined)
  assert.throws(()=>p.run(reconsider),/刷新|变化/)
})

test('reread follows referenced HTML, TeX and SVG bytes, even with an unrelated prior vote',async t=>{
  for(const drawing of ['html','tex']){
    const p=await book(t),first=p.open(),[earlier,{id}]=first.rows
    const kept=p.run({kind:'mark',token:first.token,id:earlier.id,choice:{mode:'keep'}})
    const wait=p.run({kind:'request',token:kept.token,items:[{id,note:''}]})
    const round=wait.current!,dir=join(p.cwd,round.directory),path=join(dir,'重绘',id)
    const receive=()=>p.run({kind:'receive',token:wait.token})
    const paint=(x:number)=>drawing==='html'?htmlChart(dir,id,x):writeFileSync(path+'.svg',chartSVG(x))
    writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:round.requestId,
      items:[{id,kind:'image',drawing,caption:'潮汐',reason:'核对图例'}]}))
    if(drawing==='tex')writeFileSync(path+'.tex',tikz)
    paint(100)
    const compared=receive(),frozen=compared.current!.items[0].candidate
    assert.ok(frozen?.kind==='image'&&frozen.drawing)
    writeFileSync(path+'.png',pixel(45))
    assert.deepEqual(receive(),compared)
    const home={root:p.cwd,dir:dirname(p.work),scope:'',common:undefined,work:p.work,input:join(p.work,'cache.json')}
    const baseline=visualAnswerDigest(home,compared.current as StoredRound)
    const legacy={...compared.current!,taskSha:(compared.current as StoredRound).taskSha,
      answerSha:sha(readFileSync(join(dir,'图文答复.json'))),receipt:undefined}
    assert.equal(storedAnswerDigest(legacy),baseline)
    paint(101)
    assert.notEqual(storedAnswerDigest(legacy),visualAnswerDigest(home,legacy))
    assert.throws(()=>receiveVisual(home,visualInventory(home,p.key),compared.current as StoredRound,baseline),/读取期间/)
    const changed=receive(),candidate=changed.current!.items[0].candidate
    assert.deepEqual(changed.choices,kept.choices)
    assert.ok(candidate?.kind==='image'&&candidate.drawing)
    assert.equal(candidate.sha,sha(Buffer.from(chartSVG(101))))
    assert.equal(readFileSync(join(p.cwd,frozen.image.path),'utf8'),chartSVG(100))
    assert.deepEqual(receive(),changed)
    assert.equal(readdirSync(join(dir,'候选')).length,2)
    writeFileSync(path+'.'+drawing,'incomplete')
    assert.throws(receive,/SVG|源码/)
    assert.deepEqual(p.open(),changed)
    writeFileSync(path+'.'+drawing,drawing==='tex'?tikz+'\n':chartSVG(101))
    const sourceOnly=receive(),latest=sourceOnly.current!.items[0].candidate
    assert.ok(latest?.kind==='image'&&latest.drawing)
    assert.notEqual(latest.drawing.sha,candidate.drawing.sha)
    assert.equal(latest.sha,candidate.sha)
    const voted=p.run({kind:'decide',token:sourceOnly.token,id,vote:'approve'})
    paint(102)
    assert.throws(receive,/人工决定/)
    assert.deepEqual(p.open(),voted)
    assert.equal(readdirSync(join(dir,'候选')).length,3)
  }
})

test('legacy visual answer digests baseline once on explicit receive without replacing review state',async t=>{
  for(const decided of [false,true]){
    const p=await book(t),start=p.open(),id=start.rows[2].id
    const waiting=p.run({kind:'request',token:start.token,items:[{id,note:''}]}),round=waiting.current!
    const dir=join(p.cwd,round.directory),answer=(expression:string,reason='核对公式')=>writeFileSync(join(dir,'图文答复.json'),JSON.stringify({
      request_id:round.requestId,items:[{id,kind:'formula',syntax:'tex',expression,reason}],
    }))
    answer('a+b')
    const first=p.run({kind:'receive',token:waiting.token})
    const db=new DatabaseSync(join(p.cwd,'..','store','publication.sqlite'))
    try{
      const saved=db.prepare('SELECT state FROM visual_reviews').get()!
      const legacy=JSON.parse(String(saved.state))
      delete legacy.current.answerSha
      legacy.current.items[0].candidate.reason='legacy stored candidate'
      db.prepare('UPDATE visual_reviews SET state=?').run(JSON.stringify(legacy))
      const opened=p.open()
      assert.equal((opened.current as StoredRound).answerSha,undefined)
      assert.equal(opened.current!.items[0].candidate!.reason,'legacy stored candidate')
      const before=decided?p.run({kind:'decide',token:opened.token,id,vote:'approve'}):opened
      const revision=()=>Number(db.prepare('SELECT revision FROM visual_reviews').get()!.revision)
      const history=()=>Number(db.prepare('SELECT count(*) AS n FROM visual_history').get()!.n)
      const initial={revision:revision(),history:history()}
      assert.deepEqual(p.open(),before)
      assert.deepEqual({revision:revision(),history:history()},initial)
      const baselined=p.run({kind:'receive',token:before.token})
      assert.equal((baselined.current as StoredRound).answerSha,sha(readFileSync(join(dir,'图文答复.json'))))
      assert.deepEqual(baselined.current!.items,before.current!.items)
      assert.deepEqual(baselined.choices,before.choices)
      assert.equal(revision(),initial.revision+1)
      assert.equal(history(),initial.history+1)
      assert.deepEqual(p.run({kind:'receive',token:baselined.token}),baselined)
      assert.equal(revision(),initial.revision+1)
      assert.equal(history(),initial.history+1)
      answer('a-b','later changed answer')
      if(decided){
        assert.throws(()=>p.run({kind:'receive',token:baselined.token}),/人工决定/)
        assert.deepEqual(p.open(),baselined)
      }else{
        const changed=p.run({kind:'receive',token:baselined.token}),candidate=changed.current!.items[0].candidate
        assert.ok(candidate?.kind==='formula')
        assert.equal(candidate.expression,'a-b')
        assert.equal(candidate.reason,'later changed answer')
      }
    }finally{db.close()}
  }
})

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
  assert.ok(!p.sources().some(r=>r.path===published.file!.path))
  const updated=p.send({command:'list'}).items.find(r=>r.path===published.file!.path)!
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
  await p.resume()
  const key=saved.published.file.key
  const opened=p.send({command:'visual',key,operation:{kind:'open'}})
  assert.deepEqual(opened.rows.map(r=>[r.n,r.id]),initial.rows.slice(1).map(r=>[r.n,r.id]))
  assert.deepEqual(opened.choices,{})
  assert.equal(opened.rows.find(r=>r.id===x2.id)!.previous_translation,'先算 $x$，价格 $10。再算 $x$。')
  assert.equal(opened.rows.find(r=>r.id===x2.id)!.current_translation,blocks[2].inline[0].text)
  const manifest=json(join(dirname(output),'图文决定.json'))
  assert.deepEqual(manifest.decisions.map((d:{id:string})=>d.id),[dirt.id,x2.id])
  assert.equal(manifest.decisions[0].original,'原图/'+dirt.id+'.png')
  assert.deepEqual(p.open().choices,manual.choices)
  writeFileSync(join(dirname(output),'图文决定.json'),'{}')
  assert.throws(()=>p.send({command:'visual',key,operation:{kind:'open'}}),/变化/)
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
  writeFileSync(file,JSON.stringify({inventory:'suspects',items:[{...row,id:'one'}]}))
  const key=p.sources().find(row=>row.group==='issues')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const list=run({kind:'open'})
  assert.equal(list.coverage,'suspects')
  assert.equal(list.skipped,0)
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
  unit.initial='潮水升高。$x$'
  unit.status='edited'
  unit.targetVersion=2
  const {checksum,...body}=source
  source.checksum=fingerprint(body)
  writeFileSync(cache,JSON.stringify(source))
  const run=(operation:VisualOperation)=>{
    const listed=p.send({command:'list'})
    const key=[...listed.items,...listed.visualBases??[]].find(v=>v.name==='cache.json')!.key
    return p.send({command:'visual',key,operation})
  }
  const initial=run({kind:'open'})
  assert.equal(initial.rows.length,1)
  assert.equal(initial.rows[0].current_translation,unit.target)
  assert.equal(initial.rows[0].previous_translation,unit.initial)
  const changed=run({kind:'mark',token:initial.token,id:initial.rows[0].id,choice:{mode:'edit',syntax:'tex',expression:'h_1'}})
  const output=run({kind:'publish',token:changed.token}).published!.file!
  assert.match(readFileSync(join(p.cwd,output.path),'utf8'),/潮水上涨。\$h_1\$/)
  const revised=p.send({command:'visual',key:output.key,operation:{kind:'open'}})
  assert.equal(revised.rows[0].previous_translation,unit.target)
  assert.equal(revised.rows[0].current_translation,'潮水上涨。$h_1$')
  assert.deepEqual(json(cache),source)
  const edition=join(p.chat,'cache-修订-第一版.json')
  const updated=structuredClone(body)
  updated.items.find((u:{source:string})=>u.source.includes('tide')).sourceChanged=true
  writeFileSync(edition,JSON.stringify({...updated,checksum:fingerprint(updated)}))
  const key=p.send({command:'visual_sources'}).items.find(f=>f.name==='cache-修订-第一版.json')!.key
  const next=p.send({command:'visual',key,operation:{kind:'open'}})
  assert.equal(next.rows[0].current_translation,unit.target)
  assert.equal(next.rows[0].previous_translation,undefined)
  writeFileSync(cache,JSON.stringify({...source,checksum:'0'.repeat(64)}))
  assert.throws(()=>run({kind:'open'}),/快照校验/)
})

test('verified Markdown revisions compare only the bound lines, with no inheritance via filenames or duplicate expressions',async t=>{
  const p=await book(t),file=join(p.dir,'对照.md')
  const source='第一处 $x$。\r\n\r\n第二处 $x$。\r\n'
  writeFileSync(file,source)
  const key=p.sources().find(f=>f.name==='对照.md')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const original=run({kind:'open'}),id=original.rows[1].id
  assert.equal(original.rows[1].previous_translation,undefined)
  const changed=run({kind:'mark',token:original.token,id,choice:{mode:'edit',syntax:'tex',expression:'y'}})
  const saved=run({kind:'publish',token:changed.token}).published!.file!
  const revised=p.send({command:'visual',key:saved.key,operation:{kind:'open'}})
  assert.equal(revised.rows[0].previous_translation,undefined)
  assert.equal(revised.rows[1].previous_translation,'第二处 $x$。')
  assert.equal(revised.rows[1].current_translation,'第二处 $y$。')
  writeFileSync(join(p.dir,saved.name),readFileSync(join(p.cwd,saved.path)))
  const unrelated=p.sources().find(f=>f.name===saved.name&&f.key!==saved.key)!
  const copy=p.send({command:'visual',key:unrelated.key,operation:{kind:'open'}})
  assert.equal(copy.rows[1].previous_translation,undefined)
  assert.equal(copy.rows[1].current_translation,undefined)
})

test('only registered prose-only Markdown revisions can be reopened after the last image is removed',async t=>{
  const p=await book(t),file=join(p.dir,'内容.md')
  writeFileSync(file,'正文\r\n\r\n![页眉](media/dirt.png)\r\n')
  const key=p.sources().find(f=>f.name==='内容.md')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const original=run({kind:'open'}),id=original.rows[0].id
  const omitted=run({kind:'mark',token:original.token,id,choice:{mode:'omit'}})
  const saved=run({kind:'publish',token:omitted.token}).published!.file!
  assert.equal(readFileSync(join(p.cwd,saved.path),'utf8'),'正文\r\n\r\n\r\n')
  assert.ok(p.sources().some(f=>f.key===saved.key))
  assert.deepEqual(p.send({command:'visual',key:saved.key,operation:{kind:'open'}}).rows,[])
  assert.deepEqual(readFileSync(join(p.cwd,dirname(saved.path),'原图',id+'.png')),pixel(120))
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

test('visual pre-vector pending requests still accept only verified legacy PNGs',async t=>{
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
  const baseline=storedAnswerDigest(legacy)
  assert.equal(visualAnswerDigest(home,legacy),baseline)
  writeFileSync(png,pixel(141))
  assert.notEqual(visualAnswerDigest(home,legacy),baseline)
  assert.throws(()=>receiveVisual(home,inventory,legacy,baseline),/读取期间/)
  receiveVisual(home,inventory,legacy)
  const next=legacy.items[0].candidate
  assert.ok(next?.kind==='image'&&next.sha===sha(pixel(141)))
  assert.deepEqual(readFileSync(join(p.cwd,image.image.path)),pixel(140))
})

test('visual text candidates replace whole book figures, preserve backups and inherit mode and notes on retry',async t=>{
  const p=await book(t),start=p.open(),[dirt,chart]=start.rows
  const waiting=p.run({kind:'request',token:start.token,imageNote:'图片全局：先核对表格结构',items:[
    {id:dirt.id,note:'误识别为花纹，恢复数据表',mode:'text'},
    {id:chart.id,note:'恢复正文而不是图片',mode:'text'},
  ]})
  assert.equal(waiting.current?.drawing,undefined)
  assert.equal(waiting.current?.imageNote,'图片全局：先核对表格结构')
  assert.match(waiting.current!.prompt,/非图片.*正文|正文.*非图片/)
  const first=waiting.current!,dir=join(p.cwd,first.directory)
  const task=json(join(dir,'本轮任务.json'))
  assert.equal(task.imageNote,'图片全局：先核对表格结构')
  assert.ok(task.items.every((item:{mode:string,global_note:string})=>item.mode==='text'&&item.global_note===task.imageNote))
  const text={kind:'text',content:'涨潮时水位按观测曲线变化。',caption:'图 1　潮汐说明',reason:'误识别图片已恢复为正文'}
  writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:first.requestId,items:[
    {kind:'text',id:dirt.id,content:'',rows:[['00','A′'],['1','2']],caption:'数据表说明',reason:'恢复矩形数据'},
    {...text,id:chart.id},
  ]}))
  const compare=p.run({kind:'receive',token:waiting.token})
  assert.ok(compare.current?.items.every(item=>item.candidate?.kind==='text'))
  const dirtApproved=p.run({kind:'decide',token:compare.token,id:dirt.id,vote:'approve'})
  const redo=p.run({kind:'decide',token:dirtApproved.token,id:chart.id,vote:'redo',note:'补充落潮说明'})
  const retry=p.run({kind:'retry',token:redo.token})
  assert.deepEqual(retry.current?.items.map(item=>({id:item.id,mode:item.mode,note:item.note})),
    [{id:chart.id,mode:'text',note:'补充落潮说明'}])
  assert.equal(retry.current?.imageNote,'图片全局：先核对表格结构')
  assert.match(retry.current!.prompt,/上一版文本/)
  const second=retry.current!,dir2=join(p.cwd,second.directory)
  assert.equal(json(join(dir2,'本轮任务.json')).items[0].mode,'text')
  writeFileSync(join(dir2,'图文答复.json'),JSON.stringify({request_id:second.requestId,items:[
    {...text,id:chart.id,content:'涨潮与落潮均按观测曲线变化。'},
  ]}))
  const checked=p.run({kind:'receive',token:retry.token})
  const approved=p.run({kind:'decide',token:checked.token,id:chart.id,vote:'approve'})
  const saved=p.run({kind:'publish',token:approved.token}).published!.file!
  const output=join(p.cwd,saved.path),blocks=json(output).chapters[0].blocks
  assert.equal(blocks[0].kind,'table')
  assert.deepEqual(blocks[0].rows,[['00','A′'],['1','2']])
  assert.equal(blocks[0].header_rows,undefined)
  assert.deepEqual(blocks[1],{kind:'paragraph',page:5,inline:[{text:'数据表说明'}]})
  assert.equal(blocks[2].inline[0].text,'涨潮与落潮均按观测曲线变化。')
  assert.deepEqual(blocks[3],{kind:'paragraph',page:6,inline:[{text:'图 1　潮汐说明'}]})
  assert.ok(blocks.slice(0,4).every((block:object)=>!JSON.stringify(block).includes('"asset"')))
  for(const [id,original] of [[dirt.id,pixel(120)],[chart.id,pixel(100)]] as const){
    assert.deepEqual(readFileSync(join(dirname(output),'原图',id+'.png')),original)
    assert.equal(existsSync(join(dirname(output),'media',id+'.png')),false)
  }
  assert.deepEqual(json(p.file),p.data)
})

test('visual text answers reject empty, ambiguous and non-rectangular content',async t=>{
  const p=await book(t),start=p.open(),chart=start.rows[1]
  const waiting=p.run({kind:'request',token:start.token,items:[{id:chart.id,note:'恢复表格',mode:'text'}]})
  const dir=join(p.cwd,waiting.current!.directory),request_id=waiting.current!.requestId
  const invalid=[
    {content:'   '},{content:'正文',rows:[['甲']]},{content:'',rows:[]},
    {content:'',rows:[[]]},{content:'',rows:[['  ','']]},{content:'',rows:[['00','A′'],['1']]},{content:'内容',header:true},
    {content:'甲'.repeat(12001)},{content:'',rows:[Array(501).fill('甲')]},
    {content:'',rows:Array(10001).fill(['甲'])},{content:'',rows:[['甲'.repeat(4001)]]},
  ]
  for(const value of invalid){
    writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id,items:[
      {kind:'text',id:chart.id,caption:'说明',reason:'恢复文本',...value},
    ]}))
    const limit=value.content.length>12000?'12000':(value.rows?.length??0)>10000?'10000':
      (value.rows?.[0]?.length??0)>500?'500':(value.rows?.[0]?.[0]?.length??0)>4000?'4000':''
    assert.throws(()=>p.run({kind:'receive',token:waiting.token}),limit?new RegExp(chart.id+'.*'+limit):/格式|矩形|内容/)
    assert.equal(p.open().current?.status,'waiting')
  }
  const valid=(data:object)=>visualAnswer.safeParse({request_id,items:[
    {kind:'text',id:chart.id,caption:'说明',reason:'恢复文本',...data},
  ]}).success
  assert.equal(valid({content:'甲'.repeat(12000)}),true)
  assert.equal(valid({content:'',rows:[Array(500).fill('甲')]}),true)
  assert.equal(valid({content:'',rows:Array(10000).fill(['甲'])}),true)
  assert.equal(valid({content:'',rows:[['甲'.repeat(4000)]]}),true)
})

test('restoring a table preserves note links, page evidence, IDs, user choices and original files on reopen',async t=>{
  const p=await book(t),doc=json(p.file),blocks=doc.chapters[0].blocks
  const note={id:'note-link',note:'n1',label:'1'},sources=['p6-01','p7-03']
  Object.assign(blocks[1],{id:'figure',kind:'table-image',sources,last_ref_page:7,number:'表 8',
    inline:[{text:'Table 8',styles:['italic']},note]})
  blocks[2].id='figure-caption'
  blocks[3].inline=[{text:'前文'},{id:'glyph',asset:{path:'media/dirt.png',alt:'字符'}},{text:'后文'}]
  const file=join(p.dir,'结构稿.json')
  writeFileSync(file,JSON.stringify(doc))
  const key=p.sources().find(f=>f.name==='结构稿.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'open'}),[,table,formula,glyph]=start.rows
  const omit=run({kind:'mark',token:start.token,id:table.id,choice:{mode:'omit'}})
  assert.throws(()=>run({kind:'publish',token:omit.token}),/图注.*注释/)
  const reset=run({kind:'mark',token:omit.token,id:table.id,choice:null})
  const waiting=run({kind:'request',token:reset.token,items:[table,glyph].map(r=>({id:r.id,mode:'text',note:'恢复内容'}))})
  const {directory,requestId}=waiting.current!
  writeFileSync(join(p.cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
    {kind:'text',id:table.id,content:'',rows:[['时间','水位'],['3','$x$']],header:true,caption:'表 8',reason:'恢复表格'},
    {kind:'text',id:glyph.id,content:'潮',caption:'',reason:'补字'},
  ]}))
  let state=run({kind:'receive',token:waiting.token})
  for(const {id} of [table,glyph])state=run({kind:'decide',id,token:state.token,vote:'approve'})
  const saved=run({kind:'publish',token:state.token}).published!.file!
  const output=join(p.cwd,saved.path),copy=json(output),result=copy.chapters[0].blocks
  assert.equal(result[1].kind,'table')
  assert.equal(result[1].id,'figure')
  assert.equal(result[1].number,'表 8')
  assert.equal(result[2].id,'figure-caption-2')
  for(const block of result.slice(1,3)){
    assert.equal(block.page,6)
    assert.equal(block.last_ref_page,7)
    assert.deepEqual(block.sources,sources)
    assert.equal(block.asset,undefined)
  }
  assert.deepEqual(result[2].inline,[{text:'表 8',styles:['italic']},note])
  assert.deepEqual(result[4].inline,[{text:'前文'},{id:'glyph',text:'潮'},{text:'后文'}])
  assert.deepEqual(copy.notes,doc.notes)
  assert.deepEqual(json(file),doc)
  assert.deepEqual(readFileSync(join(dirname(output),'原图',table.id+'.png')),pixel(100))
  assert.deepEqual(readFileSync(join(dirname(output),'原图',glyph.id+'.png')),pixel(120))
  const reopened=p.send({command:'visual',key:saved.key,operation:{kind:'open'}})
  assert.equal(reopened.rows[1].n,start.rows.length+1)
  assert.equal(reopened.rows[2].id,formula.id)
  assert.deepEqual(run({kind:'open'}).choices,state.choices)
})

test('complex notes, body text and independent caption decisions cannot vanish on replacement or omission',()=>{
  const note={note:'n1',label:'1'},asset={path:'media/chart.png'}
  const make=(inline:object[],kind='figure')=>readStructure({metadata:{title:'海潮'},chapters:[{id:'c',title:'',
    blocks:[{kind,asset,inline}]}]})
  const text={content:'恢复正文',caption:'翻译说明'}
  const split=[{text:'Before'},note,{text:'After'}]
  assert.throws(()=>visitBook(make(split),()=>({text})),/图注/)
  assert.throws(()=>visitBook(make(split),()=>({omit:true})),/图注/)
  assert.throws(()=>visitBook(make([{text:'$x$'}]),row=>row.kind==='formula'?{keep:true}:{text}),/独立决定/)
  assert.throws(()=>visitBook(make([{text:'$x$'}]),row=>row.kind==='formula'?{tex:'y'}:{text}),/独立决定/)
  for(const part of [{asset,...note},{asset,text:'已有正文'}]){
    assert.throws(()=>visitBook(make([part],'paragraph'),()=>({omit:true})),/正文|注释/)
    assert.throws(()=>visitBook(make([part],'paragraph'),()=>({text:{content:'甲',caption:''}})),/正文|注释/)
  }
  const unchanged=make(split)
  visitBook(unchanged,()=>({text:{content:'恢复正文',caption:'BeforeAfter'}}))
  assert.deepEqual(unchanged.chapters[0].blocks[1].inline,split)
})

test('a previously accepted out-of-bounds text answer fails closed before exposing a broken copy',async t=>{
  const p=await book(t),start=p.open(),id=start.rows[0].id
  const state=p.run({kind:'mark',token:start.token,id,choice:{mode:'keep'}})
  const db=new DatabaseSync(join(p.cwd,'..','store','publication.sqlite'))
  t.after(()=>db.close())
  const record=JSON.parse(String(db.prepare('SELECT state FROM visual_reviews').get()!.state))
  record.choices[id]={mode:'accepted',round:1,candidate:{kind:'text',content:'甲'.repeat(12001),caption:'',reason:'恢复文字'}}
  db.prepare('UPDATE visual_reviews SET state=?').run(JSON.stringify(record))
  assert.throws(()=>p.run({kind:'publish',token:state.token}),/12000/)
  assert.equal(p.open().published,undefined)
  assert.equal(p.sources().some(file=>file.path.includes('图文修订-')),false)
  assert.deepEqual(json(p.file),p.data)
})

test('readback blocks valid individual text that overflows a chapter title or hides subsequent Markdown equations',async t=>{
  const p=await book(t),doc=json(p.file)
  doc.chapters[0].title_inline=[{text:'观测'},{asset:{path:'media/dirt.png'}}]
  writeFileSync(join(p.dir,'书稿.json'),JSON.stringify(doc))
  writeFileSync(join(p.dir,'标题.md'),'# 标题\n![图](media/chart.png)\n\n正文 $x$。')
  for(const [name,content,caption] of [['书稿.json','甲'.repeat(799),''],['标题.md','~~~\n误入代码块','图']]){
    const key=p.sources().find(f=>f.name===name)!.key
    const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
    const opened=run({kind:'open'}),id=opened.rows[0].id
    const waiting=run({kind:'request',token:opened.token,items:[{id,mode:'text',note:'恢复内容'}]})
    const {directory,requestId}=waiting.current!
    writeFileSync(join(p.cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
      {kind:'text',id,content,caption,reason:'恢复段落'},
    ]}))
    const compare=run({kind:'receive',token:waiting.token})
    const approved=run({kind:'decide',token:compare.token,id,vote:'approve'})
    assert.throws(()=>run({kind:'publish',token:approved.token}),/结构校验|公式边界/)
    const retry=run({kind:'open'})
    assert.equal(retry.published,undefined)
    assert.deepEqual(retry.choices,approved.choices)
  }
  assert.ok(!p.sources().some(f=>f.path.includes('图文修订-')))
})

test('visual text Markdown keeps header and headerless table rows distinct',()=>{
  const rows=[['00','A′'],['1','2']]
  const source='![Tide](media/chart.png "Fig 1")\n'
  const plain=visitMarkdown(source,()=>({text:{content:'',rows,caption:'说明'}}))
  assert.equal(plain,'|  |  |\n| --- | --- |\n| 00 | A′ |\n| 1 | 2 |\n\n说明\n')
  const headed=visitMarkdown(source,()=>({text:{content:'',rows,header:true,caption:''}}))
  assert.equal(headed,'| 00 | A′ |\n| --- | --- |\n| 1 | 2 |\n')
  const mixed=visitMarkdown(source.replace('\n','\r\n'),()=>({text:{content:'',rows:[['$\\frac{a}{b}$','A|B']],caption:'注'}}))
  assert.equal(mixed,'|  |  |\r\n| --- | --- |\r\n| $\\frac{a}{b}$ | A\\|B |\r\n\r\n注\r\n')
  assert.doesNotMatch(plain,/!\[/)
  assert.doesNotMatch(headed,/!\[/)
})

test('visual text captions become one literal Markdown paragraph and plain book inline text',()=>{
  const source='![Tide](media/chart.png "Fig 1")\n'
  const cases=[
    ['# 标题',String.raw`\# 标题`],
    ['- 项目',String.raw`\- 项目`],
    ['+ 项目',String.raw`\+ 项目`],
    ['* 项目',String.raw`\* 项目`],
    ['1. 项目',String.raw`1\. 项目`],
    ['> 引用',String.raw`\> 引用`],
    ['---',String.raw`\-\-\-`],
    ['*em*',String.raw`\*em\*`],
    ['`code`','\\`code\\`'],
    ['~~strike~~',String.raw`\~\~strike\~\~`],
    ['<span>text</span>',String.raw`\<span\>text\<\/span\>`],
    ['[label](https://example.invalid)',String.raw`&#91;label&#93;(https\:\/\/example\.invalid)`],
    ['![alt](image.png)',String.raw`\!&#91;alt&#93;(image\.png)`],
    ['第一段\n\n第二段','第一段 第二段'],
    [String.raw`目录\图\注`,String.raw`目录\\图\\注`],
    ['甲　乙','甲　乙'],
  ]
  for(const [caption,expected] of cases){
    const output=visitMarkdown(source,()=>({text:{content:'恢复正文',caption}}))
    assert.equal(output,'恢复正文\n\n'+expected+'\n')
    assert.equal(output.trimEnd().split(/\r?\n/).length,3)
    visitMarkdown(output,()=>assert.fail('a literal caption must not create equations or images'))
  }
  assert.equal(source,'![Tide](media/chart.png "Fig 1")\n')
  const data=readStructure({metadata:{title:'海潮'},chapters:[{id:'c',title:'',blocks:[
    {kind:'figure',page:4,asset:{path:'media/chart.png'},inline:[{text:'Fig 1'}]},
  ]}]})
  const jsonCaption='# 标题\n\n- 项目\n![alt](x) 目录\\path > quote --- *em* `code` ~~strike~~ <span>text</span> [label](https://example.invalid)'
  const jsonText='# 标题 - 项目 ![alt](x) 目录\\path > quote --- *em* `code` ~~strike~~ <span>text</span> [label](https://example.invalid)'
  visitBook(data,()=>({text:{content:'正文',caption:jsonCaption}}))
  assert.equal(data.chapters[0].blocks.length,2)
  assert.deepEqual(data.chapters[0].blocks[1],{id:undefined,kind:'paragraph',page:4,inline:[{text:jsonText}]})
})

test('visual text book tables mark only an explicit header and leave empty captions absent',()=>{
  const data=readStructure({metadata:{title:'海潮'},chapters:[{id:'c',title:'',blocks:[
    {kind:'figure',page:4,asset:{path:'media/chart.png'},inline:[{text:'Fig 1'}]},
  ]}]})
  visitBook(data,()=>({text:{content:'',rows:[['00','A′'],['1','2']],header:true,caption:''}}))
  const blocks=data.chapters[0].blocks
  assert.equal(blocks.length,1)
  assert.equal(blocks[0].kind,'table')
  assert.equal(blocks[0].header_rows,1)
  assert.deepEqual(blocks[0].rows,[[
    {inline:[{text:'00'}],header:true},{inline:[{text:'A′'}],header:true},
  ],['1','2']])
})

test('visual redraw requests translate Chinese visual content, recommend external generation only and separate global notes',async t=>{
  const p=await book(t),start=p.open(),[,chart,formula]=start.rows
  const waiting=p.run({kind:'request',token:start.token,imageNote:'图片补充：保留原始刻度',formulaNote:'公式补充：保留编号',items:[
    {id:chart.id,note:'翻译坐标轴'},{id:formula.id,note:'修正字体'},
  ]})
  const round=waiting.current!
  assert.equal(round.imageNote,'图片补充：保留原始刻度')
  assert.equal(round.formulaNote,'公式补充：保留编号')
  const task=json(join(p.cwd,round.directory,'本轮任务.json'))
  assert.equal(task.items[0].global_note,'图片补充：保留原始刻度')
  assert.equal(task.items[1].global_note,'公式补充：保留编号')
  assert.match(round.prompt,/表格、统计图、流程图、图注和图中正文/)
  assert.match(round.prompt,/简体中文/)
  assert.match(round.prompt,/推荐.*外部生成|建议.*外部生成/)
  assert.match(round.prompt,/禁止调用.*生图模型/)
  p.run({kind:'cancel',token:waiting.token})
})

test('inline Markdown admits only a single line and preserves neighbouring text, title and source bytes',async t=>{
  const p=await book(t),file=join(p.dir,'行内与独立图.md')
  const source='前文 ![行内](media/chart.png) 后文\n\n![独立](media/chart.png "独立图注")\n'
  writeFileSync(file,source)
  const key=p.sources().find(row=>row.name==='行内与独立图.md')!.key
  const run=(operation:VisualOperation):VisualState=>p.send({command:'visual',key,operation})
  const opened=run({kind:'open'}),[inline,standalone]=opened.rows
  assert.deepEqual(opened.rows.map(row=>row.display),[false,true])
  const waiting=run({kind:'request',token:opened.token,items:[{id:inline.id,note:'恢复行内公式',mode:'text'}]})
  const {directory,requestId}=waiting.current!
  const answer=(content:string,extra:object={})=>writeFileSync(join(p.cwd,directory,'图文答复.json'),JSON.stringify({
    request_id:requestId,items:[{kind:'text',id:inline.id,content,caption:'',reason:'恢复行内文字',...extra}],
  }))
  for(const content of ['a\nb','$$x$$','\\[x\\]','\\frac{x}{y}','$x','![x](media/chart.png)']){
    answer(content)
    assert.throws(()=>run({kind:'receive',token:waiting.token}),/行内|图片|定界符/)
  }
  answer('',{rows:[['a']]})
  assert.throws(()=>run({kind:'receive',token:waiting.token}),/行内/)
  answer('$x$',{caption:'额外段落'})
  assert.throws(()=>run({kind:'receive',token:waiting.token}),/行内/)
  answer('$x$')
  const compare=run({kind:'receive',token:waiting.token})
  const accepted=run({kind:'decide',token:compare.token,id:inline.id,vote:'approve'})
  const saved=run({kind:'publish',token:accepted.token}).published!.file!
  assert.equal(readFileSync(join(p.cwd,saved.path),'utf8'),'前文 $x$ 后文\n\n![独立](media/'+standalone.id+'.png "独立图注")\n')
  const revised=p.send({command:'visual',key:saved.key,operation:{kind:'open'}})
  assert.deepEqual(revised.rows.map(r=>r.id),['eq-0003',standalone.id])
  assert.deepEqual(readFileSync(join(p.cwd,dirname(saved.path),'原图',inline.id+'.png')),pixel(100))
  const text={content:'恢复正文',caption:'说明'}
  assert.throws(()=>visitMarkdown(source,()=>({text})),/独立/)
  const output=visitMarkdown(source,item=>item.display?{text}:undefined)
  assert.equal(output,'前文 ![行内](media/chart.png) 后文\n\n恢复正文\n\n说明\n')
  assert.equal(readFileSync(file,'utf8'),source)
})

test('visual mixed redraw text and formula prompts scope instructions and compose all histories',async t=>{
  const p=await book(t),start=p.open(),[dirt,chart,formula]=start.rows
  const waiting=p.run({kind:'request',token:start.token,items:[
    {id:dirt.id,note:'恢复文本',mode:'text'},
    {id:chart.id,note:'重绘图表',mode:'redraw'},
    {id:formula.id,note:'修正公式'},
  ]})
  const first=waiting.current!
  assert.doesNotMatch(first.prompt,/一律/)
  assert.match(first.prompt,/mode 为 redraw（或缺省）的图片/)
  assert.match(first.prompt,/mode 为 text 的图片/)
  const dir=join(p.cwd,first.directory)
  htmlChart(dir,chart.id,140)
  writeFileSync(join(dir,'图文答复.json'),JSON.stringify({request_id:first.requestId,items:[
    {id:dirt.id,kind:'text',content:'恢复正文',caption:'文本说明',reason:'恢复文本'},
    {id:chart.id,kind:'image',drawing:'html',caption:'重绘说明',reason:'重绘图表'},
    {id:formula.id,kind:'formula',syntax:'tex',expression:'a+b',reason:'修正公式'},
  ]}))
  let state=p.run({kind:'receive',token:waiting.token})
  for(const id of [dirt.id,chart.id,formula.id])state=p.run({kind:'decide',token:state.token,id,vote:'redo',note:'继续核对'})
  const retry=p.run({kind:'retry',token:state.token}).current!
  assert.match(retry.prompt,/上一版成图与可用源码、上一版文本、上一版公式/)
  assert.match(retry.prompt,/重绘图片.*备份原图.*保留源码/)
  assert.match(retry.prompt,/文本项.*备份原图.*普通段落/)
  assert.match(retry.prompt,/公式项.*更新公式/)
})

test('an old published placeholder translation loses its handoff, not its votes or history',async t=>{
  const {run,open,id,cwd,waiting,answer,resume}=await translationReview(t)
  const compared=answer(waiting)
  const approved=run({kind:'translation',token:compared.token,id,vote:'approve'})
  const kept=run({kind:'decide',token:approved.token,id,vote:'keep'})
  const saved=run({kind:'publish',token:kept.token})
  const previous=join(cwd,saved.published!.directory,'图文决定.json'),bytes=readFileSync(previous)
  const db=new DatabaseSync(join(cwd,'..','store','publication.sqlite'))
  try{
    const output=JSON.parse(String(db.prepare('SELECT data FROM visual_outputs').get()!.data))
    assert.equal(output.translationReview,'readback-v1')
    const record=JSON.parse(String(db.prepare('SELECT state FROM visual_reviews').get()!.state))
    record.translations[id].proposal='未提供现成译文'
    record.current.items.find((t:{id:string})=>t.id===id).candidate.translation.proposal='未提供现成译文'
    db.prepare('UPDATE visual_reviews SET state=?').run(JSON.stringify(record))
  }finally{db.close()}
  await resume()
  const reopened=open()
  assert.equal(reopened.published,undefined)
  assert.deepEqual(reopened.translations?.[id],{...kept.translations![id],proposal:'未提供现成译文'})
  assert.deepEqual(reopened.choices,kept.choices)
  assert.throws(()=>run({kind:'publish',token:reopened.token}),/占位/)
  const undone=run({kind:'translation',token:reopened.token,id,vote:null})
  assert.equal(undone.translations?.[id],undefined)
  assert.deepEqual(readFileSync(previous),bytes)
})
