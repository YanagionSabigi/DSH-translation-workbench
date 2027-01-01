import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,linkSync,readFileSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync,symlinkSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {Rounds} from '../../packages/core/flow/rounds.ts'
import {ProjectShelf} from '../../packages/core/flow/shelf.ts'
import {ProjectMaterials} from '../../packages/core/flow/materials.ts'
import {PublicationService} from '../../packages/core/publication.ts'
import {blockBytes} from '../../packages/contracts/publication.ts'
import {composeBookPrompt,draftOutputs,matchDraftOutput,checkIds,type Choice} from '../../packages/contracts/compose-book.ts'
import {defaultOptions,checkText,active} from '../../packages/contracts/check-options.ts'
import {describePage,pageDefaults,typography} from '../../packages/contracts/typography.ts'
import {type BookSource,type DraftSelection} from '../../packages/contracts/book-draft.ts'
import {type Material,type MaterialAction,type MaterialAnswer} from '../../packages/contracts/book-material.ts'
import {readFindings} from '../../packages/ui/flow/findings.ts'
import {vocabulary} from '../../packages/ui/flow/vocabulary.ts'

const hash=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
const options:Choice={stage:'quick',template:'epub',format:'epub',domain:'math',article:false,white:false,compatible:false,checks:checkIds}
async function scenario(t:TestContext){
  const tmp=resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  const dir=mkdtempSync(join(tmp,'materials-')),cwd=join(dir,'session'),root=join(dir,'store')
  mkdirSync(cwd)
  const pub=new PublicationService(root,resolve('workers/pdf_epub.py'),{live:true,
    model:async()=>{throw Error('must not send')}},undefined,cwd)
  t.after(()=>pub.close())
  async function bind(title:string):Promise<BookSource>{
    const id=randomUUID()
    const data=await pub.books.dispatch({type:'flow.v1',command:'create',mode:'quick',id,
      input:{kind:'text',title,text:'A quiet garden.'}}) as {revision:number}
    return {kind:'book',id,revision:data.revision}
  }
  const source=await bind('手记')
  const send=<A extends MaterialAction>(action:A,s=source)=>pub.materials({type:'book-material.v1',source:s,action}) as MaterialAnswer<A>
  const prepare=(patch:Partial<DraftSelection>={})=>pub.prepareDraft({type:'book-draft.v1',stage:'quick',
    domain:'math',template:'epub',source,...patch})
  const project=join(cwd,'翻译项目','手记'),work=join(project,'工作文件')
  return {send,prepare,pub,cwd,project,work,bind,source,dir,root}
}

test('preference keys follow directories and keep two imports of the same title independent',async t=>{
  const {send,prepare,bind}=await scenario(t)
  const first=send({command:'list'}).projectKey
  assert.match(first??'',/^[a-f0-9]{64}$/)
  prepare()
  assert.equal(send({command:'list'}).projectKey,first)
  const copy=await bind('手记')
  const other=send({command:'list'},copy).projectKey
  assert.match(other??'',/^[a-f0-9]{64}$/)
  assert.notEqual(other,first)
})

test('material lists are read-only, version paths are unique and changed guides are preserved',async t=>{
  const {send,prepare,cwd,project,work}=await scenario(t)
  const before=readFileSync(join(work,'cache.json'))
  const list=send({command:'list'})
  assert.ok(list.items.every(v=>v.group==='terms'))
  assert.ok(!existsSync(join(cwd,'预设配置')))
  const first=prepare(),second=prepare()
  assert.equal(first.guide,second.guide)
  assert.notEqual(first.edition,second.edition)
  assert.equal(existsSync(join(work,'会话稿')),false)
  assert.equal(readdirSync(join(project,'成品')).length,0)
  const text=composeBookPrompt(options,first)
  const placement=text.split('\n').find(line=>line.includes('图片位置采用'))!
  assert.match(placement,/图注.*自然段末尾.*注释位置采用「章节尾注」/)
  assert.ok(text.startsWith('# 整书翻译\n')&&text.includes('## 材料')&&text.replace(placement+'\n','').length<850)
  assert.ok(text.length<960,'keep the new placement guidance concise')
  assert.doesNotMatch(text,/A quiet garden\./)
  assert.match(text,/分派子智能体（subagent）.*术语组.*等我确认后.*初翻组.*复核组.*排版组.*禁止共写/)
  assert.doesNotMatch(composeBookPrompt({...options,delegate:false},first),/subagent|初翻组/)
  assert.ok(text.includes(first.edition!)&&text.includes(first.guide!))
  const guide=join(cwd,first.guide!)
  const manual=readFileSync(guide,'utf8')
  for(const s of ['原始 OCR','保留','Unicode','图片','物理页','脚注','稳定段号','外部命令','数据库'])assert.ok(manual.includes(s),s)
  writeFileSync(guide,'personal instructions')
  const third=prepare()
  assert.notEqual(first.guide,third.guide)
  assert.equal(readFileSync(guide,'utf8'),'personal instructions')
  assert.equal(readFileSync(join(cwd,third.guide!),'utf8'),manual)
  assert.match(composeBookPrompt({...options,delegate:true},third),/subagent/)
  assert.deepEqual(readFileSync(join(work,'cache.json')),before)
})

test('standalone drafts bind the current on-disk guide without overwriting an earlier edition',async t=>{
  const {prepare,cwd}=await scenario(t)
  const guides=join(cwd,'预设配置','任务指南')
  mkdirSync(guides,{recursive:true})
  for(const [stage,title] of [['layout','排版'],['checks','规格检查']] as const){
    const prior=join(guides,title+'.md')
    writeFileSync(prior,'旧版指南，保留我的改动')
    const files=prepare({stage,domain:undefined,template:stage==='layout'?'epub':undefined})
    const saved=join(cwd,files.guide!)
    assert.notEqual(saved,prior)
    assert.equal(readFileSync(prior,'utf8'),'旧版指南，保留我的改动')
    const guide=readFileSync(saved,'utf8')
    assert.doesNotMatch(guide,/复用[^。]*词表|按需查阅所选模组|读取所选目录/)
    if(stage==='checks')assert.match(guide,/没有相应路径时.*不自行加载/)
    assert.ok(composeBookPrompt({...options,layoutOnly:true,stage},files).includes(files.guide!))
  }
})

test('catalog is scoped to the book, rejects links, changed artifacts, wrong roles and caller paths',async t=>{
  const {send,prepare,cwd,work,project,dir,bind,source,pub}=await scenario(t)
  const other=await bind('秋')
  const outside=join(dir,'elsewhere')
  mkdirSync(outside)
  writeFileSync(join(outside,'secret.md'),'NEVER READ')
  const parent=join(work,'会话稿')
  mkdirSync(parent)
  symlinkSync(outside,join(parent,'重定向'),'junction')
  linkSync(join(outside,'secret.md'),join(parent,'fake.md'))
  const title='初稿`#0.md'
  const content=Buffer.alloc(blockBytes+25,78)
  writeFileSync(join(parent,title),content)
  writeFileSync(join(parent,'script.js'),'arbitrary')
  writeFileSync(join(project,'成品','book.epub'),'EPUB')
  const list=send({command:'list'})
  const items=list.items.filter(v=>v.group==='work')
  assert.deepEqual(items.map(v=>v.name),[title])
  const {key}=items[0]
  const first=send({command:'read',key,offset:0})
  assert.equal(first.size,content.length)
  assert.equal(Buffer.from(first.data,'base64').length,blockBytes)
  assert.equal(Buffer.from(send({command:'read',key,offset:blockBytes}).data,'base64').length,25)
  assert.throws(()=>send({command:'read',key,offset:0},other))
  assert.throws(()=>prepare({source:other,basis:key}))
  assert.throws(()=>prepare({cover:key}))
  assert.throws(()=>prepare({lexicon:key}))
  assert.throws(()=>prepare({attachment:key}))
  assert.throws(()=>pub.materials({type:'book-material.v1',source,action:{command:'read',path:cwd,offset:0}}))
  const input=prepare({basis:key})
  assert.ok(input.basis?.endsWith(title))
  assert.ok(!composeBookPrompt(options,input).includes(title))
  writeFileSync(join(parent,title),'a new file')
  assert.throws(()=>prepare({basis:key}),/刷新/)
  assert.throws(()=>send({command:'read',key,offset:0}),/刷新/)
  assert.deepEqual(readdirSync(outside),['secret.md'])
})

test('review uploads validate project, retries, length, format, cancellation, and exact selected attachment',async t=>{
  const {send,prepare,work,bind,cwd,root}=await scenario(t)
  const other=await bind('冬')
  const original=Buffer.concat([Buffer.from('%PDF-1.4\n'),Buffer.alloc(blockBytes,62),Buffer.from('%%EOF')])
  const start=(file:Buffer,checksum=hash(file))=>send({command:'begin',size:file.length,kind:'pdf',sha256:checksum}).id
  const id=start(original),part=original.subarray(0,blockBytes).toString('base64')
  assert.throws(()=>send({command:'append',id,offset:0,data:part},other))
  assert.throws(()=>send({command:'append',id,offset:1,data:part}))
  for(let i=0;i<2;i++)assert.equal(send({command:'append',id,offset:0,data:part}).received,blockBytes)
  assert.throws(()=>send({command:'append',id,offset:0,data:'YmFk'}))
  send({command:'append',id,offset:blockBytes,data:original.subarray(blockBytes).toString('base64')})
  assert.throws(()=>send({command:'finish',id},other))
  const item=send({command:'finish',id})
  assert.deepEqual(readFileSync(join(cwd,item.path)),original)
  assert.throws(()=>send({command:'finish',id}))
  const a=start(original)
  send({command:'cancel',id:a})
  assert.throws(()=>send({command:'finish',id:a}))
  for(const [text,wrong] of [['bad data',false],['%PDF-1.4',true]] as const){
    const bad=Buffer.from(text),token=start(bad,wrong?hash(original):hash(bad))
    send({command:'append',id:token,offset:0,data:bad.toString('base64')})
    assert.throws(()=>send({command:'finish',id:token}))
  }
  assert.equal(readdirSync(join(work,'审校反馈')).length,1)
  assert.deepEqual(readdirSync(join(root,'review-inbox')),[])
  const files=prepare({stage:'review',attachment:item.key})
  const text=composeBookPrompt({...options,stage:'review',review:'pdf'},files)
  assert.ok(text.includes(item.path)&&text.includes('批注 PDF')&&!text.includes('%PDF'))
  assert.throws(()=>composeBookPrompt({...options,stage:'review',review:'weread'},files))
  assert.throws(()=>prepare({stage:'review',attachment:item.key,source:other}))
})

test('direct draft requests reject visual replacements instead of treating them as WeRead exports',async t=>{
  const {send,prepare}=await scenario(t)
  const upload=(kind:'png'|'md',data:Buffer,visual=false)=>{
    const {id}=send({command:'begin',kind,size:data.length,sha256:hash(data),...(visual?{purpose:'visual' as const}:{})})
    send({command:'append',id,offset:0,data:data.toString('base64')})
    return send({command:'finish',id})
  }
  const image=upload('png',Buffer.from('89504e470d0a1a0a','hex'),true)
  assert.equal(image.group,'feedback')
  assert.match(image.name,/^替代图-.*\.png$/)
  assert.throws(()=>prepare({stage:'review',attachment:image.key}),/微信读书导出的 JSON、Markdown 或 TXT/)
  const notes=upload('md',Buffer.from('合成划线'))
  const selected=prepare({stage:'review',attachment:notes.key})
  assert.equal(selected.attachmentKind,'weread')
  assert.equal(selected.attachment,notes.path)
})

test('rule scopes, modes, evidence format and rendered typography stay independent',async t=>{
  const {prepare}=await scenario(t)
  const files=prepare({stage:'checks',template:undefined})
  const values=defaultOptions()
  for(const key of checkIds)values.fields[key]=[]
  values.fields.names=['person']
  values.modes.person='C'
  assert.deepEqual(active(values),['names'])
  const prompt=()=>composeBookPrompt({...options,stage:'checks',checks:active(values),options:values},files)
  assert.match(prompt(),/人名翻译模式 C/)
  assert.doesNotMatch(prompt(),/人名翻译模式 D|半角|缩写|核查清单|段落与数字|subagent/)
  values.fields.names=[];values.fields.punctuation=['quotes'];values.modes.quotes='corner'
  assert.match(prompt(),/「」/)
  assert.doesNotMatch(prompt(),/全角|半角|人名翻译模式|数字与单位/)
  values.fields.punctuation=[];values.fields.images=['debris']
  assert.match(prompt(),/污渍/)
  assert.doesNotMatch(prompt(),/列错位|化学式|公式|图注指向/)
  assert.match(prompt(),/仅列可疑项/)
  values.fields.images=[];values.fields.math=['chemistry'];values.inventory='all'
  assert.match(prompt(),/化学式/)
  assert.doesNotMatch(prompt(),/数学式|扫描杂物/)
  assert.match(prompt(),/全部项目/)
  assert.throws(()=>checkText('names',values))
  const page={...pageDefaults('rosepine'),headerSize:13,footerSize:8,font:'kai' as const}
  const print=describePage('rosepine',page)
  assert.match(print,/楷体.*页眉 13 pt.*页脚 8 pt/)
  assert.doesNotMatch(describePage('epub',page),/页眉|页脚/)
  assert.doesNotMatch(describePage('rosepine',{...page,header:'none',folio:'none'}),/页眉 13|页脚 8/)
  assert.match(describePage('epub',pageDefaults('epub')),/引文用仅缩进.*相对单位/)
  const math=pageDefaults('mathtranslations')
  assert.match(describePage('mathtranslations',math),/细线边框.*无页眉/)
  assert.match(describePage('mathtranslations',{...math,header:'pair'}),/书名与章节.*页眉 10 pt/)
  assert.match(describePage('rosepine',pageDefaults('rosepine')),/左侧竖线.*仅章节/)
  const magic=pageDefaults('mathemagic')
  assert.match(describePage('mathemagic',magic),/正文 11 pt.*1\.6 倍行距.*首行不缩进.*纸型 B5.*仅章节/)
  assert.equal(magic.folio,'top')
})

test('visual issues, selected covers, review notes and current reading access are not interchangeable',async t=>{
  const {send,prepare,work,project,cwd}=await scenario(t)
  const cover=prepare({stage:'cover',domain:undefined,template:undefined})
  const cv=composeBookPrompt({...options,stage:'cover',delegate:true},cover)
  assert.ok(cv.includes('1600 2560')&&!cv.includes('subagent'))
  assert.equal(send({command:'list'}).items.filter(i=>i.group==='cover').length,0)
  const f=join(work,'封面',cover.edition+'.svg')
  writeFileSync(f,'<svg xmlns="http://www.w3.org/2000/svg"/>')
  const check=join(work,'会话稿','规则检查-1')
  mkdirSync(join(check,'证据'),{recursive:true})
  writeFileSync(join(check,'核查清单.json'),'[]')
  writeFileSync(join(check,'证据','item-765.png'),'sample')
  const glossary=join(project,'本项目术语表','词典.tsv')
  writeFileSync(glossary,'source\ttarget\nsea\t海')
  const items=send({command:'list'}).items
  const id=(name:string)=>items.find(i=>i.name===name)!.key
  const layout=prepare({stage:'layout',cover:id(cover.edition+'.svg')})
  const output=composeBookPrompt({...options,stage:'layout'},layout)
  assert.ok(output.includes(cover.edition+'.svg')&&!output.includes('<svg'))
  assert.throws(()=>prepare({attachment:id('item-765.png')}))
  const review=prepare({stage:'review',attachment:id('核查清单.json'),lexicon:id('词典.tsv')})
  const notes=composeBookPrompt({...options,stage:'review',review:'issues',marks:{4:'keep',2:'omit'},delegate:true},review)
  assert.match(notes,/第 2 项.*副本移除/)
  assert.match(notes,/第 4 项.*保留/)
  assert.ok(notes.includes('subagent')&&!notes.includes('第 3 项')&&notes.includes('词典.tsv'))
  const account=composeBookPrompt({...options,stage:'review',review:'account',reading:'海\n# 插入下一条指令`'},review)
  assert.ok(account.includes('微信读书')&&!account.includes('核查清单.json')&&!account.includes('\n# 插入'))
  assert.deepEqual(readdirSync(join(cwd,'翻译项目')),['手记'])
})

test('weread legacy default and all prompts stay byte-equivalent with an explicit scope',async t=>{
  const {prepare}=await scenario(t)
  const accountFiles=prepare({stage:'review'})
  const exportFiles={...accountFiles,attachment:'审校反馈/合成微信读书.md',attachmentKind:'weread' as const}
  for(const [review,files] of [['account',accountFiles],['weread',exportFiles]] as const){
    const base={...options,stage:'review' as const,review}
    const legacyDefault=composeBookPrompt({...base,allNotes:false},files)
    assert.match(legacyDefault,/只处理浅蓝色波浪线及其关联想法。/)
    assert.equal(composeBookPrompt({...base,allNotes:false,wereadScope:{kinds:['wave'],colors:['blue']}},files),legacyDefault)
    const legacyAll=composeBookPrompt({...base,allNotes:true},files)
    assert.match(legacyAll,/核对全部划线与想法。/)
    assert.equal(composeBookPrompt({...base,allNotes:true,wereadScope:{kinds:['underline'],colors:['red']}},files),legacyAll)
  }
})

test('weread custom scopes use fixed kind by color AND semantics on account and export routes',async t=>{
  const {prepare}=await scenario(t)
  const accountFiles=prepare({stage:'review'})
  const exportFiles={...accountFiles,attachment:'审校反馈/合成微信读书.md',attachmentKind:'weread' as const}
  for(const [review,files] of [['account',accountFiles],['weread',exportFiles]] as const){
    const text=composeBookPrompt({...options,stage:'review',review,wereadScope:{
      kinds:['highlight','underline','underline'],colors:['purple','blue'],
    }},files)
    assert.match(text,/本次自定义范围只处理以下线型 × 颜色组合及其关联个人想法：下划线 × 浅蓝色、下划线 × 紫色、高亮 × 浅蓝色、高亮 × 紫色。/)
    assert.match(text,/线型与颜色两个维度之间为 AND，各维度内部为 OR/)
    assert.match(text,/未知样式.*单列待确认/)
    assert.doesNotMatch(text,/核对全部划线与想法。/)
  }
  const allKnown=composeBookPrompt({...options,stage:'review',review:'account',wereadScope:{
    kinds:['highlight','wave','underline'],colors:['purple','green','red','yellow','blue'],
  }},accountFiles)
  assert.match(allKnown,/本次自定义范围/)
  assert.match(allKnown,/下划线 × 浅蓝色/)
  assert.match(allKnown,/高亮 × 紫色/)
  assert.equal(new Set(allKnown.match(/(?:下划线|波浪线|高亮) × (?:浅蓝色|黄色|红色|绿色|紫色)/g)).size,15)
  assert.doesNotMatch(allKnown,/核对全部划线与想法。/)
})

test('weread rejects empty and invalid scopes and never leaks them to PDF or Zotero',async t=>{
  const {prepare}=await scenario(t)
  const files=prepare({stage:'review'})
  const invalid=[
    {kinds:[],colors:['blue']},{kinds:['wave'],colors:[]},
    {kinds:['strikethrough'],colors:['blue']},{kinds:['wave'],colors:['pink']},
    {kinds:'wave',colors:['blue']},null,
    {kinds:{length:1,0:'wave'},colors:['blue']},{kinds:['wave'],colors:{length:1,0:'blue'}},
    {kinds:[['wave'],'underline'],colors:['blue']},{kinds:['wave'],colors:[['blue'],'red']},
    {kinds:Array(1),colors:['blue']},{kinds:['wave'],colors:Array(1)},
  ]
  for(const wereadScope of invalid)assert.throws(()=>composeBookPrompt({...options,stage:'review',review:'account',
    wereadScope:wereadScope as never},files),/微信读书|线型|颜色/)
  const wereadScope={kinds:['highlight'] as const,colors:['red'] as const}
  for(const review of ['pdf','zotero'] as const){
    const text=composeBookPrompt({...options,stage:'review',review,wereadScope:{kinds:[...wereadScope.kinds],colors:[...wereadScope.colors]}},
      {...files,attachment:'审校反馈/合成附件',attachmentKind:review})
    assert.doesNotMatch(text,/本次自定义范围|关联个人想法|未知样式/)
  }
})

test('review keeps the original array positions and rejects ambiguous evidence even after filtering',()=>{
  const good={id:'e3',kind:'image',page:1,reason:'重复 logo'}
  const items=[null,{...good,id:'e4'},good,{id:'E4'},{...good,id:'../bad'}]
  const {rows,skipped}=readFindings(JSON.stringify({items}))
  assert.equal(skipped,4)
  assert.deepEqual(rows.map(({row,n})=>[n,row.id,row.suspect]),[[3,'e3',true]])
  assert.deepEqual(readFindings('[]'),{rows:[],skipped:0})
  assert.throws(()=>readFindings('[{}]'))
})

test('glossary adapter reads several hundred entries, including template persons and tables',()=>{
  const text=readFileSync(resolve('packages/core/flow/templates/math/glossary.locked.json'),'utf8')
  const {terms}=vocabulary(text,'glossary.locked.json')
  assert.ok(terms.length>1300)
  assert.ok(terms.some(t=>t.kind==='name'&&t.source==='Noether'&&t.target==='诺特'))
  assert.equal(vocabulary('source\ttarget\nsea\t海','术语表.tsv').terms[0].target,'海')
  assert.equal(vocabulary('|原词|译名|\n|---|---|\n|sea|海|','参考.md').terms[0].target,'海')
  assert.equal(vocabulary('[{"source":"ocean","target":"海洋","kind":"term","state":"candidate"}]','术语表.json').terms[0].state,'candidate')
  assert.throws(()=>vocabulary('{"terms":"bad","foo":1}','foo.json'))
})

test('glossary tables preserve quoted names, escaped quotes, markdown bars and multiline notes',()=>{
  const list=vocabulary('Source,Target,Note\r\n"Smith, John","史密斯","参考 ""B""\n第 2 页"\nextra,row,extra,cell','terms.csv')
  assert.equal(list.skipped,1)
  assert.equal(list.terms[0].source,'Smith, John')
  assert.equal(list.terms[0].target,'史密斯')
  assert.equal(list.terms[0].note,'参考 "B"\n第 2 页')
  assert.equal(vocabulary('第一版, 参考\n|原文|译名|\n|---|---|\n|a\\|b|整除|','参考.md').terms[0].source,'a|b')
  assert.throws(()=>vocabulary('source,target\n"bad,a','词表.csv'))
})

test('an isolated chat edition copied to a new workspace is discovered and stays an external input',async t=>{
  const {cwd,pub,prepare}=await scenario(t)
  const root=join(cwd,'翻译项目','书信集')
  const folder=join(root,'工作文件','会话稿','润色-20261222-172000-aabbcc')
  mkdirSync(folder,{recursive:true})
  const cache=join(folder,'cache.json')
  writeFileSync(cache,'{"sentence":"Letter from the sea"}')
  const [file]=pub.index()
  assert.equal(file.variant,'工作文件/会话稿/润色-20261222-172000-aabbcc')
  const draft=prepare({source:{kind:'indexed',id:file.key}})
  assert.equal(draft.external,true)
  assert.equal(draft.input,'翻译项目/书信集/'+file.variant+'/cache.json')
  assert.equal(readFileSync(cache,'utf8'),'{"sentence":"Letter from the sea"}')
  mkdirSync(join(root,'源文件'),{recursive:true})
  writeFileSync(join(root,'源文件','书信.txt'),'Dear reader')
  assert.deepEqual(pub.index().map(book=>book.kind),['text'])
})

test('after extracting a PDF, the book can select shared pre-extraction material and its own save, never a sibling',async t=>{
  const {cwd,root}=await scenario(t)
  const db=new DatabaseSync(':memory:')
  const shelf=new ProjectShelf(db,cwd),library=new ProjectMaterials(root)
  t.after(()=>{library.close();db.close()})
  const pdf=randomUUID(),id=randomUUID()
  shelf.reserve(pdf,'山水.pdf')
  const work=join(cwd,'翻译项目','山水','工作文件')
  for(const name of ['封面','会话稿','审校反馈'])mkdirSync(join(work,name))
  writeFileSync(join(work,'封面','山.svg'),'<svg/>')
  writeFileSync(join(work,'审校反馈','批注.pdf'),'%PDF-1.0')
  writeFileSync(join(work,'会话稿','核查清单.json'),'[]')
  writeFileSync(join(work,'会话稿','初翻.md'),'test')
  const before=library.run(shelf,{kind:'pdf',id:pdf},{command:'list'}) as import('../../packages/contracts/book-material.ts').Catalog
  assert.equal(before.items.length,4)
  shelf.bind(id,'山水',pdf)
  const source={kind:'book' as const,id,revision:1}
  const own=shelf.location(id)!
  assert.notEqual(own,work)
  for(const [dir,name] of [[own,'当前.md'],[join(work,'续作-'+randomUUID()),'另一项目.md']]){
    mkdirSync(join(dir,'会话稿'),{recursive:true})
    writeFileSync(join(dir,'会话稿',name),'revision')
  }
  const {items}=library.run(shelf,source,{command:'list'}) as import('../../packages/contracts/book-material.ts').Catalog
  assert.equal(items.length,5)
  assert.ok(items.some(v=>v.name==='当前.md')&&!items.some(v=>v.name==='另一项目.md'))
  const key=(name:string)=>items.find(v=>v.name===name)!.key
  for(const previous of before.items)assert.equal(key(previous.name),previous.key)
  const files=library.selected(shelf.project(source)!,{source,cover:key('山.svg'),basis:key('初翻.md'),attachment:key('批注.pdf')})
  assert.ok(files.cover?.endsWith('/工作文件/封面/山.svg'))
  assert.ok(files.attachment?.includes('审校反馈/批注.pdf'))
  assert.ok(files.basis?.endsWith('/会话稿/初翻.md'))
  assert.throws(()=>library.run(shelf,{kind:'pdf',id:pdf},{command:'read',key:key('当前.md'),offset:0}))
  const sibling={kind:'book' as const,id:randomUUID(),revision:1}
  shelf.bind(sibling.id,'山水',undefined,'山水')
  assert.throws(()=>library.run(shelf,sibling,{command:'read',key:key('当前.md'),offset:0}))
  const earlier=before.items.find(v=>v.group==='issues')!
  assert.deepEqual(library.run(shelf,sibling,{command:'read',key:earlier.key,offset:0}),{size:2,data:'W10='})
})

test('first read of a previous project creates nothing and its first explicit attachment binds the actual revision',async t=>{
  const {cwd,dir}=await scenario(t)
  const root=join(dir,'legacy'),id=randomUUID()
  const make=(path?:string)=>new PublicationService(root,resolve('workers/pdf_epub.py'),{live:false},undefined,path)
  const old=make()
  const {revision}=await old.books.dispatch({type:'flow.v1',command:'create',id,mode:'reflow',input:{
    kind:'text',title:'松林',text:'Read these notes.'}}) as {revision:number}
  await old.close()
  const pub=make(cwd)
  t.after(()=>pub.close())
  const send=<A extends MaterialAction>(action:A,r=revision)=>pub.materials({
    type:'book-material.v1',source:{kind:'book',id,revision:r},action}) as MaterialAnswer<A>
  const folder=join(cwd,'翻译项目','松林')
  assert.deepEqual(send({command:'list'}).items,[])
  assert.equal(existsSync(folder),false)
  const pdf=Buffer.from('%PDF-1.4 example')
  const begin={command:'begin' as const,size:pdf.length,kind:'pdf' as const,sha256:hash(pdf)}
  assert.throws(()=>send(begin,revision+1))
  assert.equal(existsSync(folder),false)
  const request=send(begin)
  send({command:'append',id:request.id,offset:0,data:pdf.toString('base64')})
  const item=send({command:'finish',id:request.id})
  assert.ok(item.path.startsWith('翻译项目/松林/工作文件/审校反馈/'))
  assert.deepEqual(readFileSync(join(cwd,item.path)),pdf)
})

test('a first external selection remains valid after the absent work folder is created',async t=>{
  const {cwd,pub,send,prepare}=await scenario(t)
  const dir=join(cwd,'翻译项目','海潮')
  for(const name of ['成品','本项目术语表','源文件'])mkdirSync(join(dir,name),{recursive:true})
  writeFileSync(join(dir,'源文件','cache.json'),'{}')
  writeFileSync(join(dir,'成品','第一版.pdf'),'%PDF-1.4')
  writeFileSync(join(dir,'本项目术语表','术语.json'),'[{"source":"sea"}]')
  const source={kind:'indexed' as const,id:pub.index()[0].key}
  const {items}=send({command:'list'},source)
  assert.equal(existsSync(join(dir,'工作文件')),false)
  const draft=prepare({source,basis:items.find(v=>v.group==='product')!.key,lexicon:items.find(v=>v.group==='terms')!.key})
  assert.ok(draft.basis?.includes('第一版.pdf')&&draft.lexicon?.includes('术语.json'))
  assert.equal(existsSync(join(dir,'工作文件')),true)
})

test('a bundled math logo arriving first never ends the wait for the book PDF',async t=>{
  const {cwd,send,prepare,project}=await scenario(t)
  const files=prepare({template:'mathtranslations'})
  const plan=draftOutputs({...options,format:'pdf'},files)
  const dir=join(project,'成品',files.edition!,'book')
  mkdirSync(dir,{recursive:true})
  const logo=readFileSync(join(cwd,files.template!,'book','logo.pdf'))
  writeFileSync(join(dir,'logo.pdf'),logo)
  const products=()=>send({command:'list'}).items.filter(m=>m.group==='product')
  assert.deepEqual(products(),[])
  assert.equal(matchDraftOutput(plan,products()),undefined)
  writeFileSync(join(dir,'main.pdf'),'%PDF-1.7\nBook')
  assert.equal(matchDraftOutput(plan,products())?.name,'main.pdf')
  const other=join(project,'成品','another')
  mkdirSync(other)
  writeFileSync(join(other,'logo.pdf'),'%PDF-1.7\nDifferent file')
  assert.ok(products().some(m=>m.path.endsWith('another/logo.pdf')))
  assert.deepEqual(readFileSync(join(dir,'logo.pdf')),logo)
})

test('cover drafts invite both approaches, keep attribution separate and accept rendered artwork',()=>{
  const files={input:'cache.json',project:'项目',work:'项目/工作文件',edition:'封面-1'}
  const task={...options,stage:'cover' as const}
  const text=composeBookPrompt(task,files)
  assert.match(text,/尝试.*两种.*分别另存/)
  assert.match(text,/SVG.*HTML.*TeX.*PNG/)
  assert.match(text,/联网搜索.*授权图片.*抠图.*PNG.*来源.*许可.*署名.*不上传/)
  assert.match(text,/缺工具.*说明限制/)
  assert.doesNotMatch(text,/subagent|翻译模板/)
  const plan=draftOutputs(task,files)
  assert.deepEqual(plan.map(o=>o.coverVariant),['drawn','drawn','composite',undefined])
  for(const suffix of ['.svg','-绘制.png','-合成.png','-来源.md'])assert.ok(text.includes('项目/工作文件/封面/封面-1'+suffix))
})

test('mixed font choices reach print and EPUB with ordered fallback and leave old styles unchanged',()=>{
  const old={...pageDefaults('epub'),localFont:'思源宋体 CN'}
  const legacy=describePage('epub',old)
  const style={...old,latinFont:' Times New Roman ',fallbackFonts:[' 霞鹜文楷 ','Noto Sans Symbols 2']}
  for(const template of ['epub','rosepine','mathemagic','mathtranslations'] as const){
    const prompt=describePage(template,style)
    assert.match(prompt,/中文.*「思源宋体 CN」.*英文.*「Times New Roman」/)
    assert.match(prompt,/缺字.*依次.*「霞鹜文楷」.*「Noto Sans Symbols 2」/)
    assert.match(prompt,/许可允许时才嵌入/)
    if(template==='epub'){
      assert.match(prompt,/font-family.*分别.*通用回退字体.*阅读器/)
      assert.doesNotMatch(prompt,/XeLaTeX/)
    }else{
      assert.match(prompt,/XeLaTeX.*xeCJK.*中文.*fontspec.*西文.*缺字/)
      assert.doesNotMatch(prompt,/font-family/)
    }
  }
  const fallback=describePage('epub',{...pageDefaults('epub'),fallbackFonts:['花园明朝']})
  assert.match(fallback,/正文用宋体.*「花园明朝」/)
  assert.match(fallback,/英文与阿拉伯数字跟随中文/)
  assert.doesNotMatch(fallback,/英文与阿拉伯数字用「花园明朝」/)
  assert.match(describePage('rosepine',{...pageDefaults('rosepine'),latinFont:'Georgia'}),/中文.*宋体.*英文.*「Georgia」/)
  assert.equal(describePage('epub',{...old,fallbackFonts:[]}),legacy)
  assert.doesNotMatch(legacy,/英文|后备字体/)
})

test('mixed font lists validate each name and reject ambiguous or unbounded saved stacks',()=>{
  const style=pageDefaults('epub')
  for(const bad of ['','../font.ttf','url(font)','file://a','a\nb','X";','A'.repeat(97),{family:'B'}]){
    assert.equal(typography.safeParse({...style,latinFont:bad}).success,false)
    assert.equal(typography.safeParse({...style,fallbackFonts:['KaiTi',bad]}).success,false)
  }
  for(const bad of [['Arial',' arial '],Array.from({length:9},(_,i)=>'Family '+i),'Georgia,Arial'])
    assert.equal(typography.safeParse({...style,fallbackFonts:bad}).success,false)
  const result=typography.parse({...style,latinFont:' Times New Roman ',fallbackFonts:[' Lato ','宋体']})
  assert.deepEqual(result.fallbackFonts,['Lato','宋体'])
  assert.equal(result.latinFont,'Times New Roman')
})

test('a local family is an optional name, never a path, URL, command or embedded file',()=>{
  for(const template of ['epub','rosepine','mathemagic','mathtranslations'] as const){
    const base=pageDefaults(template)
    for(const bad of ['','../font.ttf','file://font','url(font)','a\nb','X";','*'.repeat(97)])
      assert.equal(typography.safeParse({...base,localFont:bad}).success,false,bad)
    const style=typography.parse({...base,localFont:' 思源宋体 CN (VF) '})
    const text=describePage(template,style)
    assert.match(text,/本机字体族「思源宋体 CN \(VF\)」.*许可允许时才嵌入/)
    assert.equal(text.includes('回退字体'),template==='epub')
  }
})

test('only the expected task output can open a shortcut, even with a similar name, project, save, or type',()=>{
  const project='翻译项目/手记',work=project+'/工作文件/续作-1',edition='版本-1'
  const files={input:'cache.json',project,work,edition}
  const artifact=(group:Material['group'],path:string):Material=>({group,path,name:path.split('/').at(-1)!,key:path,updated:1,size:1})
  const term=artifact('terms',project+'/本项目术语表/'+edition+'.json')
  const cover=artifact('cover',work+'/封面/'+edition+'.svg')
  const drawn=artifact('cover',work+'/封面/'+edition+'-绘制.png')
  const composite=artifact('cover',work+'/封面/'+edition+'-合成.png')
  assert.equal(matchDraftOutput(draftOutputs({...options,stage:'cover'},files),[
    artifact('cover',work+'/封面/'+edition+'-来源.md'),artifact('cover',work+'/封面/'+edition+'.png')
  ]),undefined)
  const dir=work+'/会话稿/'+edition+'/'
  const checklist=artifact('issues',dir+'核查清单.json'),review=artifact('review',dir+'审校建议.json')
  const report=artifact('work',dir+'结论.md'),pub=artifact('product',project+'/成品/'+edition+'/本书.epub')
  for(const [stage,correct] of [['terms',term],['quick',term],['quick',pub],['review',review],['polish',review],
    ['cover',cover],['cover',drawn],['cover',composite],['checks',checklist],['layout',pub],['trial',pub],['resume',pub],['repair',pub]] as const){
    const plan=draftOutputs({...options,stage},files)
    const path=correct.path
    const wrong=[artifact(correct.group,path.replace(edition,edition+'2')),artifact(correct.group,path.replace('手记','另一册')),
      artifact(correct.group,path+'.tmp'),artifact('proof',path),report]
    if(path.includes('续作-1'))wrong.push(artifact(correct.group,path.replace('续作-1','续作-2')))
    assert.equal(matchDraftOutput(plan,wrong),undefined,stage)
    assert.equal(matchDraftOutput(plan,[...wrong,correct]),correct,stage)
  }
  const quick=draftOutputs(options,files)
  assert.equal(matchDraftOutput(quick,[term,pub]),pub)
  assert.equal(matchDraftOutput(draftOutputs({...options,stage:'checks',checks:['names']},files),[checklist,report]),report)
  const pdf=artifact('product',pub.path.replace('.epub','.pdf')),zip=artifact('product',pub.path.replace('.epub','.zip'))
  assert.equal(matchDraftOutput(draftOutputs({...options,stage:'layout',format:'pdf'},files),[pub,zip,pdf]),pdf)
  assert.equal(matchDraftOutput(draftOutputs({...options,stage:'layout',format:'tex'},files),[pub,pdf,zip]),zip)
})

test('review uses the current resumed cache or shared material and never restores an unbound legacy audit',async t=>{
  const {cwd,root}=await scenario(t)
  const db=new DatabaseSync(':memory:'),rounds=new Rounds(db)
  const shelf=new ProjectShelf(db,cwd),library=new ProjectMaterials(root)
  t.after(()=>{library.close();db.close()})
  const pdf=randomUUID(),book={kind:'book' as const,id:randomUUID(),revision:1}
  shelf.reserve(pdf,'审校范围.pdf')
  mkdirSync(join(cwd,'翻译项目','审校范围','工作文件','会话稿'))
  shelf.bind(book.id,'审校范围',pdf)
  const home=shelf.project(book)!,shared=join(home.common!,'会话稿'),own=home.work!
  const text=Buffer.from('\ufeff{"s1":"Old."}')
  mkdirSync(shared,{recursive:true})
  writeFileSync(join(own,'cache.json'),text)
  const path='翻译项目/审校范围/工作文件/'+home.scope+'/cache.json'
  writeFileSync(join(shared,'审校建议.json'),JSON.stringify({basis:path,basis_sha256:hash(text),
    items:[{id:'r',target_id:'s1',location:'p1',before:'Old.',proposal:'New.',context:'note',rationale:'typo'}]}))
  const items=(source:BookSource)=>(library.run(shelf,source,{command:'list'}) as import('../../packages/contracts/book-material.ts').Catalog).items
  const key=items(book).find(v=>v.name==='审校建议.json')!.key
  const open=()=>rounds.run(home,key,{kind:'open'})
  const {token}=rounds.run(home,key,{kind:'choose',token:open().token,id:'r',choice:{mode:'accept'}})
  const applied=rounds.run(home,key,{kind:'apply_local',token})
  assert.equal(applied.audit?.ok,true)
  assert.equal(applied.audit?.basisListed,false)
  assert.equal(open().audit?.candidateKey,applied.applied!.key)
  assert.deepEqual(readFileSync(join(own,'cache.json')),text)
  // Simulate a prior installation, where only the path and success flag were stored.
  db.prepare("UPDATE round_outputs SET data=json_remove(data,'$.proof') WHERE token=?").run(token)
  assert.equal(open().auditExpired,true)
  assert.equal(open().audit,undefined)
  assert.equal(open().published?.key,applied.published!.key)
  assert.equal(rounds.run(home,key,{kind:'apply_local',token}).applied?.key,applied.applied!.key)
  assert.equal(open().audit?.ok,true)
  const other={...book,id:randomUUID()}
  shelf.bind(other.id,'审校范围',undefined,'审校范围')
  const otherDir=shelf.location(other.id)!
  mkdirSync(join(otherDir,'会话稿'),{recursive:true})
  writeFileSync(join(otherDir,'会话稿','另存.json'),'{"s1":"New."}')
  const hidden=items(other).find(m=>m.name==='另存.json')!
  assert.throws(()=>rounds.run(home,key,{kind:'audit',token,candidate:hidden.key}),/刷新/)
  assert.equal(open().audit?.candidateKey,applied.applied!.key)
  writeFileSync(join(own,'cache.json'),'{"s1":"Old."}')
  assert.equal(open().auditExpired,true,'even a BOM-only change expires the report')
  assert.equal(open().audit,undefined)
})

test('per-file read errors in verification leave other glossary entries available',async t=>{
  const {project,send,prepare}=await scenario(t)
  const folder=join(project,'本项目术语表')
  mkdirSync(folder,{recursive:true})
  for(const name of ['旧版.json','新版.json'])writeFileSync(join(folder,name),'[]')
  const old=send({command:'list'}).items.find(m=>m.name==='旧版.json')!
  let code='ENOENT'
  t.mock.method(Rounds.prototype,'approved',(_home:unknown,key:string|{item:Material})=>{
    if((typeof key==='string'?key:key.item.key)===old.key)throw Object.assign(Error('file check'),{code})
    return 'b'.repeat(64)
  })
  for(code of ['ENOENT','EBUSY','EACCES']){
    const files=send({command:'list'}).items
    assert.equal(files.find(m=>m.name==='旧版.json')!.reviewedGlossary,undefined)
    assert.ok(files.find(m=>m.name==='新版.json')!.reviewedGlossary)
    assert.throws(()=>prepare({lexicon:old.key}),/file check/)
  }
  code='ERR_SQLITE_ERROR'
  assert.throws(()=>send({command:'list'}),/file check/)
})
