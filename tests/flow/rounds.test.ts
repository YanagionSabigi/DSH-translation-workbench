import {DatabaseSync} from 'node:sqlite'
import {fingerprint} from '../../packages/core/state.ts'
import {Rounds,diagnoseReply} from '../../packages/core/flow/rounds.ts'
import {ProjectShelf} from '../../packages/core/flow/shelf.ts'
import {describe} from '../../packages/core/flow/materials.ts'
import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {join,resolve,dirname} from 'node:path'
import {existsSync,mkdirSync,writeFileSync,readFileSync,mkdtempSync,readdirSync,linkSync} from 'node:fs'
import {PublicationService} from '../../packages/core/publication.ts'
import {composeBookPrompt,type Choice} from '../../packages/contracts/compose-book.ts'
import {guideFor} from '../../packages/contracts/book-manual.ts'
import {readSheet} from '../../packages/contracts/round-sheet.ts'
import type {Decision,RoundOperation,RoundState} from '../../packages/contracts/review-round.ts'
import type {Material,MaterialAction,MaterialAnswer} from '../../packages/contracts/book-material.ts'
import type {BookSource} from '../../packages/contracts/book-draft.ts'

const pdfNote={id:'r1',target_id:'s8',location:'第 3 页第 1 段',before:'潮水退了。',proposal:'潮水涨了。',
  context:'船开始进港。',comment:'是不是涨潮？',evidence:'The tide rose.',rationale:'rose 是上涨。'}
const glossary=JSON.stringify({candidates:[
  {source:'bank',target:'银行',kind:'term',id:'b1',location:'第 9 页',note:'金融',aliases:['Bank'],divergence_id:'a'},
  {source:'bank',target:'岸',kind:'term',id:'b2',location:'第 10 页',context:'on the bank of the river'},
  {source:'Mara',target:'玛拉',kind:'name',id:'p1'},{source:'wave',target:'波',kind:'term',id:'w1'},
],divergences:[{id:'a',title:'财金',approved:'钱庄',draft:'银行'}]})
const sourceJSON={basis:'最初底稿.json',items:[pdfNote,{...pdfNote,id:'r2',target_id:'s9',location:'第 4 页',
  before:'天空暗了。',proposal:null,rationale:'无充分证据。'}]}
async function scenario(t:TestContext,review=false,reviewJSON:unknown=sourceJSON){
  const tmp=resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  const dir=mkdtempSync(join(tmp,'rounds-')),cwd=join(dir,'session'),root=join(dir,'store')
  mkdirSync(cwd)
  const start=()=>new PublicationService(root,resolve('workers/pdf_epub.py'),{live:false},undefined,cwd)
  let pub=start()
  t.after(()=>pub.close())
  async function bind(title:string):Promise<BookSource>{
    const id=randomUUID()
    const data=await pub.books.dispatch({type:'flow.v1',command:'create',mode:'quick',id,
      input:{kind:'text',title,text:'At the harbour.'}}) as {revision:number}
    return {kind:'book',id,revision:data.revision}
  }
  const source=await bind('灯塔')
  const send=<A extends MaterialAction>(action:A,s=source)=>pub.materials({type:'book-material.v1',source:s,action}) as MaterialAnswer<A>
  const project=join(cwd,'翻译项目','灯塔'),folder=review?join(project,'工作文件','会话稿','初次审校'):join(project,'本项目术语表')
  mkdirSync(folder,{recursive:true})
  const name=review?'审校建议.json':'候选.json',path=join(folder,name)
  writeFileSync(path,review?JSON.stringify(reviewJSON):glossary)
  const file=send({command:'list'}).items.find(v=>v.name===name)!
  const run=(operation:RoundOperation,m=file,s=source)=>send({command:'round',key:m.key,operation},s)
  const open=(m=file)=>run({kind:'open'},m)
  const mark=(state:RoundState,id:string,choice:Decision|null,m=file)=>run({kind:'choose',token:state.token,id,choice},m)
  const read=(m:Material)=>readFileSync(join(cwd,m.path),'utf8')
  function request(state:RoundState,m=file){
    const prepared=run({kind:'request',token:state.token},m)
    const out=join(cwd,prepared.waiting!.output),input=join(dirname(out),'我的意见.json')
    const value=JSON.parse(readFileSync(input,'utf8'))
    const write=(items:unknown,id=value.request_id)=>writeFileSync(out,JSON.stringify({request_id:id,items}))
    // Also exercise the service directly when the UI correctly withholds a bad answer.
    const receive=(answer=createHash('sha256').update(readFileSync(out)).digest('hex'))=>run({kind:'receive',token:state.token,answer},m)
    return {prepared,out,input,value,write,receive}
  }
  const resume=async()=>{await pub.close();pub=start()}
  const prepare=(m:Material)=>pub.prepareDraft({type:'book-draft.v1',source,stage:'resume',domain:'math',template:'epub',lexicon:m.key})
  return {run,open,mark,read,request,resume,bind,prepare,send,project,cwd,path,file,source,service:()=>pub,index:()=>pub.index()}
}

test('term feedback, direct edits, duplicate source words, reversed replies and checked reference survive reopen',async t=>{
  const {run,open,mark,request,resume,read,file,prepare}=await scenario(t)
  let state=open()
  const stale=state.token
  state=mark(state,'t1',{mode:'ask',comment:'这里指现代机构吗？'})
  assert.throws(()=>run({kind:'choose',token:stale,id:'t1',choice:{mode:'accept'}}),/变化/)
  state=mark(state,'t2',{mode:'ask',comment:'这里有河流吗？'})
  state=mark(state,'t3',{mode:'edit',text:'马拉'})
  const {prepared,value,write,receive}=request(state)
  assert.equal(request(state).prepared.waiting?.output,prepared.waiting?.output)
  assert.deepEqual(value.items.map((v:{id:string})=>v.id),['t1','t2'])
  assert.ok(!prepared.prompt?.includes('现代机构'))
  assert.ok(prepared.prompt?.includes('第 2 轮'))
  await resume()
  assert.deepEqual(open().choices,state.choices)
  write([{id:'t2',proposal:'河岸',evidence:'on the bank',rationale:'地形而非金融。'},{id:'t1',proposal:'钱庄',rationale:'开业年份较早。'}])
  const answer=open().waiting!.answer!
  const next=receive(answer).next!
  assert.equal(receive(answer).next?.key,next.key)
  assert.equal(open().next?.key,next.key)
  assert.equal(read(file),glossary)
  const sheet=readSheet('terms',read(next),next.name)
  assert.equal(sheet.round,2)
  assert.equal(sheet.rows.length,4)
  assert.equal(sheet.terms?.terms[0].dispute?.title,'财金')
  assert.deepEqual(sheet.rows.slice(0,2).map(v=>[v.before,v.proposal]),[['银行','钱庄'],['岸','河岸']])
  assert.equal(sheet.rows[1].question,'这里有河流吗？')
  assert.equal(sheet.rows[1].context,'on the bank of the river')
  assert.equal(JSON.parse(read(next)).entries[2].target,'马拉')
  state=open(next)
  assert.deepEqual(state.choices,{t3:{mode:'edit',text:'马拉'}})
  state=mark(state,'t1',{mode:'keep'},next)
  state=mark(state,'t2',{mode:'accept'},next)
  const output=run({kind:'publish',token:state.token},next).published!
  assert.equal(run({kind:'publish',token:state.token},next).published?.key,output.key)
  const data=JSON.parse(read(output))
  assert.deepEqual(data.entries.map((e:{target:string})=>e.target),['银行','河岸','马拉','波'])
  assert.equal(data.entries[3].state,'candidate')
  assert.ok(prepare(output).reviewedGlossary)
  assert.equal(prepare(file).reviewedGlossary,undefined)
})

test('term senses, fields and evidence survive questions and publication without conferring approval',async t=>{
  const {path,send,run,open,mark,request,read}=await scenario(t)
  const candidates=[
    {id:'d1',source:'domain',target:'定义域',category_ids:['a'],sense:'函数的输入集合',note:'查定义',context:'domain of f'},
    {id:'d2',source:'domain',target:'领域',category:'知识表示',sense:'讨论范围',note:'原题',context:'this domain'},
    {id:'a',source:'PDF',target:'概率密度函数',kind:'abbr',expansion:{text:'probability density function'},extra:'不转存'},
  ]
  writeFileSync(path,JSON.stringify({categories:[{id:'a',name:'数学'}],candidates}))
  const original=send({command:'list'}).items.find(f=>f.name==='候选.json')!
  let state=mark(open(original),'t1',{mode:'ask',comment:'依据？'},original)
  state=mark(state,'t3',{mode:'ask',comment:'核实全称'},original)
  const q=request(state,original)
  const first=q.value.items[0]
  assert.deepEqual([first.category_ids,first.category,first.sense,first.note,first.context],[['a'],'数学','函数的输入集合','查定义','domain of f'])
  assert.equal(q.value.items[1].expansion,'probability density function')
  q.write([{id:'t3',proposal:null,rationale:'待核实'},{id:'t1',proposal:'定义域',rationale:'函数输入'}])
  const round=q.receive().next!
  const done=mark(open(round),'t2',{mode:'accept'},round)
  const final=run({kind:'publish',token:done.token},round).published!
  for(const edition of [round,final]){
    const entries=JSON.parse(read(edition)).entries
    assert.deepEqual(entries.map((r:{id:string})=>r.id),['d1','d2','a'])
    assert.deepEqual(entries[0].category_ids,['a'])
    assert.equal(entries[0].note,'查定义')
    assert.equal(entries[1].category,'知识表示')
    assert.equal(entries[1].kind,'term')
    assert.equal(entries[1].sense,'讨论范围')
    assert.equal(entries[2].expansion,'probability density function')
    assert.equal(entries[2].extra,undefined)
    assert.equal(entries[0].state,'candidate')
    assert.equal(entries[1].state,edition===final?'adopted':'candidate')
    assert.equal(entries[2].state,'candidate')
  }
})

test('module references survive term questions, receiving and publishing without merging senses',async t=>{
  const {path,send,run,open,mark,request,read}=await scenario(t)
  const ref='预设配置/翻译模组/数学/glossary.locked.json#domain.definition'
  writeFileSync(path,JSON.stringify({candidates:[
    {id:'d1',source:'domain',target:'定义域',sense:'函数的输入集合',state:'approved',module_ref:'  '+ref+'  '},
    {id:'d2',source:'domain',target:'领域',sense:'研究或应用的范围',module_ref:ref},
  ]}))
  const original=send({command:'list'}).items.find(f=>f.name==='候选.json')!
  const before=read(original)
  let state=open(original)
  assert.ok(readSheet('terms',before,original.name).terms!.terms.every(term=>term.state==='candidate'))
  state=mark(state,'t1',{mode:'ask',comment:'模组来源是什么？'},original)
  const q=request(state,original)
  assert.equal(q.value.items[0].module_ref,ref)
  q.write([{id:'t1',proposal:'定义域',rationale:'与原书定义同义项。'}])
  const round=q.receive().next!
  const done=mark(open(round),'t2',{mode:'accept'},round)
  const final=run({kind:'publish',token:done.token},round).published!
  for(const edition of [round,final]){
    const entries=JSON.parse(read(edition)).entries
    assert.deepEqual(entries.map((entry:{module_ref:string})=>entry.module_ref),[ref,ref])
    assert.deepEqual(entries.map((entry:{sense:string})=>entry.sense),['函数的输入集合','研究或应用的范围'])
    assert.equal(entries[0].state,'candidate')
    assert.equal(entries[1].state,edition===final?'adopted':'candidate')
  }
  assert.equal(read(original),before)
})

test('a malformed module reference keeps its term but blocks approval',async t=>{
  const {path,send,open,read}=await scenario(t)
  const original=JSON.stringify({candidates:[{
    source:'domain',target:'定义域',state:'approved',
    module_ref:'预设配置/翻译模组/数学/glossary.locked.json#domain.definition\n',
  }]})
  writeFileSync(path,original)
  const file=send({command:'list'}).items.find(f=>f.name==='候选.json')!
  const term=readSheet('terms',original,file.name).terms!.terms[0]
  assert.equal(term.state,'candidate')
  assert.equal(term.module_ref,undefined)
  assert.equal(term.truncated,true)
  assert.throws(()=>open(file),/4000/)
  assert.equal(read(file),original)
})

test('a format control in a module reference keeps its term but blocks approval',async t=>{
  const {path,send,open,read}=await scenario(t)
  const original=JSON.stringify({candidates:[{
    source:'domain',target:'定义域',state:'approved',
    module_ref:'预设配置/翻译模组/数\u200e学/glossary.locked.json#domain.definition',
  }]})
  writeFileSync(path,original)
  const file=send({command:'list'}).items.find(f=>f.name==='候选.json')!
  assert.equal(readSheet('terms',original,file.name).terms!.terms[0].state,'candidate')
  assert.throws(()=>open(file),/4000/)
  assert.equal(read(file),original)
})

test('distill stores only curated rules, targets one immutable glossary and reloads across books',async t=>{
  const {open,mark,run,cwd,project,source,send,resume,bind,service,read}=await scenario(t,true)
  const memory={name:'自然随笔',rules:'引用原话时保留独立引文。'}
  const folder=join(project,'本项目术语表')
  mkdirSync(folder,{recursive:true})
  for(const name of ['甲','乙'])writeFileSync(join(folder,name+'.json'),glossary)
  const chosen=send({command:'list'}).items.find(m=>m.name==='乙.json')!
  let state=mark(open(),'r1',{mode:'accept'})
  assert.throws(()=>run({kind:'distill',token:state.token,memory}),/完成/)
  state=mark(state,'r2',{mode:'ask',comment:'还需核查。'})
  assert.throws(()=>run({kind:'distill',token:state.token,memory}),/完成/)
  state=mark(state,'r2',{mode:'keep'})
  assert.throws(()=>run({kind:'distill',token:state.token,memory,glossary:'0'.repeat(64)}),/变化|词表/)
  assert.equal(existsSync(join(cwd,'预设配置','工作记忆')),false)
  const saved=run({kind:'distill',token:state.token,memory,glossary:chosen.key})
  assert.match(saved.prompt!,/乙\.json/)
  assert.doesNotMatch(saved.prompt!,/甲\.json|潮水|还需核查/)
  assert.match(saved.prompt!,/另存/)
  assert.ok(saved.prompt!.includes(saved.published!.path))
  assert.ok(saved.prompt!.includes(saved.distilled!.glossary!))
  assert.equal(read(chosen),glossary)
  const text=readFileSync(join(cwd,saved.distilled!.memory!.path),'utf8')
  assert.deepEqual(JSON.parse(text),{type:'work-memory.v1',...memory})
  assert.doesNotMatch(text,/潮水|灯塔|The tide|还需核查/)
  await resume()
  const listed=service().workshop({type:'workshop.v1',command:'list'})
  assert.equal(listed.memories.length,1)
  const key=listed.memories[0].key
  assert.equal(saved.distilled!.memory!.key,key)
  const other=await bind('灯船')
  const selected=service().prepareDraft({type:'book-draft.v1',stage:'terms',source:other,domain:'math',memories:[key]})
  assert.equal(selected.memories?.[0].path,saved.distilled!.memory!.path)
  assert.ok(!service().prepareDraft({type:'book-draft.v1',stage:'terms',source,domain:'general'}).memories)
  const once=run({kind:'distill',token:open().token,memory})
  assert.equal(once.prompt,undefined)
  assert.equal(once.distilled!.memory!.key,key)
  const changed=mark(open(),'r1',{mode:'keep'})
  assert.throws(()=>run({kind:'distill',token:state.token,memory}),/变化/)
  const fresh=run({kind:'distill',token:changed.token,glossary:'new'})
  assert.ok(!fresh.distilled?.memory)
  assert.match(fresh.prompt!,/新建/)
  writeFileSync(join(cwd,saved.distilled!.memory!.path),text+' ')
  assert.throws(()=>service().prepareDraft({type:'book-draft.v1',source:other,stage:'quick',domain:'general',memories:[key]}),/变化/)
})

test('structure-only proposals require explicit decisions, survive restart and never pass a text-only audit',async t=>{
  const actions=[{kind:'quote',instruction:'转为独立引文，字号缩小一级。'},{kind:'figure_link',instruction:'见图 2 指向第二章图 2。'}]
  const edition={...sourceJSON,items:sourceJSON.items.map(row=>({...row,proposal:null,actions}))}
  const {run,open,mark,read,resume}=await scenario(t,true,edition)
  let state=run({kind:'rest',token:open().token})
  assert.deepEqual(state.choices,{})
  state=mark(state,'r1',{mode:'accept'})
  state=mark(state,'r2',{mode:'keep'})
  await resume()
  state=open()
  assert.throws(()=>run({kind:'apply_local',token:state.token}),/结构/)
  const published=run({kind:'publish',token:state.token})
  const {items}=JSON.parse(read(published.published!))
  assert.deepEqual(items[0].actions,actions)
  assert.equal(items[0].final,pdfNote.before)
  assert.equal(items[1].actions,undefined)
  assert.match(published.prompt!,/actions/)
  assert.match(published.prompt!,/锚点/)
  assert.doesNotMatch(published.prompt!,/见图 2 指向/)
  assert.throws(()=>run({kind:'audit',candidate:'0'.repeat(64),token:state.token}),/结构/)
})

test('manual structural corrections work on legacy null rows, can be questioned and are replaced only after a fresh approval',async t=>{
  const {open,mark,request,run,read}=await scenario(t,true)
  const actions=[{kind:'translator_note' as const,instruction:'译者注说明计时方式。'}]
  let state=mark(open(),'r2',{mode:'edit',text:'天空暗了。',actions})
  const manual=run({kind:'publish',token:state.token,notePosition:'hybrid'})
  assert.match(manual.prompt!,/短注随文，长注章末.*30 字以内.*〔译者注：.*超过 30 字.*章末.*随文短注不另加注号/)
  assert.doesNotMatch(manual.prompt!,/注释、译者注绑定注号/)
  const chapter=run({kind:'publish',token:state.token,notePosition:'chapter'})
  assert.equal(chapter.published?.key,manual.published?.key)
  assert.match(chapter.prompt!,/章节尾注/)
  assert.doesNotMatch(chapter.prompt!,/短注随文/)
  assert.deepEqual(JSON.parse(read(manual.published!)).items[0].actions,actions)
  state=mark(state,'r2',{mode:'ask',comment:'再核对原页并改注。'})
  const q=request(state)
  assert.deepEqual(q.value.items[0].previous_actions,actions)
  assert.match(q.prepared.prompt!,/translator_note/)
  const revised=[{kind:'note',instruction:'原页脚注移回注释区。'}]
  q.write([{id:'r2',proposal:null,rationale:'原页有注号。',actions:revised}])
  const next=q.receive().next!
  const row=readSheet('review',read(next),next.name).rows[1]
  assert.deepEqual(row.actions,revised)
  assert.equal(open(next).choices.r2,undefined)
  const ok=mark(open(next),'r2',{mode:'accept'},next)
  const saved=run({kind:'publish',token:ok.token},next)
  assert.deepEqual(JSON.parse(read(saved.published!)).items[0].actions,revised)
  const again=request(mark(ok,'r2',{mode:'ask',comment:'是否只改译文？'},next),next)
  again.write([{id:'r2',proposal:'天黑了。',rationale:'只改译文。'}])
  const third=again.receive().next!
  assert.equal(readSheet('review',read(third),third.name).rows[1].actions,undefined)
})

test('review evidence stays with its original round, reply pictures stay with the reply, and other books are excluded',async t=>{
  const proofs={before:'证据/旧.png',proposal:'证据/改.png'}
  const edition={...sourceJSON,items:sourceJSON.items.map(r=>({...r,proofs}))}
  const {open,mark,request,read,file}=await scenario(t,true,edition)
  const q=request(mark(open(),'r1',{mode:'ask',comment:'重新核对图号。'}))
  const source=file.path.slice(0,file.path.lastIndexOf('/')+1)
  assert.deepEqual(q.value.items[0].proofs,{before:source+proofs.before,proposal:source+proofs.proposal})
  const reply=q.prepared.waiting!.output.replace(/AI答复\.json$/,'')
  const note={id:'r1',proposal:null,rationale:'已经核对。',actions:[{kind:'redraw_image',instruction:'重绘图 2。'}]}
  for(const path of ['https://example.org/证据/a.png','证据/../a.png','证据/a.svg','翻译项目/别本/证据/图.png']){
    q.write([{...note,proofs:{proposal:path}}])
    assert.throws(()=>q.receive(),/答复|证据/)
  }
  q.write([{...note,proofs:{proposal:'证据/新.png'}}])
  const next=q.receive().next!
  const [asked,carried]=readSheet('review',read(next),next.name).rows
  assert.equal(asked.proofs?.before,source+proofs.proposal)
  assert.equal(asked.proofs?.proposal,reply+'证据/新.png')
  assert.equal(carried.proofs?.before,source+proofs.before)
  assert.equal(carried.proofs?.proposal,source+proofs.proposal)
})

test('invalid actions fail closed and cannot become terminology edits',async t=>{
  const bad=(actions:unknown[])=>readSheet('review',JSON.stringify([{...pdfNote,actions}]),'a.json')
  assert.throws(()=>bad([{kind:'run',instruction:'no'}]),/结构/)
  assert.throws(()=>bad([{kind:'redraw_image',instruction:'  '}]),/结构/)
  assert.throws(()=>bad([{kind:'page_link',instruction:'下一页',href:'file:secret'}]),/结构/)
  const {open,mark,request}=await scenario(t)
  const actions=[{kind:'quote' as const,instruction:'改为引文'}]
  assert.throws(()=>mark(open(),'t1',{mode:'edit',text:'堤岸',actions}),/术语/)
  const q=request(mark(open(),'t1',{mode:'ask',comment:'这里是河岸吗？'}))
  q.write([{id:'t1',proposal:'堤岸',rationale:'是',actions}])
  assert.throws(()=>q.receive(),/答复|术语/)
})

test('review preserves original, previous wording, comment, context and question until round three',async t=>{
  const {run,open,mark,request,read,file}=await scenario(t,true)
  assert.equal(file.group,'review')
  let state=open()
  assert.throws(()=>mark(state,'r2',{mode:'accept'}),/没有可采用/)
  state=mark(state,'r1',{mode:'ask',comment:'能否用“涨潮”？'})
  state=mark(state,'r2',{mode:'edit',text:'天色渐暗。'})
  const q=request(state)
  assert.ok(q.prepared.prompt?.includes('一个自然段'))
  q.write([{id:'r1',proposal:'涨潮了。',rationale:'符合简短叙述。'}])
  const two=q.receive().next!
  state=mark(open(two),'r1',{mode:'ask',comment:'要不要加已经？'},two)
  const q2=request(state,two)
  assert.equal(q2.value.items[0].previous_reply,'符合简短叙述。')
  q2.write([{id:'r1',proposal:'已经涨潮了。',rationale:'结合上文可加。'}])
  const three=q2.receive().next!
  const latest=readSheet('review',read(three),three.name)
  assert.equal(latest.round,3)
  const row=latest.rows[0]
  assert.deepEqual([row.baseline,row.before,row.proposal],[pdfNote.before,'涨潮了。','已经涨潮了。'])
  assert.equal(row.context,pdfNote.context)
  assert.equal(row.evidence,pdfNote.evidence)
  assert.equal(row.comment,pdfNote.comment)
  assert.equal(row.question,'要不要加已经？')
  state=mark(open(three),'r1',{mode:'keep'},three)
  const done=run({kind:'publish',token:state.token},three)
  assert.ok(done.prompt?.includes('完全一致'))
  assert.equal(done.prompt?.includes(pdfNote.comment),false)
  assert.deepEqual(JSON.parse(read(done.published!)).items.map((v:{final:string})=>v.final),['涨潮了。','天色渐暗。'])
  assert.deepEqual(JSON.parse(read(file)),sourceJSON)
})

test('incorrect, partial, duplicate, replaced or stale answers never apply by order',async t=>{
  const {run,open,mark,request,read,file}=await scenario(t)
  const state=mark(open(),'t2',{mode:'ask',comment:'什么含义？'})
  const q=request(state)
  const a={id:'t2',proposal:'河岸',rationale:'见原句'}
  q.write([a],'other')
  assert.match(open().waiting!.problem!,/请求号/)
  assert.equal(open().waiting!.answer,undefined)
  assert.equal(open().waiting!.repairPrompt,undefined)
  assert.throws(()=>q.receive(),/请求号/)
  q.write([])
  assert.throws(()=>q.receive(),/漏项/)
  q.write([a,a])
  assert.equal(open().waiting!.answer,undefined)
  assert.match(open().waiting!.problem!,/重复/)
  assert.throws(()=>q.receive(),/重复/)
  q.write([{...a,id:'t1'}])
  assert.throws(()=>q.receive(),/漏项/)
  q.write([{id:a.id,proposal:a.proposal}])
  assert.throws(()=>q.receive(),/rationale/)
  q.write([a])
  const old=open().waiting!.answer!
  q.write([{...a,proposal:'岸边'}])
  assert.throws(()=>q.receive(old),/刷新/)
  assert.ok(old)
  assert.ok(open().waiting!.answer)
  assert.notEqual(open().waiting!.answer,old)
  const changed=mark(state,'t2',{mode:'ask',comment:'再查前文。'})
  assert.throws(()=>q.receive(old),/变化/)
  assert.equal(open().previousRequest,true)
  assert.throws(()=>run({kind:'publish',token:changed.token}),/选择/)
  const newQ=request(changed)
  assert.notEqual(q.value.request_id,newQ.value.request_id)
  newQ.write([a],q.value.request_id)
  assert.throws(()=>newQ.receive(),/请求号/)
  assert.equal(read(file),glossary)
})
for(const size of [65,96])test('only a complete answer enables load for '+size+' character IDs in the original request',async t=>{
  const ids=['1','2'].map(n=>'a'.repeat(size-1)+n)
  const {open,mark,request,read}=await scenario(t,true,{...sourceJSON,
    items:sourceJSON.items.map((v,i)=>({...v,id:ids[i]}))})
  let state=open()
  for(const id of ids)state=mark(state,id,{mode:'ask',comment:'请核对原文。'})
  const q=request(state),answers=ids.map((id,i)=>({id,proposal:'核对'+i,rationale:'见上下文'}))
  assert.equal(open().waiting?.answer,undefined)
  assert.equal(open().waiting?.problem,undefined)
  q.write(answers.slice(0,1))
  const partial=open().waiting!
  assert.equal(partial.answer,undefined)
  assert.match(partial.problem!,/漏项/)
  assert.ok(partial.repairPrompt!.includes(ids[1]))
  assert.ok(!partial.repairPrompt!.includes(ids[0]))
  q.write(answers.slice().reverse())
  const complete=open().waiting!
  assert.equal(complete.ticket,partial.ticket)
  assert.equal(complete.problem,undefined)
  assert.equal(complete.repairPrompt,undefined)
  assert.ok(complete.answer)
  const next=q.receive(complete.answer).next!
  const following=readSheet('review',read(next),next.name)
  assert.deepEqual(following.rows.map(r=>[r.id,r.proposal]),ids.map((id,i)=>[id,'核对'+i]))
})

test('selected terms approve only the requested IDs, even with homographs, and survive reopen',async t=>{
  const {run,open,mark,request,resume,read,file}=await scenario(t)
  const saved=mark(open(),'t3',{mode:'edit',text:'马拉'})
  const pending=mark(saved,'t4',{mode:'ask',comment:'是否指浪花？'})
  const {prepared}=request(pending)
  const next=run({kind:'accept_terms',token:pending.token,ids:['t2']})
  assert.deepEqual(next.choices,{...pending.choices,t2:{mode:'accept'}})
  assert.equal(next.waiting?.ticket,prepared.waiting?.ticket)
  assert.equal(next.published,undefined)
  assert.equal(read(file),glossary)
  await resume()
  assert.deepEqual(open().choices,next.choices)
  assert.throws(()=>run({kind:'accept_terms',token:pending.token,ids:['t1']}),/变化/)
  assert.equal(open().token,next.token)
})

test('an invalid or protected term cancels the whole batch without changing the draft',async t=>{
  const {run,open,mark,send,path}=await scenario(t)
  const saved=mark(open(),'t2',{mode:'edit',text:'岸边'})
  const state=mark(saved,'t3',{mode:'ask',comment:'再核对人名。'})
  const batch=(...ids:string[])=>run({kind:'accept_terms',token:state.token,ids})
  for(const ids of [[],['t1','t1'],['t1','t2'],['t1','t3'],['t1','t5'],['t1','__proto__']]){
    assert.throws(()=>batch(...ids))
    assert.deepEqual(open(),state)
  }
  const approved=batch('t1','t4')
  assert.deepEqual(approved.choices,{...state.choices,t1:{mode:'accept'},t4:{mode:'accept'}})
  assert.throws(()=>batch('t1','t4'),/变化/)
  const name='缺译名.json'
  writeFileSync(join(dirname(path),name),JSON.stringify([{source:'sea',target:'海'},{source:'bay'}]))
  const file=send({command:'list'}).items.find(v=>v.name===name)!
  const empty=open(file)
  assert.throws(()=>run({kind:'accept_terms',token:empty.token,ids:['t1','t2']},file),/有译名/)
  assert.deepEqual(open(file),empty)
})

test('the term batch command is never valid for a reading review',async t=>{
  const {run,open}=await scenario(t,true,{...sourceJSON,items:[{...pdfNote,id:'t1'}]})
  const state=open()
  assert.throws(()=>run({kind:'accept_terms',token:state.token,ids:['t1']}),/仅适用于术语表/)
  assert.deepEqual(open(),state)
})

test('partial approval is explicit, unanswered items and questions remain pending',async t=>{
  const {run,open,mark,request,read}=await scenario(t)
  const state=mark(open(),'t1',{mode:'ask',comment:'给出证据'})
  const q=request(state)
  q.write([{id:'t1',proposal:null,rationale:'暂时无法确定'}])
  const file=q.receive().next!
  const data=readSheet('terms',read(file),file.name)
  assert.equal(data.rows[0].proposal,null)
  const other=mark(open(file),'t2',{mode:'ask',comment:'另查词源'},file)
  const rest=run({kind:'rest',token:other.token},file)
  assert.deepEqual(Object.keys(rest.choices),['t2','t3','t4'])
  assert.equal(rest.choices.t2.mode,'ask')
  const done=run({kind:'publish',token:rest.token},file)
  assert.deepEqual(JSON.parse(read(done.published!)).entries.map((r:{state:string})=>r.state),
    ['candidate','candidate','adopted','adopted'])
})
test('files and round actions remain bound to one project and one source revision',async t=>{
  const {open,mark,file,run,path,bind,request,project}=await scenario(t)
  const other=await bind('另一本')
  assert.throws(()=>run({kind:'open'},file,other),/不属于/)
  const before=open()
  assert.throws(()=>mark(before,'x',{mode:'keep'}),/变化/)
  assert.throws(()=>mark(before,'t1',{mode:'edit',text:'  '}))
  assert.throws(()=>mark(before,'t1',{mode:'accept',text:'伪造'} as Decision))
  const ask=mark(before,'t1',{mode:'ask',comment:'请核对'})
  const q=request(ask)
  writeFileSync(q.input,'{"items":[]}')
  assert.match(open().waiting?.problem??'',/变化/)
  assert.throws(()=>request(ask),/变化/)
  writeFileSync(path,glossary.replace('银行','钱庄'))
  assert.throws(()=>mark(ask,'t1',{mode:'keep'}),/变化|不属于/)
  assert.ok(!readdirSync(join(project,'本项目术语表')).some(s=>s.includes('修订')))
})
test('reply paths cannot be redirected through a hard link',async t=>{
  const {open,mark,request,path}=await scenario(t)
  const q=request(mark(open(),'t1',{mode:'ask',comment:'查原文'}))
  const original=join(dirname(q.out),'untouched.txt')
  writeFileSync(original,'not an answer')
  linkSync(original,q.out)
  assert.ok(open().waiting?.problem)
  assert.throws(()=>q.receive('a'.repeat(64)))
  assert.equal(readFileSync(path,'utf8'),glossary)
})
test('review sheets reject duplicate sources and missing context, proposal may be null',()=>{
  const parse=(items:unknown[])=>readSheet('review',JSON.stringify({items}),'审校建议.json')
  assert.equal(parse([{...pdfNote,baseline:'另一句'}]).rows[0].baseline,pdfNote.before)
  assert.throws(()=>parse([{...pdfNote,context:''}]),/上下文/)
  assert.throws(()=>parse([{...pdfNote,rationale:''}]),/理由/)
  assert.throws(()=>parse([pdfNote,{...pdfNote,id:'r2'}]),/重复/)
  assert.throws(()=>parse([pdfNote,{...pdfNote,id:'R1',target_id:'s9'}]),/重复/)
  assert.throws(()=>parse([{...pdfNote,id:'__proto__'}]))
})
test('translation review, reader notes and polishing drafts set a bounded context, guide and discoverable reply path',()=>{
  const options:Choice={stage:'review',domain:'general',template:'epub',format:'epub',article:false,white:false,compatible:false,checks:[]}
  for(const review of ['pdf','account','weread','issues'] as const){
    const text=composeBookPrompt({...options,review},{input:'input',project:'project',work:'work',domain:'domain',
      guide:'guide.md',edition:'本轮',attachment:'notes',attachmentKind:review==='account'?undefined:review})
    assert.ok(text.includes('一个完整句子')&&text.includes('一个自然段')&&text.includes('work/会话稿/本轮/审校建议.json'))
  }
  for(const stage of ['review','polish'] as const){
    const text=guideFor(stage)
    for(const key of ['target_id','before','proposal','context','comment','evidence','rationale','baseline','一个自然段','actions','proofs','证据/','translator_note','restore_image','image_to_formula','figure_link','page_link','formula_link','quote'])assert.ok(text.includes(key))
    assert.match(text,/相对.*(?:上一版|既有)|(?:上一版|既有).*变化/)
  }
})

test('re-edit retains human choices, a copied file cannot carry its own approvals',async t=>{
  const {run,open,mark,read,project,send,resume,prepare}=await scenario(t)
  let state=mark(open(),'t1',{mode:'edit',text:'钱庄'})
  state=mark(state,'t2',{mode:'accept'})
  const first=run({kind:'publish',token:state.token}).published!
  await resume()
  assert.deepEqual(open(first).choices,{t1:{mode:'accept'},t2:{mode:'accept'}})
  assert.equal(readSheet('terms',read(first),first.name).rows[0].before,'钱庄')
  assert.equal(JSON.parse(read(first)).entries[0].history.proposal,'银行')
  state=mark(open(first),'t3',{mode:'edit',text:'马拉'},first)
  const next=run({kind:'publish',token:state.token},first).published!
  assert.deepEqual(JSON.parse(read(next)).entries.map((r:{state:string})=>r.state),['adopted','adopted','adopted','candidate'])
  writeFileSync(join(project,'本项目术语表','复制件.json'),read(first))
  const copy=send({command:'list'}).items.find(m=>m.name==='复制件.json')!
  assert.deepEqual(open(copy).choices,{})
  assert.equal(prepare(copy).reviewedGlossary,undefined)
})
test('the catalog and prompt verify the exact revised glossary, never a name, a copy or a rewritten path',async t=>{
  const {run,open,mark,send,resume,prepare,cwd,project,read,bind}=await scenario(t)
  const voted=mark(open(),'t2',{mode:'edit',text:'河岸'})
  const published=run({kind:'publish',token:voted.token}).published!
  const dir=join(project,'本项目术语表'),fake='修订词表-临时.md'
  writeFileSync(join(dir,fake),'|原文|译名|\n|---|---|\n|bank|湖岸|')
  const list=()=>send({command:'list'}).items
  const marked=()=>list().filter(m=>m.reviewedGlossary).map(m=>m.key)
  await resume()
  assert.deepEqual(marked(),[published.key])
  assert.ok(prepare(published).reviewedGlossary)
  assert.equal(prepare(list().find(m=>m.name===fake)!).reviewedGlossary,undefined)
  const other=await bind('另一册')
  const sibling=join(cwd,'翻译项目','另一册','本项目术语表')
  mkdirSync(sibling,{recursive:true})
  writeFileSync(join(sibling,published.name),read(published))
  const copy=send({command:'list'},other).items.find(m=>m.name===published.name)!
  assert.ok(copy)
  assert.equal(copy.reviewedGlossary,undefined)
  writeFileSync(join(cwd,published.path),read(published)+'\n')
  assert.deepEqual(marked(),[])
  assert.throws(()=>prepare(published),/变化/)
  const replacement=list().find(m=>m.path===published.path)!
  assert.notEqual(replacement.key,published.key)
  assert.equal(prepare(replacement).reviewedGlossary,undefined)
})
test('editing other rows while awaiting replies keeps the unanswered questions',async t=>{
  const {run,open,mark,request}=await scenario(t)
  const asked=mark(open(),'t1',{mode:'ask',comment:'请核对'})
  const q=request(asked)
  assert.match(q.prepared.prompt!,/SHA-256/)
  const updated=mark(asked,'t2',{mode:'edit',text:'河岸'})
  assert.equal(updated.waiting?.ticket,q.prepared.waiting?.ticket)
  assert.equal(run({kind:'publish',token:updated.token}).waiting?.ticket,updated.waiting?.ticket)
  q.write([{id:'t1',proposal:'银行',rationale:'出现提款的情节'}])
  const done=run({kind:'receive',token:updated.token,answer:open().waiting!.answer!})
  assert.deepEqual(open(done.next!).choices,{t2:{mode:'edit',text:'河岸'}})
})
test('renew creates a separate request without replacing a damaged file',async t=>{
  const {run,open,mark,request}=await scenario(t)
  const asked=mark(open(),'t1',{mode:'ask',comment:'请核对'})
  const q=request(asked)
  q.write([])
  writeFileSync(q.input,'{}')
  const renew=open().waiting!.ticket
  const operation={kind:'request' as const,token:asked.token,renew}
  const again=run(operation)
  assert.notEqual(again.waiting!.ticket,renew)
  assert.notEqual(again.waiting!.output,q.prepared.waiting!.output)
  assert.equal(readFileSync(q.input,'utf8'),'{}')
  assert.throws(()=>run(operation),/变化/)
  const current=request(asked)
  assert.notEqual(current.value.request_id,q.value.request_id)
  current.write([{id:'t1',proposal:'银行',rationale:'出现提款的情节'}])
  assert.ok(current.receive().next)
})

test('a first question on an indexed book can create a missing work folder, reading cannot',async t=>{
  const {send,cwd,index}=await scenario(t)
  const dir=join(cwd,'翻译项目','港湾')
  mkdirSync(join(dir,'本项目术语表'),{recursive:true})
  writeFileSync(join(dir,'cache.json'),'{}')
  writeFileSync(join(dir,'本项目术语表','词表.json'),glossary)
  const source={kind:'indexed' as const,id:index().find(v=>v.title==='港湾')!.key}
  const key=send({command:'list'},source).items[0].key
  const run=(operation:RoundOperation)=>send({command:'round',key,operation},source)
  const draft=run({kind:'choose',id:'t1',choice:{mode:'ask',comment:'请核对'},token:run({kind:'open'}).token})
  assert.equal(existsSync(join(dir,'工作文件')),false)
  const q=run({kind:'request',token:draft.token})
  assert.equal(existsSync(join(dir,'工作文件','会话稿')),true)
  assert.equal(run({kind:'open'}).waiting?.ticket,q.waiting?.ticket)
})
test('a resumed book keeps the question, derived terms and decisions in its own save',async t=>{
  const {cwd}=await scenario(t)
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const shelf=new ProjectShelf(db,cwd),rounds=new Rounds(db)
  const pdf=randomUUID(),id=randomUUID()
  shelf.reserve(pdf,'海浪.pdf')
  const work=join(cwd,'翻译项目','海浪','工作文件')
  mkdirSync(join(work,'会话稿'))
  shelf.bind(id,'海浪',pdf)
  const home=shelf.project({kind:'book',id,revision:1})!
  const shared=shelf.project({kind:'pdf',id:pdf})!
  const path=join(work,'会话稿','词表.json')
  writeFileSync(path,glossary)
  const key=describe(home,path,'terms').item.key
  const run=(operation:RoundOperation)=>rounds.run(home,key,operation)
  const state=run({kind:'choose',token:run({kind:'open'}).token,id:'t1',choice:{mode:'ask',comment:'请核对'}})
  const ticket=run({kind:'request',token:state.token}).waiting!
  assert.ok(ticket.output.includes('续作-'+id))
  const file=join(cwd,ticket.output)
  const {request_id}=JSON.parse(readFileSync(join(dirname(file),'我的意见.json'),'utf8'))
  writeFileSync(file,JSON.stringify({request_id,items:[{id:'t1',proposal:'银行',rationale:'金融'}]}))
  const next=run({kind:'receive',token:state.token,answer:run({kind:'open'}).waiting!.answer!}).next!
  const draft=rounds.run(home,next.key,{kind:'rest',token:rounds.run(home,next.key,{kind:'open'}).token})
  const saved=rounds.run(home,next.key,{kind:'publish',token:draft.token}).published!
  for(const item of [next,saved]){
    assert.ok(item.path.includes('续作-'+id))
    assert.throws(()=>rounds.run(shared,item.key,{kind:'open'}),/不属于/)
  }
  assert.deepEqual(rounds.run(shared,key,{kind:'open'}).choices,{})
})

test('a saved manual wording survives asking, withdrawing, changing the question and selecting the previous version',async t=>{
  const {mark,open,run,read,request}=await scenario(t)
  let state=mark(open(),'t1',{mode:'edit',text:'河岸'})
  state=mark(state,'t1',{mode:'ask',comment:'是否是地形？'})
  assert.deepEqual(mark(state,'t1',null).choices.t1,{mode:'edit',text:'河岸'})
  state=mark(open(),'t1',{mode:'ask',comment:'核实词性'})
  state=mark(state,'t1',{mode:'ask',comment:'核实位置'})
  const q=request(state)
  assert.equal(q.value.items[0].before,'河岸')
  q.write([{id:'t1',proposal:'岸边',rationale:'和原句相符'}])
  const two=q.receive().next!
  assert.equal(readSheet('terms',read(two),two.name).rows[0].before,'河岸')
  state=mark(open(two),'t1',{mode:'keep'},two)
  state=mark(state,'t1',{mode:'ask',comment:'能否更简洁？'},two)
  const r=request(state,two)
  assert.equal(r.value.items[0].before,'河岸')
  r.write([{id:'t1',proposal:'岸',rationale:'可以省略河字'}])
  const three=r.receive().next!
  state=mark(open(three),'t1',{mode:'keep'},three)
  const output=run({kind:'publish',token:state.token},three).published!
  assert.equal(JSON.parse(read(output)).entries[0].target,'河岸')
})
test('a review after a manual edit compares the chosen text while binding the actual source',async t=>{
  const {mark,open,run,read,request,cwd,resume,send}=await scenario(t,true)
  let state=mark(open(),'r1',{mode:'edit',text:'现在涨潮了。'})
  state=mark(state,'r1',{mode:'ask',comment:'时态是否合适？'})
  const q=request(state)
  assert.equal(q.value.items[0].before,'现在涨潮了。')
  q.write([{id:'r1',proposal:'潮水已经涨了。',rationale:'表示已发生。'}])
  const next=q.receive().next!
  await resume()
  state=mark(open(next),'r1',{mode:'keep'},next)
  const result=run({kind:'publish',token:state.token},next)
  const [first]=JSON.parse(read(result.published!)).items
  assert.deepEqual([first.baseline,first.before,first.final],[pdfNote.before,'现在涨潮了。','现在涨潮了。'])
  assert.match(result.prompt!,/等我确认底稿/)
  const fake=JSON.parse(read(next))
  fake.items[0].baseline='另一处正文。'
  writeFileSync(join(cwd,next.path),JSON.stringify(fake))
  const edited=send({command:'list'}).items.find(m=>m.path===next.path)!
  assert.throws(()=>open(edited),/最初底稿/)
  assert.throws(()=>run({kind:'publish',token:state.token},edited))
})
test('first external review cannot forge a later round or an unchecked baseline',async t=>{
  const {open,send,mark,run,path,read}=await scenario(t,true)
  const write=(data:unknown)=>{
    writeFileSync(path,JSON.stringify(data))
    return send({command:'list'}).items.find(m=>m.group==='review')!
  }
  const items=[{...pdfNote,before:'甲',baseline:'乙',proposal:'丙'}]
  for(const round of [2,9])assert.throws(()=>open(write({round,items})),/最初底稿/)
  const valid=write({items,basis:'第1版.txt',basis_sha256:'a'.repeat(64)})
  const accepted=mark(open(valid),'r1',{mode:'accept'},valid)
  const result=run({kind:'publish',token:accepted.token},valid)
  const decision=JSON.parse(read(result.published!))
  assert.equal(decision.items[0].baseline,'甲')
  assert.equal(decision.basis_sha256,'a'.repeat(64))
  assert.match(result.prompt!,/basis_sha256/)
})
test('source and display form are distinct, a truncated key or translation cannot be approved',async t=>{
  const {path,send,run,open,mark,read,request}=await scenario(t)
  const input=(pair:unknown)=>{
    writeFileSync(path,JSON.stringify([pair]))
    return send({command:'list'}).items.find(m=>m.name==='候选.json')!
  }
  const file=input({source:'bank',source_display:'shore',target:'海岸'})
  const q=request(mark(open(file),'t1',{mode:'ask',comment:'原词对吗？'},file),file)
  const [{source,source_display}]=q.value.items
  assert.deepEqual([source,source_display],['bank','shore'])
  const approved=mark(open(file),'t1',{mode:'accept'},file)
  const final=run({kind:'publish',token:approved.token},file).published!
  const term=JSON.parse(read(final)).entries[0]
  assert.deepEqual([term.source,term.source_display],[source,source_display])
  const older=input({source_form:{text:'bank'},source_display:'shore',target_form:{text:'海岸'}})
  const second=request(mark(open(older),'t1',{mode:'ask',comment:'请核对'},older),older)
  assert.equal(second.value.items[0].source,'bank')
  assert.equal(second.value.items[0].source_display,'shore')
  const saved=mark(open(older),'t1',{mode:'edit',text:'河岸'},older)
  const output=run({kind:'publish',token:saved.token},older).published!
  assert.equal(JSON.parse(read(output)).entries[0].source,'bank')
  for(const key of ['before','baseline']){
    const long=input({source:'bank',target:'海岸',revision:{question:'Q',[key]:'文'.repeat(4001)}})
    assert.throws(()=>open(long),/4000/)
  }
  for(const key of ['source','source_display','target','note','category','category_ids','sense','expansion']){
    const long=input({source:'bank',target:'海岸',[key]:'文'.repeat(4001)})
    assert.throws(()=>open(long),/4000/)
  }
})

test('answer identity uses all 96 characters, counting only unique requested and complete items',()=>{
  const answer=(id:string)=>({id,proposal:'修订',rationale:'依据'})
  for(const length of [65,96]){
    const prefix='a'.repeat(length-1),left=prefix+'1',right=prefix+'2'
    const ask={mode:'ask' as const,comment:'核对'}
    const check=(items:unknown[])=>diagnoseReply(JSON.stringify({request_id:'expected',items}),'expected',{[left]:ask,[right]:ask})
    const good=check([answer(right),answer(left)])
    assert.ok(good.ok)
    assert.deepEqual([...good.answers.keys()],[right,left])
    const duplicate=check([answer(right),answer(left),answer(right)])
    assert.ok(!duplicate.ok)
    assert.deepEqual(duplicate.duplicateIds,[right])
    assert.deepEqual(duplicate.missingIds,[])
    assert.equal(duplicate.validCount,1)
    const invalid=check([answer(left),{id:right,proposal:'缺理由'}])
    assert.ok(!invalid.ok)
    assert.deepEqual(invalid.invalidIds,[right])
    assert.deepEqual(invalid.missingIds,[])
    assert.equal(invalid.validCount,1)
    const tooLong=check([answer(left),answer('a'.repeat(97))])
    assert.ok(!tooLong.ok)
    assert.match(tooLong.message,/96/)
    assert.deepEqual(tooLong.missingIds,[right])
    assert.deepEqual(tooLong.duplicateIds,[])
    const dirty=check([answer(left),answer(left+'\n')])
    assert.ok(!dirty.ok)
    assert.deepEqual(dirty.duplicateIds,[])
    assert.ok(!dirty.message.includes('\n'))
  }
})

test('oversized reply does not build a per-row repair prompt',()=>{
  const result=diagnoseReply(JSON.stringify({request_id:'q',items:Array(20001).fill(null)}),'q',
    {t1:{mode:'ask',comment:'请核对。'}})
  assert.ok(!result.ok)
  assert.equal(result.canDifferentialRepair,false)
  assert.equal(result.invalidIds.length,0)
  assert.match(result.message,/20000|2 万/)
})

test('keeping a questioned change retains its approved structure across rest, restart and another question',async t=>{
  const {open,mark,request,run,read,resume}=await scenario(t,true)
  const actions=[{kind:'translator_note' as const,instruction:'译者注说明潮汐计时方式。'}]
  let state=mark(open(),'r1',{mode:'edit',text:'现在涨潮了。',actions})
  const q=request(mark(state,'r1',{mode:'ask',comment:'再核实。'}))
  assert.match(q.prepared.prompt!,/证据.*答复|答复.*证据/)
  q.write([{id:'r1',proposal:'海水上涨了。',rationale:'换个说法。'}])
  const second=q.receive().next!
  await resume()
  const after=run({kind:'rest',token:open(second).token},second)
  assert.equal(after.choices.r1,undefined)
  state=mark(after,'r1',{mode:'keep'},second)
  const saved=run({kind:'publish',token:state.token},second)
  const [first]=JSON.parse(read(saved.published!)).items
  assert.deepEqual(first.actions,actions)
  assert.equal(first.before_actions,undefined)
  assert.equal(first.final,'现在涨潮了。')
  assert.match(saved.prompt!,/落实已确认的结构修改/)
  assert.throws(()=>run({kind:'apply_local',token:state.token},second),/结构/)
  const again=request(mark(state,'r1',{mode:'ask',comment:'请确认注号。'},second),second)
  assert.deepEqual(again.value.items[0].previous_actions,actions)
  again.write([{id:'r1',proposal:'开始涨潮了。',rationale:'换个说法。'}])
  const third=again.receive().next!
  const accepted=mark(open(third),'r1',{mode:'accept'},third)
  const decision=JSON.parse(read(run({kind:'publish',token:accepted.token},third).published!)).items[0]
  assert.equal(decision.actions,undefined)
  assert.equal(decision.before_actions,undefined)
})

test('model files cannot impersonate an earlier structure choice',async t=>{
  const source={...sourceJSON,items:sourceJSON.items.map(r=>({...r,before_actions:[{kind:'quote',instruction:'伪造旧票'}]}))}
  const {open}=await scenario(t,true,source)
  assert.throws(()=>open(),/上一版结构/)
})

test('a review opens the original and its neighbors only from the matching bilingual basis or supplied source passage',async t=>{
  const {project,cwd,path,run,send,mark,request,read}=await scenario(t,true)
  const text=JSON.stringify({items:[
    {id:'s7',src:'The wind dropped.',dst:'风停了。'},
    {id:'s8',src:'The tide rose.',dst:pdfNote.before},
    {id:'s9',src:'A bell rang.',dst:'钟响了。'},
  ]})
  const basis='工作文件/会话稿/初次审校/cache.json'
  writeFileSync(join(project,basis),text)
  const page={basis,basis_sha256:createHash('sha256').update(text).digest('hex'),items:sourceJSON.items}
  const put=(data:unknown)=>{
    writeFileSync(path,JSON.stringify(data))
    return send({command:'list'}).items.find(item=>join(cwd,item.path)===path)!
  }
  const get=(data:unknown)=>run({kind:'open',passages:true},put(data))
  const passage={before:'The wind dropped.',text:'The tide rose.',after:'A bell rang.'}
  assert.deepEqual(get(page).passages,{r1:passage})
  // Untranslated neighbors are still the actual adjacent source paragraphs.
  const cache=JSON.stringify({items:[
    {id:'s6',src:'A distant lighthouse.',dst:'远处的灯塔。'},
    {id:'s7',src:passage.before},{id:'s8',src:passage.text,dst:pdfNote.before},{id:'s9',src:passage.after},
    {id:'s10',src:'Evening fell.',dst:'入夜了。'},
  ]})
  writeFileSync(join(project,basis),cache)
  assert.deepEqual(get({...page,basis_sha256:createHash('sha256').update(cache).digest('hex')}).passages,{r1:passage})
  writeFileSync(join(project,basis),text)
  assert.equal(get({...page,basis_sha256:'d'.repeat(64)}).passages,undefined)
  assert.equal(get({...page,basis_sha256:undefined}).passages,undefined)
  const source=put({...page,items:[{...pdfNote,passage}]})
  const q=request(mark(run({kind:'open'},source),'r1',{mode:'ask',comment:'核对前段。'},source),source)
  assert.deepEqual(q.value.items[0].passage,passage)
  assert.match(q.prepared.prompt!,/英文原文/)
  q.write([{id:'r1',proposal:'涨潮了。',rationale:'已核对。'}])
  assert.deepEqual(JSON.parse(read(q.receive().next!)).items[0].passage,passage)
})

test('replaced pictures invalidate only the affected choices and cannot inherit approval or be approved in bulk',async t=>{
  const {path,mark,run,open,read,request}=await scenario(t,true,{...sourceJSON,items:[
    {...pdfNote,proofs:{before:'证据/原图.png'}},{...sourceJSON.items[1],proposal:'天黑了。'}]})
  const dir=join(dirname(path),'证据')
  mkdirSync(dir)
  const picture=join(dir,'原图.png')
  writeFileSync(picture,'original')
  let state=mark(open(),'r1',{mode:'keep'})
  state=mark(state,'r2',{mode:'accept'})
  const old=run({kind:'publish',token:state.token})
  writeFileSync(picture,'changed evidence')
  assert.throws(()=>run({kind:'publish',token:state.token}),/变化/)
  const fresh=open()
  assert.equal(fresh.published,undefined)
  assert.deepEqual(fresh.changedProofs,['r1'])
  assert.deepEqual(fresh.choices,{r2:{mode:'accept'}})
  assert.equal(run({kind:'rest',token:fresh.token}).choices.r1,undefined)
  assert.equal(JSON.parse(read(old.published!)).items.length,2)
  const kept=mark(fresh,'r1',{mode:'keep'})
  assert.equal(open().changedProofs,undefined)
  const q=request(mark(kept,'r1',{mode:'ask',comment:'请对照原图。'}))
  q.write([{id:'r1',proposal:'新建议。',rationale:'证据更新。',proofs:{before:'证据/替换图.png'}}])
  const next=q.receive().next!
  assert.ok(JSON.parse(read(next)).items[0].proofs.before.endsWith('初次审校/证据/原图.png'))
})

test('a follow-up for a different row keeps the replaced picture out of bulk acceptance',async t=>{
  const {path,mark,run,open,request,resume}=await scenario(t,true,{...sourceJSON,items:[
    {...pdfNote,proofs:{before:'证据/原图.png'}},sourceJSON.items[1]]})
  const dir=join(dirname(path),'证据')
  mkdirSync(dir)
  const picture=join(dir,'原图.png')
  writeFileSync(picture,'original')
  mark(open(),'r1',{mode:'keep'})
  writeFileSync(picture,'replacement')
  const q=request(mark(open(),'r2',{mode:'ask',comment:'这句要不要改？'}))
  q.write([{id:'r2',proposal:'天黑了。',rationale:'黄昏。'}])
  const next=q.receive().next!
  await resume()
  const fresh=open(next)
  assert.deepEqual(fresh.changedProofs,['r1'])
  const bulk=run({kind:'rest',token:fresh.token},next)
  assert.deepEqual(bulk.choices,{r2:{mode:'accept'}})
  assert.deepEqual(open(next).changedProofs,['r1'])
  assert.equal(mark(bulk,'r1',{mode:'accept'},next).changedProofs,undefined)
})

test('only the exact saved legacy review can reopen unsupported empty extension fields as text',async t=>{
  const {cwd}=await scenario(t)
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const shelf=new ProjectShelf(db,cwd),rounds=new Rounds(db)
  const id=randomUUID()
  shelf.reserve(id,'帆船.pdf')
  const home=shelf.project({kind:'pdf',id})!
  assert.ok(home.work)
  const dir=join(home.work,'会话稿','审校旧版')
  mkdirSync(dir,{recursive:true})
  const path=join(dir,'审校建议.json')
  const text=JSON.stringify({items:[{...pdfNote,actions:[],proofs:null}]})
  writeFileSync(path,text)
  const key=describe(home,path,'review').item.key
  const open=()=>rounds.run(home,key,{kind:'open'})
  assert.throws(open,/结构/)
  const choices={r1:{mode:'accept'}}
  const identity=fingerprint([home.dir,home.scope??'',key])
  db.prepare('INSERT INTO round_drafts VALUES (?,?,?,?)').run(identity,'0'.repeat(64),1,JSON.stringify(choices))
  assert.throws(open,/变化/)
  db.prepare('UPDATE round_drafts SET sha=? WHERE file=?').run(createHash('sha256').update(text).digest('hex'),identity)
  const state=open()
  assert.equal(state.legacyText,true)
  assert.deepEqual(state.choices,choices)
  const parsed=readSheet('review',text,'审校建议.json',state.legacyText)
  assert.equal(parsed.rows[0].actions,undefined)
  const done=rounds.run(home,key,{kind:'publish',token:state.token})
  assert.equal(JSON.parse(readFileSync(join(cwd,done.published!.path),'utf8')).items[0].final,pdfNote.proposal)
})
