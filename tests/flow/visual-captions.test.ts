import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {test,type TestContext} from 'node:test'
import type {VisualOperation,VisualState} from '../../packages/contracts/visual-review.ts'
import {readStructure,visitBook,visitMarkdown} from '../../packages/core/flow/visual-document.ts'
import {project} from './review-fixture.ts'

// Two synthetic 1 x 1 pixels with different colours.
const original=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQE0sGAADVAJA0yx9dAAAAAElFTkSuQmCC','base64')
const replacement=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPYI5YMAALHATZKkySaAAAAAElFTkSuQmCC','base64')
const sha256=createHash('sha256').update(replacement).digest('hex')
const asset={path:'media/a.png',alt:'meaningful-alt'}
const manuscript=(chapter:object)=>({metadata:{title:'海潮'},chapters:[{id:'c',title:'',blocks:[],...chapter}]})

async function source(t:TestContext,data:object|string){
  const p=await project(t),dir=join(p.chat,'底稿')
  const name=typeof data==='string'?'底稿.md':'book.json'
  mkdirSync(join(dir,'media'),{recursive:true})
  writeFileSync(join(dir,'media','a.png'),original)
  writeFileSync(join(dir,name),typeof data==='string'?data:JSON.stringify(data))
  const key=p.send({command:'visual_sources'}).items.find(item=>item.name===name)!.key
  const run=(operation:VisualOperation):VisualState=>p.send({command:'visual',key,operation})
  const start=run({kind:'open'})
  return {...p,dir,run,start,id:start.rows[0].id}
}

async function upload(t:TestContext,data:object|string){
  const {send,run,id,start,cwd,dir}=await source(t,data)
  const transfer=send({command:'begin',kind:'png',size:replacement.length,sha256,purpose:'visual'})
  send({command:'append',id:transfer.id,offset:0,data:replacement.toString('base64')})
  const file=send({command:'finish',id:transfer.id})
  const compare=run({kind:'upload',id,token:start.token,key:file.key})
  const accepted=run({kind:'decide',token:compare.token,id,vote:'approve'})
  const saved=run({kind:'publish',token:accepted.token}).published!
  assert.deepEqual(readFileSync(join(cwd,saved.directory,'media',id+'.png')),replacement)
  assert.deepEqual(readFileSync(join(cwd,saved.directory,'原图',id+'.png')),original)
  assert.deepEqual(readFileSync(join(dir,'media','a.png')),original)
  return readFileSync(join(cwd,saved.file!.path),'utf8')
}

test('uploading a chapter title image leaves the title, description and other runs intact',async t=>{
  const title_inline=[{text:'a '},{asset},{text:' b'}]
  const doc=manuscript({title:'a meaningful-alt b',title_inline})
  const result=JSON.parse(await upload(t,doc))
  assert.deepEqual(result,manuscript({title:'a meaningful-alt b',title_inline:[
    {text:'a '},{asset:{...asset,path:'media/img-0001.png',sha256}},{text:' b'},
  ]}))
})

test('Markdown uploads change only the destination, preserving alt, title, delimiters and spacing',async t=>{
  for(const bytes of ['![meaningful-alt](media/a.png "Figure 1")','![A  B](<media/a.png>\t "Figure 1")\r\n']){
    assert.equal(await upload(t,bytes),bytes.replace('media/a.png','media/img-0001.png'))
  }
})

test('redrawing a caption and editing math preserve Markdown cell boundaries',()=>{
  const header='| Key | Mark | Unit |\n| --- | --- | --- |\n'
  const input=header+'| 1 | ![Tide](media/a.png "Figure 1") | m |\n'
  const revised=visitMarkdown(input,()=>({asset:{path:'media/z.svg'},caption:'A|B'}))
  assert.equal(revised,header+'| 1 | ![Tide](media/z.svg "A&#124;B") | m |\n')
  const formula=header+'| 1 | $x$ | m |\n'
  assert.throws(()=>visitMarkdown(formula,()=>({tex:'|x|'})),/\\vert/)
  const adjacent=header+'| 1 | ![a](a.png) $x$ ![b](b.png) | m |\n'
  assert.throws(()=>visitMarkdown(adjacent,row=>row.kind==='formula'?{tex:'|x|'}:undefined),/\\vert/)
  assert.equal(visitMarkdown(formula,()=>({tex:'\\vert x\\vert'})),formula.replace('$x$','$\\vert x\\vert$'))
  assert.equal(visitMarkdown('Outside $x$.\n',()=>({tex:'|x|'})),'Outside $|x|$.\n')
})

async function captionVote(t:TestContext,doc:object|string,proposal:string){
  const {run,start,id,send,cwd}=await source(t,doc)
  const first=run({kind:'request',token:start.token,items:[{id,note:'校正图注'}]})
  const {directory,requestId}=first.current!
  writeFileSync(join(cwd,directory,'重绘',id+'.html'),
    '<meta charset="utf-8"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M0 0 L20 20"/></svg>')
  const item={id,kind:'image',drawing:'html',caption:'New tide',reason:'图注核对'}
  writeFileSync(join(cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[item]}))
  const original=run({kind:'receive',token:first.token})
  const revised=run({kind:'decide',token:original.token,id,vote:'approve'})
  const key=run({kind:'publish',token:revised.token}).published!.file!.key
  const review=(operation:VisualOperation)=>send({command:'visual',key,operation})
  const opened=review({kind:'open'})
  assert.equal(opened.rows[0].current_translation,'New tide')
  const next=review({kind:'request',token:opened.token,items:[{id,note:'复核图注'}]})
  const path=join(cwd,next.current!.directory)
  writeFileSync(join(path,'重绘',id+'.html'),readFileSync(join(cwd,directory,'重绘',id+'.html')))
  writeFileSync(join(path,'图文答复.json'),JSON.stringify({
    request_id:next.current!.requestId,items:[{...item,translation_proposal:proposal}],
  }))
  const compared=review({kind:'receive',token:next.token})
  const kept=review({kind:'decide',token:compared.token,id,vote:'keep'})
  const approved=review({kind:'translation',token:kept.token,id,vote:'approve'})
  const saved=review({kind:'publish',token:approved.token}).published!
  const text=readFileSync(join(cwd,saved.file!.path),'utf8')
  const target=JSON.parse(readFileSync(join(cwd,saved.directory,'图文决定.json'),'utf8')).decisions[0].translation_target
  return {target,text,prompt:saved.prompt!}
}

test('Markdown title and alt targets safely encode delimiters and survive a second parse',async t=>{
  for(const [doc,expected] of [
    ['![Tide](media/a.png "First tide")','Title &quot;B&quot; &#124; [1]'],
    ['![First tide](media/a.png)','Title "B" &#124; &#91;1&#93;'],
  ]){
    const {text,target}=await captionVote(t,doc,'Title "B" | [1]')
    assert.equal(text.slice(target.start,target.end),target.current)
    assert.equal(target.replacement,expected)
    const out=text.slice(0,target.start)+target.replacement+text.slice(target.end)
    const seen:string[]=[]
    visitMarkdown(out,part=>{seen.push(part.caption);return undefined})
    assert.deepEqual(seen,[expected])
  }
})

test('a matching accessibility label follows an approved caption in JSON and Markdown',async t=>{
  const proposed='Title "B" | [1]'
  const json=await captionVote(t,manuscript({blocks:[
    {kind:'figure',asset:{...asset,alt:'Tide'},caption:'Tide',inline:[{text:'Tide'}]},
  ]}),proposed)
  assert.deepEqual(json.target.mirrors,[
    {path:['chapters',0,'blocks',0,'caption']},{path:['chapters',0,'blocks',0,'asset','alt']},
  ])
  assert.equal(json.target.replacement,proposed)
  const {target,text}=await captionVote(t,'![Tide](media/a.png "Tide")',proposed)
  assert.deepEqual(target.mirrors,[{start:2,end:10}])
  const label='Title &quot;B&quot; &#124; &#91;1&#93;'
  assert.equal(target.replacement,label)
  let out=text
  for(const {start,end} of [target,...target.mirrors]){
    assert.equal(text.slice(start,end),target.current)
    out=out.slice(0,start)+target.replacement+out.slice(end)
  }
  const seen:string[]=[]
  visitMarkdown(out,part=>{seen.push(part.caption,part.quote);return undefined})
  assert.deepEqual(seen,[label,label])
})

test('approving a caption updates all matching caption fields without changing an independent alt',async t=>{
  const {target,text,prompt}=await captionVote(t,manuscript({blocks:[
    {kind:'figure',asset,caption:'Tide',image_caption:'Tide',inline:[{id:'note',text:'Tide',styles:['italic']}]},
  ]}),'Final tide')
  assert.match(prompt,/mirrors/)
  assert.deepEqual(target.path,['chapters',0,'blocks',0,'inline',0,'text'])
  assert.deepEqual(target.mirrors,[{path:['chapters',0,'blocks',0,'caption']},{path:['chapters',0,'blocks',0,'image_caption']}])
  const copy=JSON.parse(text)
  for(const {path} of [target,...target.mirrors]){
    const owner=path.slice(0,-1).reduce((current:any,key:string|number)=>current[key],copy)
    assert.equal(owner[path.at(-1)],target.current)
    owner[path.at(-1)]=target.replacement
  }
  const doc=readStructure(copy),titles:string[]=[]
  visitBook(doc,p=>{titles.push(p.caption);return undefined})
  assert.deepEqual(titles,['Final tide'])
  assert.equal(doc.chapters[0].blocks[0].asset?.alt,asset.alt)
})

test('redrawing an image leaves independent Markdown alt text and uncaptioned title glyphs intact',()=>{
  const markdown='![meaningful-alt](<media/a.png> "Figure 1")'
  const revised=visitMarkdown(markdown,()=>({asset:{path:'media/fig.svg'},caption:'图 1'}))
  assert.equal(revised,'![meaningful-alt](<media/fig.svg> "图 1")')
  const doc=readStructure(manuscript({title:'a meaningful-alt b',title_inline:[{text:'a '},{asset},{text:' b'}]}))
  visitBook(doc,()=>({asset:{path:'media/fig.svg'},caption:''}))
  assert.equal(doc.chapters[0].title,'a meaningful-alt b')
  assert.equal(doc.chapters[0].title_inline?.[1].asset?.alt,asset.alt)
})

test('redrawing a figure cannot overwrite independent text, and preserves styled caption runs and notes',()=>{
  const label={id:'label',text:'Original',styles:['italic']}
  const make=(inline:object[],image_caption='Original')=>readStructure(manuscript({blocks:[
    {kind:'figure',asset,caption:'Original',image_caption,inline},
  ]}))
  const redraw=()=>({asset:{path:'media/new.svg'},caption:'新图注'})
  const independent=make([{...label,text:'Independent text'}])
  assert.throws(()=>visitBook(independent,redraw),/图注/)
  assert.equal(independent.chapters[0].blocks[0].inline[0].text,'Independent text')
  assert.throws(()=>visitBook(make([label],'Independent text'),redraw),/图注/)
  assert.throws(()=>visitBook(make([{...label,text:'Ori'},{text:'ginal'}]),redraw),/图注/)
  const note={id:'n',note:'note',label:'1'}
  const doc=make([label,note])
  visitBook(doc,redraw)
  assert.deepEqual(doc.chapters[0].blocks[0],{
    kind:'figure',asset:{...asset,path:'media/new.svg'},caption:'新图注',image_caption:'新图注',
    inline:[{...label,text:'新图注'},note],
  })
})

for(const kind of ['text','image'] as const)test(kind+' answers check every new caption formula and keep untouched source math',async t=>{
  const old='原图 $x^{$',doc=manuscript({blocks:[{kind:'figure',asset,inline:[{text:old}]}]})
  const {run,cwd,start,id}=await source(t,doc)
  const waiting=run({kind:'request',token:start.token,items:[{id,note:'核对内容'}]})
  const {requestId,directory}=waiting.current!
  if(kind==='image')writeFileSync(join(cwd,directory,'重绘',id+'.html'),
    '<meta charset="utf-8"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M0 0 L20 20"/></svg>')
  const answer=(caption:string,token:string)=>{
    const body=kind==='image'?{drawing:'html'}:{content:'恢复正文'}
    const item={id,kind,caption,reason:'核对内容',...body}
    writeFileSync(join(cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[item]}))
    return run({kind:'receive',token})
  }
  for(const caption of ['新图 $a$ 和 $x^{$','新图 $a$ 和 \\[x^{\\]','新图 \\frac{x}{y}']){
    assert.throws(()=>answer(caption,waiting.token),/公式|定界符/)
    assert.equal(run({kind:'open'}).current?.status,'waiting')
  }
  const same=answer(old,waiting.token)
  const valid='图 $a$ 和 $x^{2}$'
  const compare=answer(valid,same.token)
  const accepted=run({kind:'decide',token:compare.token,id,vote:'approve'})
  const saved=run({kind:'publish',token:accepted.token}).published!
  const blocks=JSON.parse(readFileSync(join(cwd,saved.file!.path),'utf8')).chapters[0].blocks
  assert.equal(blocks.at(-1).inline[0].text,valid)
})

test('recovering an inline glyph or formula cannot split a Markdown table cell',()=>{
  const table='| Key | Symbol | Unit |\r\n| --- | --- | --- |\r\n| A | ![bar](media/a.png) | volts |\r\n'
  const recover=(content:string)=>visitMarkdown(table,()=>({text:{content,caption:''}}))
  assert.equal(recover('|'),'| Key | Symbol | Unit |\r\n| --- | --- | --- |\r\n| A | \\| | volts |\r\n')
  assert.equal(recover('*x*|_y_'),table.replace('![bar](media/a.png)','\\*x\\*\\|\\_y\\_'))
  assert.equal(recover('a|b $\\vert x\\vert$'),table.replace('![bar](media/a.png)','a\\|b $\\vert x\\vert$'))
  assert.throws(()=>recover('$|x|$'),/\\vert/)
  assert.throws(()=>recover('$x\\\\|y$'),/\\vert/)
})

test('literal brackets and units are not reinterpreted as equations when a restored Markdown copy reopens',()=>{
  for(const [source,content,caption] of [
    ['A ![scan](media/a.png) 值为 2。',' (m) [cm]',''],
    ['![scan](media/a.png)','恢复为文字','表 1. 高度 (m) [原表]'],
  ]){
    const copy=visitMarkdown(source,()=>({text:{content,caption}}))
    const found:string[]=[]
    visitMarkdown(copy,item=>{found.push(item.quote);return undefined})
    assert.deepEqual(found,[])
  }
})

test('an unsafe inline formula leaves the Markdown answer open for correction before approval',async t=>{
  const table='| ID | Mark | Unit |\n| --- | --- | --- |\n| A | ![bar](media/a.png) | volts |\n'
  const {run,start,id,cwd,dir}=await source(t,table)
  const waiting=run({kind:'request',token:start.token,items:[{id,note:'还原字形'}]})
  const {requestId,directory}=waiting.current!
  const answer=(content:string)=>{
    const item={id,kind:'text',content,caption:'',reason:'还原字形'}
    writeFileSync(join(cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[item]}))
    return run({kind:'receive',token:waiting.token})
  }
  assert.throws(()=>answer('$|x|$'),/\\vert/)
  const compare=answer('|')
  const approved=run({kind:'decide',id,token:compare.token,vote:'approve'})
  const copy=run({kind:'publish',token:approved.token}).published!.file!
  assert.equal(readFileSync(join(cwd,copy.path),'utf8'),table.replace('![bar](media/a.png)','\\|'))
  assert.equal(readFileSync(join(dir,'底稿.md'),'utf8'),table)
})

for(const kind of ['image','text','markdown'] as const)test('independent translation decisions follow the caption of an accepted '+kind+' answer',async t=>{
  const doc=kind==='markdown'?'段落 👀\r\n\r\n![潮位](media/a.png "Tide")\r\n\r\n图 1. 潮高':manuscript({
    blocks:[{kind:'figure',asset,inline:[{id:'label',text:'Tide',styles:['italic']}]}],
  })
  const {run,send,cwd,start,id}=await source(t,doc)
  const current=kind==='markdown'?'图 1. 潮高':'现成图注',proposal='译文建议 (米)',different='随图答复的另一图注'
  function candidate(review:typeof run,token:string,caption:string,asText=false,translation_proposal?:string){
    const waiting=review({kind:'request',token,items:[{id,note:'核对图片'}]})
    const {directory,requestId}=waiting.current!
    if(!asText)writeFileSync(join(cwd,directory,'重绘',id+'.html'),
      '<meta charset="utf-8"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M0 0 L20 20"/></svg>')
    const graphic=asText?{kind:'text',content:'恢复正文'}:{kind:'image',drawing:'html'}
    const item={...graphic,id,caption,translation_proposal,reason:'核对图片'}
    writeFileSync(join(cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[item]}))
    const compare=review({kind:'receive',token:waiting.token})
    return review({kind:'decide',id,vote:'approve',token:compare.token})
  }
  const first=candidate(run,start.token,current)
  const key=run({kind:'publish',token:first.token}).published!.file!.key
  const review=(operation:VisualOperation)=>send({command:'visual',key,operation})
  const opened=review({kind:'open'})
  assert.equal(opened.rows[0].current_translation,current)
  const accepted=candidate(review,opened.token,different,kind!=='image',proposal)
  const kept=review({kind:'translation',token:accepted.token,id,vote:'keep'})
  const saved=review({kind:'publish',token:kept.token}).published!
  const savedText=readFileSync(join(cwd,saved.file!.path),'utf8')
  if(kind==='markdown')assert.equal(savedText,'段落 👀\r\n\r\n恢复正文\r\n\r\n图 1\\. 潮高\r\n\r\n图 1. 潮高')
  else{
    const blocks=JSON.parse(savedText).chapters[0].blocks
    assert.deepEqual(blocks.at(-1).inline,[{id:'label',text:current,styles:['italic']}])
    if(kind==='text')assert.deepEqual(blocks[0].inline,[{text:'恢复正文'}])
  }
  const manifest=readFileSync(join(cwd,saved.directory,'图文决定.json'),'utf8')
  assert.doesNotMatch(manifest,/译文建议|随图答复的另一图注/)
  const reopened=review({kind:'open'})
  assert.equal(reopened.translations?.[id].vote,'keep')
  const undone=review({kind:'translation',token:reopened.token,id,vote:null})
  const adopted=review({kind:'translation',token:undone.token,id,vote:'approve'})
  const later=review({kind:'publish',token:adopted.token}).published!
  const output=readFileSync(join(cwd,later.file!.path),'utf8')
  assert.equal(output,savedText)
  const decision=JSON.parse(readFileSync(join(cwd,later.directory,'图文决定.json'),'utf8')).decisions[0]
  assert.equal(decision.translation.proposal,proposal)
  assert.equal(decision.translation.current,current)
  if(kind==='image')assert.equal(decision.translated_caption,undefined)
  if(kind==='markdown'){
    const expected='图 1\\. 潮高',start=output.indexOf(expected)
    assert.deepEqual(decision.translation_target,{start,end:start+expected.length,current:expected,replacement:'译文建议 (米)'})
  }else{
    assert.deepEqual(decision.translation_target,{
      path:['chapters',0,'blocks',kind==='text'?1:0,'inline',0,'text'],current,replacement:proposal,
    })
  }
})
