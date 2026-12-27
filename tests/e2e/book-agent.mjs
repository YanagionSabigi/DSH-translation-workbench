// Exercise the installed DSH web profile, native agent loop and DeepSeek adapter.
// Offline uses a synthetic SSE provider. Only --live authorizes paid requests.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {withWeb,entry,evidence} from './host/harness.mjs'
import {prepare} from '../../tools/dev-host/start.mjs'
import {bundle,root} from '../../tools/dev-host/build.mjs'

const mode=process.argv[2]
const recover=mode==='--resume-trial'
const rejected=mode==='--offline-recovery'
const cutoff=mode==='--offline-cutoff'
const reflow=mode==='--offline-reflow'
if(recover?!/^skill-[a-f0-9-]{36}$/.test(process.argv[3])||process.argv.length!==4:
  process.argv.length!==3||!['--live','--offline','--offline-recovery','--offline-cutoff','--offline-reflow'].includes(mode))throw Error('Specify probe mode')
const live=mode==='--live'||recover
if(!live)process.env.DEEPSEEK_API_KEY='local-sse-placeholder'
if(live&&!process.env.DEEPSEEK_API_KEY?.trim())throw Error('Live profile not configured')
delete process.env.WORKBENCH_TEST_EVIDENCE
const testId=recover?process.argv[3]:'skill-'+randomUUID()
const dir=join(root,'.local','e2e',testId)
const out=join(evidence,testId)
mkdirSync(out,{recursive:true})
console.log('Isolated DSH',testId)
const meter=join(dir,'sandbox','requests.jsonl')
async function startHost(options){
  const {cwd,args,env,output}=prepare(options)
  if(!recover)writeFileSync(meter,'',{flag:'wx'})
  else{
    // Continue exactly one previously interrupted extraction in the same
    // isolated profile. Never reset the meter or resubmit extraction.
    const logs=trace()
    assert.ok(logs.length>0&&logs.length<=8&&logs.every(l=>l.role==='extract'&&l.live&&l.valid))
    assert.equal(new Set(logs.map(l=>l.session)).size,1)
    const [book]=query('SELECT payload FROM flow_projects')
    assert.equal(book.details.title,'Orchard Light')
    assert.equal(book.run.scope.role,'extract')
    assert.equal(book.run.status,'failed')
    assert.equal(book.terms.length,0)
    const [units]=query('SELECT units AS payload FROM flow_projects')
    assert.deepEqual(units.map(u=>u.source),[manuscript.metadata.title,...manuscript.chapters[0].blocks.map(b=>b.inline[0].text)])
  }
  env.FLOW_PROBE_REJECT=rejected?'1':'0'
  env.FLOW_PROBE_CUTOFF=cutoff?'1':'0'
  await bundle(output)
  env.FLOW_PROBE=live?'capped-live':'offline'
  const preload=new URL('./host/book-meter.mjs',import.meta.url).href
  return spawn(process.execPath,['--import',preload,...args],{env,cwd,windowsHide:true,stdio:options.stdio})
}
function trace(){
  return readFileSync(meter,'utf8').split('\n').filter(Boolean).map(s=>JSON.parse(s))
}
function query(sql){
  const db=new DatabaseSync(join(dir,'publication','live','publication.sqlite'),{readOnly:true})
  try{return db.prepare(sql).all().map(r=>JSON.parse(r.payload))}finally{db.close()}
}
const paragraph=(page,text)=>({kind:'paragraph',page,inline:[{text}]})
const manuscript={metadata:{title:'Orchard Light'},chapters:[
  {id:'a',title:'Orchard Light',first_page:1,blocks:[
    paragraph(1,'Before the walk, the path was empty.'),
    paragraph(2,'At dusk Mira set the telescope by the orchard gate.'),
    paragraph(2,'Through the telescope she saw a crescent moon rise above the pear tree.'),
    paragraph(3,'The following morning the path was wet.')
  ]}]}
try{
  await withWeb({port:17421,live:true,testId,startHost},async page=>{
    page.on('pageerror',e=>console.log('client error',e.name,e.message.slice(0,130)))
    const app=page.locator('.dwt:visible')
    const button=name=>app.getByRole('button',{name,exact:true})
    const shot=name=>app.screenshot({path:join(out,name+'.png')})
    const ready=async name=>{
      const next=button(name),issue=app.locator('[role="alert"]:visible')
      try{await next.or(issue).first().waitFor({timeout:live?360000:16000})}
      catch(error){
        if(!live){
          await page.screenshot({path:join(out,'timeout.png')})
          console.log('app state',await app.allInnerTexts().then(v=>v.join(',').slice(0,400)))
        }
        throw error
      }
      if(await issue.count())throw Error((await issue.first().innerText()).slice(0,200))
    }
    await entry(page).click()
    await app.locator('.q-space').getByText('default-workspace',{exact:true}).waitFor()
    await app.locator('.q-space').getByText(/DSH Agent · deepseek-flash · API\b/).waitFor()
    const interrupted=rejected||recover
    if(!live)writeFileSync(join(dir,'sandbox','deepseek-harness','default-workspace','AGENTS.md'),
      'OUTSIDE_WORKBENCH_SENTINEL',{flag:'wx'})
    if(reflow){
      assert.ok(!live)
      const copy=structuredClone(manuscript)
      copy.chapters[0].blocks=[
        paragraph(1,'傍晚，米拉把望远镜放在果园门口。'),
        {...paragraph(1,'OUTSIDE_WORKBENCH_SENTINEL'),kind:'verse'},
        paragraph(2,'新月从梨树梢升起。'),
      ]
      await button('仅排版').click()
      await app.getByLabel('文字稿或缓存文件').setInputFiles({name:'book.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(copy))})
      await ready('输出为 EPUB')
      assert.equal(trace().length,0)
      await button('输出为 EPUB').click()
      await ready('下载 EPUB')
      const [file]=await Promise.all([page.waitForEvent('download'),button('下载 EPUB').click()])
      await file.saveAs(join(out,'reflow.epub'))
      await button('输出为 LaTeX').click()
      await ready('下载 LaTeX')
      await app.getByText(/沿用上次方案/).waitFor()
      const jobs=query('SELECT payload FROM design_jobs ORDER BY rowid')
      assert.deepEqual(jobs.map(job=>job.state),['done','done'])
      assert.equal(jobs[0].ai.agent.skill,'pdf-to-epub')
      assert.equal(jobs[0].ai.agent.reads,1)
      assert.equal(jobs[1].ai.reused,jobs[0].id)
      assert.deepEqual(trace().map(r=>[r.role,r.step,r.valid,r.live]),[['layout',1,true,false],['layout',2,true,false]])
      assert.ok(trace()[1].skill)
      await shot('reflow')
      return
    }
    if(recover){
      await app.locator('.flow-recents button').filter({hasText:'Orchard Light'}).first().click()
    }else{
      await button('快速翻译').click()
      await button('导入已有文件').click()
      await app.getByLabel('文字稿或缓存文件').setInputFiles({name:'book.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(manuscript))})
      await ready('生成术语表')
      assert.equal(trace().length,0)
      await button('生成术语表').click()
    }
    if(interrupted){
      await button('继续生成词表').waitFor()
      const calls=trace().length
      if(rejected){
        assert.match(await app.innerText(),/拒绝了请求/)
        assert.doesNotMatch(await app.innerText(),/再次计费/)
      }
      await button('审阅术语表').click()
      await button('新增词条').click()
      await app.getByLabel('原词',{exact:true}).fill('telescope')
      await app.getByLabel('译名',{exact:true}).fill('望远镜')
      await button('采用译名').click()
      await button('保存词条').click()
      await button('新增词条').waitFor()
      await button('返回概览').click()
      await button('直接翻译').waitFor()
      assert.equal(trace().length,calls)
    }else await ready('直接翻译')
    await shot('terms')
    await app.getByText('选页试译',{exact:true}).click()
    await app.getByLabel('起始页').fill('2')
    await app.getByLabel('结束页').fill('2')
    await shot('pages')
    await button('试译并排版').click()
    // Let the preceding extraction alert leave the tree before polling the next operation.
    await button('试译并排版').waitFor({state:'hidden'})
    await ready('下载试译 EPUB')
    await button('继续翻译全书').waitFor()
    const preview=app.frameLocator('iframe[title="试译 EPUB 正文"]')
    await preview.locator('p').first().waitFor()
    assert.equal(await app.locator('.q-index,.q-toc').count(),0)
    const text=await preview.locator('body').innerText()
    assert.match(text,/望远镜/)
    assert.doesNotMatch(text,/the path was|Before the walk|following morning|遗漏其他段/i)
    await shot('result')
    const [download]=await Promise.all([page.waitForEvent('download'),button('下载试译 EPUB').click()])
    await download.saveAs(join(out,'trial.epub'))
    const [book]=query('SELECT payload FROM flow_projects')
    const [job]=query('SELECT payload FROM design_jobs')
    assert.equal(book.run.status,'done')
    assert.equal(job.state,'done')
    assert.equal(job.input.source.purpose,'trial')
    assert.equal(job.ai.agent.skill,'pdf-to-epub')
    assert.equal(book.run.agent.skill,'ainiee-translate')
    assert.ok(job.ai.agent.reads&&book.run.agent.reads)
    const events=query("SELECT payload FROM flow_events WHERE json_extract(payload,'$.event')='DSH Agent'")
    assert.equal(events.length,interrupted?1:cutoff?3:2)
    const traces=events.map(e=>JSON.parse(e.details)).concat(job.ai.agent)
    const [units]=query('SELECT units AS payload FROM flow_projects')
    assert.deepEqual(units.filter(u=>u.initial).map(u=>u.page),[2,2])
    assert.ok(units.filter(u=>u.initial).every(u=>u.target===u.initial&&u.source!==u.target&&/\p{Script=Han}/u.test(u.target)))
    assert.equal(book.readings.length,0)
    const logs=trace()
    assert.ok(logs.length<=12&&logs.every(r=>r.valid&&r.scoped&&r.maxTokens!==6000&&r.live===live))
    assert.deepEqual([...new Set(logs.map(r=>r.role))],['extract','translate','layout'])
    for(const trace of traces){
      const hits=logs.filter(l=>l.session===trace.session)
      assert.ok(hits.some(h=>h.textOnly&&h.skill&&h.toolResults>0))
      assert.equal(trace.requests,hits.length)
      assert.ok(trace.reads>=1&&hits.length>=2)
    }
    if(cutoff){
      const stops=query("SELECT payload FROM flow_events WHERE json_extract(payload,'$.event')='缩小任务范围'")
      assert.equal(stops.length,1)
      assert.deepEqual(logs.map(l=>l.step),[1,2,1,2,1,2,1,2,1,2])
      assert.equal(book.run.total,2)
      assert.ok(units.every(u=>!u.initial||!u.initial.includes('截断')))
      assert.ok(!traces.some(t=>t.session===logs[2].session))
    }else assert.equal(traces.reduce((n,t)=>n+t.requests,0),logs.filter(l=>!interrupted||l.role!=='extract').length)
    if(!live&&!cutoff){
      assert.deepEqual(logs.map(r=>r.step),[1,2,1,2,3,4,1,2])
      assert.equal(book.run.agent.corrections,1)
      assert.equal(book.run.agent.lookups,1)
    }
  })
}finally{
  const logs=trace()
  console.log(JSON.stringify({requests:logs.length,sessions:new Set(logs.map(v=>v.session)).size,
    tools:logs[0]?.names,stages:logs.map(v=>[v.role,v.step,v.valid,v.toolResults])}))
}
