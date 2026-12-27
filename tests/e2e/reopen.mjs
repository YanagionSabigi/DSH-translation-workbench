// No model or user profile. This probe uses real DSH and a second launch.
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import * as entry from '../../tools/dev-host/start.mjs'
import {openSidebar,entry as tab} from './host/harness.mjs'

const port=17429,testId='reopen-'+randomUUID()
const options={port,testId,live:false,openBrowser:false,stdio:['ignore','pipe','pipe']}
const launch=entry.startOrReopen
async function close(child){
  if(child&&child.exitCode===null&&child.signalCode===null){
    const done=once(child,'exit')
    child.kill()
    await done
  }
}
async function waitUrl(child){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('isolated host not ready')),60000)
    let tail=''
    function read(data){
      tail=(tail+data).slice(-8192)
      const url=tail.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]+(?=\s)/)?.[0]
      if(url&&new URL(url).port===String(port)){clearTimeout(timer);resolve(url)}
    }
    child.stdout.on('data',read)
    child.stderr.on('data',read)
    child.once('exit',()=>{clearTimeout(timer);reject(Error('isolated host closed early'))})
  })
}
let child,browser
try{
  console.log('Launch',testId)
  child=await launch(options)
  const url=await waitUrl(child)
  browser=await chromium.launch({headless:true})
  const context=await browser.newContext()
  const page=await context.newPage()
  await openSidebar(page,url)
  await tab(page).click()
  await page.locator('.dwt:visible .flow-mode').first().waitFor()
  await page.close()
  const calls=[]
  const duplicate=await launch({...options,openBrowser:true},async target=>calls.push(target))
  assert.equal(duplicate,null)
  assert.deepEqual(calls,['http://127.0.0.1:'+port+'/'])
  assert.equal(child.exitCode,null)
  await assert.rejects(()=>launch(options),{code:'WORKBENCH_BUSY'})
  const second=await promisify(execFile)(process.execPath,['--input-type=module','-e',[
    "import {startOrReopen} from './tools/dev-host/start.mjs'",
    "const [testId,port]=process.argv.slice(1)",
    "const child=await startOrReopen({testId,port:Number(port),openBrowser:true},target=>console.log(target))",
    "if(child){child.kill();process.exitCode=1}",
  ].join('\n'),testId,String(port)],{windowsHide:true,timeout:16000})
  assert.equal(second.stdout.trim(),calls[0])
  console.log('Second launch reused the matching host after closing the tab')
  const next=await context.newPage()
  next.setDefaultTimeout(18000)
  await openSidebar(next,calls[0])
  // DSH may restore the active sidebar tab automatically in the same browser.
  const workbench=next.locator('.dwt:visible .flow-mode').first()
  await tab(next).or(workbench).first().waitFor()
  if(!await workbench.isVisible())await tab(next).click()
  await workbench.waitFor()
  await assert.rejects(()=>launch({...options,live:true,openBrowser:true},async()=>calls.push('wrong mode')),/演示|模式/)
  await assert.rejects(()=>launch({...options,port:port+1,openBrowser:true},async()=>calls.push('wrong port')),/端口/)
  assert.equal(calls.length,1)
  console.log('Reopened sidebar with the original browser session. Other profiles and ports were not reopened.')
  await close(child)
  child=await launch(options)
  await waitUrl(child)
  console.log('Lock released and new host started on same port')
  const batch=readFileSync(new URL('../../start-flow.cmd',import.meta.url))
  assert.ok(batch.every(b=>b<128),'Windows entry must leave Chinese text to Node')
  assert.ok(batch.includes(Buffer.from('\r\n')))
}finally{
  if(browser)await browser.close()
  await close(child)
}
