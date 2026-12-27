// Opt-in offline check. Uses only a newly generated PDF and the local models discovered by the host.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {workerEnv} from '../../packages/core/worker-process.ts'

const env=workerEnv()
const python=env.DSH_TRANSLATION_PDF_PYTHON
const dest=resolve('.local/evidence')
mkdirSync(dest,{recursive:true})
const dir=mkdtempSync(join(dest,'local-ocr-'))
const source=join(dir,'合成海岸观测记录.pdf')
console.log('Evidence',dir)
function run(script,args){
  return execFileSync(python,['-E','-P','-B','-X','utf8',resolve(script),...args],{encoding:'utf8',cwd:dir,env,windowsHide:true,timeout:300000})
}
run('tests/export/line_sample.py',[source])
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const inputHash=hash(source)
const cli=process.argv.includes('--bundle')?'packages/adapters/dsh/dist/workers/pdf_epub.py':'workers/pdf_epub.py'
const call=(...args)=>JSON.parse(run(cli,[source,...args,'--json']).trim().split('\n').pop())
const info=call('--inspect')
assert.deepEqual(info.routes,['native','ocr','blank','ocr'])
for(const id of ['tesseract','paddleocr']){
  assert.ok(info.engines.some(e=>e.id===id),id+' must be installed for this explicit smoke test')
  const work=join(dir,id)
  const result=call('--work',work,'--engine',id,'--extract-only','--mode','auto','--pages','1,2,4')
  assert.equal(result.status,'done')
  assert.equal(result.native,1)
  assert.equal(result.ocr,2)
  assert.equal(result.proofs,2)
  const raw=JSON.parse(readFileSync(join(work,'raw.json'),'utf8'))
  assert.equal(raw.source_sha256,inputHash)
  assert.equal(hash(source),inputHash)
  assert.deepEqual(raw.pages.map(p=>p.number),[1,2,4])
  const group=join(work,'ocr-001')
  const batch=JSON.parse(readFileSync(join(group,'batch.json'),'utf8'))
  assert.equal(batch.engine,id)
  assert.deepEqual(batch.physical_pages,[2,4])
  const receipts=JSON.parse(readFileSync(join(group,'receipt.json'),'utf8'))
  for(const n of batch.physical_pages){
    const page=raw.pages.find(p=>p.number===n)
    assert.equal(page.method,'ocr')
    const text=page.blocks.map(b=>b.text).join(' ')
    console.log(id,n,text.slice(0,130))
    assert.ok(text.includes('2026')&&text.includes(String(1700+n)))
    assert.ok(page.blocks.every(b=>b.box.length===4&&b.box.every(Number.isFinite)&&b.box[2]>b.box[0]&&b.box[3]>b.box[1]))
    const name='page-'+String(n).padStart(6,'0')+(id==='paddleocr'?'.json':'.tsv')
    assert.equal(receipts.sha256[String(n)],hash(join(group,name)))
  }
  assert.ok(existsSync(join(work,'book.json')))
}
console.log('PASS selected pages, unchanged source, two local engines, raw receipts and proofs')
