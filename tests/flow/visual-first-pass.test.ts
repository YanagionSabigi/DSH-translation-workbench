import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import type {VisualOperation,VisualProgressChange,VisualState} from '../../packages/contracts/visual-review.ts'
import {fingerprint} from '../../packages/core/state.ts'
import {project} from './review-fixture.ts'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NQNrR4DwACVwGCz17QqwAAAABJRU5ErkJggg==','base64')
const json=(path:string)=>JSON.parse(readFileSync(path,'utf8'))
const image=(n:number)=>({id:'picture-'+n,kind:'image',page:n,asset:{path:'media/scan.png'}})
const main={kind:'paragraph',page:1,inline:[{text:'第一场潮汐。'}]}
async function setup(t:TestContext,body:unknown[]|string=[main,...Array.from({length:7},(_,i)=>image(i+1))]){
  const p=await project(t)
  const root=join(p.chat,'第一版'),source=join(root,typeof body==='string'?'稿件.md':'book.json')
  mkdirSync(join(root,'media'),{recursive:true})
  writeFileSync(join(root,'media','scan.png'),png)
  const original=typeof body==='string'?body:JSON.stringify({metadata:{title:'潮汐观察'},chapters:[{id:'c1',title:'潮位',blocks:body}]})
  writeFileSync(source,original)
  const list=()=>p.send({command:'visual_sources'}).items
  const file=list()[0]
  const run=(operation:VisualOperation,key=file.key):VisualState=>p.send({command:'visual',key,operation})
  const open=(key?:string)=>run({kind:'open'},key)
  const save=(state:VisualState,change:VisualProgressChange)=>p.send({command:'visual_progress',key:file.key,token:state.token,change})
  const start=(state=open())=>run({kind:'screen',token:state.token})
  const send=(state:VisualState,items:unknown[])=>{
    const order=state.screen!
    const path=join(p.cwd,order.directory,'初筛答复.json')
    writeFileSync(path,JSON.stringify({request_id:order.requestId,items}))
    return run({kind:'readScreen',token:state.token})
  }
  return {...p,original,source,root,run,open,start,send,save,list}
}

function examples(ids:string[]){
  return [
    {id:ids[0],kind:'decoration',action:'omit',reason:'跨页重复的扫描墨点'},
    {id:ids[1],kind:'image',action:'keep',reason:'无字的清晰示意图'},
    {id:ids[2],kind:'image',action:'keep',reason:'素材照片，保留原貌'},
    {id:ids[3],kind:'formula',action:'restore',expression:'x_1 + y',reason:'独立等式'},
    {id:ids[4],kind:'table',action:'restore',rows:[['时刻','潮高'],['06','2.3']],header:true,reason:'完整两列表格'},
    {id:ids[5],kind:'image',action:'redraw',note:'把纵轴 Height 译成潮高，刻度不动。',reason:'带英文标注的曲线图'},
    {id:ids[6],kind:'uncertain',action:'review',reason:'裁切不清，核对页边文字'},
  ]
}

test('first pass renders a real manuscript, queues only the labelled diagram and keeps every human vote separate',async t=>{
  const p=await setup(t),sent=p.start(),order=sent.screen!
  const items=examples(order.ids)
  const path=join(p.cwd,order.directory)
  assert.equal(json(join(path,'初筛任务.json')).workflow,'draft-v1')
  assert.match(order.prompt,/素材/)
  assert.match(order.prompt,/无字|没有文字/)
  assert.match(order.prompt,/初筛稿/)
  assert.doesNotMatch(order.prompt,/只交分类|等我选择后再处理/)
  const schema=json(join(path,'初筛答复.schema.json'))
  assert.equal(schema.properties.items.minItems,7)
  for(const action of ['keep','omit','restore','redraw','review'])assert.ok(JSON.stringify(schema).includes('"'+action+'"'))
  const state=p.send(sent,items)
  assert.deepEqual(state.choices,{})
  assert.equal(state.current,undefined)
  assert.deepEqual(Object.values(state.model!).map(c=>c.mode),['omit','keep','keep','restore','restore'])
  assert.deepEqual(state.progress!.items,[{id:order.ids[5],note:items[5].note,mode:'redraw'}])
  assert.equal(state.progress!.view.filter,'screenPending')
  const out=state.published!
  assert.ok(out.screen)
  const draft=join(p.cwd,out.directory)
  assert.equal(out.file!.name,'book.json')
  const blocks=json(join(draft,'book.json')).chapters[0].blocks
  assert.equal(blocks.length,7)
  assert.equal(blocks[0].inline[0].text,'第一场潮汐。')
  assert.equal(blocks[1].id,'picture-2')
  assert.equal(blocks[2].id,'picture-3')
  assert.match(blocks[3].inline[0].text,/x_1/)
  assert.equal(blocks[3].asset,undefined)
  assert.equal(blocks[4].kind,'table')
  assert.equal(blocks[4].rows[1][1],'2.3')
  assert.equal(blocks[4].header_rows,1)
  assert.ok(blocks[5].asset&&blocks[6].asset)
  assert.deepEqual(json(join(draft,'初筛记录.json')),{request_id:order.requestId,items})
  const decisions=json(join(draft,'图文决定.json')).decisions
  assert.equal(decisions.length,5)
  assert.ok(decisions.every((d:any)=>d.choice.requestId===order.requestId))
  assert.deepEqual(readFileSync(join(draft,'原图',order.ids[0]+'.png')),png)
  assert.equal(readFileSync(p.source,'utf8'),p.original)
  assert.deepEqual(readFileSync(join(p.root,'media','scan.png')),png)
  assert.equal(p.list().some(f=>f.name==='初筛记录.json'),false)
  assert.ok(p.layout(out.file!.key))
  assert.deepEqual(p.open(out.file!.key).rows.map(r=>r.n),[2,3,8,6,7])
  await p.resume()
  assert.deepEqual(p.open().model,state.model)
  assert.equal(p.open().published?.file?.key,out.file!.key)
  assert.equal(p.run({kind:'readScreen',token:sent.token}).published?.directory,out.directory)
  assert.equal(readdirSync(p.chat).filter(f=>f.startsWith('图文初筛稿-')).length,1)
})

test('a mistaken removal can be undone and the revised copy includes untouched model work and pending art',async t=>{
  const p=await setup(t),start=p.start(),ids=start.screen!.ids
  const initial=p.send(start,examples(ids)),dir=join(p.cwd,initial.published!.directory)
  const before=readFileSync(join(dir,'book.json')),snapshot=readFileSync(join(dir,'初筛记录.json'))
  assert.throws(()=>p.run({kind:'request',token:initial.token,items:[{id:ids[0],mode:'auto',note:'覆盖'}]}),/已有决定/)
  assert.throws(()=>p.save(initial,{stamp:initial.progress!.stamp,view:initial.progress!.view,put:[{id:ids[0],mode:'auto',note:''}],
    imageNote:'',formulaNote:'',remove:[]}),/可修改/)
  const keep=p.run({kind:'mark',token:initial.token,id:ids[0],choice:{mode:'keep'}})
  assert.equal(keep.model![ids[0]],undefined)
  assert.equal(keep.published,undefined)
  assert.throws(()=>p.run({kind:'readScreen',token:keep.token}),/已经/)
  const undo=p.run({kind:'mark',token:keep.token,id:ids[1],choice:null})
  const mixed=p.run({kind:'mark',token:undo.token,id:ids[1],choice:{mode:'omit'}})
  const saved=p.run({kind:'publish',token:mixed.token,confirmedOnly:true})
  assert.equal(saved.published!.screen,undefined)
  const changes=json(join(p.cwd,saved.published!.directory,'图文决定.json')).decisions
  assert.deepEqual(changes[0].choice,{mode:'keep'})
  assert.deepEqual(changes[1].choice,{mode:'omit'})
  assert.equal(changes[3].choice.mode,'restore')
  assert.equal(changes[3].choice.requestId,start.screen!.requestId)
  assert.deepEqual(p.open(saved.published!.file!.key).rows.map(r=>r.n),[1,3,8,6,7])
  assert.deepEqual(readFileSync(join(dir,'book.json')),before)
  assert.deepEqual(readFileSync(join(dir,'初筛记录.json')),snapshot)
  const next=p.start(saved)
  assert.deepEqual(next.screen!.ids,ids.slice(5))
  assert.deepEqual(next.progress,initial.progress)
  assert.deepEqual(next.choices,mixed.choices)
})

test('first pass binds complete requests, rejects mixed or untrusted actions and supports manual JSON import',async t=>{
  const p=await setup(t),start=p.start(),order=start.screen!,items=examples(order.ids)
  const reply=(items:unknown[],request_id=order.requestId)=>p.run({kind:'readScreen',token:start.token,reply:JSON.stringify({request_id,items})})
  for(const bad of [
    items.slice(1),items.concat(items[0]),[items[1],...items.slice(1)],
    ...[{kind:'table'},{action:'delete'},{action:'keep'},{path:'elsewhere'},{approve:true},{vote:'approve'},
      {action:'redraw',kind:'image',note:' '},{requestId:order.requestId}].map(fields=>[{...items[0],...fields},...items.slice(1)]),
    [{kind:'image',id:order.ids[0],reason:'旧分类'},...items.slice(1)],
  ]){
    assert.throws(()=>reply(bad),/初筛/)
  }
  assert.throws(()=>reply(items,'10000000-0000-4000-8000-000000000000'),/初筛/)
  assert.equal(p.open().token,start.token)
  assert.equal(p.open().published,undefined)
  const result=reply([...items].reverse())
  assert.equal(result.screen!.answerKey,undefined)
  assert.ok(result.published!.file)
  assert.deepEqual(json(join(p.cwd,result.published!.directory,'初筛记录.json')).items,items)
  assert.deepEqual(readFileSync(p.source,'utf8'),p.original)
  writeFileSync(join(p.cwd,result.published!.directory,'初筛记录.json'),'{}')
  assert.equal(p.open().published,undefined)
  assert.throws(()=>p.layout(result.published!.file!.key),/已变化/)
})

test('manual annotations and choices made during screening have priority, without losing redraw notes or position',async t=>{
  const p=await setup(t),start=p.start(),ids=start.screen!.ids
  const view={page:0,query:'海港',filter:'image' as const,suspects:false,compare:false,anchor:ids[3]}
  const put=[{id:ids[3],note:'我的公式意见',mode:'auto' as const}]
  p.save(start,{put,remove:[],view,imageNote:'保留原编号',formulaNote:''})
  const marked=p.run({kind:'mark',id:ids[0],token:start.token,choice:{mode:'keep'}})
  assert.throws(()=>p.send(start,examples(ids)),/已变化/)
  const result=p.send(marked,examples(ids))
  assert.deepEqual(result.choices,marked.choices)
  assert.equal(result.model![ids[0]],undefined)
  assert.equal(result.model![ids[3]],undefined)
  assert.deepEqual(result.progress!.view,view)
  assert.deepEqual(result.progress!.items,[...put,{id:ids[5],mode:'redraw',note:examples(ids)[5].note}])
  assert.equal(result.progress!.imageNote,'保留原编号')
  const sent=p.run({kind:'submit',token:result.token,stamp:result.progress!.stamp})
  assert.deepEqual(sent.current!.items.map(i=>i.id),[ids[3],ids[5]])
  const cancelled=p.run({kind:'cancel',token:sent.token})
  assert.deepEqual(cancelled.progress!.items,result.progress!.items)
  assert.deepEqual(cancelled.model,result.model)
})

test('a Markdown draft restores glyphs in place, sets math and a table, and keeps ambiguous or invalid entries',async t=>{
  const source=['# 海浪','海![](media/scan.png)高度为 ![](media/scan.png) 米。','![](media/scan.png)','![](media/scan.png)',
    '![](media/scan.png)','![](media/scan.png)','![](media/scan.png)','![图 8 海岸](media/scan.png)','![](media/scan.png)'].join('\r\n\r\n')
  const p=await setup(t,source),start=p.start(),ids=start.screen!.ids
  const result=p.send(start,[
    {kind:'text',content:'浪'},{kind:'formula',expression:'h_1'},{kind:'table',rows:[['日期','潮高'],['初一','0.00']],header:true},
    {kind:'formula',expression:'x=y'},{kind:'formula',expression:'\\unknownCommand{1}'},
    {kind:'table',rows:[['x'],['3','4']]},{kind:'text',content:'<script>bad()</script>'},
    {kind:'image',action:'omit'},{kind:'decoration',action:'omit'},
  ].map((entry,i)=>({id:ids[i],action:'restore',reason:'核对原页',...entry})))
  assert.deepEqual(Object.keys(result.screen!.issues!),ids.slice(4,8))
  const draft=readFileSync(join(p.cwd,result.published!.file!.path),'utf8')
  assert.match(draft,/海浪高度为 \$h_1\$ 米。/)
  assert.match(draft,/\| 日期 \| 潮高 \|\r\n\| --- \| --- \|\r\n\| 初一 \| 0\.00 \|/)
  assert.ok(draft.includes('$$x=y$$'))
  assert.doesNotMatch(draft,/bad\(\)|unknownCommand|img-0009/)
  assert.equal(draft.match(/!\[/g)?.length,4)
  assert.deepEqual(readFileSync(p.source,'utf8'),source)
  assert.ok(p.layout(result.published!.file!.key))
})

test('recovered orders distinguish a legacy labels-only response from an executable first pass',async t=>{
  const p=await setup(t),start=p.start(),order=start.screen!,items=examples(order.ids)
  const root=join(p.cwd,order.directory),taskPath=join(root,'初筛任务.json'),data=json(taskPath)
  const original=readFileSync(taskPath),file=join(root,'初筛答复.json')
  const cancelled=p.run({kind:'cancelScreen',token:start.token})
  delete data.workflow
  writeFileSync(taskPath,JSON.stringify(data,null,2)+'\n')
  writeFileSync(file,JSON.stringify({request_id:order.requestId,items}))
  assert.equal(p.open().screenArchives,undefined)
  writeFileSync(file,JSON.stringify({request_id:order.requestId,items:items.map(({id,kind,reason})=>({id,kind,reason}))}))
  assert.equal(p.open().screenArchives,undefined)
  writeFileSync(taskPath,original)
  writeFileSync(file,JSON.stringify({request_id:order.requestId,items}))
  const match=p.open().screenArchives![0]
  const result=p.run({kind:'recoverScreen',token:cancelled.token,key:match.key,requestId:order.requestId})
  assert.ok(result.published!.screen)
  assert.equal(Object.keys(result.model!).length,5)
  assert.deepEqual(result.choices,{})
})

test('a complete 367 item reply makes one draft and leaves just unresolved images for the reader',async t=>{
  const p=await setup(t,[main,...Array.from({length:367},(_,i)=>image(i+1))]),start=p.start()
  const ids=start.screen!.ids
  const result=p.send(start,ids.map((id,i)=>({id,reason:'已对照原页',...(i<327?{kind:'decoration',action:'omit'}:
    i<365?{kind:'image',action:'keep'}:{kind:'text',action:'restore',content:'观测标题'})})))
  assert.equal(Object.keys(result.model!).length,367)
  assert.equal(json(join(p.cwd,result.published!.file!.path)).chapters[0].blocks.length,41)
  assert.equal(result.progress!.items.length,0)
  assert.deepEqual(result.choices,{})
  assert.throws(()=>p.start(result),/没有可初筛/)
})

test('a bilingual cache produces an independent translated manuscript without rewriting its checksum or OCR',async t=>{
  const p=await project(t),dir=join(p.chat,'续译'),path=join(dir,'cache.json')
  const {checksum,...cache}=json(join(p.work,'cache.json'))
  assert.ok(checksum)
  const unit=cache.items.find((item:{source:string})=>item.source.includes('tide'))
  Object.assign(unit,{target:'海水上涨了。',status:'edited',initial:'涨潮了。',targetVersion:2})
  cache.book.chapters[0].blocks.push(image(1),image(2))
  mkdirSync(join(dir,'media'),{recursive:true})
  writeFileSync(join(dir,'media','scan.png'),png)
  const bytes=JSON.stringify({...cache,checksum:fingerprint(cache)})
  writeFileSync(path,bytes)
  const key=p.send({command:'visual_sources'}).items.find(f=>f.path.endsWith('续译/cache.json'))!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'screen',token:run({kind:'open'}).token}),order=start.screen!
  const reply=JSON.stringify({request_id:order.requestId,items:[
    {id:order.ids[0],kind:'decoration',action:'omit',reason:'空边'},
    {id:order.ids[1],kind:'text',action:'restore',content:'观测所',reason:'标题'},
  ]})
  const out=run({kind:'readScreen',token:start.token,reply}).published!
  assert.equal(out.file!.name,'book.json')
  const draft=readFileSync(join(p.cwd,out.file!.path),'utf8')
  assert.match(draft,/海水上涨了。/)
  assert.match(draft,/观测所/)
  assert.doesNotMatch(draft,/picture-1|scan\.png|涨潮了。/)
  assert.equal(readFileSync(path,'utf8'),bytes)
  assert.ok(p.layout(out.file!.key))
})

test('a checklist without a traversable book saves decisions and a handoff, never a false claim of applied changes',async t=>{
  const p=await project(t),dir=join(p.chat,'规格检查')
  mkdirSync(join(dir,'证据'),{recursive:true})
  writeFileSync(join(dir,'证据','bit.png'),png)
  const list={inventory:'all',items:[{id:'bit',kind:'image',page:4,caption:'',display:true,suspect:true,reason:'公式'}]}
  writeFileSync(join(dir,'核查清单.json'),JSON.stringify(list))
  const key=p.send({command:'visual_sources'}).items.find(i=>i.group==='issues')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'screen',token:run({kind:'open'}).token}),order=start.screen!
  const data={request_id:order.requestId,items:[{id:'bit',kind:'formula',action:'restore',expression:'x+1',reason:'等式'}]}
  const result=run({kind:'readScreen',token:start.token,reply:JSON.stringify(data)})
  const out=result.published!,base=join(p.cwd,out.directory)
  assert.equal(out.file,undefined)
  assert.match(out.prompt!,/restore.*candidate/)
  assert.match(out.prompt!,/新建的书稿副本/)
  assert.deepEqual(json(join(base,'初筛记录.json')),data)
  assert.match(json(join(base,'图文决定.json')).decisions[0].choice.candidate.content,/x\+1/)
  assert.deepEqual(json(join(dir,'核查清单.json')),list)
  assert.deepEqual(readFileSync(join(base,'原图','bit.png')),png)
})

test('a missing asset blocks the new manuscript, reports the row and preserves initial work for a manual fix',async t=>{
  const p=await setup(t,[main,image(1),{...image(2),asset:{path:'media/missing.png'}}])
  const before=p.list(),start=p.start(),id=start.screen!.ids[0]
  const result=p.send(start,[{id,kind:'image',action:'keep',reason:'原图清晰'}])
  assert.equal(result.published,undefined)
  assert.match(result.screen!.problem!,/img-0002/)
  assert.deepEqual(p.list(),before)
  await p.resume()
  const reopened=p.open()
  assert.equal(reopened.model![id].mode,'keep')
  assert.deepEqual(reopened.screen!.results,result.screen!.results)
  const fixed=p.run({kind:'mark',id:'img-0002',token:reopened.token,choice:{mode:'omit'}})
  const published=p.run({kind:'publish',token:fixed.token})
  assert.ok(published.published!.file)
  assert.equal(published.screen!.problem,undefined)
  assert.equal(readFileSync(p.source,'utf8'),p.original)
})

test('cancelling another pass reopens the completed snapshot, even after restart and with revised human choices',async t=>{
  const p=await setup(t),start=p.start(),ids=start.screen!.ids
  const initial=p.send(start,examples(ids))
  const kept=p.run({kind:'mark',id:ids[0],choice:{mode:'keep'},token:initial.token})
  const again=p.start(kept)
  assert.notEqual(again.screen!.requestId,initial.screen!.requestId)
  await p.resume()
  const cancel=p.run({kind:'cancelScreen',token:p.open().token})
  assert.deepEqual(cancel.screen,initial.screen)
  assert.deepEqual(cancel.choices,kept.choices)
  assert.deepEqual(cancel.model,kept.model)
  assert.deepEqual(cancel.progress,kept.progress)
  assert.throws(()=>p.send(again,examples(ids).slice(5)),/已变化/)
  assert.deepEqual(p.open().screen,initial.screen)
  const copy=p.run({kind:'publish',token:cancel.token})
  assert.deepEqual(json(join(p.cwd,copy.published!.directory,'初筛记录.json')).items,examples(ids))
})

test('cancelling a rerun also restores a classification-only snapshot without converting it to decisions',async t=>{
  const p=await setup(t),start=p.start()
  const labels=p.send(start,examples(start.screen!.ids).map(({id,kind,reason})=>({id,kind,reason})))
  assert.ok(labels.screen!.results)
  const again=p.start(labels)
  await p.resume()
  const cancel=p.run({kind:'cancelScreen',token:again.token})
  assert.deepEqual(cancel.screen,labels.screen)
  assert.equal(cancel.model,undefined)
  assert.deepEqual(cancel.choices,{})
  assert.equal(cancel.published,undefined)
})

test('legitimate inequalities survive the markup check but markup in a transcription does not',async t=>{
  const p=await setup(t,[main,image(1),image(2),image(3)]),start=p.start(),ids=start.screen!.ids
  const result=p.send(start,[
    {kind:'formula',expression:'a<b, c>d'},
    {kind:'formula',expression:'0 < x < 1, y > 0'},
    {kind:'text',content:'<span style="display:none">小字</span>'},
  ].map((value,i)=>({id:ids[i],reason:'原页清晰',action:'restore',...value})))
  assert.deepEqual(Object.keys(result.screen!.issues!),[ids[2]])
  const draft=readFileSync(join(p.cwd,result.published!.file!.path),'utf8')
  assert.ok(draft.includes('a<b, c>d')&&draft.includes('0 < x < 1, y > 0'))
  assert.doesNotMatch(draft,/span style/)
})

test('a recovered legacy task stays label-only if the files later claim first-pass support',async t=>{
  const p=await setup(t),first=p.start(),order=first.screen!
  const stopped=p.run({kind:'cancelScreen',token:first.token})
  const old='11111111-1111-4111-8111-111111111111',dir=join(p.chat,'图文初筛-'+old.replaceAll('-','').slice(0,16))
  mkdirSync(dir)
  const {workflow,...legacy}=json(join(p.cwd,order.directory,'初筛任务.json'))
  const items=examples(order.ids)
  legacy.request_id=old
  const task=join(dir,'初筛任务.json'),reply=join(dir,'初筛答复.json')
  writeFileSync(task,JSON.stringify(legacy,null,2)+'\n')
  writeFileSync(reply,JSON.stringify({request_id:old,items:items.map(({id,kind,reason})=>({id,kind,reason}))}))
  const key=p.open().screenArchives![0].key
  const labels=p.run({kind:'recoverScreen',token:stopped.token,key,requestId:old})
  assert.equal(labels.published,undefined)
  assert.equal(labels.screen!.firstPass,undefined)
  const again=p.start(labels)
  const {items:tasks,...base}=legacy
  writeFileSync(task,JSON.stringify({...base,workflow,items:tasks},null,2)+'\n')
  writeFileSync(reply,JSON.stringify({request_id:old,items}))
  assert.equal(p.open().screenArchives,undefined)
  assert.throws(()=>p.run({kind:'recoverScreen',token:again.token,requestId:old,key}),/已变化/)
  assert.deepEqual(p.open().choices,{})
  assert.equal(p.open().published,undefined)
})

test('a newly saved reading position without selections survives a reply received in another window',async t=>{
  const p=await setup(t),sent=p.start(),other=p.open(),ids=sent.screen!.ids
  const view={page:0,anchor:ids[6],query:'海港',filter:'image' as const,suspects:true,compare:false}
  p.save(other,{put:[],remove:[],view,imageNote:'',formulaNote:''})
  const received=p.send(sent,examples(ids))
  assert.deepEqual(received.progress!.view,view)
  assert.equal(received.progress!.items.length,1)
  assert.deepEqual(p.open().progress,received.progress)
})

test('rerunning the model replaces untouched redraw notes but keeps an edited selection',async t=>{
  const p=await setup(t),start=p.start(),ids=start.screen!.ids
  const redraw=examples(ids)
  redraw[6]={...redraw[5],id:ids[6]}
  const first=p.send(start,redraw),progress=first.progress!
  p.save(first,{stamp:progress.stamp,view:progress.view,imageNote:'',formulaNote:'',remove:[],
    put:[{id:ids[6],note:'请按原图重绘',mode:'redraw'}]})
  await p.resume()
  const second=p.start()
  const result=p.send(second,second.screen!.ids.map(id=>({id,kind:'image',action:'keep',reason:'清晰无字的示意图'})))
  assert.equal(result.model![ids[5]]?.mode,'keep')
  assert.equal(result.model![ids[6]],undefined)
  assert.deepEqual(result.progress!.items,[{id:ids[6],note:'请按原图重绘',mode:'redraw'}])
  assert.ok(result.published?.file)
})

test('a complex caption holds just its own item for review, with the rest of the draft ready',async t=>{
  const p=await setup(t,[main,{...image(1),caption:'潮位',image_caption:'上游观测点'},image(2)])
  const start=p.start(),[a,b]=start.screen!.ids
  const state=p.send(start,[{id:a,kind:'decoration',action:'omit',reason:'页眉'},
    {id:b,kind:'formula',action:'restore',reason:'等式',expression:'x=1'}])
  assert.equal(state.model![a],undefined)
  assert.match(state.screen!.issues![a],/图注/)
  assert.equal(state.model![b].mode,'restore')
  assert.equal(state.screen!.problem,undefined)
  const draft=readFileSync(join(p.cwd,state.published!.file!.path),'utf8')
  assert.ok(draft.includes('上游观测点')&&draft.includes('潮位')&&draft.includes('x=1'))
})

test('only a rewritten styled caption needs review and the original styled runs survive an unchanged caption',async t=>{
  const inline=[{text:'Tide '},{text:'level',styles:['italic']}]
  const p=await setup(t,[main,{...image(1),inline},{...image(2),inline},image(3)])
  const start=p.start(),[a,b,c]=start.screen!.ids
  const content={kind:'text',action:'restore',reason:'独立文字',content:'观测记录'}
  const state=p.send(start,[{id:a,...content,caption:'潮位'},{id:b,...content},
    {id:c,kind:'formula',action:'restore',reason:'等式',expression:'h=2'}])
  assert.equal(state.screen!.problem,undefined)
  assert.match(state.screen!.issues![a],/图注/)
  assert.equal(state.model![a],undefined)
  assert.equal(state.model![b].mode,'restore')
  assert.equal(state.model![c].mode,'restore')
  const blocks=json(join(p.cwd,state.published!.file!.path)).chapters[0].blocks
  assert.equal(blocks[1].kind,'image')
  assert.deepEqual(blocks[1].inline,inline)
  assert.equal(blocks[2].inline[0].text,'观测记录')
  assert.deepEqual(blocks[3].inline,inline)
  assert.equal(blocks[4].inline[0].text,'$$h=2$$')
})

test('a tightly encoded snapshot remains reusable after the model result is overridden',async t=>{
  const p=await setup(t,[main,image(1)]),start=p.start(),id=start.screen!.ids[0]
  const items=[{id,kind:'table',action:'restore',reason:'时刻表',header:false,rows:[['一','二'],['三','四']]}]
  const result=p.send(start,items)
  const edited=p.run({kind:'mark',id,token:result.token,choice:{mode:'keep'}})
  const updated=p.run({kind:'publish',token:edited.token})
  const expected=JSON.stringify({request_id:start.screen!.requestId,items})
  for(const state of [result,updated]){
    const snapshot=readFileSync(join(p.cwd,state.published!.directory,'初筛记录.json'),'utf8')
    assert.ok(Buffer.byteLength(snapshot)<=Buffer.byteLength(expected))
    assert.deepEqual(JSON.parse(snapshot),JSON.parse(expected))
  }
})

const scanned={kind:'formula',page:3,asset:{path:'media/scan.png',candidate_tex:'z_1',tex_verified:false}}
const equation=(text:string,page=4)=>({kind:'formula',page,inline:[{text:'\\['+text+'\\]'}]})
const checked=(id:string)=>({id,kind:'formula',action:'keep',reason:'已核对原页、渲染和上下文，符号相符。'})

test('a parent image cannot suppress or replace a caption formula, regardless of the independent formula vote',async t=>{
  const inline=[{text:'参数 $x+1$'}]
  const p=await setup(t,[main,{...image(1),inline},{...image(2),inline},{...image(3),inline},
    {...image(4),image_caption:'范围 \\(n\\)'},{...image(5),inline:[{text:'https://example.invalid'},{text:'$u$'}]},image(6)])
  const sent=p.start(),[a,x,b,y,c,z,d,e,u,f]=sent.screen!.ids
  const omit={kind:'decoration',action:'omit',reason:'误判为装饰'}
  const restore={kind:'text',action:'restore',reason:'误判为独立文字',content:'参数。'}
  const state=p.send(sent,[{id:a,...omit},{id:x,kind:'formula',action:'review',issue:'error',reason:'应为 x-1'},
    {id:b,...restore,caption:'参数 $x+2$'},checked(y),{id:c,...restore},checked(z),{id:d,...omit},{id:e,...omit},checked(u),
    {id:f,kind:'formula',action:'restore',reason:'独立等式',expression:'h=2'}])
  assert.equal(state.screen!.problem,undefined)
  for(const id of [a,b,c,d,e]){
    assert.equal(state.model![id],undefined)
    assert.match(state.screen!.issues![id],/图注.*公式/)
  }
  assert.equal(state.model![x],undefined)
  for(const id of [y,z,u])assert.equal(state.model![id].mode,'keep')
  const blocks=json(join(p.cwd,state.published!.file!.path)).chapters[0].blocks
  for(const block of blocks.slice(1,4))assert.deepEqual(block.inline,inline)
  assert.equal(blocks[4].image_caption,'范围 \\(n\\)')
  assert.equal(blocks[5].inline[1].text,'$u$')
  assert.equal(blocks[6].inline[0].text,'$$h=2$$')
  assert.equal(readFileSync(p.source,'utf8'),p.original)
})

test('earlier image-only model decisions cannot erase formulas when rescreening or exporting a fresh copy',async t=>{
  for(const rescreen of [true,false]){
    const p=await setup(t,[main,...[1,2,3].map(n=>({...image(n),inline:[{text:'参数 $x+'+n+'$'}]})),image(4)])
    const [a,x,b,y,c,z,d]=p.open().rows.map(r=>r.id)
    const previous=p.run({kind:'mark',token:p.open().token,id:c,choice:{mode:'keep'}})
    const db=new DatabaseSync(join(p.cwd,'..','store','publication.sqlite'))
    try{
      // Seed the effective decisions of a completed v1 round. These images
      // will be absent from the next task, but their children will be present.
      const state=JSON.parse(String(db.prepare('SELECT state FROM visual_reviews').get()!.state))
      const requestId='88888888-1111-4111-8111-111111111111',reason='旧版初筛'
      state.model={
        [a]:{requestId,reason,kind:'decoration',mode:'omit'},
        [b]:{requestId,reason,kind:'text',mode:'restore',candidate:{kind:'text',reason,content:'转写。',caption:'参数 $x+9$'}},
        [d]:{requestId,reason,kind:'decoration',mode:'omit'},
      }
      db.prepare('UPDATE visual_reviews SET state=?').run(JSON.stringify(state))
    }finally{db.close()}
    const before=p.open()
    assert.equal(before.model![a].mode,'omit')
    const publish=()=>{
      if(!rescreen)return p.run({kind:'publish',token:before.token})
      const sent=p.start(before)
      assert.deepEqual(sent.screen!.ids,[x,y,z])
      return p.send(sent,[{id:x,kind:'formula',action:'review',issue:'error',reason:'原页缺项'},checked(y),checked(z)])
    }
    const result=publish()
    assert.equal(result.screen?.problem,undefined)
    if(rescreen)for(const id of [a,b])assert.match(result.screen!.issues![id],/图注.*公式/)
    assert.deepEqual(result.choices,previous.choices)
    const blocks=json(join(p.cwd,result.published!.file!.path)).chapters[0].blocks
    assert.equal(blocks.length,4)
    for(const n of [1,2,3])assert.equal(blocks[n].inline[0].text,'参数 $x+'+n+'$')
    await p.resume()
    const again=p.open()
    assert.equal(again.model![a],undefined)
    assert.equal(again.model![b],undefined)
    assert.equal(again.model![d].mode,'omit')
    assert.deepEqual(again.choices,previous.choices)
    assert.equal(readFileSync(p.source,'utf8'),p.original)
  }
})

test('image-only Markdown screens protect formulas in alt text and titles without changing v1 task IDs',async t=>{
  const p=await setup(t,'![参数 $x$](media/scan.png "描述")\n\n![说明](media/scan.png "值 $y$")\n\n![字形](media/scan.png)')
  const sent=p.start(),[a,b,c]=sent.screen!.ids
  assert.equal(sent.screen!.workflow,'draft-v1')
  const restore={kind:'text',action:'restore',reason:'可读字形',content:'潮'}
  const state=p.send(sent,[{id:a,...restore},{id:b,kind:'decoration',action:'omit',reason:'页饰'},{id:c,...restore}])
  assert.equal(state.screen!.problem,undefined)
  for(const id of [a,b])assert.match(state.screen!.issues![id],/图注.*公式/)
  const copy=readFileSync(join(p.cwd,state.published!.file!.path),'utf8')
  assert.ok(copy.includes('参数 $x$')&&copy.includes('值 $y$')&&copy.includes('潮'))
})

test('first pass checks native scan crops, digital inline and display formulas separately from pictures',async t=>{
  const p=await setup(t,[main,image(1),scanned,{kind:'paragraph',page:3,inline:[{text:'令 $v_i$ 表示流速。'}]},equation('1+1=3'),equation('u^x')])
  const sent=p.start(),order=sent.screen!
  const [img,scan,inline,error,maybe]=order.ids
  assert.deepEqual(order.ids,sent.rows.map(r=>r.id))
  const root=join(p.cwd,order.directory)
  const task=json(join(root,'初筛任务.json'))
  assert.equal(task.workflow,'draft-v2')
  assert.deepEqual(task.items.map((r:any)=>r.kind),['image','formula','formula','formula','formula'])
  assert.equal(task.items[1].page,3)
  assert.equal(task.items[1].quote,'z_1')
  assert.equal(task.items[1].syntax,'tex')
  assert.match(task.items[1].original,/scan\.png$/)
  assert.equal(task.items[1].original_sha256,task.items[0].original_sha256)
  assert.match(task.items[1].reason,/OCR/)
  assert.equal(task.items[2].display,false)
  assert.equal(task.items[2].original,undefined)
  assert.match(task.items[2].context,/流速/)
  assert.equal(task.items[3].display,true)
  for(const word of ['扫描','电子版','行内','原页','上下文','上下标','内容错误','无需原书 TeX','quote 为空','formula + keep','formula + review'])assert.ok(order.prompt.includes(word),word)
  const schema=json(join(root,'初筛答复.schema.json'))
  assert.equal(schema.properties.items.minItems,5)
  assert.equal(schema.properties.items.maxItems,5)
  const results=[
    {id:img,kind:'formula',action:'restore',expression:'x',reason:'误切为图的公式'},
    checked(scan),checked(inline),
    {id:error,kind:'formula',action:'review',issue:'error',reason:'原页为 2，识别结果为 3。'},
    {id:maybe,kind:'formula',action:'review',issue:'uncertain',reason:'指数模糊。'},
  ]
  const after=p.send(sent,[...results].reverse())
  assert.deepEqual(after.choices,{})
  assert.deepEqual(Object.keys(after.model!),[img,scan,inline])
  assert.equal(after.model![img].mode,'restore')
  assert.equal(after.model![scan].mode,'keep')
  assert.equal(after.progress!.view.filter,'screenPending')
  assert.deepEqual(after.progress!.items,[])
  const out=join(p.cwd,after.published!.directory)
  assert.deepEqual(json(join(out,'初筛记录.json')).items,results)
  const blocks=json(join(out,'book.json')).chapters[0].blocks
  assert.equal(blocks[2].asset.candidate_tex,'z_1')
  assert.equal(blocks[2].asset.tex_verified,false)
  assert.equal(blocks[4].inline[0].text,'\\[1+1=3\\]')
  assert.equal(readFileSync(p.source,'utf8'),p.original)
  await p.resume()
  const resume=p.open()
  assert.deepEqual(resume.model,after.model)
  const undo=p.run({kind:'mark',token:resume.token,id:scan,choice:null})
  const vote=p.run({kind:'mark',token:undo.token,id:maybe,choice:{mode:'keep'}})
  assert.deepEqual(p.start(vote).screen!.ids,[scan,error])
})

test('a formula cannot be removed, altered or mixed with an image action even in a manual answer',async t=>{
  const p=await setup(t,[main,equation('y'),image(1)])
  const sent=p.start(),order=sent.screen!
  const [eq,img]=order.ids
  assert.equal(order.ids.length,2)
  const accepted={id:img,kind:'image',action:'keep',reason:'照片'}
  const read=(...items:unknown[])=>p.run({kind:'readScreen',token:sent.token,reply:JSON.stringify({request_id:order.requestId,items})})
  for(const fields of [{action:'omit',kind:'decoration'},{kind:'image'},{action:'redraw',kind:'image',note:'重绘'},
    {action:'restore',expression:'z'},{action:'review',issue:'delete'},{expression:'z'},{approve:true},{issue:'error'}]){
    assert.throws(()=>read({...checked(eq),...fields},accepted),/初筛/)
  }
  assert.throws(()=>read(checked(eq),checked(img)),/初筛/)
  assert.throws(()=>read({id:eq,kind:'decoration',reason:'误判'},{id:img,kind:'image',reason:'图片'}),/初筛/)
  assert.throws(()=>read(checked(eq)),/初筛/)
  assert.deepEqual(p.open().token,sent.token)
  const saved=read({id:eq,kind:'formula',action:'review',issue:'suspect',reason:'符号与上文不一致'},accepted)
  assert.deepEqual(Object.keys(saved.model!),[img])
  assert.deepEqual(saved.choices,{})
})

test('formula-only screening keeps unrenderable, empty or conflicted entries and human notes in the queue',async t=>{
  const p=await setup(t,[main,equation('y'),equation('\\notARealMathCommand{1}'),
    {kind:'formula',page:7,asset:{path:'media/scan.png'}},{...scanned,inline:[{text:'different'}]},equation('a+b'),equation('b+c')])
  const sent=p.start(),order=sent.screen!
  assert.equal(order.ids.length,6)
  assert.doesNotMatch(order.prompt,/image \+ redraw|decoration \+ omit/)
  const schema=JSON.stringify(json(join(p.cwd,order.directory,'初筛答复.schema.json')))
  assert.doesNotMatch(schema,/"(?:omit|redraw|restore)"/)
  const [valid,broken,empty,conflict,noted,manual]=order.ids
  const view={page:0,filter:'formula' as const,query:'',suspects:false,compare:false}
  p.save(sent,{view,put:[{id:noted,note:'核对下标',mode:'redraw'}],remove:[],imageNote:'',formulaNote:''})
  const voted=p.run({kind:'mark',token:sent.token,id:manual,choice:{mode:'edit',expression:'c+b',syntax:'tex'}})
  const after=p.send(voted,order.ids.map(checked))
  assert.deepEqual(Object.keys(after.model!),[valid])
  assert.deepEqual(Object.keys(after.screen!.issues!),[broken,empty,conflict])
  assert.deepEqual(after.choices,voted.choices)
  assert.equal(after.progress!.items[0].note,'核对下标')
  assert.equal(after.progress!.view.filter,'formula')
  assert.equal(readFileSync(p.source,'utf8'),p.original)
})

test('a full formula-only Markdown order can be recovered, with no 200-item boundary or rewriting',async t=>{
  const text=Array.from({length:501},(_,i)=>'流速 $v_{'+i+'}$。').join('\n\n')
  const p=await setup(t,text),sent=p.start(),order=sent.screen!
  assert.equal(order.ids.length,501)
  const stop=p.run({kind:'cancelScreen',token:sent.token})
  const items=order.ids.map(checked)
  writeFileSync(join(p.cwd,order.directory,'初筛答复.json'),JSON.stringify({request_id:order.requestId,items}))
  const archive=p.open().screenArchives![0]
  assert.equal(archive.count,501)
  const after=p.run({kind:'recoverScreen',token:stop.token,key:archive.key})
  assert.equal(Object.keys(after.model!).length,501)
  assert.equal(readFileSync(p.source,'utf8'),text)
  assert.equal(readFileSync(join(p.cwd,after.published!.file!.path),'utf8'),text)
  assert.throws(()=>p.start(after),/没有可初筛/)
})

test('mixed checklist IDs are bound by the source types, not prefixes, and stale crops fail closed',async t=>{
  const p=await project(t),dir=join(p.chat,'规格检查'),evidence=join(dir,'证据')
  mkdirSync(evidence,{recursive:true})
  const crop=join(evidence,'eq-picture.png')
  writeFileSync(crop,png)
  const list={inventory:'all',items:[
    {id:'img-equation',kind:'formula',page:2,quote:'x+1',display:false,reason:'检查符号'},
    {id:'eq-picture',kind:'image',page:3,display:true,reason:'插图'},
  ]}
  writeFileSync(join(dir,'核查清单.json'),JSON.stringify(list))
  const key=p.send({command:'visual_sources'}).items.find(i=>i.group==='issues')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const start=run({kind:'screen',token:run({kind:'open'}).token}),order=start.screen!
  const keep={id:'eq-picture',kind:'image',action:'keep',reason:'原图清晰'}
  const read=(items:unknown[])=>run({kind:'readScreen',token:start.token,reply:JSON.stringify({request_id:order.requestId,items})})
  assert.throws(()=>read([checked('eq-picture'),{...keep,id:'img-equation'}]),/初筛/)
  const valid=[checked('img-equation'),keep]
  writeFileSync(crop,Buffer.concat([png,Buffer.from('changed')]))
  assert.throws(()=>read(valid),/变化|重新|刷新/)
  writeFileSync(crop,png)
  const result=read(valid)
  assert.equal(result.model!['img-equation'].kind,'formula')
  assert.equal(result.model!['eq-picture'].kind,'image')
  assert.equal(result.published!.file,undefined)
  assert.deepEqual(json(join(dir,'核查清单.json')),list)
})

test('a v1 order from a mixed book remains image-only after an upgrade',async t=>{
  const p=await setup(t,[main,image(1),equation('x')])
  const sent=p.start(),order=sent.screen!,old='88888888-1111-4111-8111-111111111111'
  const stop=p.run({kind:'cancelScreen',token:sent.token})
  const task=json(join(p.cwd,order.directory,'初筛任务.json'))
  const {kind,...imageOnly}=task.items[0]
  const dir=join(p.chat,'图文初筛-'+old.replaceAll('-','').slice(0,16))
  mkdirSync(dir)
  writeFileSync(join(dir,'初筛任务.json'),JSON.stringify({...task,request_id:old,workflow:'draft-v1',items:[imageOnly]},null,2)+'\n')
  writeFileSync(join(dir,'初筛答复.json'),JSON.stringify({request_id:old,items:[{id:imageOnly.id,kind:'image',action:'keep',reason:'已核对照片'}]}))
  const archive=p.open().screenArchives![0]
  assert.equal(archive.count,1)
  const after=p.run({kind:'recoverScreen',token:stop.token,key:archive.key})
  assert.deepEqual(Object.keys(after.model!),[imageOnly.id])
  assert.deepEqual(p.start(after).screen!.ids,[sent.rows[1].id])
})
