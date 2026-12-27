import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {withWeb} from './host/harness.mjs'

export async function interruptAndRecover({options,read,save,screenshot,openTab}){
  assert.equal(options.live,false)
  const before = read()
  const worker = fork(new URL('./blocked-worker.mjs',import.meta.url),[options.testId],{
    env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH},windowsHide:true,
  })
  const exit = once(worker,'exit')
  let running
  try {
    const signal=AbortSignal.timeout(25000)
    const [{job,receipt}]=await Promise.race([
      once(worker,'message',{signal}),exit.then(()=>{throw Error('T07 worker exited before dispatch')}),
    ])
    running=read()
    assert.equal(job.state,'running')
    assert.equal(job.job_id,receipt.changed_ids[0])
    assert.deepEqual(running.jobs.at(-1),job)
    assert.deepEqual(running.receipts.at(-1),receipt)
  } finally {
    if(worker.exitCode===null && !worker.signalCode) worker.kill()
    await exit
  }
  assert.deepEqual(read(),running)
  await withWeb(options,async page=>{
    await openTab(page)
    const panel=page.locator('.dwt:visible')
    if(!await panel.locator('.flow-settings[open]').count())await panel.locator('.flow-settings > summary').click()
    await panel.getByRole('button',{name:'打开五段样例'}).click()
    await panel.getByText('已中断',{exact:true}).waitFor()
    await panel.getByRole('button',{name:'记录',exact:true}).click()
    await panel.getByText(/EXTERNAL_STATE_UNKNOWN/).waitFor()
    const recovered=read()
    const last=recovered.jobs.at(-1)
    assert.equal(last.state,'interrupted')
    assert.equal(last.error,'EXTERNAL_STATE_UNKNOWN')
    assert.equal(last.epoch,running.jobs.at(-1).epoch+1)
    assert.equal(last.result_id,undefined)
    assert.deepEqual(recovered.jobs.slice(0,-1),before.jobs)
    assert.equal(last.job_id,running.jobs.at(-1).job_id)
    assert.equal(last.request_id,running.jobs.at(-1).request_id)
    assert.deepEqual(recovered.receipts.slice(0,running.receipts.length),running.receipts)
    assert.deepEqual(recovered.decisions,before.decisions)
    assert.deepEqual(recovered.applications,before.applications)
    assert.deepEqual(recovered.segments,before.segments)
    assert.equal(recovered.events.at(-1).action,'recover')
    assert.equal(recovered.events.length,running.events.length+1)
    await screenshot(panel,'recovery')
    save('interruption',{method:'terminated fixture worker after SQLite commit, reopened in DSH',
      priorResults:before.jobs.map(j=>j.result_id),before:before.project_revision,running:running.jobs.at(-1),
      after:last,event:recovered.events.at(-1),receipt:recovered.receipts.at(-1),
      textBefore:before.segments.map(s=>s.target_text),textAfter:recovered.segments.map(s=>s.target_text),
      decisions:recovered.decisions,applications:recovered.applications})
    console.log('T07 worker terminated, actual host restarted, previous decisions retained and external state unknown')
  })
}
