// Opt-in DSH smoke. Uses a new profile and a short original manuscript, never the user's workspace.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {withWeb,entry,evidence} from './host/harness.mjs'
import {root} from '../../tools/dev-host/build.mjs'
import {layoutTask} from '../../packages/core/flow/layout.ts'
import {applyBook} from '../../packages/core/rules/book.ts'

const live=process.argv.length===3&&process.argv[2]==='--live'
const reopen=process.argv[2]==='--reopen'&&process.argv.length===4&&/^desk-live-[a-f0-9-]{36}$/.test(process.argv[3])
if(!live&&!reopen&&process.argv[2]!=='--check')throw Error('Specify --check, --live or --reopen <test ID> explicitly')
if(reopen)delete process.env.DEEPSEEK_API_KEY
else if(!process.env.DEEPSEEK_API_KEY?.trim())throw Error('No API configured for the isolated DSH profile')
delete process.env.WORKBENCH_TEST_EVIDENCE
const testId=reopen?process.argv[3]:'desk-live-'+randomUUID(),options={testId,port:17410,live:true}
const manuscript='Mira set a telescope by the garden gate at dusk.\nThrough the telescope she watched a crescent moon rise over the pear tree.'
const sandbox=join(root,'.local','e2e',testId),out=join(evidence,testId)
mkdirSync(out,{recursive:true})
console.log('DSH',testId)
const dbFile=join(sandbox,'publication','live','publication.sqlite')
function query(sql){
  const db=new DatabaseSync(dbFile,{readOnly:true})
  try{return db.prepare(sql).all()}finally{db.close()}
}
function tasks(){
  const events=query("SELECT payload FROM flow_events WHERE json_extract(payload,'$.event')='模型回传'").map(r=>JSON.parse(r.payload))
  const jobs=query('SELECT payload FROM design_jobs ORDER BY rowid').map(r=>JSON.parse(r.payload))
  return {events,jobs}
}
function confirm(stage){
  const rows=query('SELECT card,payload FROM flow_projects ORDER BY rowid')
  const first=JSON.parse(rows[0].card)
  assert.equal(first.total,3)
  assert.equal(first.mode,'quick')
  const {run}=JSON.parse(rows[0].payload)
  if(!stage){assert.equal(run,undefined);return}
  assert.equal(run.total,1)
  assert.equal(run.status,'done',run.message)
  assert.equal(run.scope.role,stage)
  assert.equal(run.provider,'deepseek-official')
  assert.equal(run.model,'deepseek-flash')
  console.log('TASK',stage,run.model,run.id)
}
function validate(name,format){
  const file=join(out,name)
  const py=String.raw`import sys,zipfile,xml.etree.ElementTree as et
if sys.argv[2]=="pdf":
    import pymupdf
    with pymupdf.open(sys.argv[1]) as pdf:
        assert len(pdf)>0
        print("".join(page.get_text() for page in pdf))
else:
    with zipfile.ZipFile(sys.argv[1]) as z:
        assert z.testzip() is None
        if sys.argv[2]=="tex":
            assert 'main.tex' in z.namelist()
            print(z.read("main.tex").decode("utf8"))
        else:
            assert z.read("mimetype")==b"application/epub+zip"
            print(" ".join("".join(et.fromstring(z.read(n)).itertext()) for n in z.namelist() if n.endswith(".xhtml")))`
  return execFileSync('python',['-E','-P','-B','-X','utf8','-c',py,file,format],{encoding:'utf8'})
}
if(reopen){
  const cache=JSON.parse(readFileSync(join(out,'cache.json'),'utf8'))
  assert.equal(cache.items.slice(1).map(r=>r.source).join('\n'),manuscript)
  assert.ok(readFileSync(join(out,'receipts.json')).length)
}
await withWeb(options,async page=>{
  const app=page.locator('.dwt:visible')
  const button=name=>app.getByRole('button',{name,exact:typeof name==='string'})
  const click=name=>button(name).click()
  const shot=name=>app.screenshot({path:join(out,name+'.png')})
  try{
    await entry(page).click()
    const session=app.locator('.q-space')
    await session.getByText('default-workspace',{exact:true}).waitFor()
    const status=await session.innerText()
    console.log(status.slice(0,130))
    if(reopen){
      const original=tasks()
      // Verify the real stored receipts against a fresh plan without invoking
      // a model, rendering new files, or modifying any saved job.
      for(const {id,input,ai} of original.jobs.filter(j=>j.ai&&!j.ai.reused)){
        const raw=JSON.parse(readFileSync(join(sandbox,'publication','live','studio',id,'source.json'),'utf8'))
        const {book}=applyBook(raw,input.settings.rules)
        const target={provider:'offline-test',model:'not-connected'}
        const plan=layoutTask(book,input,{},target)
        const saved=plan.reuse(ai,id)
        assert.equal(saved?.requestHash,ai.requestHash)
        assert.equal(saved?.model,ai.model)
        assert.equal(saved?.reused,id)
        assert.equal(layoutTask(book,input,{prompt:'Different instructions.'},target).reuse(ai,id),undefined)
      }
      console.log('PASS original layout receipts reusable with a different provider, changed instructions excluded.')
      const open=mode=>app.locator('.flow-recents button').filter({hasText:'Starlight'}).filter({hasText:mode}).click()
      const same=async(name,file)=>{
        const [item]=await Promise.all([page.waitForEvent('download'),click(name)])
        assert.ok(readFileSync(await item.path()).equals(readFileSync(join(out,file))),file)
      }
      await open('仅排版')
      await button('下载 PDF').waitFor()
      await app.locator('.q-receipt > summary').click()
      await shot('reopened-formats')
      await same('下载 EPUB','reflow.epub')
      await same('下载 PDF','reflow.pdf')
      await same('下载 LaTeX','source.zip')
      await app.getByLabel('排版底稿').selectOption('source')
      await button('输出为 EPUB').waitFor()
      assert.equal(await app.locator('.q-receipt').count(),0)
      await app.getByLabel('排版底稿').selectOption('current')
      await button('下载 EPUB').waitFor()
      await click('调整一下排版')
      assert.equal(Number(await app.getByLabel('正文行距').inputValue()),original.jobs[1].ai.layout.leading)
      await click('返回主页')
      await open('快速翻译')
      await button('下载 EPUB').waitFor()
      await shot('reopened-quick')
      await same('下载 EPUB','quick.epub')
      await click('记录')
      await app.getByText(/deepseek-flash · 已完成/).waitFor()
      await shot('reopened-tasks')
      assert.deepEqual(tasks(),original)
      console.log('PASS reopen without credentials, four files byte-identical, correct copy, no extra submissions.')
      return
    }
    await shot('home')
    assert.match(status,/DSH Agent · deepseek-flash · API\b/)
    if(!live){console.log('PASS preflight, no tasks submitted');return}
    const ready=async name=>{
      const next=button(name),problem=app.locator('[role="alert"]:visible')
      await next.or(problem).first().waitFor({timeout:180000})
      if(await problem.count())throw Error((await problem.first().innerText()).slice(0,200))
    }
    const save=async (label,file)=>{
      const [download]=await Promise.all([page.waitForEvent('download'),click(label)])
      await download.saveAs(join(out,file))
    }
    const upload=async (name,buffer)=>{
      await click('导入已有文件')
      await app.getByLabel('文字稿或缓存文件').setInputFiles({name,mimeType:name.endsWith('.txt')?'text/plain':'application/json',buffer})
    }
    // Exactly one short chapter (title + two sentences) fits one model batch.
    // No retry, OCR or chat. Stop at the first error.
    await click('快速翻译')
    await shot('import')
    await upload('Starlight.txt',Buffer.from(manuscript))
    await ready('生成术语表')
    confirm()
    await shot('before')
    console.log('Submitting glossary')
    await click('生成术语表')
    await ready('直接翻译')
    confirm('extract')
    assert.equal(tasks().events.length,1)
    await shot('glossary')
    console.log('Submitting translation + automatic EPUB design')
    await click('直接翻译')
    await ready('下载 EPUB')
    confirm('translate')
    const quick=tasks()
    assert.equal(quick.events.length,2)
    assert.equal(quick.jobs.length,1)
    assert.equal(quick.jobs[0].ai?.model,'deepseek-flash')
    await app.locator('.q-receipt > summary').click()
    await shot('quick')
    await save('下载 EPUB','quick.epub')
    await app.getByText('文件与历史版本',{exact:true}).click()
    await save('下载双语缓存','cache.json')
    const raw=readFileSync(join(out,'cache.json'))
    const cache=JSON.parse(raw.toString('utf8'))
    assert.equal(cache.items.length,3)
    assert.equal(cache.items.slice(1).map(r=>r.source).join('\n'),manuscript)
    for(const item of cache.items.slice(1)){
      assert.match(item.target,/\p{Script=Han}/u)
      assert.equal(item.initial,item.target)
    }
    console.log('Submitting reflow design on saved bilingual cache')
    await click('返回主页')
    await click('仅排版')
    await upload('cache.json',raw)
    await ready('输出为 EPUB')
    await shot('reflow')
    await click('输出为 EPUB')
    await ready('下载 EPUB')
    const reflow=tasks()
    assert.equal(reflow.events.length,2)
    assert.equal(reflow.jobs.length,2)
    assert.ok(reflow.jobs[1].ai&&!reflow.jobs[1].ai.reused)
    await app.locator('.q-receipt > summary').click()
    await shot('designed')
    await save('下载 EPUB','reflow.epub')
    await click('输出为 PDF')
    await ready('下载 PDF')
    await ready('下载 LaTeX')
    await shot('formats')
    await save('下载 PDF','reflow.pdf')
    await save('下载 LaTeX','source.zip')
    const {events,jobs}=tasks()
    assert.equal(events.length,2)
    assert.equal(jobs.length,3)
    assert.equal(jobs[2].ai.reused,jobs[1].id)
    for(const job of jobs){
      assert.equal(job.state,'done',job.error)
      assert.equal(job.ai.provider,'deepseek-official')
      assert.equal(job.ai.model,'deepseek-flash')
      const design=JSON.parse(readFileSync(join(sandbox,'publication','live','studio',job.id,'design.json'),'utf8'))
      for(const [k,v] of Object.entries(job.ai.layout))assert.equal(design.settings.layout[k],v)
    }
    writeFileSync(join(out,'receipts.json'),JSON.stringify({events,outputs:jobs.map(({ai,id,result,input})=>
      ({id,ai,files:result.files,format:input.format,purpose:input.source.purpose}))},null,2))
    await click('返回主页')
    await app.getByText('继续项目',{exact:true}).waitFor()
    await shot('recent')
    for(const [file,format] of [['quick.epub','epub'],['reflow.epub','epub'],['source.zip','tex'],['reflow.pdf','pdf']]){
      const text=validate(file,format).replace(/\s/gu,'')
      for(const item of cache.items.slice(1))assert.ok(text.includes(item.target.replace(/\s/gu,'').slice(0,5)),file+' translated text')
    }
    console.log('PASS 2 text batches + 2 AI layouts + PDF/TeX reuse, verified EPUB, cache, PDF, TeX.')
  }catch(e){
    await shot('stopped').catch(()=>{})
    console.error((await app.innerText().catch(()=>'' )).slice(0,440))
    throw e
  }
})
