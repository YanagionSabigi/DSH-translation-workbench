import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {once} from 'node:events'

// On Windows the OS may tear down the entire process tree immediately. Also
// check EOF in a surviving interpreter to exercise the cooperative path.
for(const hard of [false,true]) test(hard?'Worker stops on abrupt host exit':'A disconnected host signals the OCR cancellation event',async t=>{
  const tmp=resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  const dir=mkdtempSync(join(tmp,'pipe-test-'))
  const stub=join(dir,'wait.py')
  const src=JSON.stringify(resolve('workers'))
  writeFileSync(stub,[
    'import os,sys',
    'from pathlib import Path',
    'sys.path.insert(0,'+src+')',
    'from pdf_epub import watch_host',
    'assert "--watch-host" in sys.argv',
    'status=watch_host()',
    'Path("ready").write_text(str(os.getpid()))',
    'lost=status.wait(12)',
    'Path("stopped").write_text(str(lost))',
  ].join('\n'))
  const launcher=[
    'import {runPdfWorker} from "./packages/core/pdf-process.ts"',
    'const task=runPdfWorker('+JSON.stringify(stub)+','+JSON.stringify(dir)+',undefined,()=>{})',
    'await task.completion',
  ].join('\n')
  const host=hard?spawn(process.execPath,['--input-type=module','-e',launcher],{windowsHide:true,stdio:'ignore'}):
    spawn('python',['-E','-P','-B','-X','utf8',stub,'--watch-host'],{windowsHide:true,cwd:dir,stdio:['pipe','ignore','ignore']})
  t.after(async()=>{
    if(host.exitCode===null && host.signalCode===null) host.kill()
    rmSync(dir,{recursive:true,force:true,maxRetries:5})
  })
  const marker=(name:string)=>existsSync(join(dir,name))?readFileSync(join(dir,name),'utf8'):''
  for(let n=0;n<120 && !marker('ready');n++) await delay(45)
  const pid=Number(marker('ready'))
  assert.ok(Number.isInteger(pid) && pid>0)
  assert.equal(existsSync(join(dir,'stopped')),false)
  const exit=once(host,'exit')
  if (hard) assert.equal(host.kill('SIGKILL'),true)
  else host.stdin!.end()
  await exit
  let alive=true
  for(let n=0;n<120;n++){
    try {process.kill(pid,0)}
    catch (e) {
      if ((e as NodeJS.ErrnoException).code!=='ESRCH') throw e
      alive=false
      break
    }
    await delay(45)
  }
  assert.equal(alive,false)
  if (!hard || marker('stopped')) assert.equal(marker('stopped'),'True')
})
