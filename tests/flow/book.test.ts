import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
import {readFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {WorkbenchError} from '../../packages/contracts/index.ts'
import {applyDecisionsLocally,auditAppliedRevision} from '../../packages/core/flow/apply-audit.ts'
import {PublicationService} from '../../packages/core/publication.ts'
import {type Engine} from '../../packages/core/flow/jobs.ts'
import {flowRequest,type FlowView,type Mode,type Scope} from '../../packages/contracts/flow.ts'
import {findBooks,capture,readSnapshot,type Gateway} from '../../packages/core/flow/weread.ts'
import {hash,fingerprint} from '../../packages/core/state.ts'
import {anchorIndex,bookIndex} from '../../packages/core/flow/anchor.ts'
import {shields,protectedMatch} from '../../packages/core/flow/quality.ts'
import {blockBytes} from '../../packages/contracts/publication.ts'
import {spanFromUtf16} from '../../packages/contracts/index.ts'
import {card,type RecordState} from '../../packages/core/flow/record.ts'

function fixture(t:{after:(cb:()=>Promise<void>)=>void},engine:Engine={live:false},workspace=false){
  const tmp=resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  const root=mkdtempSync(join(tmp,'flow-'))
  const layouts:string[]=[],layoutAccess:string[]=[]
  const make=()=>new PublicationService(root,resolve('workers/pdf_epub.py'),{...engine,
    model:engine.model&& (async(req,signal,work)=>{
      if(JSON.parse(req.prompt).task!=='图书排版')return engine.model!(req,signal,work)
      layouts.push(req.prompt)
      if(work){
        const {samples}=JSON.parse(req.prompt)
        layoutAccess.push(JSON.stringify([work.material,...samples.slice(0,6).map((s:any)=>work.lookup(Number(s.id.slice(1))))]))
      }
      return {reason:'依正文选段采用宋体。',layout:{font:'song',size:11,leading:1.6,palette:'lake',indent:true,quote:'rule'},marks:[]}
    })},undefined,workspace?root:undefined)
  let service=make(),view:FlowView
  t.after(async()=>{await service.close()})
  const send=async(command:string,data:object={})=>service.books.dispatch({type:'flow.v1',command,...data}) as Promise<any>
  const current=()=>({id:view.id,revision:view.revision})
  const read=(cmd:string,data:object={})=>send(cmd,{...current(),...data})
  const write=async(cmd:string,data:object={})=>view=await read(cmd,{op:uuid(),...data})
  const start=async(mode:Mode='pro',input:object={kind:'sample'})=>view=await send('create',{id:uuid(),mode,input})
  const refresh=async()=>view=await send('open',{id:view.id})
  const lock=()=>write('terms',{terms:view.terms.map(({kind,source,target,id})=>({kind,source,id,target,
    state:target?'approved':'ignored'})),lock:true})
  const run=async(scope:Scope)=>{
    const preview=await read('preview',{scope})
    await write('run',{scope,hash:preview.hash})
    for(let i=0;i<300&&view.run?.status==='running';i++){await wait(20);await refresh()}
    assert.equal(view.run?.status,'done',view.run?.message)
    return preview
  }
  const rows=async()=> (await read('units',{offset:0})).rows
  const up=async(data:unknown,name='notes.json',id=uuid())=>{
    const v=JSON.stringify(data),file=uuid()
    await send('file',{id,name,file,size:Buffer.byteLength(v),sha256:hash(v)})
    const bytes=Buffer.from(v)
    for(let offset=0;offset<bytes.length;offset+=blockBytes)
      await send('append',{id,file,offset,data:bytes.subarray(offset,offset+blockBytes).toString('base64')})
    return id
  }
  return {root,layouts,layoutAccess,get service(){return service},get v(){return view},send,current,read,write,start,refresh,lock,run,rows,up,
    async reopen(){await service.close();service=make();return refresh()}}
}
const snapshot=(quote:string)=>({schema:'weread-snapshot/1',book_id:'shelf-item',responses:{
  highlights:{updated:[{bookmarkId:'blue',colorStyle:3,markText:quote,range:'10-15',chapterUid:5,type:1},
    {bookmarkId:'green',colorStyle:4,markText:quote,style:2,chapterUid:5,range:'1-7'},
    {bookmarkId:'line',colorStyle:3,style:0,markText:'other'}]},
  reviews:[{reviews:[{review:{reviewId:'1',abstract:quote,content:'请查原文',range:'10-15',chapterUid:5}}],hasMore:0}]}})
test('initialComplete · card predicate excludes incomplete projects and survives polishing',()=>{
  const translated={target:'润色后的译文',initial:'初译',keep:false}
  const base={id:'synthetic',mode:'quick',title:'合成书稿',details:{title:'合成书稿'},revision:1,updated:1,
    confirmed:true,locked:true,sample:false,units:[translated,{target:'保留原文',keep:true}]} as unknown as RecordState
  const cases:[string,object,boolean][]=[
    ['completed quick with an exempt keep unit',{},true],
    ['imported completed quick',{origin:'AiNiee 文字缓存'},true],
    ['sample',{sample:true},false],
    ['trial results only',{run:{status:'done',scope:{role:'translate',pages:{first:1,last:3}}}},false],
    ['completed professional mode',{mode:'pro'},true],
    ['all units are preserved, no translation',{units:[{keep:true,target:'100%'}]},false],
    ['blank target',{units:[{...translated,target:' '}]},false],
    ['reflow fallback in a translated project',{units:[{...translated,sourceFallback:true}]},false],
    ['reflow source mirror',{mode:'reflow'},false],
    ['empty project',{units:[]},false],
    ['partial project',{units:[{...translated,target:'',initial:undefined}]},false],
    ['missing initial',{units:[{...translated,initial:undefined}]},false],
    ['empty initial',{units:[{...translated,initial:''}]},false],
    ['whitespace-only initial',{units:[{...translated,initial:'  \n\t'}]},false],
    ['pending translate suggestion',{units:[{...translated,suggestion:{role:'translate'}}]},false],
    ['pending polishing suggestion',{units:[{...translated,suggestion:{role:'propose_revision'}}]},true],
    ['failed polishing run',{run:{status:'failed',scope:{role:'propose_revision'},completed:0,total:1}},true],
  ]
  for(const [name,change,want] of cases)assert.equal(card({...base,...change}).initialComplete,want,name)
})
test('initialComplete · real imported, partial, sample and reflow projects',async t=>{
  const f=fixture(t)
  const upload=await f.up({files:{demo:{items:[
    {source_text:'First',translated_text:'第一章'},
    {source_text:'Second',translated_text:'第二章'},
  ]}}},'cache.json')
  await f.start('quick',{kind:'folder',title:'导入完整初翻',upload})
  assert.equal(f.v.ready,f.v.total)
  assert.equal(f.v.initialComplete,true)
  assert.equal((await f.send('list')).find((c:any)=>c.id===f.v.id).initialComplete,true)
  const partial=await f.up({files:{demo:{items:[
    {source_text:'First',translated_text:'第一章'},
    {source_text:'Second',translated_text:''},
  ]}}},'cache.json')
  await f.start('quick',{kind:'folder',title:'导入部分初翻',upload:partial})
  assert.equal(f.v.initialComplete,false)
  await f.start('pro',{kind:'folder',title:'专业导入项目',upload})
  assert.equal(f.v.ready,f.v.total)
  assert.equal(f.v.initialComplete,true)
  assert.equal((await f.send('list')).find((c:any)=>c.id===f.v.id).initialComplete,true)
  await f.start('reflow')
  assert.equal(f.v.ready,f.v.total)
  assert.equal(f.v.initialComplete,false)
  await f.start('quick')
  await f.write('confirm')
  await f.lock()
  await f.run({role:'translate'})
  assert.equal(f.v.ready,f.v.total)
  assert.equal(f.v.initialComplete,false)
})
test('initialComplete · legacy cards derive the current flag without editing the saved book',async t=>{
  const f=fixture(t)
  const upload=await f.up({files:{demo:{items:[{source_text:'Fog',translated_text:'雾'}]}}},'cache.json')
  await f.start('pro',{kind:'folder',title:'旧版专业项目',upload})
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(join(f.root,'publication.sqlite'))
  const {id,revision}=f.current()
  try{
    const old={id,revision,mode:'pro',title:'旧版专业项目',total:f.v.total,ready:f.v.total,initialComplete:false}
    db.prepare('UPDATE flow_projects SET card=? WHERE id=?').run(JSON.stringify(old),id)
  }finally{db.close()}
  await f.reopen()
  for(let i=0;i<2;i++){
    const row=(await f.send('list')).find((value:any)=>value.id===id)
    assert.equal(row.initialComplete,true)
    assert.equal(row.revision,revision)
  }
})
test('initialComplete · all translated units of an extracted PDF sample do not cover the original book',async t=>{
  const f=fixture(t)
  const upload=await f.up({files:{demo:{items:[{source_text:'Rain',translated_text:'雨'}]}}},'cache.json')
  await f.start('quick',{kind:'folder',title:'节选',upload})
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(join(f.root,'publication.sqlite')),sourceId=uuid()
  try{
    db.prepare("UPDATE flow_projects SET payload=json_set(payload,'$.sourceId',?) WHERE id=?").run(sourceId,f.v.id)
    db.prepare('INSERT INTO design_jobs VALUES(?,?,?,?)').run(uuid(),'done',Date.now(),JSON.stringify({
      input:{source:{kind:'flow',id:f.v.id,revision:f.v.revision,purpose:'final'}}}))
    const card=async()=>(await f.send('list')).find((c:any)=>c.id===f.v.id)
    assert.equal((await card()).hasProduct,true,'older book with no extraction metadata')
    for(const [pages,whole] of [['1-3',false],['1-5',true],['all',true]]){
      db.prepare('INSERT OR REPLACE INTO editions VALUES(?,?,?,?)').run(sourceId,'done',Date.now(),
        JSON.stringify({inspection:{pages:5},options:{pages}}))
      const row=await card()
      assert.equal(row.initialComplete,whole)
      assert.equal(!!row.hasProduct,whole)
    }
  }finally{db.close()}
})
test('trial, glossary, initial, exact reading, feedback, review and publication gate',async t=>{
  const f=fixture(t)
  await f.start()
  const old=f.current()
  assert.ok(f.v.cache)
  assert.equal(f.v.chapters.length,3)
  await f.write('confirm')
  await assert.rejects(f.read('units',{...old,offset:0}),/已有变化/)
  assert.ok(f.v.terms.some(t=>t.kind==='name'&&t.source==='Ada Chen'&&t.count===3))
  await assert.rejects(f.read('preview',{scope:{role:'translate'}}),/锁定术语/)
  await f.lock()
  const trial=await f.run({role:'translate',chapter:f.v.chapters[0].id,trial:true})
  assert.equal(trial.segments,3)
  assert.ok(trial.prompt.includes('陈艾达'))
  assert.equal(f.v.pending,3)
  await assert.rejects(f.write('adopt',{digest:'a'.repeat(64)}),/变化/)
  const approve={...f.current(),digest:f.v.adoptHash,op:uuid()}
  await f.write('adopt',approve)
  const first=f.v.revision
  await f.write('adopt',approve)
  assert.equal(f.v.revision,first)
  await assert.rejects(f.write('adopt',{...approve,digest:'b'.repeat(64)}),/已绑定/)
  const rest=await f.run({role:'translate'})
  assert.equal(rest.segments,f.v.total-f.v.ready)
  await f.write('adopt',{digest:f.v.adoptHash})
  assert.equal(f.v.ready,f.v.total)
  await f.write('freeze')
  const reading=f.v.readings[0].id
  const r=await f.send('reader',{id:f.v.id,reading,offset:0})
  const u=r.rows[1]
  const scan=async(file:unknown)=>f.read('scan',{reading,source:{upload:await f.up(file)}})
  const marks=snapshot('照看着两座钟')
  const summary=await scan(marks)
  assert.deepEqual([summary.total,summary.other,summary.uncertain,summary.unique,summary.linked],[3,2,1,1,1])
  await assert.rejects(f.write('import',{scan:summary.id,includeUncertain:false}),/线型/)
  await f.write('import',{scan:summary.id,includeUncertain:true})
  assert.equal(f.v.notes.open,1)
  assert.equal((await scan(marks)).duplicate,1)
  const {title,rows,count,...identity}=r
  const feedback={...identity,schema:'dsh.feedback.v1',reader:'第二位读者',state:'submitted',submission_id:uuid(),
    entries:[{entry_id:uuid(),body:'请再核对',spans:[{segment_id:u.segment_id,text_layer:'target',
      source_version:u.source_version,layer_version:u.target_version,...spanFromUtf16(u.target_text,0,4)}]}]}
  await assert.rejects(scan({...feedback,state:'draft'}),/正式提交/)
  const local=await scan(feedback)
  await f.write('import',{scan:local.id,includeUncertain:false})
  assert.equal(f.v.notes.open,2)
  await assert.rejects(scan({...feedback,reader:'冒用同一提交号'}),/不同/)
  const plan=await f.run({role:'review_feedback'})
  assert.match(plan.prompt,/第二位读者/)
  const {suggestion:s,id:unit}= (await f.rows())[1]
  assert.equal(s.feedback.length,2)
  assert.equal(f.v.sheetCount,1)
  const pending=(await f.read('sheet',{offset:0})).rows[0]
  assert.equal(pending.state,'proposed')
  assert.equal(pending.comments.length,2)
  assert.equal(pending.suggestion.hash,s.hash)
  assert.ok(s.quote&&s.after!==s.before)
  const args={unit,proposal:s.id,action:'accept',hash:s.hash}
  await assert.rejects(f.write('decide',{...args,hash:hash('fake')}),/变化/)
  await f.write('decide',args)
  assert.equal((await f.rows())[1].target,s.after)
  assert.equal(f.v.notes.closed,2)
  const changed=await scan({...feedback,submission_id:uuid(),reader:'后来读者'})
  assert.equal(changed.ambiguous,1)
  await f.write('import',{scan:changed.id,includeUncertain:false})
  const note=(await f.read('notes',{offset:0,filter:'unbound'})).rows[0]
  assert.equal(note.before[0],u.target_text)
  await f.write('resolve',{note:note.id,action:'keep'})
  const check=await f.read('checks',{offset:0})
  assert.equal(check.totals.error,0,JSON.stringify(check))
  await f.write('check',{hash:check.hash})
  await f.reopen()
  assert.ok(f.v.checked&&f.v.cache)
  const already=await scan(marks)
  assert.equal(already.duplicate,1)
  const approvedVersion=f.v.revision
  await f.write('import',{scan:already.id,includeUncertain:true})
  await f.refresh()
  assert.equal(f.v.revision,approvedVersion)
  assert.ok(f.v.checked)
  const copied={...feedback,submission_id:uuid()}
  const duplicate=await scan(copied)
  assert.deepEqual([duplicate.duplicate,duplicate.selected],[1,0])
  const acknowledge={...f.current(),op:uuid(),scan:duplicate.id,includeUncertain:false}
  await f.write('import',acknowledge)
  await f.reopen()
  await f.write('import',acknowledge)
  await assert.rejects(f.write('import',{...acknowledge,includeUncertain:true}),/已绑定/)
  const rewritten={...copied,entries:[{...copied.entries[0],body:'同一编号被重写'}]}
  await assert.rejects(scan(rewritten),/不同的批注内容/)
  assert.equal(f.v.revision,approvedVersion)
  assert.ok(f.v.checked)
  assert.equal(f.v.notes.closed,3)
  const kept=(await f.read('sheet',{offset:0})).rows[0]
  assert.equal(kept.state,'applied')
  assert.equal(kept.suggestion.before,s.before)
  assert.equal(kept.decision.after,s.after)
  const file=join(f.root,'flows',f.v.id,'cache.json')
  const snap=JSON.parse(readFileSync(file,'utf8'))
  const upload=await f.up(snap,'cache.json')
  await f.start('reflow',{kind:'folder',upload,title:'测试'})
  assert.equal((await f.rows())[1].target,s.after)
  assert.equal(f.v.ready,f.v.total)
  assert.equal(f.v.locked,false)
  assert.ok(!f.v.confirmed)
  await f.write('confirm')
  assert.equal(f.v.terms.some(x=>x.state==='approved'),false)
  await assert.rejects(f.read('preview',{scope:{role:'translate'}}),/确认/)
  snap.items[0].target='changed'
  await assert.rejects(f.start('reflow',{kind:'folder',upload:await f.up(snap,'cache.json'),title:'破损'}),/校验/)
})
test('cancelled batch cannot overwrite new work or persist a late candidate',async t=>{
  let finish:(x:unknown)=>void=()=>{}
  const f=fixture(t,{live:true,model:async()=>new Promise(r=>{finish=r})})
  await f.start('quick',{kind:'text',title:'test',text:'The sky is clear.'})
  await f.write('confirm');await f.lock()
  const scope={role:'translate'}
  const preview=await f.read('preview',{scope})
  await f.write('run',{scope,hash:preview.hash})
  const id=f.v.id
  await f.send('cancel',{id,run:f.v.run!.id})
  await f.refresh()
  const u=(await f.rows()).at(-1)
  await f.write('edit',{unit:u.id,layer:'target',value:'晴空万里。'})
  finish({items:[{segment_id:u.id,text:'晚到。'}]})
  await wait(30);await f.reopen()
  assert.equal(f.v.run?.status,'cancelled')
  assert.equal((await f.rows()).at(-1).target,'晴空万里。')
  assert.equal(f.v.pending,0)
})
test('a provider ignoring abort cannot occupy a cancelled or timed out job forever',{timeout:5000},async t=>{
  let calls=0
  const f=fixture(t,{live:true,timeoutMs:70,model:async()=>{
    calls++
    return new Promise(()=>{})
  }})
  await f.start('quick',{kind:'text',title:'test',text:'Rivers flow to the sea.'})
  await f.write('confirm');await f.lock()
  async function submit(){
    const scope={role:'translate'}
    const {hash}=await f.read('preview',{scope})
    await f.write('run',{scope,hash})
  }
  await submit()
  const previous=f.v.run!.id
  await f.send('cancel',{id:f.v.id,run:previous})
  await f.refresh();await submit()
  assert.notEqual(f.v.run!.id,previous)
  for(let i=0;i<50&&f.v.run!.status==='running';i++){await wait(20);await f.refresh()}
  assert.equal(f.v.run!.status,'failed')
  assert.match(f.v.run!.message,/时限/)
  assert.equal(f.v.pending,0)
  await submit()
  assert.equal(calls,3)
  await f.reopen()
  assert.equal(f.v.run!.status,'cancelled')
  assert.equal(f.v.pending,0)
})
test('Unicode highlights bind to the visible reading while edits still protect the original TeX',async t=>{
  const f=fixture(t)
  const paragraph='面积 $a^2+b^2=c^2$。保留代码 `$x^2$` 和价格 $15。'
  await f.start('reflow',{kind:'text',title:'试读',text:'# 计算\n'+paragraph})
  await f.write('confirm');await f.write('freeze')
  const reading=f.v.readings[0].id
  const r=await f.send('reader',{id:f.v.id,reading,offset:0})
  const visible='面积 a²+b²=c²。保留代码 `$x^2$` 和价格 $15。'
  assert.equal(r.rows[1].target_text,visible)
  assert.equal(r.rows[1].source_text,paragraph)
  const scan=await f.read('scan',{reading,source:{upload:await f.up(snapshot('面积 a²+b²=c²'))}})
  assert.equal(scan.unique,1)
  await f.write('import',{scan:scan.id,includeUncertain:true})
  assert.equal(f.v.notes.open,1)
  const unit=(await f.rows())[1]
  assert.equal(unit.target,paragraph)
  await assert.rejects(f.write('edit',{unit:unit.id,layer:'target',value:visible}),/公式/)
})
test('unsupported explicit chemistry is flagged while the source is still editable',async t=>{
  const f=fixture(t)
  await f.start('reflow',{kind:'text',title:'化学',text:'# 试验\n离子 $\\ce{SO42-}$。'})
  await assert.rejects(f.write('confirm'),/第 2 段.*化学式/)
  assert.equal(f.v.confirmed,false)
  await f.write('edit',{unit:(await f.rows())[1].id,layer:'source',value:'离子 $\\ce{SO4^2-}$。'})
  await f.write('confirm')
  assert.equal(f.v.confirmed,true)
})
test('Unicode quote matching keeps exponents, subscripts and chemical case distinct',()=>{
  const match=anchorIndex(['x²','x₂','x2','Co','CO','ＡＢ'].map(text=>({id:text,chapter:'one',text})))
  for(const text of ['x²','x₂','x2','Co','CO'])assert.deepEqual(match(text),[{ids:[text],start:0,end:2}])
  assert.equal(match('A B')[0].ids[0],'ＡＢ')
  assert.equal(match('co').length,0)
})
test('AiNiee status controls eligibility, including exclusions without PDF metadata and obsolete drafts',async t=>{
  const f=fixture(t)
  const items=[
    {source_text:'Omit.',translation_status:7,translated_text:''},
    {source_text:'Ignore me.',translation_status:'7',translated_text:'过期'},
    {source_text:'Pending.',translation_status:0,translated_text:'未确认的草稿'},
    {source_text:'Ready.',translation_status:1,translated_text:'已译'},
    {source_text:'Edited.',translation_status:'2',translated_text:'已润色'},
    {source_text:'Legacy.',translated_text:'无状态旧译文'},
  ]
  for(const mode of ['pro','quick'] as const){
    const upload=await f.up({files:{demo:{items}}},'cache.json')
    await f.start(mode,{kind:'folder',title:'测试',upload})
    await f.write('confirm');await f.lock()
    const plan=await f.read('preview',{scope:{role:'translate'}})
    assert.deepEqual(JSON.parse(plan.prompt).segments.map((s:any)=>s.source_text),['Pending.'])
    assert.doesNotMatch(plan.prompt,/未确认的草稿/)
    const rows=(await f.rows()).slice(1)
    assert.deepEqual(rows.map((r:any)=>r.target),['Omit.','Ignore me.','','已译','已润色','无状态旧译文'])
    assert.equal(rows[2].priorDraft,'未确认的草稿')
    assert.equal(f.v.ready,f.v.total-1)
    assert.doesNotMatch((await f.read('preview',{scope:{role:'extract'}})).prompt,/Omit\.|Ignore me\./)
    await f.write('edit',{unit:rows[2].id,layer:'target',value:'确认后的译文'})
    assert.equal((await f.rows())[3].priorDraft,undefined)
  }
  const unknown=[{source_text:'Unknown',translation_status:9}]
  const upload=await f.up({files:{demo:{items:unknown}}},'cache.json')
  await assert.rejects(f.start('pro',{kind:'folder',title:'待核对',upload}),/翻译状态/)
})
test('reflow snapshots distinguish temporary source, an old draft and an intentionally identical target',async t=>{
  const f=fixture(t)
  const items=[
    {source_text:'One',translation_status:1,translated_text:'一'},
    {source_text:'Two',translation_status:0,translated_text:'二（草稿）'},
    {source_text:'Three',translation_status:0},
    {source_text:'Paris',translation_status:1,translated_text:'Paris'},
    {source_text:'DSH',translation_status:0},
    {source_text:'Keep',translation_status:7}]
  const upload=await f.up({files:{demo:{items}}},'cache.json')
  await f.start('reflow',{kind:'folder',title:'测试',upload})
  await f.reopen()
  const rows=await f.rows()
  assert.equal(rows[3].target,'Three')
  await f.write('edit',{unit:rows[3].id,layer:'source',value:'Third'})
  await f.write('confirm')
  await f.write('edit',{unit:rows[5].id,layer:'target',value:'DSH'})
  await f.write('freeze')
  let snap=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
  assert.deepEqual(snap.items.slice(1).map((r:any)=>r.target),['一','','','Paris','DSH','Keep'])
  for(const mode of ['reflow','pro'] as const){
    await f.start(mode,{kind:'folder',title:'重开',upload:await f.up(snap,'cache.json')})
    await f.write('confirm')
    snap=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
    assert.equal((await f.rows())[2].priorDraft,'二（草稿）')
  }
  await f.lock()
  assert.equal(f.v.ready,f.v.total-2)
  const plan=await f.read('preview',{scope:{role:'translate'}})
  assert.deepEqual(JSON.parse(plan.prompt).segments.map((s:any)=>s.source_text),['Two','Third'])
})
test('unmarked snapshot equality is reviewable, including old reflow chapters, without silently completing translation',async t=>{
  const f=fixture(t)
  await f.start('reflow',{kind:'text',title:'Book',text:'# Chapter\nBody'})
  const {checksum,...snap}=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
  snap.schema='dsh.cache.v1' // fixture from before sourceFallback and durable unit IDs
  snap.items=snap.items.map(({source,keep,page}:any)=>({source,target:source,keep,page}))
  const upload=await f.up({...snap,checksum:fingerprint(snap)},'cache.json')
  await f.start('pro',{kind:'folder',title:'重开',upload})
  assert.equal(f.v.ready,0)
  assert.match(f.v.issues.join(' '),/同文/)
  assert.equal((await f.rows())[1].priorDraft,'Body')
})
test('document identity must agree even when chapter, source text and slot match',async t=>{
  const f=fixture(t)
  const open=async(file:object,row:object,meta:object)=>{
    const items=[{source_text:'Body',translated_text:'正文',translation_status:1,
      extra:{ainiee_pdf:{slot_path:['chapters',0,'blocks',0,'inline',0,'text'],...row}}}]
    const upload=await f.up({files:{demo:{items,extra:{ainiee_pdf:file}}}},'cache.json')
    await f.up({...meta,metadata:{title:'Book'},chapters:[{id:'c',title:'',
      blocks:[{kind:'paragraph',inline:[{text:'Body'}]}]}]},'book.json',upload)
    return f.start('pro',{kind:'folder',title:'导入',upload})
  }
  const a={document_id:'A'},b={document_id:'B'}
  await assert.rejects(open(a,a,b),/文档.*不一致/)
  await assert.rejects(open({},b,a),/文档.*不一致/)
  await assert.rejects(open(a,b,{}),/文档.*不一致/)
  await assert.rejects(open({...a,source_sha256:hash('PDF 1')},a,{...a,source_sha256:hash('PDF 2')}),/源文件.*不一致/)
  await assert.rejects(open({...a,source_revision:1},a,{...a,revision:2}),/版本.*不一致/)
  await open({...a,source_sha256:hash('PDF'),source_revision:2},{...a,source_sha256:hash('"Body"'),source_revision:1},
    {...a,source_sha256:hash('PDF'),revision:2})
  assert.equal((await f.rows())[0].target,'正文')
  assert.match(f.v.issues.join(' '),/已核对文档编号/)
  await open({},{},{})
  assert.match(f.v.issues.join(' '),/缺少.*文档编号/)
  const upload=await f.up({files:{demo:{extra:{ainiee_pdf:a},items:[{source_text:'Body',translated_text:'正文'}]}}},'cache.json')
  await f.up({...b,metadata:{title:'其他书稿'}},'book.json',upload)
  await assert.rejects(f.start('pro',{kind:'folder',title:'仅文件声明了编号',upload}),/文档编号不一致/)
})
test('preserve_source imports are complete in every mode and after cache reuse',async t=>{
  const f=fixture(t)
  for(const mode of ['quick','pro','reflow'] as const){
    const items=[{source_text:'Retain this caption.',translated_text:'',translation_status:7,
      extra:{ainiee_pdf:{slot_path:[],translation_policy:'preserve_source'}}}]
    const upload=await f.up({files:{demo:{items}}},'cache.json')
    await f.start(mode,{kind:'folder',title:'保留测试',upload})
    assert.equal(f.v.ready,f.v.total)
    await f.write('confirm')
    if(mode!=='reflow')await f.lock()
    await f.write('freeze')
    const u=(await f.rows()).at(-1)
    assert.equal(u.keep,true)
    assert.equal(u.target,u.source)
    assert.equal(u.targetVersion,1)
    const backup=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
    await f.start(mode,{kind:'folder',title:'重开测试',upload:await f.up(backup,'cache.json')})
    assert.equal(f.v.ready,f.v.total)
    assert.equal((await f.rows()).at(-1).target,u.source)
  }
})
test('bookshelf subset, imported book count anomaly, style separation and stale quote safety',async()=>{
  const m=snapshot('同文')
  const counts:number[]=[]
  const gateway:Gateway=async(name,args)=>{
    if(name==='/shelf/sync')return {books:[{bookId:'1',title:'无关'},{bookId:'shelf-item',title:'匹配'}]}
    if(name==='/book/bookmarklist')return m.responses.highlights
    counts.push(Number(args.count))
    return {...m.responses.reviews[0],totalCount:counts.length===1?401:1}
  }
  const books=await findBooks('匹配',gateway)
  assert.equal(books.length,1)
  const c=await capture(books[0],gateway)
  assert.equal(c.noStyle,1)
  assert.deepEqual(counts,[300,401])
  const match=anchorIndex([{id:'1',chapter:'ch',text:'甲同文🙂'},{id:'2',chapter:'ch',text:'乙 同 文'},{id:'3',chapter:'next',text:'丙'}])
  assert.equal(match('同文').length,2)
  assert.deepEqual(match('同文',3,'甲同文🙂'),[{ids:['1'],start:1,end:3}])
  assert.deepEqual(match('🙂乙'),[{ids:['1','2'],start:3,end:1}])
  assert.equal(match('文丙').length,0)
  assert.throws(()=>readSnapshot({...m,book_id:undefined}),/编号/)
})
test('unknown line styles require reviewed selections tied to this preview',async t=>{
  const f=fixture(t)
  await f.start('reflow',{kind:'text',title:'测试',text:'# 天文\n这里有两颗星。'})
  await f.write('confirm');await f.write('freeze')
  const reading=f.v.readings[0].id
  const marks=Array.from({length:12},(_,i)=>({bookmarkId:'mark'+i,markText:'两颗星',colorStyle:3,type:1}))
  const file={book:{bookId:'s'},updated:[...marks,{...marks[0],bookmarkId:'known',style:2}]}
  const scan=async()=>f.read('scan',{reading,source:{upload:await f.up(file)}})
  const first=await scan()
  assert.equal(first.uncertain,12)
  const early=(await f.read('candidates',{scan:first.id,offset:0})).rows[0]
  const latest=await scan()
  await assert.rejects(f.read('candidates',{scan:first.id,offset:0}),/过期/)
  const page=await f.read('candidates',{scan:latest.id,offset:10})
  assert.equal(page.rows.length,2)
  const chosen=page.rows[0].id
  const save=(candidateIds:string[],includeUncertain=false)=>f.write('import',{scan:latest.id,includeUncertain,candidateIds})
  for(const ids of [[early.id],[chosen,chosen],[uuid()]])await assert.rejects(save(ids),/候选/)
  await assert.rejects(save([chosen],true),/候选/)
  const selected=(candidateRows:number[])=>f.write('import',{scan:latest.id,includeUncertain:false,candidateRows})
  await assert.rejects(selected([12]),/本次预览/)
  await assert.rejects(selected([5,5]),/重复/)
  await assert.rejects(f.write('import',{scan:latest.id,includeUncertain:false,candidateRows:[1],candidateIds:[chosen]}),/本次预览/)
  await selected([10])
  assert.equal(f.v.notes.open,2)
  const notes=(await f.read('notes',{offset:0,filter:'open'})).rows
  assert.deepEqual(notes.filter((n:any)=>n.uncertain).map((n:any)=>n.id),[chosen])
  const next=await scan()
  assert.deepEqual([next.uncertain,next.duplicate],[11,2])
})
test('the largest individual line selection fits the DSH owner request limit',()=>{
  const payload={type:'flow.v1',command:'import',id:uuid(),revision:10,op:uuid(),scan:uuid(),
    includeUncertain:false,candidateRows:Array.from({length:30000},(_,i)=>i)}
  assert.ok(JSON.stringify(payload).length<250000)
  assert.equal(flowRequest.safeParse(payload).success,true)
  assert.equal(flowRequest.safeParse({...payload,candidateRows:[30000]}).success,false)
})
test('changed printed names invalidate current and incoming highlights even without a unit edit',async t=>{
  const f=fixture(t)
  await f.start('pro',{kind:'text',title:'Test',text:'One clear day.'})
  await f.write('confirm');await f.lock()
  const u=(await f.rows()).at(-1)
  await f.write('edit',{unit:u.id,layer:'target',value:'Newton 看着天空。'})
  await f.write('freeze')
  const reading=f.v.readings[0].id
  const marks=snapshot('Newton')
  const scan=async()=>f.read('scan',{reading,source:{upload:await f.up(marks)}})
  await f.write('import',{scan:(await scan()).id,includeUncertain:true})
  const details=structuredClone(f.v.details)
  details.subtitle='无关的版式变更'
  await f.write('configure',{details})
  assert.equal(f.v.notes.open,1)
  details.settings.rules.mode='A'
  details.settings.rules.people=[{source:'Newton',chinese:'牛顿',latin:'Newton',system:'latin'}]
  await f.write('configure',{details})
  assert.equal(f.v.notes.open,0)
  assert.equal(f.v.notes.unbound,1)
  marks.responses.highlights.updated[0].bookmarkId='new-id'
  const preview=await scan()
  assert.deepEqual([preview.unique,preview.ambiguous],[0,1])
  await assert.rejects(f.read('preview',{scope:{role:'review_feedback'}}),/暂无/)
})
test('ignored or preserved names never reappear via the book name rule',async t=>{
  const f=fixture(t)
  for(const state of ['ignored','approved']){
    await f.start('pro',{kind:'text',title:'Test',text:'Newton wrote this.'})
    const details=structuredClone(f.v.details)
    details.settings.rules.mode='A'
    details.settings.rules.people=[{source:'Newton',chinese:'牛顿',latin:'Newton',system:'latin'}]
    await f.write('configure',{details});await f.write('confirm')
    const terms=f.v.terms.map(({kind,id,source})=>({kind,id,source,state:source==='Newton'?state:'ignored',target:source}))
    assert.ok(terms.some(t=>t.source==='Newton'))
    await f.write('terms',{terms,lock:true})
    const plan=await f.read('preview',{scope:{role:'translate'}})
    assert.doesNotMatch(plan.prompt,/牛顿/)
    const u=(await f.rows()).at(-1)
    await f.write('edit',{unit:u.id,layer:'target',value:'Newton 写道。'})
    await f.write('freeze')
    const reader=await f.send('reader',{id:f.v.id,reading:f.v.readings[0].id,offset:0})
    assert.match(reader.rows.at(-1).target_text,/Newton/)
    const file=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
    assert.deepEqual(file.details.settings.rules.people,[])
  }
})
test('more feedback than a response can reference is caught before calling any model',async t=>{
  const f=fixture(t)
  await f.start('pro',{kind:'text',title:'Test',text:'A star.'})
  await f.write('confirm');await f.lock()
  const u=(await f.rows()).at(-1)
  await f.write('edit',{unit:u.id,layer:'target',value:'星星'})
  await f.write('freeze')
  const data={book:{bookId:3},updated:Array.from({length:51},(_,i)=>({bookmarkId:i,colorStyle:3,style:2,markText:'星星'}))}
  const scan=await f.read('scan',{reading:f.v.readings[0].id,source:{upload:await f.up(data)}})
  await f.write('import',{scan:scan.id,includeUncertain:false})
  await assert.rejects(f.read('preview',{scope:{role:'review_feedback'}}),/超过 50 条/)
  assert.equal(f.v.run,undefined)
})
test('duplicate quotations are scoped by a unique frozen chapter, not by a phone offset',async t=>{
  const f=fixture(t)
  await f.start('reflow',{kind:'text',title:'稿',text:'# 两座钟\n它走得很慢。\n# 附录\n它走得很慢。'})
  await f.write('confirm');await f.write('freeze')
  const reading=f.v.readings[0].id
  const marks=snapshot('它走得很慢。')
  const book={...marks,responses:{...marks.responses,highlights:{...marks.responses.highlights,
    chapters:[{chapterUid:5,title:'附 录'}]}}}
  const scan=await f.read('scan',{reading,source:{upload:await f.up(book)}})
  assert.equal(scan.unique,1)
  await f.write('import',{scan:scan.id,includeUncertain:true})
  const note=(await f.read('notes',{offset:0,filter:'open'})).rows[0]
  assert.equal(note.ids[0],(await f.rows())[3].id)
  const pieces=[{id:'a',chapter:'1',text:'星图甲'},{id:'b',chapter:'2',text:'星图乙'}]
  const repeated=bookIndex(pieces,new Map([['1','标题'],['2','标题']]))
  assert.equal(repeated('星图','标题').length,2)
  const unique=bookIndex(pieces,new Map([['1','甲章'],['2','乙章']]))
  assert.equal(unique('星图甲','乙章').length,0)
  assert.equal(unique('星图','未知').length,2)
  assert.equal(unique('星图','乙章')[0].ids[0],'b')
  const raw=readSnapshot({book:{bookId:11},updated:[
    {bookmarkId:'a',colorStyle:'3',style:'2',type:'1',markText:'你好'},
    {bookmarkId:'b',colorStyle:3,style:0,markText:'你好'},
    {bookmarkId:'c',colorStyle:3,style:2,type:0,markText:'你好'},
    {bookmarkId:'d',colorStyle:4,style:2,markText:'你好'}]})
  assert.equal(raw.items.length,1)
  assert.equal(raw.noStyle,0)
})

test('quick translation saves a bilingual machine draft that survives reopening and copying the folder',async t=>{
  const f=fixture(t)
  await f.start('quick')
  await f.write('confirm')
  await f.lock()
  await f.run({role:'translate',chapter:f.v.chapters[0].id})
  await f.reopen()
  const unit=(await f.rows())[0]
  assert.equal(unit.target,'序言')
  assert.equal(unit.initial,'序言')
  assert.equal(f.v.pending,0)
  assert.equal(f.v.chapters[0].empty,0)
  assert.ok(f.v.chapters[1].empty>0)
  const snap=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
  assert.equal(snap.schema,'dsh.cache.v2')
  assert.equal(snap.items[0].source,'Preface')
  assert.equal(snap.items[0].initial,'序言')
  assert.equal(snap.items[0].target,'序言')
  assert.equal(snap.items[0].status,'draft')
  assert.equal(snap.items[3].status,'pending')
  assert.equal(snap.glossaryVersion,1)
  assert.equal(snap.items[0].id,unit.id)
  assert.equal(snap.items[0].chapter,unit.chapter)
  await f.start('quick',{kind:'folder',title:'副本',upload:await f.up(snap,'cache.json')})
  assert.equal(f.v.locked,false)
  const copy=(await f.rows())[0]
  assert.equal(copy.id,unit.id)
  assert.equal(copy.chapter,unit.chapter)
  assert.equal(copy.target,'序言')
  await f.write('confirm')
  await f.lock()
  const plan=await f.read('preview',{scope:{role:'translate'}})
  assert.doesNotMatch(plan.prompt,/Preface/)
  await f.write('edit',{unit:copy.id,layer:'target',value:'前言'})
  const next=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
  assert.equal(next.items[0].initial,'序言')
  assert.equal(next.items[0].target,'前言')
  assert.equal(next.items[0].status,'edited')
})

async function settled(f:ReturnType<typeof fixture>){
  for(let i=0;i<600&&f.v.run?.status==='running';i++){await wait(20);await f.refresh()}
  return f.v.run?.status
}
test('one glossary decision starts the whole book with model translations and preserves progress',async t=>{
  const calls:any[]=[]
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    calls.push(data)
    return data.task==='提取术语与人名'?{items:[{source:'orbiting',kind:'term',target:'绕行'}]}:
      {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'绕行'}))}
  }})
  await f.start('quick',{kind:'text',title:'Astronomy',text:'# One\nThe orbiting moon.\n# Two\nAnother orbiting moon.'})
  assert.equal(calls.length,0)
  await f.write('prepare')
  assert.equal(await settled(f),'done')
  assert.equal(f.v.locked,false)
  assert.equal(calls.length,2)
  assert.ok(calls.every(c=>c.task==='提取术语与人名'))
  assert.equal(f.v.terms.find(t=>t.source==='orbiting')?.target,'绕行')
  await assert.rejects(f.write('launch',{digest:'0'.repeat(64)}),/变化/)
  const request={...f.current(),op:uuid(),digest:f.v.termSummary.digest}
  await f.write('launch',request)
  await f.write('launch',request)
  assert.equal(await settled(f),'done')
  assert.equal(f.v.ready,f.v.total)
  assert.equal(f.v.glossaryVersion,1)
  assert.equal(calls.length,4)
  for(const c of calls.slice(2)){
    assert.equal(c.policy.glossary_version,1)
    assert.ok(c.policy.glossary.some((g:any)=>g.source==='orbiting'&&g.target==='绕行'))
  }
  await f.reopen()
  assert.equal(calls.length,4)
  await assert.rejects(f.write('launch',{digest:f.v.termSummary.digest}),/已开始|已完成/)
})

test('500 terms are browsable by chapter with a durable individual edit and a single cross-page decision',async t=>{
  const f=fixture(t)
  const terms=Array.from({length:500},(_,i)=>'ZX'+String(i+1).padStart(4,'0'))
  await f.start('pro',{kind:'text',title:'词典',text:'# A\n'+terms.slice(0,250).join(' ')+'\n# B\n'+terms.slice(250).join(' ')})
  await f.write('confirm')
  assert.equal(f.v.termSummary.total,500)
  const tail=await f.read('vocabulary',{offset:490})
  assert.equal(tail.count,500)
  assert.equal(tail.rows.length,10)
  const {id,source,kind}=tail.rows.at(-1)
  assert.equal(source,'ZX0500')
  const previous=f.v.termSummary.digest
  await f.write('saveTerm',{term:{id,source,kind,target:'指定译名',state:'approved'}})
  await assert.rejects(f.write('acceptTerms',{digest:previous}),/变化/)
  await f.write('acceptTerms',{digest:f.v.termSummary.digest})
  await f.reopen()
  assert.equal(f.v.locked,true)
  const b=await f.read('vocabulary',{offset:0,chapter:f.v.chapters[1].id,filter:'approved'})
  assert.equal(b.count,250)
  const search=await f.read('vocabulary',{offset:0,query:'指定译名'})
  assert.equal(search.count,1)
  assert.equal(search.rows[0].id,id)
  assert.equal(search.rows[0].count,1)
  assert.equal((await f.read('vocabulary',{offset:0,filter:'approved'})).count,500)
})

test('a complete chapter with its own note is readable and downloadable while later batches continue',async t=>{
  const sent:string[][]=[]
  const latch=Promise.withResolvers<void>()
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[]}
    sent.push(data.segments.map((s:any)=>s.source_text))
    if(sent.length===2)await latch.promise
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'译'+s.source_text}))}
  }})
  const book={metadata:{title:'书稿',creator:''},chapters:[
    {id:'a',title:'First',blocks:[{kind:'paragraph',inline:[{text:'Moon'},{note:'i',label:'1'}]}]},
    {id:'b',title:'Last',blocks:[{kind:'paragraph',inline:[{text:'Sun'}]}]}],
    notes:[{id:'i',label:'1',chapter:'a',blocks:[{kind:'paragraph',inline:[{text:'Note'}]}]}]}
  await f.start('quick',{kind:'folder',title:'书稿',upload:await f.up(book,'book.json')})
  await f.write('prepare')
  await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  for(let i=0;i<100&&sent.length<2;i++){await wait(20);await f.refresh()}
  await f.refresh()
  assert.deepEqual(sent[0],['First','Moon','Note'])
  assert.equal(f.v.run?.status,'running')
  const chapter=f.v.sections[0]
  assert.ok(chapter.stamp)
  assert.equal(f.v.sections[1].stamp,undefined)
  const page=await f.send('section',{id:f.v.id,key:chapter.key,stamp:chapter.stamp,offset:0})
  assert.equal(page.title,'译 First')
  assert.match(JSON.stringify(page.rows),/译 Note/)
  assert.doesNotMatch(JSON.stringify(page.rows),/Sun/)
  await assert.rejects(f.send('section',{id:f.v.id,key:chapter.key,stamp:'1'.repeat(64),offset:0}),/变化/)
  const input={...f.v.details,format:'epub',source:{kind:'flow',purpose:'sample',...f.current(),section:chapter.key,stamp:chapter.stamp}}
  const job:any=f.service.studio({type:'studio.v1',command:'start',id:uuid(),input})
  assert.equal(f.v.readings.length,0)
  latch.resolve()
  assert.equal(await settled(f),'done')
  assert.equal(f.v.readings.length,1)
  assert.equal(f.v.ready,f.v.total)
  const finished=async(id:string)=>{
    let j:any
    for(let i=0;i<600;i++){
      j=f.service.studio({type:'studio.v1',command:'get',id})
      if(j.state!=='running')break
      await wait(100)
    }
    assert.equal(j.state,'done',j.error)
    assert.ok(j.result.files.epub)
    return JSON.parse(readFileSync(join(f.root,'studio',id,'book.json'),'utf8'))
  }
  const sample=await finished(job.id)
  assert.equal(sample.chapters.length,1)
  assert.equal(sample.notes.length,1)
  assert.equal(sample.notes[0].blocks[0].inline[0].text,'译 Note')
  await f.refresh()
  const full=await finished(f.v.readings[0].job!)
  assert.equal(full.chapters.length,2)
  assert.equal(full.chapters[1].blocks[0].inline[0].text,'译 Sun')
  await f.refresh()
  assert.equal(f.v.lastEpub,f.v.readings[0].job)
  const design={...f.v.details,format:'epub',source:{kind:'flow',purpose:'direct',...f.current(),copy:'source'}}
  const direct:any=f.service.studio({type:'studio.v1',command:'start',id:uuid(),input:design})
  await finished(direct.id)
  await f.reopen()
  assert.equal(f.v.lastEdition?.copy,'source')
  assert.equal(f.v.lastEpub,direct.id)
  const unit=(await f.rows())[1]
  await f.write('edit',{unit:unit.id,layer:'target',value:'月球'+unit.target})
  assert.equal(f.v.lastJob,undefined)
  assert.equal(f.v.lastEpub,direct.id)
  const attempt:any=f.service.studio({type:'studio.v1',command:'start',id:uuid(),
    input:{...design,source:{...design.source,...f.current(),copy:'current'}}})
  f.service.studio({type:'studio.v1',command:'cancel',id:attempt.id})
  await f.reopen()
  assert.equal(f.v.lastEpub,direct.id)
  assert.equal(f.v.readings.length,1)
  assert.equal(sent.length,2)
})

test('typesetting a copied bilingual manuscript can select current, initial and original while missing translations stay pending',async t=>{
  let calls=0
  const f=fixture(t,{live:true,model:async()=>{
    calls++
    throw new Error('typesetting must not request translation or extract terms')
  }})
  const cache={files:{demo:{items:[
    {source_text:'Earth',translated_text:'地球',translation_status:1},
    {source_text:'Water',translated_text:'',translation_status:0}]}}}
  const upload=await f.up(cache,'cache.json')
  await f.start('reflow',{kind:'folder',title:'四种元素',upload})
  await f.write('prepare')
  assert.equal(f.v.borrowed,1)
  const id=(await f.rows())[1].id
  await f.write('edit',{unit:id,layer:'target',value:'大地'})
  const data=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
  assert.equal(data.items[1].initial,'地球')
  assert.equal(data.items[2].status,'pending')
  await f.start('reflow',{kind:'folder',title:'移入副本',upload:await f.up(data,'cache.json')})
  await f.write('prepare')
  for(const [copy,expected] of [['source','Earth'],['initial','地球'],['current','大地']]){
    const input={...f.v.details,format:'epub',source:{kind:'flow',purpose:'direct',...f.current(),copy}}
    const job:any=f.service.studio({type:'studio.v1',command:'start',id:uuid(),input})
    assert.equal(job.stage,'layout')
    let state=job
    for(let i=0;i<200&&state.stage==='layout'&&state.state==='running';i++){
      await wait(20)
      state=f.service.studio({type:'studio.v1',command:'get',id:job.id})
    }
    assert.ok(state.ai,state.error)
    const book=JSON.parse(readFileSync(join(f.root,'studio',job.id,'book.json'),'utf8'))
    assert.deepEqual(book.chapters[0].blocks.map((b:any)=>b.inline[0].text),[expected,'Water'])
    f.service.studio({type:'studio.v1',command:'cancel',id:job.id})
  }
  await f.reopen()
  assert.equal((await f.rows())[1].target,'大地')
  assert.equal(f.v.borrowed,1)
  assert.equal(f.v.initialMissing,1)
  await f.write('edit',{unit:(await f.rows())[2].id,layer:'target',value:'水'})
  assert.equal(f.v.borrowed,0)
  assert.equal(f.v.initialMissing,1)
  assert.equal(f.layouts.length,3)
  assert.equal(calls,0)
})

test('after preparation a human may repair standalone and inline formulas without unlocking unrelated source text',async t=>{
  const f=fixture(t)
  await f.start('reflow',{kind:'text',title:'化学',text:'# 教材\n$$a^2$$\n水 $\\ce{H2O}$ 的质量。'})
  await f.write('prepare')
  const [title,display,line]=await f.rows()
  await f.write('edit',{unit:display.id,layer:'source',value:'a^3'})
  await f.write('edit',{unit:line.id,layer:'source',value:'水 $\\ce{H2O2}$ 的质量。'})
  const rows=await f.rows()
  assert.equal(rows[1].target,'\\[a^3\\]')
  assert.equal(rows[2].target,'水 $\\ce{H2O2}$ 的质量。')
  await assert.rejects(f.write('edit',{unit:line.id,layer:'source',value:'别的 $x$。'}),/公式|源文/)
  await assert.rejects(f.write('edit',{unit:title.id,layer:'source',value:'替换'}),/源文/)
  await assert.rejects(f.write('edit',{unit:display.id,layer:'source',value:'\\ce{SO42-}'}),/化学式/)
  await f.reopen()
  const changes=(await f.read('history',{offset:0})).rows
  assert.ok(changes.some((r:any)=>r.before==='$$a^2$$'&&r.after==='\\[a^3\\]'))
  assert.equal((await f.read('units',{filter:'formula',offset:0})).count,2)
})

test('ordinary OCR is not a warning and the last notice beyond 2000 remains addressable',async t=>{
  const f=fixture(t)
  const book={metadata:{title:'课本'},chapters:[{id:'x',title:'一',blocks:[
    {kind:'formula',page:33,inline:[{text:'$$x$$'}]}]}],
    issues:['第 1 页使用本地识别，文字和表格待校对。','已核对文档编号。','第 2 页为空白页。']}
  await f.start('reflow',{kind:'folder',upload:await f.up(book,'book.json'),title:'课本'})
  await f.write('prepare')
  assert.equal((await f.read('checks',{offset:0})).totals.warning,0)
  assert.equal(f.v.noticeCount,0)
  book.issues.push(...Array.from({length:2001},(_,i)=>'第 '+(i+1)+' 页公式需核对。'))
  await f.start('reflow',{kind:'folder',upload:await f.up(book,'book.json'),title:'课本'})
  assert.equal(f.v.noticeCount,2001)
  const page=await f.read('notices',{offset:32})
  assert.equal(page.rows[0].page,33)
  assert.equal(page.rows[0].unit,(await f.rows())[1].id)
  const last=await f.read('notices',{offset:2000})
  assert.equal(last.rows[0].page,2001)
  assert.equal(last.rows.length,1)
})

test('quick errata are explicit, leave both readings and replayable original initial math intact',async t=>{
  const f=fixture(t,{live:true,model:async({prompt})=>{
    const data=JSON.parse(prompt)
    return {items:data.task==='提取术语与人名'?[]:data.segments.map((s:any)=>({segment_id:s.segment_id,
      text:s.source_text.replace('Mass','质量').replace('Tide','潮水')}))}
  }})
  await f.start('quick',{kind:'text',title:'原理',text:'# Moon\nMass $x$.\nTide'})
  await f.write('prepare')
  assert.equal(await settled(f),'done')
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(await settled(f),'done')
  const [,m,tide]=await f.rows()
  await f.write('edit',{unit:tide.id,layer:'source',value:'Tides',correction:true})
  await f.write('edit',{unit:m.id,layer:'source',value:'Mass $m$.'})
  const rows=await f.rows()
  assert.equal(rows[1].initial,'质量 $x$.')
  assert.equal(rows[1].target,'质量 $m$.')
  assert.equal(rows[2].source,'Tides')
  assert.equal(rows[2].target,'潮水')
  assert.equal(rows[2].sourceChanged,true)
  const snap=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  assert.equal(snap.items[1].initialSource,'Mass $x$.')
  await f.start('reflow',{kind:'folder',upload:await f.up(snap,'cache.json'),title:'拷贝'})
  await f.write('prepare')
  const copied=await f.rows()
  assert.equal(copied[1].initialSource,'Mass $x$.')
  assert.equal(copied[1].target,'质量 $m$.')
  assert.equal(copied[2].target,'潮水')
  assert.equal(copied[2].sourceChanged,true)
})

test('polish uses bilingual text, current glossary and annotations even in a whole-book pass, preserving untouched rows',async t=>{
  let polish:any[]=[]
  const f=fixture(t,{live:true,model:async request=>{
    const data=JSON.parse(request.prompt)
    if(data.task==='提取术语与人名')return {items:[{kind:'term',source:'orbit',target:'轨道'}]}
    if(data.task==='初译')return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'旧稿'+s.source_text}))}
    polish.push({...data,system:request.system})
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,
      text:s.source_text==='orbit'?'轨道':s.target_text,reason:'【术语】遵照词表'}))}
  }})
  await f.start('quick',{kind:'text',title:'原理',text:'# Moon\norbit\nNight\nSea\nLight\n'+'Trees '.repeat(500)+'\nCloud'})
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest});await settled(f)
  assert.equal(f.v.total,f.v.ready)
  const [,a,b]=await f.rows()
  await f.write('annotate',{unit:a.id,body:'译成中文'})
  await f.write('configure',{details:f.v.details,roles:{...f.v.roles,propose_revision:'遵循本书科学文体。'}})
  const preview=await f.run({role:'propose_revision'})
  assert.equal(polish.length,2)
  assert.equal(preview.system,polish[0].system)
  assert.equal(preview.prompt,JSON.stringify({...JSON.parse(preview.prompt)},null,2))
  assert.match(preview.system,/科学文体/)
  assert.equal(polish[0].segments[1].target_text,'旧稿orbit')
  assert.equal(polish[0].segments[1].annotations[0].body,'译成中文')
  assert.equal(polish[0].segments[2].segment_id,b.id)
  assert.deepEqual(polish[0].segments[2].annotations,[])
  assert.ok(polish[0].policy.glossary.some((t:any)=>t.target==='轨道'))
  assert.ok(polish[1].context.before.includes('Light'))
  assert.equal(f.v.proposals,1)
  assert.equal(f.v.sheetCount,1)
  assert.equal((await f.rows())[1].target,'旧稿orbit')
  assert.match(f.v.peek.overview?.join(' ')??'',/旧稿orbit/)
  assert.ok(JSON.stringify(f.v.peek.samples).includes('旧稿orbit'))
  const filter={state:'pending',category:'term'}
  const page=await f.read('reviewQueue',{filter,offset:0})
  assert.equal(page.count,1)
  assert.equal(page.applicable,1)
  const op={op:uuid(),...f.current(),filter,digest:page.digest}
  await assert.rejects(f.write('applyReviews',{...op,digest:'0'.repeat(64)}),/变化/)
  await f.write('applyReviews',op)
  const saved=f.v.revision
  await f.write('applyReviews',op)
  assert.equal(f.v.revision,saved)
  assert.equal(f.v.notes.closed,1)
  await f.reopen()
  assert.equal(f.v.proposals,0)
  assert.equal((await f.rows())[1].target,'轨道')
  assert.equal((await f.rows())[1].initial,'旧稿orbit')
  assert.equal((await f.read('reviewQueue',{filter:{state:'applied'},offset:0})).count,1)
  polish=[]
  await f.run({role:'propose_revision'})
  assert.equal(polish.flatMap(r=>r.segments).length,f.v.total)
  assert.equal(f.v.proposals,0)
  assert.equal(polish[0].segments[1].target_text,'轨道')
})

test('500 reader opinions searchable through the last page, scoped approval leaves conflict, clarification and stale suggestions separate',async t=>{
  const calls:string[]=[]
  const f=fixture(t,{live:true,model:async req=>{
    const {task,segments}=JSON.parse(req.prompt)
    calls.push(task)
    return {items:segments.map((s:any)=>({segment_id:s.segment_id,
      text:s.source_text.endsWith('002')?s.target_text:s.target_text.replace('原译','修订'),
      reason:s.source_text.endsWith('002')?'【需核实】请核对。':'【措辞】按意见调整。'}))}
  }})
  const items=Array.from({length:500},(_,i)=>({source_text:'Verse '+String(i+1).padStart(3,'0'),
    translated_text:'原译第'+String(i+1).padStart(3,'0')+'句，经文。',translation_status:1}))
  await f.start('quick',{kind:'folder',title:'意见汇总',upload:await f.up({files:{demo:{items}}},'cache.json')})
  await f.write('prepare')
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(f.v.total,f.v.ready)
  assert.deepEqual(calls,[])
  await f.write('freeze')
  const reading=f.v.readings[0].id
  const data={schema:'weread-snapshot/1',book_id:'book',responses:{
    highlights:{updated:items.map(({translated_text:markText},i)=>({bookmarkId:'k'+i,markText,type:1,style:2,colorStyle:3}))},
    reviews:[{reviews:[],hasMore:0}]}}
  const scan=await f.read('scan',{reading,source:{upload:await f.up(data)}})
  assert.equal(scan.unique,500)
  await f.write('import',{scan:scan.id,includeUncertain:false})
  assert.equal(f.v.notes.open,500)
  const last=await f.read('notes',{filter:'open',query:'第500句',offset:0})
  assert.equal(last.count,1)
  const rows=await f.rows()
  await f.write('annotate',{unit:rows[1].id,body:'另一位读者有不同意见'})
  const scope={role:'propose_revision'}
  const preview=await f.read('preview',{scope})
  await f.write('run',{scope,hash:preview.hash})
  for(let i=0;i<200&&f.v.run?.status==='running';i++){await wait(150);await f.refresh()}
  assert.equal(f.v.run?.status,'done',f.v.run?.message)
  assert.equal(f.v.proposals,500)
  assert.ok(calls.every(s=>s==='校润'))
  const filter={state:'pending'}
  const tail=await f.read('reviewQueue',{filter,offset:498})
  assert.equal(tail.rows.length,2)
  assert.equal(tail.rows[1].no,501)
  assert.equal(tail.applicable,498)
  const entry=await f.read('reviewEntry',{proposal:tail.rows[1].proposal})
  assert.equal(entry.comments[0].quote,items.at(-1)?.translated_text)
  assert.equal((await f.read('reviewQueue',{filter:{state:'manual'},offset:0})).count,2)
  await f.write('edit',{unit:rows[3].id,value:'第三条人工校改。',layer:'target'})
  await assert.rejects(f.write('applyReviews',{filter,digest:tail.digest}),/变化/)
  assert.equal((await f.read('reviewQueue',{filter:{state:'stale'},offset:0})).count,1)
  const one={state:'pending',query:'原译第500句'}
  await f.write('applyReviews',{filter:one,digest:(await f.read('reviewQueue',{filter:one,offset:0})).digest})
  assert.equal(f.v.proposals,498)
  const all=await f.read('reviewQueue',{filter,offset:0})
  assert.equal(all.applicable,496)
  await f.write('applyReviews',{filter,digest:all.digest})
  await f.reopen()
  assert.equal(f.v.proposals,2)
  assert.equal(f.v.notes.closed,497)
  assert.equal(f.v.notes.open,3)
  assert.equal(f.v.notes.unbound,1)
  const cache=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  assert.equal(cache.items.at(-1).initial,items.at(-1)?.translated_text)
  assert.equal(cache.items.at(-1).target,'修订第500句，经文。')
})

test('order, partial response and formula validation stop the affected batch; explicit resume never resends a completed segment',async t=>{
  const batches:any[]=[]
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[]}
    batches.push(data)
    const items=data.segments.map((s:any)=>({segment_id:s.segment_id,text:'译 '+s.source_text}))
    if(batches.length===2)items.reverse()
    if(batches.length===3)items.pop()
    if(batches.length===4)items[0].text='丢失公式'
    return {items}
  }})
  await f.start('quick',{kind:'text',title:'力学',text:'# A\nOne\nTwo\nThree\nFour\n# Mass $x^2$.\nSix'})
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(await settled(f),'failed')
  assert.match(f.v.run!.message,/顺序/)
  assert.equal(f.v.run!.unknown,false)
  assert.ok(batches[1].segments[0].protected_tokens.includes('$x^2$'))
  assert.equal(f.v.ready,5)
  const first=batches[0].segments.map((s:any)=>s.segment_id)
  await f.reopen()
  assert.equal(batches.length,2)
  await assert.rejects(f.write('extract'),/编辑词表/)
  await assert.rejects(f.write('run',{scope:{role:'extract'},hash:'1'.repeat(64)}),/已选词表/)
  await assert.rejects(f.write('acceptTerms',{digest:f.v.termSummary.digest}),/初翻期间/)
  for(const reason of [/不完整/,/公式/]){
    const scope={role:'translate'}
    const {hash}=await f.read('preview',{scope})
    await f.write('run',{scope,hash})
    assert.equal(await settled(f),'failed')
    assert.match(f.v.run!.message,reason)
    assert.equal(f.v.ready,5)
    assert.ok(f.v.cache)
  }
  await f.run({role:'translate'})
  assert.equal(f.v.ready,f.v.total)
  assert.equal(batches.length,5)
  assert.ok(!batches.slice(1).flatMap(b=>b.segments).some(s=>first.includes(s.segment_id)))
})

test('interrupted polish preserves unchanged receipts and resumes only incomplete bilingual rows',async t=>{
  const sent:any[]=[]
  const f=fixture(t,{live:true,model:async req=>{
    const {segments}=JSON.parse(req.prompt)
    sent.push(segments.map((s:any)=>s.segment_id))
    if(sent.length===2)throw Error('fixture connection interrupted')
    return {items:segments.map((s:any)=>({segment_id:s.segment_id,text:s.target_text,reason:'内容一致'}))}
  }})
  const items=Array.from({length:12},(_,i)=>({source_text:'Verse '+i+' verse'.repeat(155),translated_text:'原译第'+i+'句',translation_status:1}))
  await f.start('quick',{kind:'folder',title:'小书',upload:await f.up({files:{demo:{items}}},'cache.json')})
  await f.write('prepare')
  await f.write('launch',{digest:f.v.termSummary.digest})
  const scope={role:'propose_revision' as const}
  const {hash}=await f.read('preview',{scope})
  await f.write('run',{scope,hash})
  assert.equal(await settled(f),'failed')
  assert.ok(f.v.run?.unknown)
  assert.equal(f.v.run?.completed,1)
  const id=f.v.run!.id
  await f.reopen()
  assert.equal(sent.length,2)
  assert.equal(f.v.proposals,0)
  await assert.rejects(f.read('preview',{scope:{...scope,resume:uuid()}}),/变化/)
  const preview=await f.run({...scope,resume:id})
  assert.equal(preview.segments,7)
  assert.deepEqual(sent[1],sent[2])
  assert.equal(new Set([sent[0],...sent.slice(2)].flat()).size,12)
})

test('scans without chapter breaks use temporary physical page excerpts only, never invent chapters in the cache',async t=>{
  const f=fixture(t)
  const book={metadata:{title:'无章'},chapters:[{id:'a',title:'书名',blocks:
    Array.from({length:17},(_,i)=>({kind:'paragraph',page:i+1,inline:[{text:'第 '+(i+1)+' 页文字'}]}))}]}
  await f.start('reflow',{kind:'folder',title:'无章',upload:await f.up(book,'book.json')})
  await f.write('prepare')
  const sections=f.v.sections
  assert.equal(sections.length,3)
  assert.ok(sections.every(s=>s.temporary&&s.stamp))
  assert.deepEqual(sections.map(s=>s.title),['第 1–8 页','第 9–16 页','第 17 页'])
  const mid=await f.send('section',{id:f.v.id,offset:0,key:sections[1].key,stamp:sections[1].stamp})
  assert.deepEqual(mid.rows.map((r:any)=>r.page),[9,10,11,12,13,14,15,16])
  const stored=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  assert.equal(stored.book.chapters.length,1)
  assert.equal(stored.book.chapters[0].blocks.length,17)
})

test('a reflow copy carries glossary and prompt settings into another folder without inheriting human decisions or auto-activating instructions',async t=>{
  let calls=0
  const f=fixture(t,{live:true,model:async ({prompt})=>{
    calls++
    const {task,segments}=JSON.parse(prompt)
    return {items:task==='提取术语与人名'?[{source:'gravity',kind:'term',target:'引力'}]:
      segments.map((s:any)=>({segment_id:s.segment_id,text:'引力'}))}
  }})
  await f.start('quick',{kind:'text',title:'Moon',text:'Gravity and gravity.'})
  await f.write('configure',{details:f.v.details,extractPrompt:'提取科学名词。',layoutPrompt:'随稿的提示词。',roles:{...f.v.roles,translate:'本书专用译法。'}})
  await f.write('prepare')
  await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  await settled(f)
  const saved=calls
  const get=()=>JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  const original=get()
  const copy=async(mode:Mode,data:object)=>f.start(mode,{kind:'folder',title:'另存',upload:await f.up(data,'cache.json')})
  await copy('reflow',original)
  await f.write('prepare')
  const next=get()
  assert.equal(next.items.at(-1).id,original.items.at(-1).id)
  assert.equal(next.glossaryVersion,original.glossaryVersion)
  assert.deepEqual(next.glossary,original.glossary)
  assert.deepEqual(next.roles,original.roles)
  assert.equal(next.extractPrompt,'提取科学名词。')
  assert.equal(next.layoutPrompt,'随稿的提示词。')
  assert.equal(f.v.importedLayoutPrompt,'随稿的提示词。')
  assert.equal(f.v.layoutPrompt,undefined)
  await copy('quick',next)
  assert.equal(f.v.locked,false)
  assert.equal(f.v.terms[0].state,'pending')
  assert.equal(f.v.importedRoles?.translate,'本书专用译法。')
  assert.notEqual(f.v.roles.translate,'本书专用译法。')
  await f.write('prepare')
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(calls,saved)
})

test('a glossary change after a stopped polish requires a fresh explicit pass',async t=>{
  let calls=0
  const f=fixture(t,{live:true,model:async req=>{
    const {segments}=JSON.parse(req.prompt)
    if(++calls===2)throw Error('fixture interruption')
    return {items:segments.map((s:any)=>({segment_id:s.segment_id,text:s.target_text,reason:'暂时保留'}))}
  }})
  const items=Array.from({length:9},(_,i)=>({source_text:'Earth orbit '+i+' orbit'.repeat(155),translated_text:'环绕地球 '+i,translation_status:1}))
  await f.start('quick',{kind:'folder',title:'试稿',upload:await f.up({files:{demo:{items}}},'cache.json')})
  await f.write('prepare')
  await f.write('launch',{digest:f.v.termSummary.digest})
  const scope={role:'propose_revision' as const}
  const {hash}=await f.read('preview',{scope})
  await f.write('run',{scope,hash})
  assert.equal(await settled(f),'failed')
  const resume=f.v.run!.id
  assert.equal((await f.read('preview',{scope:{...scope,resume}})).segments,4)
  await f.write('saveTerm',{term:{id:uuid(),source:'Earth orbit',target:'地球轨道',kind:'term',state:'approved'}})
  await f.reopen()
  await assert.rejects(f.read('preview',{scope:{...scope,resume}}),/词表|规则|设置/)
  assert.equal(calls,2)
  assert.equal((await f.read('preview',{scope})).segments,9)
})

test('resumed polish skips already approved patches, revisits precisely the newly bound opinion',async t=>{
  const sent:any[]=[]
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    sent.push(data.segments)
    if(sent.length===2)throw Error('offline timeout')
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:s.target_text+'。',reason:'【标点】补句号'}))}
  }})
  const items=Array.from({length:12},(_,i)=>({source_text:'Chapter line '+i+' words'.repeat(155),translated_text:'原译第'+i+'句',translation_status:1}))
  await f.start('quick',{kind:'folder',title:'旅程',upload:await f.up({files:{demo:{items}}},'cache.json')})
  await f.write('prepare');await f.write('launch',{digest:f.v.termSummary.digest})
  const scope={role:'propose_revision' as const}
  const {hash}=await f.read('preview',{scope})
  await f.write('run',{scope,hash})
  assert.equal(await settled(f),'failed')
  const resume={...scope,resume:f.v.run!.id}
  const filter={state:'pending'}
  const page=await f.read('reviewQueue',{filter,offset:0})
  assert.equal(page.applicable,5)
  await f.write('applyReviews',{filter,digest:page.digest})
  await f.reopen()
  assert.equal((await f.read('preview',{scope:resume})).segments,7)
  const current=await f.rows()
  await f.write('annotate',{unit:current.at(-1)!.id,body:'此处不用句号'})
  const note=(await f.read('notes',{filter:'open',offset:0})).rows[0]
  await f.write('resolve',{note:note.id,unit:sent[0][2].segment_id,action:'bind'})
  assert.equal((await f.read('preview',{scope:resume})).segments,8)
  await f.run(resume)
  const later=sent.slice(2).flat()
  assert.equal(later.length,8)
  assert.deepEqual(later.filter(s=>s.annotations.length).map(s=>s.segment_id),[sent[0][2].segment_id])
  assert.ok(!later.some(s=>s.segment_id===sent[0][0].segment_id))
})

test('inconsistent formula in a reused translation blocks only unsafe outputs and preserves every completed batch',async t=>{
  const sent:string[]=[]
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[]}
    sent.push(...data.segments.map((s:any)=>s.source_text))
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'水'}))}
  }})
  const items=[{source_text:'Mass $x$',translated_text:'质量 $y$',translation_status:1},
    {source_text:'Water',translated_text:'',translation_status:0}]
  await f.start('quick',{kind:'folder',title:'资料',upload:await f.up({files:{demo:{items}}},'cache.json')})
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(await settled(f),'done')
  assert.equal(f.v.readings.length,0)
  assert.equal(f.v.lastEpub,undefined)
  assert.equal(f.v.ready,f.v.total)
  await f.reopen()
  const [,bad,ok]=await f.rows()
  assert.equal(bad.target,'质量 $y$')
  assert.equal(ok.target,'水')
  assert.deepEqual(sent,['Water'])
  assert.ok(f.v.sections[0].conflict)
  assert.equal(f.v.sections[0].stamp,undefined)
  assert.equal((await f.read('notices',{offset:0})).rows[0].unit,bad.id)
  await assert.rejects(f.write('freeze'),/第 2 段/)
  const start=(extra:object)=>f.service.studio({type:'studio.v1',command:'start',id:uuid(),input:{...f.v.details,
    format:'epub',source:{kind:'flow',...f.current(),...extra}}}) as {id:string}
  assert.throws(()=>start({purpose:'sample',section:f.v.sections[0].key,stamp:'a'.repeat(64)}),/第 2 段/)
  assert.throws(()=>start({purpose:'direct',copy:'current'}),/第 2 段/)
  const source=start({purpose:'direct',copy:'source'})
  f.service.studio({type:'studio.v1',command:'cancel',id:source.id})
  await f.write('edit',{layer:'target',unit:bad.id,value:'质量 $x$'})
  assert.ok(f.v.sections[0].stamp)
  assert.equal(f.v.sections[0].conflict,undefined)
  await f.write('freeze')
  assert.equal(f.v.readings.length,1)
  assert.equal((await f.rows())[2].target,'水')
  assert.throws(()=>start({purpose:'direct',copy:'initial'}),/第 2 段/)
  const current=start({purpose:'direct',copy:'current'})
  f.service.studio({type:'studio.v1',command:'cancel',id:current.id})
  assert.deepEqual(sent,['Water'])
})

test('the automatic reading and EPUB retain edits to a partial draft and preserve the original in the cache',async t=>{
  const f=fixture(t)
  await f.start('quick')
  await f.write('confirm');await f.lock()
  await f.run({role:'translate',chapter:f.v.chapters[0].id})
  const unit=(await f.rows())[0]
  await f.write('edit',{unit:unit.id,layer:'target',value:'人工前言'})
  await f.run({role:'translate'})
  const reader=await f.send('reader',{id:f.v.id,reading:f.v.initialReading,offset:0})
  const data=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
  assert.equal(data.items[0].initial,'序言')
  assert.equal(data.items[0].target,'人工前言')
  assert.equal(reader.rows[0].target_text,data.items[0].target)
  assert.equal(f.v.readings[0].copy,'current')
  const book=JSON.parse(readFileSync(join(f.root,'studio',f.v.readings[0].job!,'book.json'),'utf8'))
  assert.equal(book.chapters[0].title,data.items[0].target)
  assert.equal(f.v.chapters[0].title,'人工前言')
  await f.write('freeze')
  assert.equal((await f.send('reader',{id:f.v.id,reading:f.v.readings[0].id,offset:0})).rows[0].target_text,'人工前言')
})

test('borrowed untranslated lines remain literal in chapter, frozen reading and print from a quick cache',async t=>{
  const f=fixture(t)
  await f.start('quick',{kind:'text',title:'Book',text:'# Book\nHello, world!'})
  await f.write('confirm')
  const data=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
  await f.start('reflow',{kind:'folder',title:'重排',upload:await f.up(data,'cache.json')})
  await f.write('prepare')
  const section=f.v.sections[0]
  const page=await f.send('section',{id:f.v.id,key:section.key,stamp:section.stamp,offset:0})
  assert.equal(page.rows[0].inline[0].text,'Hello, world!')
  await f.write('freeze')
  const reader=await f.send('reader',{id:f.v.id,reading:f.v.readings[0].id,offset:0})
  assert.equal(reader.rows.at(-1).target_text,'Hello, world!')
  const input={...f.v.details,format:'epub',source:{kind:'flow',purpose:'reading',...f.current()}}
  const job:any=f.service.studio({type:'studio.v1',command:'start',id:uuid(),input})
  const printed=JSON.parse(readFileSync(join(f.root,'studio',job.id,'book.json'),'utf8'))
  assert.equal(printed.chapters[0].blocks[0].inline[0].text,'Hello, world!')
  f.service.studio({type:'studio.v1',command:'cancel',id:job.id})
})

test('a pre-flag SQLite reflow project exports a reusable cache without silently completing borrowed text',async t=>{
  const f=fixture(t)
  await f.start('reflow',{kind:'text',title:'Legacy',text:'# Old\nBody\nSame'})
  await f.write('prepare')
  const rows=await f.rows()
  await f.write('edit',{unit:rows[2].id,layer:'target',value:'Same'})
  const {DatabaseSync}=await import('node:sqlite')
  // Reconstruct a historical DB fixture in this test's isolated directory.
  const db=new DatabaseSync(join(f.root,'publication.sqlite'))
  try{
    db.prepare("UPDATE flow_projects SET units=json_remove(units,'$[1].sourceFallback') WHERE id=?").run(f.v.id)
  }finally{db.close()}
  await f.reopen()
  await f.write('configure',{details:{...f.v.details,title:'New title'}})
  const data=JSON.parse(readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8'))
  assert.equal(data.schema,'dsh.cache.v2')
  await f.start('quick',{kind:'folder',title:'副本',upload:await f.up(data,'cache.json')})
  const [,pending,confirmed]=await f.rows()
  assert.equal(pending.target,'')
  assert.equal(pending.priorDraft,'Body')
  assert.equal(confirmed.target,'Same')
  assert.equal(data.items[2].sameAsSource,true)
})

test('an unreadable cover aborts a browser import before sending any book bytes',async()=>{
  const {selectWorkspace,transmit}=await import('../../packages/ui/flow/files.ts')
  const cache=new File([JSON.stringify({schema:'dsh.cache.v2',book:{chapters:[]},cover:{name:'cover.png'}})],'cache.json')
  const cover=new File([],'cover.png')
  await assert.rejects(selectWorkspace([cache,cover],''),/cover\.png.*较短路径/)
  let started=false
  const bundle=[cache,cover].map(file=>({file,name:file.name}))
  await assert.rejects(transmit(async()=>{started=true;throw Error('unexpected transfer')},
    bundle,new AbortController().signal,()=>{}),/cover\.png.*较短路径/)
  assert.equal(started,false)
})

test('a browser-renamed JSON import keeps its selected bytes and still requires referenced media',async()=>{
  const {selectWorkspace}=await import('../../packages/ui/flow/files.ts')
  const single=(name:string,value:object)=>selectWorkspace([new File([JSON.stringify(value)],name)],'')
  const cache={schema:'dsh.cache.v2',book:{chapters:[]}}
  const [chosen]=await single('cache (1).json',cache)
  assert.equal(chosen.name,'cache.json')
  assert.equal(chosen.file.name,'cache (1).json')
  assert.deepEqual(JSON.parse(await chosen.file.text()),cache)
  assert.equal((await single('译本.json',{files:{chapter:{items:[]}}}))[0].name,'cache.json')
  assert.equal((await single('原书.json',{chapters:[],metadata:{title:'原书'}}))[0].name,'book.json')
  await assert.rejects(single('cache (2).json',{...cache,cover:{name:'cover.jpg'}}),/完整文件夹/)
  await assert.rejects(single('其他.json',{instruction:'not a book'}),/无法识别|未找到/)
})

test('annotations on the older initial source require rebinding after an erratum even if the translation did not change',async t=>{
  const f=fixture(t)
  await f.start('quick')
  await f.write('confirm');await f.lock()
  await f.run({role:'translate',chapter:f.v.chapters[0].id})
  const previous=(await f.rows())[1]
  await f.write('edit',{unit:previous.id,layer:'source',value:previous.source+'s',correction:true})
  await f.run({role:'translate'})
  const reading=f.v.initialReading
  const {title,rows,count,...identity}=await f.send('reader',{id:f.v.id,reading,offset:0})
  const u=rows[1]
  assert.equal(u.source_text,previous.source)
  assert.equal(u.target_text,previous.target)
  const feedback={...identity,schema:'dsh.feedback.v1',reader:'读者',state:'submitted',submission_id:uuid(),
    entries:[{entry_id:uuid(),body:'原文疑有误',spans:[{segment_id:u.segment_id,text_layer:'source',
      source_version:u.source_version,layer_version:u.source_version,...spanFromUtf16(u.source_text,0,4)}]}]}
  const scan=await f.read('scan',{reading,source:{upload:await f.up(feedback)}})
  assert.equal(scan.ambiguous,1)
  assert.equal(scan.unique,0)
  assert.equal(u.source_version,previous.sourceVersion)
  assert.equal(u.version,previous.version)
  assert.equal(f.v.readings[0].differs,true)
  await f.write('import',{scan:scan.id,includeUncertain:false})
  assert.equal(f.v.notes.unbound,1)
  assert.equal(f.v.notes.open,0)
  await f.write('freeze')
  assert.equal(f.v.readings[0].copy,'current')
  assert.notEqual(f.v.readings[0].differs,true)
})

test('an edit reverted to the same text still allows a fresh reading for the current revision',async t=>{
  const f=fixture(t)
  await f.start('quick')
  await f.write('confirm');await f.lock()
  await f.run({role:'translate',chapter:f.v.chapters[0].id})
  const row=(await f.rows())[1]
  await f.write('edit',{unit:row.id,layer:'target',value:row.target+'。'})
  await f.write('edit',{unit:row.id,layer:'target',value:row.target})
  await f.run({role:'translate'})
  assert.equal(f.v.readings[0].differs,true)
  const before=await f.send('reader',{id:f.v.id,reading:f.v.readings[0].id,offset:0})
  await f.write('freeze')
  const now=await f.send('reader',{id:f.v.id,reading:f.v.readings[0].id,offset:0})
  assert.equal(now.rows[1].target_text,before.rows[1].target_text)
  assert.equal(now.rows[1].target_version,before.rows[1].target_version+2)
  assert.equal(f.v.readings[0].differs,false)
})

test('a definite output cutoff shrinks the failed window without resending saved translations',async t=>{
  const calls:string[][]=[]
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[]}
    const rows=data.segments
    calls.push(rows.map((s:any)=>s.segment_id))
    if(rows.length>1)throw new WorkbenchError('MAX_TOKENS','模型输出达到上限，本批未写入。')
    return {items:rows.map((s:any)=>({segment_id:s.segment_id,text:'已译 '+s.source_text}))}
  }})
  await f.start('quick',{kind:'text',title:'Field',text:'# Clouds\nA\nB\nC'})
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(await settled(f),'done',f.v.run?.message)
  assert.equal(f.v.ready,f.v.total)
  assert.equal(f.v.run!.completed,f.v.run!.total)
  assert.deepEqual(calls.filter(rows=>rows.length===1).flat(),calls[0])
  assert.equal(calls.length,new Set(calls.map(c=>c.join())).size)
  assert.equal(f.layouts.length,1)
})

test('a cutoff on one atomic passage is a known stop, never an ambiguous re-bill or identical retry',async t=>{
  let calls=0
  const f=fixture(t,{live:true,model:async req=>{
    if(JSON.parse(req.prompt).task==='提取术语与人名')return {items:[]}
    calls++
    throw new WorkbenchError('MAX_TOKENS','模型输出达到上限，本批未写入。')
  }})
  const items=[{source_text:'One small passage.',translated_text:'',translation_status:0}]
  await f.start('quick',{kind:'folder',title:'Field',upload:await f.up({files:{demo:{items}}},'cache.json')})
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(await settled(f),'failed')
  await f.reopen()
  assert.equal(f.v.run!.unknown,false)
  assert.match(f.v.run!.message,/截断/)
  assert.equal(calls,1)
  assert.equal(f.v.translated,0)
  assert.equal(f.layouts.length,0)
})

test('physical page trial uses the locked glossary, complete notes, AI layout and the existing bilingual cache',async t=>{
  const sent:string[]=[]
  let scoped=true
  const f=fixture(t,{live:true,model:async(req,_signal,work)=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[{kind:'term',source:'Moon',target:'月球'}]}
    if(scoped){
      assert.doesNotMatch(JSON.stringify([data,work?.material,work?.lookup(1)]),/Outside|Other note/)
      assert.equal(data.policy.glossary_version,1)
    }
    sent.push(...data.segments.map((s:any)=>s.source_text))
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'译'+s.source_text.replace('Moon','月球')}))}
  }})
  const line=(page:number,text:string,note?:string)=>({kind:'paragraph',page,inline:[{text},...note?[{note,label:note}]:[]]})
  const book={metadata:{title:'Field notes'},chapters:[
    {id:'a',first_page:1,title:'Outside title',blocks:[line(1,'Outside left'),line(2,'Moon rises','n'),line(3,'Rain')]},
    {id:'b',first_page:4,title:'Last',blocks:[line(4,'Outside right','o')]}],
    notes:[{id:'n',label:'1',chapter:'a',blocks:[line(9,'Late note')]},{id:'o',label:'2',chapter:'b',blocks:[line(8,'Other note')]}]}
  await f.start('quick',{kind:'folder',title:'Field notes',upload:await f.up(book,'book.json')})
  await f.write('prepare')
  await settled(f)
  const choice={digest:f.v.termSummary.digest,pages:{first:2,last:3},...f.current(),op:uuid()}
  await assert.rejects(f.write('launch',{...choice,pages:{first:3,last:2}}),/范围|页码/)
  await assert.rejects(f.write('launch',{...choice,pages:{first:2,last:66}}),/范围|页码/)
  await f.write('launch',choice)
  await f.write('launch',choice)
  assert.equal(await settled(f),'done',f.v.run?.message)
  assert.equal(f.v.locked,true)
  assert.deepEqual(sent,['Moon rises','Rain','Late note'])
  assert.equal(f.v.readings.length,0)
  const id=f.v.trial?.job
  assert.ok(id)
  let j:any
  for(let i=0;i<500;i++){
    j=f.service.studio({type:'studio.v1',command:'get',id})
    if(j.state!=='running')break
    await wait(100)
  }
  assert.equal(j.state,'done',j.error)
  assert.equal(j.input.source.purpose,'trial')
  assert.ok(j.result.files.epub&&j.result.files.reader&&j.ai)
  const html=readFileSync(join(f.root,'studio',id,'reader.html'),'utf8')
  assert.match(html,/译月球 rises/)
  assert.doesNotMatch(html,/Outside|Other note|<script/i)
  assert.match(html,/Content-Security-Policy/)
  assert.equal(f.layouts.length,1)
  assert.doesNotMatch(f.layouts[0],/Outside|Other note/)
  const proof=JSON.parse(readFileSync(join(f.root,'studio',id,'book.json'),'utf8'))
  assert.deepEqual(proof.chapters.flatMap((c:any)=>c.blocks.map((b:any)=>b.page)),[2,3])
  assert.equal(proof.notes[0].blocks[0].inline[0].text,'译 Late note')
  assert.equal(proof.notes.length,1)
  await f.reopen()
  assert.equal(f.v.trial?.job,id)
  assert.equal(f.v.initialComplete,false)
  assert.equal(f.v.lastEpub,undefined)
  assert.deepEqual(f.v.currentFiles,{})
  const saved=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  assert.equal(saved.items.find((u:any)=>u.source==='Moon rises').initial,'译月球 rises')
  assert.equal(saved.items.find((u:any)=>u.source==='Outside left').target,'')
  scoped=false
  await f.run({role:'translate'})
  assert.equal(f.v.translated,f.v.total)
  assert.equal(f.v.trial,undefined)
  assert.equal(f.v.initialComplete,true)
  assert.equal(f.v.readings.length,1)
  assert.equal(sent.length,new Set(sent).size)
  assert.equal(sent.length,f.v.total)
  assert.equal(f.layouts.length,2)
  const whole=f.v.readings[0].job!
  for(let i=0;i<500;i++){
    const job:any=f.service.studio({type:'studio.v1',command:'get',id:whole})
    if(job.state!=='running'){assert.equal(job.state,'done',job.error);assert.ok(!job.result.files.reader);break}
    await wait(100)
  }
  assert.throws(()=>f.service.studio({type:'studio.v1',command:'start',id:uuid(),input:j.input}),/变化|版本/)
})

test('AiNiee page references and merged blocks are scoped identically in preview, procedure, trial print and resumed cache',async t=>{
  const sent:string[]=[]
  const f=fixture(t,{live:true,model:async(req,_signal,work)=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[]}
    assert.doesNotMatch(JSON.stringify([data,work?.material,work?.lookup(1)]),/Outside|Unlocated|Merged|Final heading/)
    sent.push(...data.segments.map((s:any)=>s.source_text))
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'译'+s.source_text}))}
  }})
  const blocks=['Outside A','Selected B','Outside C','Merged D','Merged E','Unlocated'].map((text,i)=>({
    kind:'paragraph',inline:[{text}],page:[1,undefined,3,3,undefined,undefined][i],
    ...(i===4?{sources:['p5-row','p6-row']}:{}),
  }))
  const book={metadata:{title:'Notes'},chapters:[{id:'a',title:'',blocks},{id:'b',title:'Final heading',first_page:7,blocks:[]}]}
  const items=blocks.map((b,i)=>({source_text:b.inline[0].text,translation_status:0,extra:{ainiee_pdf:{
    slot_path:['chapters',0,'blocks',i,'inline',0,'text'],source_refs:i===1?[{page:2}]:i===3?[{page:4},{page:3}]:[]}}}))
  const upload=await f.up({files:{demo:{items:[...items,{source_text:'Final heading',translation_status:0,extra:{ainiee_pdf:{
    slot_path:['chapters',1,'title']}}}]}}},'cache.json')
  await f.up(book,'book.json',upload)
  await f.start('quick',{kind:'folder',title:'Notes',upload})
  const bounds={first:1,last:7}
  assert.deepEqual(f.v.pageRange,bounds)
  assert.ok(f.v.unlocated)
  assert.equal((await f.rows())[1].page,2)
  await f.write('prepare');await settled(f)
  const launch=(first:number,last=first)=>f.write('launch',{digest:f.v.termSummary.digest,pages:{first,last}})
  await assert.rejects(launch(3),/跨越第 3–4 页/)
  await assert.rejects(launch(4),/跨越第 3–4 页/)
  await assert.rejects(launch(6),/跨越第 5–6 页/)
  assert.deepEqual(sent,[])
  await f.lock()
  const preview=async(first:number,last=first)=>{
    const plan=await f.read('preview',{scope:{role:'translate',pages:{first,last}}})
    return JSON.parse(plan.prompt).segments.map((s:any)=>s.source_text)
  }
  assert.deepEqual(await preview(1),['Outside A'])
  assert.deepEqual(await preview(2),['Selected B'])
  assert.deepEqual(await preview(3,4),['Outside C','Merged D'])
  assert.deepEqual(await preview(7),['Final heading'])
  await launch(2)
  assert.equal(await settled(f),'done',f.v.run?.message)
  assert.deepEqual(sent,['Selected B'])
  const id=f.v.trial?.job!
  for(let i=0;i<250;i++){
    const job:any=f.service.studio({type:'studio.v1',command:'get',id})
    if(job.state!=='running'){assert.equal(job.state,'done',job.error);break}
    await wait(80)
  }
  const html=readFileSync(join(f.root,'studio',id,'reader.html'),'utf8')
  assert.match(html,/Selected B/)
  assert.doesNotMatch(html+f.layouts.join(''),/Outside|Unlocated|Merged|Final heading/)
  const saved=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  assert.equal(saved.book.chapters[0].blocks[1].page,2)
  assert.equal(saved.book.chapters[0].blocks[3].last_ref_page,4)
  await f.start('quick',{kind:'folder',title:'Notes',upload:await f.up(saved,'cache.json')})
  assert.deepEqual(f.v.pageRange,bounds)
  assert.ok(f.v.unlocated)
  await f.write('confirm');await f.lock()
  assert.deepEqual(await preview(1),['Outside A'])
  await assert.rejects(preview(4),/跨越第 3–4 页/)
  await assert.rejects(preview(5),/跨越第 5–6 页/)
})
test('an older interrupted AiNiee upload reattaches only the verified original page spans without rewriting its source',async t=>{
  const f=fixture(t,{live:false},true)
  const blocks=['Page One','Page Two','Pages Three and Four'].map((text,i)=>({
    kind:'paragraph',inline:[{text}],...(i===0?{page:1}:i===2?{sources:['p3-a','p4-b']}:{}),
  }))
  const book={metadata:{title:'Pages'},chapters:[{id:'a',title:'',blocks}]}
  const items=blocks.map((b,i)=>({source_text:b.inline[0].text,translation_status:0,
    extra:{ainiee_pdf:{slot_path:['chapters',0,'blocks',i,'inline',0,'text'],source_refs:[{page:i+1}]}}}))
  const upload=await f.up({files:{demo:{items}}},'cache.json')
  await f.up(book,'book.json',upload)
  await f.start('quick',{kind:'folder',title:'Pages',upload})
  await f.write('confirm');await f.lock()
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(join(f.root,'publication.sqlite'))
  let prior=''
  const id=f.v.id
  try{
    const structure=JSON.parse(String(db.prepare('SELECT book FROM flow_sources WHERE id=?').get(id)!.book))
    delete structure.structure_rules.page_spans
    structure.chapters[0].blocks[1].page=1
    delete structure.chapters[0].blocks[2].last_ref_page
    prior=JSON.stringify(structure)
    db.prepare('UPDATE flow_sources SET book=? WHERE id=?').run(prior,id)
    await f.reopen()
    assert.deepEqual(f.v.pageRange,{first:1,last:4})
    const preview=async(first:number)=>{
      const view=await f.read('preview',{scope:{role:'translate',pages:{first,last:first}}})
      return JSON.parse(view.prompt).segments.map((s:any)=>s.source_text)
    }
    assert.deepEqual(await preview(1),['Page One'])
    assert.deepEqual(await preview(2),['Page Two'])
    await assert.rejects(preview(3),/跨越第 3–4 页/)
    assert.equal(db.prepare('SELECT book FROM flow_sources WHERE id=?').get(id)!.book,prior)
    const original=JSON.parse(readFileSync(join(f.v.cacheFolder,'..','源文件','book.json'),'utf8'))
    assert.deepEqual(original,book)
    // If no trusted original is available, do not infer a full range from page 1.
    db.prepare("UPDATE flow_import SET sha256=? WHERE id=? AND name='book.json'").run(hash('changed'),upload)
    await f.reopen()
    assert.equal(f.v.pageRange,undefined)
    assert.ok(f.v.legacyPages)
    await assert.rejects(preview(1),/缺少完整页码/)
    assert.equal((await f.read('preview',{scope:{role:'translate'}})).segments,3)
  }finally{db.close()}
})

test('pre-upgrade snapshots cannot silently claim one-page coverage for merged text on another import',async t=>{
  const f=fixture(t)
  const blocks=[{kind:'paragraph',page:2,inline:[{text:'Merged content'}]}, {kind:'paragraph',page:4,inline:[{text:'Last'}]}]
  const book={metadata:{title:'Notes'},chapters:[{id:'a',title:'',blocks}]}
  await f.start('quick',{kind:'folder',title:'Notes',upload:await f.up(book,'book.json')})
  const {checksum,...old}=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  delete old.book.structure_rules.page_spans
  let copy={...old,checksum:fingerprint(old)}
  for(let i=0;i<2;i++){
    await f.start('quick',{kind:'folder',title:'Old snapshot',upload:await f.up(copy,'cache.json')})
    await f.write('confirm');await f.lock()
    assert.equal(f.v.pageRange,undefined)
    assert.ok(f.v.legacyPages)
    await assert.rejects(f.read('preview',{scope:{role:'translate',pages:{first:2,last:2}}}),/缺少完整页码/)
    assert.equal((await f.read('preview',{scope:{role:'translate'}})).segments,2)
    copy=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  }
  const {selectWorkspace}=await import('../../packages/ui/flow/files.ts')
  const original=structuredClone(book)
  Object.assign(original.chapters[0].blocks[0],{sources:['p2-a','p3-b']})
  const parts=await selectWorkspace([new File([JSON.stringify(copy)],'cache.json'),new File([JSON.stringify(original)],'book.json')],'')
  assert.deepEqual(parts.map(p=>p.name),['cache.json','book.json'])
  const reopen=async(raw:unknown)=>{
    const upload=await f.up(copy,'cache.json')
    await f.up(raw,'book.json',upload)
    await f.start('quick',{kind:'folder',title:'Old snapshot',upload})
    await f.write('confirm');await f.lock()
  }
  await reopen({...original,metadata:{title:'Different title'}})
  assert.equal(f.v.pageRange,undefined)
  const {checksum:oldHash,...mismatch}=structuredClone(copy)
  const unknown=structuredClone(mismatch)
  for(const row of unknown.items)row.page=1
  for(const block of unknown.book.chapters[0].blocks)block.page=1
  unknown.book.chapters[0].first_page=1
  copy={...unknown,checksum:fingerprint(unknown)}
  await reopen({...book,chapters:[{...book.chapters[0],blocks:blocks.map(({page,...b})=>b)}]})
  assert.equal(f.v.pageRange,undefined)
  assert.ok(f.v.legacyPages)
  await assert.rejects(f.read('preview',{scope:{role:'translate',pages:{first:1,last:1}}}),/缺少完整页码/)
  mismatch.items[0].page=3
  copy={...mismatch,checksum:fingerprint(mismatch)}
  await reopen(book) // text agrees, but the companion covers only page 2
  assert.ok(f.v.legacyPages)
  await assert.rejects(f.read('preview',{scope:{role:'translate',pages:{first:2,last:2}}}),/缺少完整页码/)
  assert.equal((await f.read('preview',{scope:{role:'translate'}})).segments,2)
  await reopen(original)
  assert.deepEqual(f.v.pageRange,{first:2,last:4})
  await assert.rejects(f.read('preview',{scope:{role:'translate',pages:{first:2,last:2}}}),/跨越第 2–3 页/)
  assert.equal((await f.read('preview',{scope:{role:'translate',pages:{first:2,last:3}}})).segments,1)
})

test('excluded AiNiee rows, code, verse and preserved titles stay out of both agents, including the lookup tool',async t=>{
  const protectedText=/Omit this|Private title|Private heading|Secret verse|Private code|Deny this/
  const captured:string[]=[]
  const f=fixture(t,{live:true,model:async(req,_signal,work)=>{
    const data=JSON.parse(req.prompt)
    const material=work!.material as {segments:any[]}
    captured.push(JSON.stringify([data,material,...material.segments.map(s=>work!.lookup(s.text_index))]))
    if(data.task==='提取术语与人名')return {items:[]}
    const group=material.segments.filter(s=>s.inline)
    assert.deepEqual(group.map(s=>s.inline.part),[1,2,4])
    assert.equal(group[0].inline.group,group[2].inline.group)
    assert.deepEqual(group[1].inline.styles,['italic'])
    assert.equal(group[1].inline.after,'note')
    assert.equal(group[2].inline.before,'note')
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'译'+s.source_text}))}
  }})
  const paragraph=(text:string)=>({kind:'paragraph',inline:[{text}],page:1})
  const blocks=[paragraph('Omit this'),paragraph('Allowed'),{...paragraph('Secret verse'),kind:'verse'},
    {kind:'paragraph',page:1,inline:[{text:'Private code',styles:['code']}]},
    {kind:'paragraph',page:1,inline:[{text:'The '},{text:'ship',styles:['italic']},{note:'n'},{text:' sailed.'}]},
    paragraph('Deny this')]
  const book={metadata:{title:'Private title'},chapters:[{id:'a',title:'Private heading',first_page:1,blocks}],
    notes:[{id:'n',label:'1',chapter:'a',blocks:[paragraph('Allowed note')]}]}
  const row=(source_text:string,slot_path:(string|number)[],translation_status=0)=>({
    source_text,translation_status,extra:{ainiee_pdf:{slot_path}}})
  const items=[row('Private title',['metadata','title'],7),row('Private heading',['chapters',0,'title'],7),...blocks.flatMap((b,i)=>b.inline.flatMap((p,j)=>
    'text' in p&&p.text?[row(p.text,['chapters',0,'blocks',i,'inline',j,'text'],i===0||i===5?7:0)]:[])),
    row('Allowed note',['notes',0,'blocks',0,'inline',0,'text'])]
  const upload=await f.up({files:{demo:{items}}},'cache.json')
  await f.up(book,'book.json',upload)
  await f.start('quick',{kind:'folder',title:'Private title',upload})
  const saved=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  assert.equal(saved.book.metadata.preserveTitle,true)
  await f.start('quick',{kind:'folder',title:'Reopened',upload:await f.up(saved,'cache.json')})
  assert.equal(f.v.title,'Private title')
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(await settled(f),'done',f.v.run?.message)
  assert.ok(captured.length>=2)
  assert.match(captured.join(''),/Allowed/)
  assert.doesNotMatch(captured.join(''),protectedText)
  assert.equal(f.layoutAccess.length,1)
  assert.match(f.layoutAccess[0],/Allowed/)
  assert.doesNotMatch(f.layouts.join('')+f.layoutAccess[0],protectedText)
  const printed=readFileSync(join(f.root,'studio',f.v.readings[0].job!,'book.json'),'utf8')
  for(const text of ['Private title','Private heading','Omit this','Secret verse','Private code','Deny this'])assert.ok(printed.includes(text))
})

test('a successful page trial never clears a lost whole-book receipt before the user resumes',async t=>{
  let fail=true
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[]}
    if(fail){fail=false;throw Error('connection lost')}
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'译'+s.source_text}))}
  }})
  const blocks=['One','Two','Three'].map((text,i)=>({kind:'paragraph',inline:[{text}],page:i+1}))
  const book={metadata:{title:'Notes'},chapters:[{id:'a',title:'',blocks}]}
  await f.start('quick',{kind:'folder',title:'Notes',upload:await f.up(book,'book.json')})
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(await settled(f),'failed')
  assert.ok(f.v.run?.unknown)
  await f.write('launch',{digest:f.v.termSummary.digest,pages:{first:2,last:2}})
  assert.equal(await settled(f),'done')
  assert.ok(f.v.run?.earlierUnknown)
  assert.ok(!f.v.run?.unknown)
  await f.reopen()
  assert.ok(f.v.run?.earlierUnknown)
  const plan=await f.run({role:'translate'})
  assert.deepEqual(JSON.parse(plan.prompt).segments.map((s:any)=>s.source_text),['One','Three'])
  assert.ok(!f.v.run?.earlierUnknown)
})

test('a rejected second attempt does not retire the unresolved receipt of an interrupted trial',async t=>{
  let attempt=0
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[]}
    attempt++
    if(attempt===1)throw Error('connection lost')
    if(attempt===2)throw new WorkbenchError('INVALID_REQUEST','rejected')
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'译'+s.source_text}))}
  }})
  const blocks=['First','Second'].map((text,i)=>({kind:'paragraph',inline:[{text}],page:i+1}))
  const book={metadata:{title:'Notes'},chapters:[{id:'a',title:'',blocks}]}
  await f.start('quick',{kind:'folder',title:'Notes',upload:await f.up(book,'book.json')})
  await f.write('prepare');await settled(f)
  const pages={first:2,last:2}
  const launch=async()=>{
    await f.write('launch',{digest:f.v.termSummary.digest,pages})
    return settled(f)
  }
  assert.equal(await launch(),'failed')
  assert.ok(f.v.run?.unknown)
  assert.equal(await launch(),'failed')
  assert.ok(!f.v.run?.unknown)
  await f.reopen()
  assert.deepEqual(f.v.run?.earlierUnknown,pages)
  assert.equal(await launch(),'done')
  assert.ok(!f.v.run?.earlierUnknown)
})

test('a natural passage over five rows stays together and the skill sees translated context from the previous window',async t=>{
  const sizes:number[]=[]
  const f=fixture(t,{live:true,model:async(req,_signal,work)=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[]}
    sizes.push(data.segments.length)
    const recipe=work!
    assert.equal(recipe.name,'ainiee-translate')
    const material=recipe.material as {context:{translation?:string}[],segments:{text_index:number}[]}
    if(sizes.length>1)assert.ok(material.context.some(c=>c.translation?.startsWith('已有译文')))
    return recipe.accept({items:material.segments.map(({text_index})=>({text_index,translated_text:'已有译文 '+text_index}))})
  }})
  await f.start('quick',{kind:'text',title:'Night',text:'# Tide\n'+Array.from({length:36},(_,i)=>'Lamp '+i+' '+'at the harbour '.repeat(30)).join('\n')})
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest})
  assert.equal(await settled(f),'done',f.v.run?.message)
  assert.ok(sizes.length>=2)
  assert.ok(Math.max(...sizes)>5,JSON.stringify(sizes))
  assert.equal(sizes.reduce((a,b)=>a+b,0),f.v.total)
  assert.equal(f.v.total,f.v.ready)
})

test('repeated numeric footers stay in the source cache, out of AI and print, and can be restored',async t=>{
  const sent:string[]=[]
  const f=fixture(t,{live:true,model:async req=>{
    const data=JSON.parse(req.prompt)
    sent.push(...data.segments.map((s:any)=>s.source_text))
    if(data.task==='提取术语与人名')return {items:[]}
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:s.source_text}))}
  }})
  const item=(page:number,text:string,kind='paragraph')=>({kind,page,inline:[{text}]})
  const blocks=Array.from({length:8},(_,i)=>[...(i===3?[item(4,'7','heading'),item(4,'1998')]:[]),
    item(i+1,'A page of prose about the tide.'),item(i+1,String(i+1),i===5?'heading':'paragraph')]).flat()
  blocks.push(item(9,'Year of publication'),item(9,'2026'))
  const book={metadata:{title:'Tides'},chapters:[{id:'a',title:'Introduction',first_page:1,blocks}]}
  await f.start('quick',{kind:'folder',title:'Tides',upload:await f.up(book,'book.json')})
  await f.write('prepare');await settled(f)
  await f.write('launch',{digest:f.v.termSummary.digest});await settled(f)
  assert.deepEqual(sent.filter(s=>/^\d+$/.test(s)),['7','1998','2026','7','1998','2026'])
  const cache=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  assert.equal(cache.book.chapters[0].blocks.length,blocks.length)
  assert.equal(cache.items.filter((u:any)=>u.keep).length,8)
  const {checksum:_,...forged}=structuredClone(cache)
  const index=forged.items.findIndex((u:any)=>u.autoFolio&&u.source==='3')
  const b=forged.book.chapters[0].blocks.find((b:any)=>b.inline[0].text==='3')
  b.inline.push({text:'This body must never disappear.'})
  forged.items.splice(index+1,0,{...forged.items[1],id:uuid(),source:b.inline[1].text,target:b.inline[1].text,initial:b.inline[1].text,sameAsSource:true,page:3})
  const bad=await f.up({...forged,checksum:fingerprint(forged)},'cache.json')
  await assert.rejects(f.start('quick',{kind:'folder',title:'Invalid',upload:bad}),/独立的页末数字/)
  const verify=async(id:string,count:number)=>{
    let job:any
    for(let i=0;i<300;i++){
      job=f.service.studio({type:'studio.v1',command:'get',id})
      if(job.state!=='running')break
      await wait(100)
    }
    assert.equal(job.state,'done',job.error)
    const printed=JSON.parse(readFileSync(join(f.root,'studio',id,'book.json'),'utf8'))
    assert.equal(printed.chapters[0].blocks.length,count)
    return printed.chapters[0].blocks
  }
  await verify(f.v.readings[0].job!,blocks.length-8)
  const reading=await f.send('reader',{id:f.v.id,reading:f.v.readings[0].id,offset:0})
  assert.equal(reading.count,blocks.length-8+1)
  const original=f.v.readings[0].id
  const footer=(await f.rows()).find((u:any)=>u.folio&&u.source==='3')
  await f.write('edit',{unit:footer.id,layer:'source',value:'Chapter Three',correction:true})
  assert.equal(f.v.folioCount,7)
  assert.equal(f.v.ready,f.v.total-1)
  await f.reopen()
  const corrected=(await f.rows()).find((u:any)=>u.id===footer.id)
  assert.ok(!corrected.keep&&!corrected.folio&&!corrected.target)
  const sentBefore=sent.length
  await f.run({role:'translate'})
  assert.deepEqual(sent.slice(sentBefore),['Chapter Three'])
  const now=await verify(f.v.readings[0].job!,blocks.length-7)
  assert.ok(now.some((b:any)=>b.inline[0].text==='Chapter Three'))
  assert.equal((await f.send('reader',{id:f.v.id,reading:original,offset:0})).count,reading.count)
  const revised=JSON.parse(readFileSync(join(f.v.cacheFolder,'cache.json'),'utf8'))
  assert.equal(revised.items.filter((u:any)=>u.autoFolio).length,7)
  await f.start('quick',{kind:'folder',title:'Tides',upload:await f.up(revised,'cache.json')})
  assert.equal(f.v.folioCount,7)
  assert.equal((await f.rows()).find((u:any)=>u.id===footer.id).target,'Chapter Three')
  await f.write('prepare')
  await f.write('launch',{digest:f.v.termSummary.digest})
  await f.write('configure',{details:{...f.v.details,keepPageNumbers:true}})
  const input={...f.v.details,format:'epub',source:{kind:'flow',purpose:'direct',...f.current()}}
  const next:any=f.service.studio({type:'studio.v1',command:'start',id:uuid(),input})
  await verify(next.id,blocks.length)
})

test('reflow keeps explicitly preserved numbers, releases corrected automatic folios and never reclassifies saved legacy editions on read',async t=>{
  const f=fixture(t)
  const blocks=Array.from({length:6},(_,i)=>['Body '+i,String(i+1)].map(text=>({kind:'paragraph',page:i+1,inline:[{text}]}))).flat()
  const book={metadata:{title:'Tides'},chapters:[{id:'a',title:'',first_page:1,blocks}]}
  const items=blocks.map(({inline},i)=>({source_text:inline[0].text,translation_status:i===1?7:0,
    extra:{ainiee_pdf:{slot_path:['chapters',0,'blocks',i,'inline',0,'text']}}}))
  const upload=await f.up({files:{demo:{items}}},'cache.json')
  await f.up(book,'book.json',upload)
  await f.start('reflow',{kind:'folder',title:'Tides',upload})
  const rows=await f.rows()
  assert.ok(rows[1].keep&&!rows[1].folio)
  assert.equal(f.v.folioCount,5)
  await f.write('edit',{unit:rows[3].id,layer:'source',value:'Chapter Two',correction:true})
  const changed=(await f.rows())[3]
  assert.ok(!changed.keep&&!changed.folio&&changed.sourceFallback)
  assert.equal(changed.target,'Chapter Two')

  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(join(f.root,'publication.sqlite'))
  try{
    const units=rows.map(({folio,...u}:any)=>folio?{...u,keep:false,sourceFallback:true}:u)
    db.prepare("UPDATE flow_projects SET payload=json_remove(payload,'$.folios'),units=? WHERE id=?")
      .run(JSON.stringify(units),f.v.id)
  }finally{db.close()}
  await f.reopen()
  assert.ok(!f.v.folioCount)
  assert.ok(!(await f.rows()).some((u:any)=>u.folio))
})

test('AiNiee literal inline tags, escapes and placeholders keep their order around protected formulas',()=>{
  const source='Do <i>not</i> interchange {0} with %s.\\n $a^2$ stays <b>x</b>.'
  const translated='请<i>勿</i>交换 {0} 与 %s。\\n $a^2$ 仍为<b>甲</b>。'
  assert.deepEqual(shields(source),['<i>','</i>','{0}','%s','\\n','$a^2$','<b>','</b>'])
  assert.ok(protectedMatch(source,translated))
  for(const marker of shields(source))assert.ok(!protectedMatch(source,translated.replace(marker,'')))
  assert.ok(!protectedMatch(source,translated.replace('{0} 与 %s','%s 与 {0}')))
})

test('quick scans use real block page numbers and model terminology, cancelled trials cannot trigger layout',async t=>{
  const started=Promise.withResolvers<void>(),answer=Promise.withResolvers<unknown>()
  const f=fixture(t,{live:true,model:async(req,_signal,procedure)=>{
    const data=JSON.parse(req.prompt)
    if(data.task==='提取术语与人名')return {items:[{kind:'term',source:'tides',target:'潮汐'}]}
    assert.deepEqual(data.segments.map((s:any)=>s.source_text),['These tides follow the sun.'])
    assert.equal(data.policy.glossary.length,1)
    assert.doesNotMatch(JSON.stringify(procedure?.material),/Earlier|Chapter One/)
    started.resolve()
    await answer.promise
    return {items:data.segments.map((s:any)=>({segment_id:s.segment_id,text:'这次潮汐随太阳起落。'}))}
  }})
  const book={metadata:{title:'Tides'},chapters:[{id:'a',title:'Chapter One',blocks:[
    {kind:'paragraph',page:13,inline:[{text:'Earlier tides follow the moon.'}]},
    {kind:'paragraph',page:14,inline:[{text:'These tides follow the sun.'}]}
  ]}]}
  await f.start('quick',{kind:'folder',title:'Tides',upload:await f.up(book,'book.json')})
  assert.deepEqual(f.v.pageRange,{first:13,last:14})
  assert.deepEqual(f.v.suggestedTrial,{first:13,last:14})
  await f.write('prepare')
  await settled(f)
  assert.deepEqual(f.v.terms.map(t=>t.source),['tides'])
  const pages={first:14,last:14}
  await f.write('launch',{digest:f.v.termSummary.digest,pages})
  await started.promise
  assert.deepEqual(f.v.translation,{ready:0,total:1})
  await f.send('cancel',{id:f.v.id,run:f.v.run!.id})
  answer.resolve(null)
  await f.reopen()
  assert.equal(f.v.trial,undefined)
  assert.equal(f.layouts.length,0)
  assert.equal(f.v.translated,0)
  assert.equal(f.v.run?.status,'cancelled')
  await f.write('launch',{digest:f.v.termSummary.digest,pages})
  assert.equal(await settled(f),'done',f.v.run?.message)
  assert.equal(f.v.translated,1)
  assert.equal(f.layouts.length,1)
  const resumed:FlowView=await f.refresh()
  assert.deepEqual(resumed.trial?.pages,pages)
})

test('professional preview shows the actual indexed instructions and material without rewriting the custom prompt',async t=>{
  const f=fixture(t,{live:true,model:async()=>{throw Error('no provider calls from preview')}})
  await f.start('pro',{kind:'text',title:'Night',text:'# Evening\nTide pools.'})
  const preference='保留示例值 segment_id 与 {"text":"晚潮"}。'
  await f.write('configure',{details:f.v.details,roles:{...f.v.roles,translate:preference}})
  await f.write('confirm')
  await f.lock()
  const {procedure}=await f.read('preview',{scope:{role:'translate'}})
  assert.equal(procedure.name,'ainiee-translate')
  assert.ok(procedure.system.includes(preference))
  assert.ok(procedure.system.includes('"text_index":1'))
  assert.ok(procedure.guide.includes('逐行索引对齐'))
  const input=JSON.parse(procedure.material)
  assert.equal(input.book,'Night')
  assert.deepEqual(input.segments.map((s:any)=>s.text_index),[1,2])
  assert.equal(input.segments[0].segment_id,undefined)
})

test('reviewed DSH caches re-import with the approved translation and original source intact',async t=>{
  const f=fixture(t)
  await f.start('reflow')
  const basisRaw=readFileSync(join(f.root,'flows',f.v.id,'cache.json'),'utf8')
  const basis=JSON.parse(basisRaw)
  const i=basis.items.findIndex((row:any)=>row.target&&!row.keep)
  assert.ok(i>=0)
  const row=basis.items[i],final='经审校的新译文。'
  const decision={basis:'cache.json',basis_sha256:hash(basisRaw),
    items:[{id:'decision1',target_id:row.id,location:'第一章',before:row.target,final}]}
  const local=applyDecisionsLocally({basisRaw,basisName:'cache.json',decision})
  assert.ok(local.ok)
  const revised=JSON.parse(local.content)
  await f.start('reflow',{kind:'folder',title:'修订后',upload:await f.up(revised,'cache.json')})
  const rows=await f.rows()
  assert.equal(rows[i].target,final)
  assert.equal(rows[i].source,row.source)
  assert.equal(revised.items[i].targetVersion,row.targetVersion+1)
  const audit=(raw:string)=>auditAppliedRevision({basisRaw,basisPath:'cache.json',candidateRaw:raw,candidateName:'reviewed.json',
    candidatePath:'reviewed.json',decisionPath:'decision.json',decision})
  assert.equal(audit(local.content).ok,true)
  revised.checksum=basis.checksum
  assert.equal(audit(JSON.stringify(revised)).ok,false)
  const broken=JSON.stringify(revised)
  assert.equal(applyDecisionsLocally({basisRaw:broken,basisName:'cache.json',decision:{basis:'cache.json',basis_sha256:hash(broken),
    items:[{...decision.items[0],before:final,final:'下一版。'}]}}).ok,false)
})
