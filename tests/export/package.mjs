import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,relative,sep} from 'node:path'
import {bundle,root} from '../../tools/dev-host/build.mjs'

// A fresh distribution, with no personal skill directory or OCR configuration.
const tmp=join(root,'.local','tmp')
mkdirSync(tmp,{recursive:true})
const test=mkdtempSync(join(tmp,'packaged-'))
const out=await bundle(join(test,'plugin'))
const manifest=JSON.parse(readFileSync(join(out,'package.json'),'utf8'))
const packedJson=process.platform==='win32'
  ? execFileSync(process.env.ComSpec??'cmd.exe',['/d','/s','/c','npm.cmd pack --dry-run --ignore-scripts --json'],{cwd:out,encoding:'utf8'})
  : execFileSync('npm',['pack','--dry-run','--ignore-scripts','--json'],{cwd:out,encoding:'utf8'})
const [packed]=JSON.parse(packedJson)
assert.equal(packed.filename,'dsh-translation-workbench-0.3.10.tgz')
assert.equal(manifest.version,'0.3.10')
assert.equal(manifest.engines.dsh,'>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.5 <0.4.0-0 || 0.4.0-rc.1 || 0.4.0-rc.2 || 0.4.1-alpha.1')
assert.equal(manifest.peerDependencies['dsh-better-sidebar'],'0.32.1 || ^0.36.0 || ^0.37.0')
for(const service of ['dsh-home-paths','dsh-llm','dsh-typert-protocol'])
  assert.ok(manifest.peerDependencies['@deepseek-ai/'+service].split(' || ').includes('0.4.1-alpha.1'))
console.log('Packaged 0.3.10 manifest supports DSH 0.4.1-alpha.1, both 0.4 RCs and Better Sidebar 0.37.')
const logoNames=['NOTICE.md','anthropic.png','baidu.png','bytedance.png','deepseek.png','gemini.png','kimi.png',
  'meta.png','minimax.png','mistral.png','openai.png','qwen.png','tencent.png','xai.png','zhipu.png']
assert.deepEqual(readdirSync(join(out,'templates','aiLogos')).sort(),logoNames)
for(const name of logoNames)assert.deepEqual(readFileSync(join(out,'templates','aiLogos',name)),
  readFileSync(join(root,'packages/core/flow/templates/aiLogos',name)))
console.log('Packaged exact licensed AI logo resources and notices.')
for(const f of ['LICENSE','LICENSE-MIT.txt','THIRD_PARTY.md','TEMPLATES.md','icon.svg','xmldom-LICENSE','noble-hashes-LICENSE','modern-tar-LICENSE','semver-LICENSE','workers/export/MathJax-LICENSE']){
  assert.ok(readFileSync(join(out,f)).length>0,f)
}
assert.match(readFileSync(join(out,'LICENSE'),'utf8'),/GNU AFFERO GENERAL PUBLIC LICENSE/)
assert.ok(readFileSync(join(out,'TEMPLATES.md'),'utf8').includes('`'+manifest.version+'`'), 'template notice must identify this release')
const skill=join('skills','dsh-translation-workbench')
const entries=readdirSync(join(out,skill),{recursive:true}).map(file=>file.split(sep).join('/')).sort()
assert.deepEqual(entries,['LICENSE','SKILL.md','agents','agents/openai.yaml'])
for(const file of ['SKILL.md','agents/openai.yaml','LICENSE']){
  assert.deepEqual(readFileSync(join(out,skill,file)),readFileSync(join(root,skill,file)))
}
console.log('Packaged portable skill contains only its original instructions, metadata and license.')
const folder=join(out,'workers')
const cli=join(folder,'pdf_epub.py')
assert.ok(existsSync(cli),'distribution must carry a callable worker')
const files=readdirSync(folder,{recursive:true})
assert.ok(files.every(f=>!/(?:__pycache__|[.]pyc|[.]sqlite|[.]pdf|[.]json|[.]epub)/i.test(f)))
const source=join(test,'内置版式.pdf')
const config=join(test,'disabled.json')
writeFileSync(config,JSON.stringify({ocr:[]}))
// A developer can have exported a real local server or installation. Keep this
// fixture hermetic, including after Windows environment export has been used.
const env={...process.env,WORKBENCH_PUBLICATION_CONFIG:config,DSH_TRANSLATION_NODE:process.execPath}
for(const name of Object.keys(env))if(/^(?:DSH_TRANSLATION_(?:MINERU_|PADDLEOCR_|TESS)|MINERU_|DEEPSEEK_)/i.test(name))delete env[name]
const python=(entry,args,options={})=>execFileSync('python',
  ['-E','-P','-B','-X','utf8',entry,...args],{encoding:'utf8',cwd:test,
    env,...options})
python(join(root,'tests','export','mixed.py'),[source])
const run=(...args)=>JSON.parse(python(cli,[source,...args,'--json']).trim().split('\n').pop())
const preview=run('--inspect')
assert.equal(preview.ocrAvailable,false)
assert.deepEqual(preview.engines,[])
assert.deepEqual(preview.routes,['native','ocr','blank','native'])
const job=run('--pages','1,4')
assert.equal(job.status,'done')
assert.equal(job.ocr,0)
assert.equal(job.pages,2)
assert.equal(job.proofs,0)
assert.ok(existsSync(join(test,'内置版式.epub')))
console.log('Distribution converted native pages using no installed OCR or skill files.')

// Run the offline Tasks suite against exactly the files included in the distribution.
const cases=join(out,'tests','export','test_local_tasks.py')
mkdirSync(join(out,'tests','export'),{recursive:true})
cpSync(join(root,'tests','export','test_local_tasks.py'),cases)
python(cases,[],{stdio:['ignore','pipe','inherit']})
console.log('Packaged Tasks v1 adapter and math passed without opening a socket.')

// Verify the packaged entry and publishing code can also run without any
// provider modules on disk. Keep the registry but omit all concrete adapters.
const lean=join(test,'no-ocr')
cpSync(folder,lean,{recursive:true,filter:path=>{
  const parts=relative(folder,path).split(sep)
  return parts[0]!=='ocr'||parts.length===1||['__init__.py','registry.py'].includes(parts[1])
}})
assert.deepEqual(readdirSync(join(lean,'ocr')).sort(),['__init__.py','registry.py'])
const isolated=join(test,'无识别器.epub')
const result=JSON.parse(python(join(lean,'pdf_epub.py'),
  [source,'--pages','1,4','--output',isolated,'--json']).trim().split('\n').pop())
assert.equal(result.status,'done')
assert.equal(result.native,2)
assert.equal(result.ocr,0)
assert.ok(existsSync(isolated))
console.log('Packaged conversion works with all concrete OCR adapters omitted.')
