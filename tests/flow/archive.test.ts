import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID as uuid,createHash} from 'node:crypto'
import {readFileSync,mkdirSync,mkdtempSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {execFileSync} from 'node:child_process'
import {PublicationService} from '../../packages/core/publication.ts'
import {applyBook,fromText} from '../../packages/core/rules/book.ts'
import {builtins} from '../../packages/contracts/studio.ts'
import {makeUnit,normalizeBook,projectBook,slots} from '../../packages/core/flow/document.ts'
import {markImported,validateReplacement} from '../../packages/core/flow/quality.ts'
import {localName} from '../../packages/core/flow/uploads.ts'
import type {FlowView} from '../../packages/contracts/flow.ts'
import type {StudioJob} from '../../packages/contracts/studio.ts'

const picture='mineru/imports/synthetic/originals/images/chart.png'
const png=execFileSync('python',['-E','-P','-B','-X','utf8','-c',
  "import sys;from PIL import Image;Image.new('RGB',(320,80),'#145967').save(sys.stdout.buffer,'PNG')"])
const sha=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
const matrix=String.raw`\begin{matrix}a\\[2pt]b\end{matrix}`
function archive(){
  const book={metadata:{title:'Cloud study',creator:'测试作者'},chapters:[{
    id:'c0',title:'Foreword',heading_sources:['p0010-r01-l0001'],blocks:[
      {kind:'paragraph',sources:['p0011-r01-l0002'],inline:[
        {text:'Water at 2.5 m.'},{note:'note',id:'r',label:'1'},{text:'A short observation.'}]},
      {kind:'figure',asset:{path:picture,page:11,alt:'水面',sha256:sha(png)},inline:[{text:'The water'}]},
      {kind:'formula',inline:[],asset:{page:12,candidate_tex:String.raw`2\mathrm{H}_{2}+\mathrm{O}_{2}\rightarrow 2\mathrm{H}_{2}\mathrm{O}`,tex_verified:false}},
      {kind:'paragraph',inline:[{text:'100% keep: Newton, 2026.'}]},
      {kind:'formula',asset:{page:12,candidate_tex:'$$'+matrix+'$$'}}
    ]}],notes:[{chapter:'c0',id:'note',label:'1',blocks:[{kind:'paragraph',inline:[{text:'Observation note.'}]}]}],issues:[]}
  const row=(slot_path:(string|number)[],source_text:string,translated_text:string,keep=false)=>({
    source_text,translated_text,translation_status:keep?7:1,
    extra:{ainiee_pdf:{translation_policy:keep?'preserve_source':'translate',slot_path}}})
  const para=(i:number,j=0)=>['chapters',0,'blocks',i,'inline',j,'text']
  const items=[row(['metadata','title'],'Cloud study','云图笔记'),
    row(['chapters',0,'title'],'Foreword','序言'),
    row(para(0),'Water at 2.5 m.','水深二点五米。'),row(para(0,2),'A short observation.','一则短记。'),
    row(para(1),'The water','水面图'),row(para(3),'100% keep: Newton, 2026.','',true),
    row(['notes',0,'blocks',0,'inline',0,'text'],'Observation note.','测量说明。')]
  return {book,cache:{files:{fixture:{items}}}}
}
test('a verified old cache keeps slots, figures, TeX, footnotes and its numeric decisions',async t=>{
  const tmp=resolve('.local/evidence');mkdirSync(tmp,{recursive:true})
  const root=mkdtempSync(join(tmp,'legacy-'))
  const service=new PublicationService(root,resolve('workers/pdf_epub.py'))
  t.after(()=>service.close())
  const send=(command:string,data:object)=>service.books.dispatch({type:'flow.v1',command,...data}) as Promise<any>
  const put=async(id:string,name:string,data:unknown)=>{
    const bytes=Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data)),file=uuid()
    await send('file',{id,file,name,sha256:sha(bytes),size:bytes.length})
    const part={id,file,data:bytes.toString('base64'),offset:0}
    await send('append',part)
    assert.equal((await send('append',part)).received,bytes.length)
  }
  const {book,cache}=archive()
  const open=async(cacheData:unknown,photo=png)=>{
    const upload=uuid()
    await put(upload,'cache.json',cacheData);await put(upload,'book.json',book)
    await put(upload,picture,photo)
    return send('create',{id:uuid(),mode:'reflow',input:{kind:'folder',title:'旧稿',upload}}) as Promise<FlowView>
  }
  const changed=structuredClone(cache)
  changed.files.fixture.items[1].source_text='an unrelated chapter'
  await assert.rejects(open(changed),/不一致/)
  await assert.rejects(open(cache,Buffer.from('not the original image')),/原图|摘要/)
  const p=await open(cache)
  const {id}=p
  const current=(v:FlowView)=>({id,revision:v.revision})
  assert.equal(p.title,'云图笔记')
  assert.deepEqual(p.formats,{formulas:2,figures:1,footnotes:1,scans:0})
  assert.equal(p.total,8)
  assert.equal(p.ready,p.total)
  const units=(await send('units',{...current(p),offset:0})).rows
  assert.equal(units[0].page,10)
  assert.equal(units[1].page,11)
  assert.deepEqual(units[1].referencedNotes,['1'])
  assert.equal(units[7].noteLabel,'1')
  assert.equal(units[4].page,12)
  assert.equal(units[4].keep,true)
  assert.equal(units[5].target,'100% keep: Newton, 2026.')
  assert.equal(units[5].keep,true)
  const ready=await send('confirm',{...current(p),op:uuid()})
  const checked=await send('checks',{...current(ready),offset:0})
  assert.equal(checked.totals.error,0)
  assert.ok(checked.rows.some((row:{message:string})=>row.message.includes('旧稿')))
  await assert.rejects(send('edit',{...current(ready),op:uuid(),unit:units[1].id,layer:'target',value:'水深 3.5 米。'}),/小数|数字/)
  const v=await send('check',{...current(ready),op:uuid(),hash:checked.hash})
  const output=uuid(),work=join(root,'studio',output)
  const studio=(command:string,data:object={})=>service.studio({type:'studio.v1',command,id:output,...data}) as StudioJob
  const input={...v.details,source:{kind:'flow',...current(v),purpose:'final'},format:'all'}
  assert.throws(()=>studio('start',{input:{...input,title:'擅自变更'}}),/设置已变化/)
  assert.ok(!existsSync(work))
  const fresh=output
  let job=studio('start',{id:fresh,input})
  for(let i=0;i<600&&job.state==='running';i++){await delay(200);job=studio('get',{id:fresh})}
  assert.equal(job.state,'done',job.error)
  const dest=join(root,'studio',fresh)
  assert.ok(job.result?.files.epub&&job.result?.files.tex)
  const report=JSON.parse(readFileSync(join(dest,'report.json'),'utf8'))
  assert.equal(report.checks.nativeMath,2)
  assert.deepEqual(report.checks.epubFormulas,{mathText:0,chemistryText:1,images:1})
  const tex=readFileSync(join(dest,'tex/main.tex'),'utf8')
  assert.ok(tex.includes(matrix))
  assert.ok(tex.includes('\\rightarrow')&&tex.includes('水面图')&&tex.includes('测量说明'))
  assert.equal(tex.match(/\\includegraphics\[/g)?.length,1)
  assert.doesNotMatch(tex,/math-.*\.png/)
  assert.ok(existsSync(join(work,'book.json')))
  execFileSync('python',['-E','-P','-B','-X','utf8','-c',String.raw`
import sys, zipfile, pathlib
dest=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(dest/'book.epub') as z:
    body=''.join(z.read(n).decode() for n in z.namelist() if n.endswith('.xhtml'))
    assert all(s in body for s in ['水面图','测量说明','doc-noteref','doc-backlink','水深二点五米'])
    assert '2H₂ + O₂ → 2H₂O' in body and 'class="chemistry"' in body
    assert len([n for n in z.namelist() if n.startswith('EPUB/assets/math-')])==1
with zipfile.ZipFile(dest/'source.zip') as z:
    assert len([n for n in z.namelist() if n.startswith('media/')])==1
if (dest/'book.pdf').exists():
    import pymupdf
    with pymupdf.open(dest/'book.pdf') as doc:
        body=''.join(''.join(p.get_text().split()) for p in doc)
        assert all(s in body for s in ['测量说明','水面图','一则短记'])
        assert sum(len(p.get_images()) for p in doc)==1
`,dest])
  console.log('Synthetic archive proof',dest,'PDF',!!job.result?.files.pdf)
})
test('only already imported numeric differences can be retained, never new token changes',()=>{
  const u=makeUnit(slots(fromText('Alpha α 2.5 m','稿',uuid))[1],1,'pro')
  u.target='阿尔法二点五米'
  markImported(u)
  validateReplacement(u,'阿尔法为二点五米')
  validateReplacement(u,'α 为 2.5 米')
  assert.throws(()=>validateReplacement(u,'α 为 3.5 米'))
  assert.throws(()=>validateReplacement(u,'阿尔法\\(x\\)'))
  assert.throws(()=>validateReplacement(u,'⟦AT:foo⟧'))
  const link={...u,source:'https://example.org/x 2.5',target:'旧稿',importedTokens:undefined}
  markImported(link)
  assert.throws(()=>validateReplacement(link,'旧稿'))
  const base=fromText('Newton, 2026.\nThe value is $x$.','稿',uuid)
  const units=slots(base).map((s,i)=>makeUnit(s,i,'reflow'))
  units[1].keep=true
  const transformed=applyBook(projectBook(base,units,u=>u.target),builtins[0].settings.rules)
  assert.equal(slots(transformed.book)[1].text,units[1].source)
  for(const s of ['../book.json','file:///x','media/../book.png','media//image.png','media/.c.png','images/x.svg'])
    assert.equal(localName(s),false)
})
test('a scan-only formula is kept until replaced, then stored as editable math in a reusable copy',async t=>{
  const tmp=resolve('.local/tmp');mkdirSync(tmp,{recursive:true})
  const root=mkdtempSync(join(tmp,'scan-'))
  const svc=new PublicationService(root,resolve('workers/pdf_epub.py'))
  t.after(()=>svc.close())
  const upload=uuid(),id=uuid()
  const send=(command:string,params:object)=>svc.books.dispatch({type:'flow.v1',command,id,...params}) as Promise<any>
  const figure={kind:'formula',inline:[],page:3,asset:{path:picture,sha256:sha(png)}}
  const book={metadata:{title:'测试'},chapters:[{id:'c1',title:'一',blocks:[figure]}]}
  for(const [name,bytes] of [['book.json',Buffer.from(JSON.stringify(book))],[picture,png]] as const){
    const file=uuid()
    await send('file',{id:upload,file,name,sha256:sha(bytes),size:bytes.length})
    await send('append',{id:upload,file,offset:0,data:bytes.toString('base64')})
  }
  const p=await send('create',{mode:'reflow',input:{kind:'folder',title:'测试',upload}})
  assert.equal(p.formats.scans,1)
  const rows=await send('units',{revision:p.revision,offset:0,filter:'formula'})
  const unit=rows.rows[0].id
  const f=await send('image',{unit,offset:0})
  assert.deepEqual(Buffer.from(f.data,'base64'),png)
  await assert.rejects(send('image',{unit:uuid(),offset:0}))
  const edit={unit,revision:p.revision,layer:'source',op:uuid()}
  await assert.rejects(send('edit',{...edit,value:'$a$ and $b$'}),/数学式/)
  await assert.rejects(send('edit',{...edit,value:String.raw`\frac{x{y}`}),/数学式/)
  await assert.rejects(send('edit',{...edit,value:'\\ce{SO42-}'}),/化学式/)
  const v=await send('edit',{...edit,value:String.raw`\frac{3}{4}`})
  assert.equal(v.formats.formulas,1)
  assert.equal(v.formats.scans,0)
  assert.equal(v.formats.figures,0)
  const snapshot=JSON.parse(readFileSync(join(root,'flows',id,'cache.json'),'utf8'))
  assert.equal(snapshot.book.chapters[0].blocks[0].asset,undefined)
  assert.equal(snapshot.items[1].target,String.raw`\[\frac{3}{4}\]`)
  assert.deepEqual(Buffer.from((await send('image',{unit,offset:0})).data,'base64'),png)
})

test('display-only paragraphs and formula blocks share the same editable math path',()=>{
  const blocks=[
    {kind:'paragraph',inline:[{text:'$$x^2$$'}]},
    {kind:'formula',inline:[{text:String.raw`\frac{1}{2}`}]},
    {kind:'formula',asset:{candidate_tex:String.raw`\(A+B\)`}},
    {kind:'paragraph',inline:[{text:'Price $3 and $4.'}]},
    {kind:'paragraph',inline:[{text:'  $$x$$  '}]},
    {kind:'formula',asset:{candidate_tex:'$$x^{$$'}},
  ]
  const {book,formats}=normalizeBook({metadata:{title:'TeX'},chapters:[{id:'a',title:'a',blocks}]},'',()=>undefined)
  assert.equal(formats.formulas,5)
  assert.deepEqual(slots(book).slice(1).map(s=>[s.kind,s.text]),[
    ['formula','$$x^2$$'],['formula',String.raw`\[\frac{1}{2}\]`],['formula',String.raw`\[A+B\]`],
    ['paragraph','Price $3 and $4.'],['formula','  $$x$$  '],['formula','\\[x^{\\]'],
  ])
})
