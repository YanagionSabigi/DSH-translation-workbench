import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import type {VisualOperation,VisualProgressChange,VisualState} from '../../packages/contracts/visual-review.ts'
import {project} from './review-fixture.ts'

const json=(file:string)=>JSON.parse(readFileSync(file,'utf8'))
async function manuscript(t:TestContext,n=3){
  const p=await project(t)
  const dir=join(p.chat,'第一版'),source=join(dir,'book.json')
  mkdirSync(join(dir,'media'),{recursive:true})
  writeFileSync(join(dir,'media','scan.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NQNrR4DwACVwGCz17QqwAAAABJRU5ErkJggg==','base64'))
  const book={metadata:{title:'灯塔'},chapters:[{id:'x',title:'观测记录',blocks:[
    ...Array.from({length:n},(_,i)=>({kind:'image',page:i+1,asset:{path:'media/scan.png',alt:'图形片段'}})),
    {kind:'formula',page:n,inline:[{text:'\\[a+b\\]'}]},
  ]}]}
  writeFileSync(source,JSON.stringify(book))
  const key=p.send({command:'visual_sources'}).items.find(f=>f.name==='book.json')!.key
  const run=(operation:VisualOperation):VisualState=>p.send({command:'visual',key,operation})
  const open=()=>run({kind:'open'})
  const save=(token:string,change:VisualProgressChange)=>p.send({command:'visual_progress',key,token,change})
  return {...p,key,source,run,open,save}
}

test('a long review saves per-item notes, both global notes and reading position, then issues and receives 501 items',async t=>{
  const p=await manuscript(t,500),baseline=p.open(),token=baseline.token
  const items=baseline.rows.map(({id,kind},i)=>({id,note:'复核 '+i,mode:kind==='image'?'auto' as const:'redraw' as const}))
  const view={page:16,filter:'all' as const,query:'',suspects:false,compare:false,anchor:items[199].id}
  const first=p.save(token,{view,put:items.slice(0,200),remove:[],imageNote:'保留图题',formulaNote:''})
  const change={view:{...view,page:41,anchor:items[500].id},stamp:first.stamp,put:items.slice(200),remove:[],imageNote:'还原公式',formulaNote:'保留编号'}
  const next=p.save(token,change)
  assert.notEqual(first.stamp,next.stamp)
  assert.deepEqual(p.save(token,change),next)
  assert.throws(()=>p.save(token,{...change,put:[]}),/进度/)
  assert.throws(()=>p.save(token,{...change,stamp:next.stamp,put:[{id:'nonexistent',mode:'auto',note:''}]}),/条目/)
  await p.resume()
  const reopened=p.open()
  assert.equal(reopened.token,token)
  assert.deepEqual(reopened.progress,{stamp:next.stamp,view:change.view,items,imageNote:change.imageNote,formulaNote:change.formulaNote})
  assert.throws(()=>p.run({kind:'submit',token,stamp:first.stamp}),/进度/)
  const sent=p.run({kind:'submit',token,stamp:next.stamp}),round=sent.current!
  assert.equal(sent.progress!.items.length,0)
  assert.equal(round.items.length,501)
  assert.equal(round.imageNote,'还原公式')
  assert.equal(round.formulaNote,'保留编号')
  assert.equal(round.items[200].note,'复核 200')
  const root=join(p.cwd,round.directory)
  assert.equal(json(join(root,'本轮任务.json')).items.length,501)
  writeFileSync(join(root,'图文答复.json'),JSON.stringify({request_id:round.requestId,items:baseline.rows.map(({id,kind})=>
    kind==='image'?{id,kind:'text',reason:'数学片段',content:'$x$',caption:''}:{id,kind:'formula',reason:'核实',syntax:'tex',expression:'x+y'})}))
  const answer=p.run({kind:'receive',token:sent.token})
  assert.equal(answer.current!.items.filter(item=>item.candidate).length,501)
  assert.deepEqual(answer.choices,{})
  assert.throws(()=>p.save(token,change),/已变化/)
})

test('one 202-item round can reject, resend and approve 201 items, save the copy and resume at the exact votes',async t=>{
  const p=await project(t)
  const dir=join(p.chat,'校样'),file=join(dir,'book.json')
  mkdirSync(dir,{recursive:true})
  const blocks=Array.from({length:202},(_,i)=>({id:'math-'+i,kind:'formula',page:i+1,inline:[{text:'a_{'+i+'}'}]}))
  const original=JSON.stringify({metadata:{title:'观测'},chapters:[{id:'c',title:'记录',blocks}]})
  writeFileSync(file,original)
  const key=p.send({command:'visual_sources'}).items.find(f=>f.name==='book.json')!.key
  const run=(operation:VisualOperation):VisualState=>p.send({command:'visual',key,operation})
  const initial=run({kind:'open'})
  const ids=initial.rows.map(r=>r.id)
  assert.equal(ids.length,202)
  function respond(waiting:VisualState){
    const round=waiting.current!
    const root=join(p.cwd,round.directory)
    const task=json(join(root,'本轮任务.json')),schema=json(join(root,'图文答复.schema.json'))
    assert.equal(schema.properties.items.minItems,round.items.length)
    assert.equal(schema.properties.items.maxItems,round.items.length)
    assert.deepEqual(task.items.map((item:{id:string})=>item.id),round.items.map(item=>item.id))
    writeFileSync(join(root,'图文答复.json'),JSON.stringify({request_id:round.requestId,
      items:round.items.map(({id},i)=>({id,kind:'formula',syntax:'tex',expression:'h_{'+i+'}',reason:'已核对'}))}))
    return run({kind:'receive',token:waiting.token})
  }
  let state=respond(run({kind:'request',token:initial.token,items:ids.map(id=>({id,note:'核对下标'}))}))
  for(const id of ids.slice(0,201))state=run({kind:'decide',token:state.token,id,vote:'redo',note:'修订 '+id})
  assert.throws(()=>run({kind:'retry',token:state.token}),/决定/)
  state=run({kind:'decide',token:state.token,id:ids[201],vote:'keep'})
  await p.resume()
  const retry=run({kind:'retry',token:run({kind:'open'}).token})
  assert.deepEqual(retry.current!.items.map(i=>i.note),ids.slice(0,201).map(id=>'修订 '+id))
  state=respond(retry)
  for(const id of ids.slice(0,200))state=run({kind:'decide',token:state.token,id,vote:'approve'})
  await p.resume()
  state=run({kind:'open'})
  assert.equal(state.current!.items[200].vote,undefined)
  assert.equal(Object.keys(state.choices).length,201)
  state=run({kind:'decide',token:state.token,id:ids[200],vote:'approve'})
  const out=run({kind:'publish',token:state.token}).published!.file!
  assert.equal(json(join(p.cwd,out.path)).chapters[0].blocks.length,202)
  const revised=p.send({command:'visual',key:out.key,operation:{kind:'open'}})
  assert.deepEqual(revised.rows.map(r=>r.id),ids)
  assert.deepEqual(revised.rows.map(r=>r.quote),ids.map((_,i)=>i===201?'a_{201}':'h_{'+i+'}'))
  assert.equal(readFileSync(file,'utf8'),original)
  await p.resume()
  assert.equal(Object.keys(run({kind:'open'}).choices).length,202)
})

test('withdrawing a pre-progress work order restores its notes and modes without touching its files',async t=>{
  const p=await manuscript(t),start=p.open()
  const [a,b]=start.rows
  const items=[{id:a.id,note:'还原为公式',mode:'auto' as const},{id:b.id,note:'标题翻译',mode:'redraw' as const}]
  const waiting=p.run({kind:'request',token:start.token,items,imageNote:'核实数据'})
  const path=join(p.cwd,waiting.current!.directory,'本轮任务.json'),original=readFileSync(path)
  await p.resume()
  const withdrawn=p.run({kind:'cancel',token:p.open().token})
  assert.deepEqual(withdrawn.progress!.items,items)
  assert.equal(withdrawn.progress!.imageNote,'核实数据')
  assert.equal(withdrawn.current,undefined)
  assert.deepEqual(readFileSync(path),original)
  assert.deepEqual(p.open().progress,withdrawn.progress)
  const reissued=p.run({kind:'submit',token:withdrawn.token,stamp:withdrawn.progress!.stamp})
  assert.deepEqual(reissued.current!.items,items)
  assert.notEqual(reissued.current!.requestId,waiting.current!.requestId)
  assert.equal(reissued.progress!.items.length,0)
})

test('explicit partial copy uses only approved edits while a response is pending or partly reviewed',async t=>{
  const p=await manuscript(t),start=p.open(),before=readFileSync(p.source)
  const [first,second,third,equation]=start.rows
  const edited=p.run({kind:'mark',token:start.token,id:equation.id,choice:{mode:'edit',expression:'t+1',syntax:'tex'}})
  const waiting=p.run({kind:'request',token:edited.token,items:[first,second].map(({id})=>({id,note:'确认内容',mode:'auto'}))})
  assert.throws(()=>p.run({kind:'publish',token:waiting.token}),/完成/)
  const saved=p.run({kind:'publish',token:waiting.token,confirmedOnly:true})
  assert.equal(saved.current!.status,'waiting')
  const early=readFileSync(join(p.cwd,saved.published!.file!.path),'utf8')
  assert.match(early,/t\+1/)
  writeFileSync(join(p.cwd,saved.current!.directory,'图文答复.json'),JSON.stringify({
    request_id:saved.current!.requestId,items:[first,second].map(({id},i)=>({id,kind:'text',content:'行 '+i,caption:'',reason:'普通文字'}))}))
  const read=p.run({kind:'receive',token:saved.token})
  const decision=p.run({kind:'decide',id:first.id,vote:'approve',token:read.token})
  const copy=p.run({kind:'publish',token:decision.token,confirmedOnly:true})
  const revised=readFileSync(join(p.cwd,copy.published!.file!.path),'utf8')
  assert.match(revised,/行 0/)
  assert.doesNotMatch(revised,/行 1/)
  assert.ok(!copy.choices[second.id]&&!copy.choices[third.id])
  assert.equal(copy.current!.items[1].vote,undefined)
  assert.deepEqual(readFileSync(p.source),before)
})

test('answer schema and prompt bind the request ID, only the requested modes and every occurrence',async t=>{
  const p=await manuscript(t),start=p.open()
  const [auto,redraw,,formula]=start.rows
  const sent=p.run({kind:'request',token:start.token,items:[
    {id:auto.id,note:'公式片段',mode:'auto'},{id:redraw.id,note:'翻译',mode:'redraw'},{id:formula.id,note:''}]})
  const round=sent.current!,root=join(p.cwd,round.directory)
  const schema=json(join(root,'图文答复.schema.json'))
  assert.match(schema.$schema,/2020-12/)
  assert.equal(schema.properties.request_id.const,round.requestId)
  assert.equal(schema.additionalProperties,false)
  const list=schema.properties.items
  assert.equal(list.minItems,3)
  assert.equal(list.maxItems,3)
  const cases=list.items.anyOf
  const find=(type:string)=>cases.find((variant:any)=>variant.properties.kind.const===type)
  assert.deepEqual(find('image').properties.id.enum,[auto.id,redraw.id])
  assert.ok(find('image').required.includes('drawing'))
  assert.equal(find('text').properties.id.const,auto.id)
  assert.equal(find('formula').properties.id.const,formula.id)
  assert.match(round.prompt,/图文答复\.schema\.json/)
  assert.match(round.prompt,/原子|重命名/)
  assert.match(round.prompt,/cache\.json/)
  assert.match(round.prompt,/行内公式.*独立公式/)
  assert.doesNotMatch(round.prompt,/选择本页/)
  assert.equal(p.send({command:'list'}).items.some(row=>row.name==='图文答复.schema.json'),false)
})

test('label-only screening covers images and formulas without approving or replacing content',async t=>{
  const p=await manuscript(t,7),before=readFileSync(p.source),start=p.open()
  const marked=p.run({kind:'mark',token:start.token,choice:{mode:'keep'},id:start.rows[0].id})
  const send=p.run({kind:'screen',token:marked.token}),order=send.screen!
  assert.equal(order.ids.length,7)
  assert.deepEqual(order.ids,start.rows.slice(1).map(t=>t.id))
  assert.equal(send.current,undefined)
  assert.match(order.prompt,/MinerU/)
  assert.match(order.prompt,/位图/)
  assert.match(order.prompt,/初筛答复\.schema\.json/)
  const dir=join(p.cwd,order.directory),path=join(dir,'初筛答复.json')
  const task=json(join(dir,'初筛任务.json'))
  assert.equal(task.items.length,7)
  assert.equal(task.request_id,order.requestId)
  assert.equal(json(join(dir,'初筛答复.schema.json')).properties.request_id.const,order.requestId)
  const signal=()=>p.send({command:'visual_signal',key:p.key,token:send.token,requestId:order.requestId})
  assert.deepEqual(signal(),{})
  const kinds=['formula','table','text','image','decoration','uncertain','formula']
  const items=order.ids.map((id,i)=>({id,kind:kinds[i],reason:'依据 '+i}))
  const read=()=>p.run({kind:'readScreen',token:send.token})
  for(const bad of [
    {request_id:order.requestId,items:items.slice(1)},
    {request_id:order.requestId,items:[items[1],...items.slice(1)]},
    {request_id:order.requestId,items:[{...items[0],approve:true},...items.slice(1)]},
    {request_id:order.requestId,items:[{...items[0],kind:'erase'},...items.slice(1)]},
    {request_id:'10000000-0000-4000-8000-000000000000',items},
  ]){
    writeFileSync(path,JSON.stringify(bad))
    assert.ok(signal().key)
    assert.throws(read,/初筛/)
    assert.equal(p.open().token,send.token)
  }
  writeFileSync(path,JSON.stringify({request_id:order.requestId,items}))
  const key=signal().key,received=read()
  assert.equal(received.screen!.answerKey,key)
  assert.equal(received.screen!.results![order.ids[0]].kind,'formula')
  assert.equal(received.rows[1].kind,'image')
  assert.deepEqual(received.choices,marked.choices)
  await p.resume()
  assert.deepEqual(p.open().screen,received.screen)
  assert.deepEqual(readFileSync(p.source),before)
  assert.throws(signal,/已变化/)
  assert.throws(()=>p.run({kind:'publish',token:received.token}),/还没有/)
})

test('manually selected screen JSON is bound to the active task, full ID set and original task bytes',async t=>{
  const p=await manuscript(t,5),send=p.run({kind:'screen',token:p.open().token}),order=send.screen!
  const task=join(p.cwd,order.directory,'初筛任务.json'),original=readFileSync(task)
  const read=(reply:string)=>p.run({kind:'readScreen',token:send.token,reply})
  const data={request_id:order.requestId,items:send.rows.map(({id,kind})=>({id,kind,reason:'核对原页'}))}
  assert.throws(()=>read('{}'),/格式/)
  assert.throws(()=>read(JSON.stringify({...data,items:data.items.slice(1)})),/全部 ID/)
  const reply=JSON.stringify(data)
  writeFileSync(task,'{}')
  assert.throws(()=>read(reply),/初筛任务已变化/)
  writeFileSync(task,original)
  const result=read(reply)
  assert.equal(result.screen!.results![order.ids[2]].kind,'image')
  assert.deepEqual(result.choices,{})
  assert.equal(read(reply).token,result.token)
  assert.throws(()=>p.run({kind:'readScreen',token:result.token,reply}),/已经完成/)
})

test('a matching initial screen can be recovered after reissuing, without changing any human votes',async t=>{
  const p=await manuscript(t,7),start=p.open(),id=start.rows[0].id
  const saved=p.run({kind:'mark',token:start.token,id,choice:{mode:'keep'}})
  const first=p.run({kind:'screen',token:saved.token}),order=first.screen!
  const cancelled=p.run({kind:'cancelScreen',token:first.token})
  const pending=p.run({kind:'screen',token:cancelled.token})
  assert.notEqual(pending.screen!.requestId,order.requestId)
  assert.equal(pending.screenArchives,undefined)
  const dir=join(p.cwd,order.directory),answer=join(dir,'初筛答复.json'),task=join(dir,'初筛任务.json')
  const data=json(task),original=readFileSync(task)
  const items=order.ids.map(id=>({id,kind:id===start.rows.at(-1)!.id?'formula':'decoration',reason:'核对原页'}))
  const write=(v:unknown)=>writeFileSync(answer,JSON.stringify(v))
  for(const bad of [{request_id:pending.screen!.requestId,items},{request_id:order.requestId,items:items.slice(1)},
    {request_id:order.requestId,items:items.map(v=>({...v,approve:true}))}]){
    write(bad)
    assert.equal(p.open().screenArchives,undefined)
  }
  write({request_id:order.requestId,items})
  for(const bad of [{...data,source:'其他/book.json'},{...data,sha256:'a'.repeat(64)},
    {...data,items:data.items.map((r:any)=>({...r,original_sha256:'b'.repeat(64)}))}]){
    writeFileSync(task,JSON.stringify(bad))
    assert.equal(p.open().screenArchives,undefined)
  }
  writeFileSync(task,original)
  await p.resume()
  const opened=p.open(),match=opened.screenArchives![0]
  assert.equal(match.count,7)
  assert.equal(opened.screen!.results,undefined)
  assert.equal(opened.screen!.requestId,pending.screen!.requestId)
  assert.throws(()=>p.run({kind:'readScreen',token:opened.token}),/初筛答复/)
  const recover=()=>p.run({kind:'recoverScreen',token:opened.token,key:match.key})
  write({request_id:order.requestId,items:items.map(v=>({...v,reason:'新建议'}))})
  assert.throws(recover,/发生变化|已变化/)
  write({request_id:order.requestId,items})
  const restored=recover()
  assert.equal(restored.screen!.requestId,order.requestId)
  assert.equal(restored.screen!.results![order.ids[1]].kind,'decoration')
  assert.deepEqual(restored.choices,saved.choices)
  assert.equal(p.open().screenArchives,undefined)
  assert.equal(recover().token,restored.token)
  assert.ok(readFileSync(join(p.cwd,pending.screen!.directory,'初筛任务.json')))
})

test('decoration removal is explicit, limited to classified and unclaimed images, atomic and reversible',async t=>{
  const p=await manuscript(t,6),before=readFileSync(p.source)
  const sent=p.run({kind:'screen',token:p.open().token}),order=sent.screen!
  const [a,b,c,d,e,f]=order.ids,path=join(p.cwd,order.directory,'初筛答复.json')
  const items=order.ids.map((id,i)=>({id,kind:i<4?'decoration':i===4?'uncertain':i===5?'image':'formula',reason:'逐页检查'}))
  assert.match(order.prompt,/污渍/)
  assert.match(order.prompt,/页眉/)
  assert.match(order.prompt,/副本/)
  assert.throws(()=>p.run({kind:'omitDecorations',token:sent.token,ids:[a]}),/初筛/)
  writeFileSync(path,'\uFEFF'+JSON.stringify({request_id:order.requestId,items}))
  const result=p.run({kind:'readScreen',token:sent.token})
  assert.deepEqual(result.choices,{})
  const kept=p.run({kind:'mark',token:result.token,id:d,choice:{mode:'keep'}})
  const view={page:0,filter:'decoration' as const,query:'',suspects:false,compare:false}
  p.save(kept.token,{view,put:[{id:c,mode:'auto',note:'我的意见'}],remove:[],imageNote:'',formulaNote:''})
  const omit=(ids:string[])=>p.run({kind:'omitDecorations',token:kept.token,ids})
  for(const wrong of [c,d,e,f,a,'bad-id']){
    assert.throws(()=>omit([a,wrong]),/页饰|意见|初筛/)
    assert.deepEqual(p.open().choices,kept.choices)
  }
  const removed=omit([a,b])
  assert.deepEqual(removed.choices,{[a]:{mode:'omit'},[b]:{mode:'omit'},[d]:{mode:'keep'}})
  assert.equal(removed.progress!.items[0].note,'我的意见')
  assert.equal(omit([a,b]).token,removed.token)
  const undone=p.run({kind:'mark',token:removed.token,id:a,choice:null})
  assert.equal(undone.choices[a],undefined)
  assert.equal(undone.choices[b].mode,'omit')
  assert.deepEqual(readFileSync(p.source),before)
})

test('a fresh host offers an original matching work order but only reattaches it on explicit request',async t=>{
  const prior=await manuscript(t),state=prior.open()
  const items=state.rows.slice(0,2).map(({id},i)=>({id,mode:i?'redraw' as const:'auto' as const,note:'意见 '+i}))
  const job=prior.run({kind:'request',token:state.token,items,imageNote:'保留编号'}).current!
  const p=await manuscript(t)
  const original=join(prior.cwd,job.directory),dir=join(p.cwd,job.directory),file=join(dir,'本轮任务.json')
  cpSync(original,dir,{recursive:true,filter:path=>!path.endsWith('图文答复.schema.json')})
  const data=json(file),bytes=readFileSync(file)
  for(const bad of [{...data,sha256:'f'.repeat(64)},{...data,source:'其他版本/book.json'},
    {...data,items:data.items.map((x:any)=>({...x,original_sha256:'0'.repeat(64)}))}]){
    writeFileSync(file,JSON.stringify(bad))
    assert.ok(!p.open().archives?.length)
  }
  writeFileSync(file,bytes)
  const opened=p.open()
  assert.equal(opened.current,undefined)
  assert.equal(opened.archives!.length,1)
  const archive=opened.archives![0]
  assert.equal(archive.count,2)
  const recover=()=>p.run({kind:'recover',token:opened.token,key:archive.key})
  writeFileSync(file,JSON.stringify({...data,imageNote:'更改过的说明'}))
  assert.throws(recover,/工单|变化/)
  writeFileSync(file,bytes)
  const reloaded=p.open()
  const bound=p.run({kind:'recover',token:reloaded.token,key:reloaded.archives![0].key})
  assert.equal(bound.current!.requestId,job.requestId)
  assert.deepEqual(bound.current!.items,items)
  assert.equal(bound.current!.imageNote,'保留编号')
  assert.doesNotMatch(bound.current!.prompt,/图文答复\.schema\.json/)
  assert.deepEqual(bound.choices,{})
  assert.deepEqual(readFileSync(file),bytes)
  const withdrawn=p.run({kind:'cancel',token:bound.token})
  assert.deepEqual(withdrawn.progress!.items,items)
  assert.ok(!p.open().archives?.length)
})

test('screening first, including a cancelled screen, does not hide the only recoverable old order',async t=>{
  const prior=await manuscript(t),state=prior.open()
  const job=prior.run({kind:'request',token:state.token,items:[{id:state.rows[0].id,note:'保留旧意见',mode:'auto'}]}).current!
  const p=await manuscript(t)
  cpSync(join(prior.cwd,job.directory),join(p.cwd,job.directory),
    {recursive:true,filter:path=>!path.endsWith('图文答复.schema.json')})
  const opened=p.open(),key=opened.archives![0].key
  const started=p.run({kind:'screen',token:opened.token})
  const stopped=p.run({kind:'cancelScreen',token:started.token})
  assert.equal(stopped.archives?.[0]?.key,key)
  const again=p.run({kind:'screen',token:stopped.token}),screen=again.screen!
  writeFileSync(join(p.cwd,screen.directory,'初筛答复.json'),JSON.stringify({request_id:screen.requestId,
    items:screen.ids.map(id=>({id,kind:'formula',reason:'数学片段'}))}))
  const screened=p.run({kind:'readScreen',token:again.token})
  assert.equal(screened.archives?.[0]?.key,key)
  await p.resume()
  const fresh=p.open()
  assert.equal(fresh.archives?.[0]?.key,key)
  const restored=p.run({kind:'recover',token:fresh.token,key})
  assert.deepEqual(restored.screen,screened.screen)
  assert.equal(restored.current!.items[0].note,'保留旧意见')
  const cancelled=p.run({kind:'cancel',token:restored.token})
  assert.equal(cancelled.archives,undefined)
  assert.throws(()=>p.run({kind:'recover',token:cancelled.token,key}),/已有审核/)
})

test('a client without a draft stamp cannot consume a newer overlapping selection or mark it',async t=>{
  const p=await manuscript(t),{token,rows}=p.open(),id=rows[0].id
  const view={page:0,query:'',filter:'all' as const,compare:false,suspects:false}
  const saved=p.save(token,{view,put:[{id,mode:'auto',note:'新意见'}],remove:[],imageNote:'全局',formulaNote:''})
  assert.throws(()=>p.run({kind:'request',token,items:[{id,mode:'redraw',note:'旧意见'}]}),/进度|未提交/)
  assert.throws(()=>p.run({kind:'mark',token,id,choice:{mode:'keep'}}),/进度|未提交/)
  assert.deepEqual(p.open().progress?.stamp,saved.stamp)
  const other=p.run({kind:'request',token,items:[{id:rows[1].id,mode:'auto',note:'另一项'}]})
  assert.equal(other.progress!.stamp,saved.stamp)
  assert.equal(other.progress!.items[0].note,'新意见')
})

test('screen tasks, contracts and replies are private to the review, never listed as manuscript drafts',async t=>{
  const p=await manuscript(t),before=p.open(),state=p.run({kind:'screen',token:before.token})
  writeFileSync(join(p.cwd,state.screen!.directory,'初筛答复.json'),'{}')
  const publicFiles=p.send({command:'list'}).items
  assert.deepEqual(publicFiles.filter(row=>row.path.startsWith(state.screen!.directory+'/')),[])
})

test('placeholder-only captions and translations never become invisible changes',async t=>{
  const p=await manuscript(t),initial=p.open(),id=initial.rows[0].id
  const sent=p.run({kind:'request',token:initial.token,items:[{id,mode:'auto',note:''}]})
  const file=join(p.cwd,sent.current!.directory,'图文答复.json')
  const incoming=(caption:string)=>writeFileSync(file,JSON.stringify({request_id:sent.current!.requestId,items:[
    {id,kind:'text',content:'$x$',caption,reason:'核对公式'}]}))
  for(const caption of ['未找到图注','未提供现成译文 · 之前版本　无此版本','之前版本：无此版本。']){
    incoming(caption)
    assert.throws(()=>p.run({kind:'receive',token:sent.token}),/图注/)
    assert.equal(p.open().current!.status,'waiting')
  }
  incoming('')
  assert.equal(p.run({kind:'receive',token:sent.token}).current!.status,'compare')
  const dir=join(p.chat,'校样')
  mkdirSync(dir)
  writeFileSync(join(dir,'核查清单.json'),JSON.stringify({inventory:'all',items:[
    {kind:'formula',id:'e',quote:'x',current_translation:'现成内容',page:4,reason:'核对'}]}))
  const key=p.send({command:'visual_sources'}).items.find(r=>r.name==='核查清单.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const job=run({kind:'request',token:run({kind:'open'}).token,items:[{id:'e',note:''}]})
  writeFileSync(join(p.cwd,job.current!.directory,'图文答复.json'),JSON.stringify({
    request_id:job.current!.requestId,items:[{id:'e',kind:'formula',syntax:'tex',expression:'x',reason:'复核',translation_proposal:'无图注'}]}))
  assert.throws(()=>run({kind:'receive',token:job.token}),/译文/)
  assert.deepEqual(run({kind:'open'}).choices,{})
})

test('an older client can only reuse a freshly withdrawn request without intervening edits or lost notes',async t=>{
  const p=await manuscript(t),{token,rows}=p.open(),id=rows[0].id
  const order={kind:'request' as const,items:[{id,note:'还原公式'}],imageNote:'保留编号'}
  const sent=p.run({...order,token}),cancel=p.run({kind:'cancel',token:sent.token})
  assert.throws(()=>p.run({...order,token:cancel.token,imageNote:''}),/进度|未提交/)
  assert.throws(()=>p.run({...order,token:cancel.token,items:[{id,note:'丢掉原意见'}]}),/进度|未提交/)
  const again=p.run({...order,token:cancel.token})
  assert.equal(again.progress?.items.length,0)
  const second=p.run({kind:'cancel',token:again.token})
  const {stamp,view}=second.progress!
  const changed=p.save(second.token,{stamp,view,put:[{id,note:'后改的说明',mode:'auto'}],remove:[],imageNote:'保留编号',formulaNote:''})
  assert.throws(()=>p.run({...order,token:second.token}),/进度|未提交/)
  assert.equal(p.open().progress?.stamp,changed.stamp)
  assert.equal(p.open().progress!.items[0].note,'后改的说明')
})

test('a literal no-caption placeholder in the original permits a blank answer and a clean copy',async t=>{
  const p=await manuscript(t)
  const raw=json(p.source)
  raw.chapters[0].blocks[0].inline=[{text:'未找到图注'}]
  raw.chapters[0].blocks[1].inline=[{text:'图 1　观测点'}]
  writeFileSync(p.source,JSON.stringify(raw))
  const key=p.send({command:'visual_sources'}).items.find(r=>r.name==='book.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const first=run({kind:'open'}),[a,b]=first.rows
  assert.equal(a.caption,'未找到图注')
  const issued=run({kind:'request',token:first.token,items:[a,b].map(({id})=>({id,mode:'auto',note:''}))})
  const round=issued.current!,file=join(p.cwd,round.directory,'图文答复.json')
  const reply=(label:string)=>writeFileSync(file,JSON.stringify({request_id:round.requestId,
    items:[a,b].map(({id})=>({id,kind:'text',content:'x',caption:id===a.id?'':label,reason:'还原正文'}))}))
  reply('')
  assert.throws(()=>run({kind:'receive',token:issued.token}),/保留.*图注/)
  reply(b.caption)
  const read=run({kind:'receive',token:issued.token})
  const approved=run({kind:'decide',token:read.token,id:a.id,vote:'approve'})
  const copy=run({kind:'publish',token:approved.token,confirmedOnly:true}).published!
  const output=readFileSync(join(p.cwd,copy.file!.path),'utf8')
  assert.doesNotMatch(output,/未找到图注/)
  assert.match(output,/观测点/)
  assert.deepEqual(json(p.source),raw)
})
