// Generate an entirely synthetic offline proof through the packaged worker.
import {PublicationService} from '../../packages/core/publication.ts'
import {example,proofCopy} from '../../packages/ui/studio/example.ts'
import {readFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import seed from '../fixtures/case.json' with {type:'json'}
import {execFileSync} from 'node:child_process'

const dir=resolve('.local/evidence')
mkdirSync(dir,{recursive:true})
const root=mkdtempSync(join(dir,'math-proof-'))
const publisher=new PublicationService(root,resolve('packages/adapters/dsh/dist/workers/pdf_epub.py'))
async function proof(input,count){
  const id=randomUUID(),work=join(root,'studio',id)
  console.log('Proof:',work)
  let job=publisher.studio({type:'studio.v1',command:'start',id,input})
  while(job.state==='running'){
    await delay(500)
    job=publisher.studio({type:'studio.v1',command:'get',id})
  }
  assert.equal(job.state,'done',job.error)
  const report=JSON.parse(readFileSync(join(work,'report.json'),'utf8'))
  const {formulas,missing,overflow}=report.checks
  console.log({pages:report.pages,formulas,missing,overflow,issues:report.issues})
  assert.ok(job.result.files.pdf && job.result.files.tex)
  assert.equal(!!job.result.files.epub,input.format!=='pdf')
  assert.equal(report.checks.nativeMath,count)
  assert.equal(missing,0)
  assert.equal(overflow,0)
  assert.equal(formulas,count)
  execFileSync('python',['-E','-P','-B','-X','utf8','tests/export/inspect_math.py',work,String(count)],{stdio:'inherit'})
}
try {
  await proof(example(),6)
  await proof({...example(),format:'pdf'},6)
  const algebra=example()
  algebra.title=seed.name
  algebra.author='工作台'
  algebra.subtitle=''
  algebra.series=''
  algebra.source.text=proofCopy(seed.project_id,seed.segments.map(x=>x.source_text).join('\n\n'))
  await proof(algebra,1)
  const punctuation=example()
  punctuation.title='航速与单价'
  punctuation.settings.layout.header='chapter'
  punctuation.source.text=String.raw`# 速度 $v$
## $x$
Cost $12 a book. Formula $x+1$.
$2 xy$ and $z$
$1, 2, 3$ and $z$
$$x^2$$。
\[a\]，后文仍在。
# 下一章
$$
x+2
$$。结尾。`
  await proof(punctuation,10)
} finally {await publisher.close()}
