import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {ToolEnvironment} from '../../packages/core/tool-environment.ts'
import {variables} from '../../packages/core/tool-discovery.ts'
import {localMineruBase} from '../../packages/contracts/tools.ts'
import {workerEnv} from '../../packages/core/worker-process.ts'

const scan={type:'tools.v1',command:'scan'}
function fixture(){
  const parent=join(process.cwd(),'.local','tmp')
  mkdirSync(parent,{recursive:true})
  const folder=mkdtempSync(join(parent,'工具-'))
  const bin=join(folder,'.venv','Scripts')
  mkdirSync(bin,{recursive:true})
  mkdirSync(join(folder,'models'))
  for(const exe of ['mineru-kit.exe','python.exe','python','paddleocr.cmd','xelatex'+(process.platform==='win32'?'.exe':'')])
    writeFileSync(join(bin,exe),'not executable')
  const env={AINIEE_MINERU_ROOT:folder,PATH:bin,MINERU_TOKEN:'never-expose-this',WEREAD_API_KEY:'never-expose-this',DEEPSEEK_API_KEY:'never-expose-this'}
  return {folder,bin,env}
}
test('native plugin accepts only an absolute settings root and preserves a launcher override',()=>{
  const {folder,env}=fixture()
  const service=new ToolEnvironment(env)
  service.useDefaultFolder('relative')
  assert.equal(service.dispatch(scan).canSave,false)
  service.useDefaultFolder(folder)
  assert.equal(service.dispatch(scan).canSave,true)
  const launcher=new ToolEnvironment(env,folder)
  launcher.useDefaultFolder(join(folder,'other'))
  launcher.dispatch({type:'tools.v1',command:'configure',address:'http://localhost:8000',
    revision:launcher.dispatch(scan).revision,remember:true})
  assert.equal(service.dispatch(scan).items.find(item=>item.id==='api')?.value,'http://127.0.0.1:8000')
})

test('tool auto-discovery generates private variables and saves only the owner preview',()=>{
  const {env,folder,bin}=fixture()
  const service=new ToolEnvironment(env,folder)
  const state=service.dispatch(scan)
  assert.equal(state.wereadConfigured,true)
  assert.equal(service.values()[variables.mineru],folder)
  assert.equal(service.values()[variables.tex],bin)
  assert.equal(state.items.find(t=>t.id==='api')?.state,'missing')
  assert.equal(state.items.find(t=>t.id==='paddle')?.issue,'runtime')
  assert.equal(service.values()[variables.paddle],undefined)
  assert.equal(Object.keys(service.values()).every(k=>k.startsWith('DSH_TRANSLATION_')),true)
  const set={type:'tools.v1',command:'configure',address:'http://localhost:18000/v1/',
    revision:state.revision,remember:true}
  assert.throws(()=>service.dispatch({...set,path:'other'}))
  assert.equal(service.dispatch(set).saved,true)
  assert.throws(()=>service.dispatch(set),{code:'CHANGED'})
  const text=readFileSync(join(folder,'tool-environment.json'),'utf8')
  assert.doesNotMatch(JSON.stringify(state)+text,/never-expose|AINIEE|TOKEN|KEY/)
  const reopened=new ToolEnvironment({PATH:''},folder)
  assert.equal(reopened.values()[variables.mineru],folder)
  assert.equal(reopened.values()[variables.api],'http://127.0.0.1:18000')
  assert.equal(variables.api in env,false)
  reopened.dispatch({...set,revision:reopened.dispatch(scan).revision,address:'',remember:true})
  assert.equal(new ToolEnvironment({},folder).values()[variables.api],undefined)
})
test('session-only address, invalid inputs, stale aliases and untrusted settings never grant executable access',()=>{
  const {env,folder}=fixture()
  const service=new ToolEnvironment({...env,[variables.mineru]:'bad-path',MINERU_API_URL:'https://invalid.test/?secret=abc'},folder)
  const state=service.dispatch(scan)
  assert.doesNotMatch(JSON.stringify(state),/secret|invalid.test/)
  assert.equal(service.values()[variables.mineru],undefined)
  for (const address of ['http://localhost:80','https://127.0.0.1:8000','http://localhost:65536/',
    'http://127.0.0.1:8000/docs','http://127.0.0.1:8000/?key=other','http://localhost:8000@elsewhere:8000','http://127.1:8000']){
    assert.equal(localMineruBase(address),undefined)
    assert.throws(()=>service.dispatch({type:'tools.v1',command:'configure',revision:state.revision,remember:false,address}))
  }
  const next=service.dispatch({type:'tools.v1',command:'configure',revision:state.revision,
    address:'http://localhost:17300',remember:false})
  assert.equal(next.saved,false)
  assert.equal(new ToolEnvironment(env,folder).values()[variables.api],undefined)
  writeFileSync(join(folder,'tool-environment.json'),'{"version":1,"variables":{"PYTHONPATH":"."}}')
  assert.equal(service.dispatch(scan).canSave,false)
  assert.equal(service.values().PYTHONPATH,undefined)
  const keys=Object.keys(workerEnv())
  assert.ok(!keys.some(k=>/TOKEN|SECRET|API_KEY|AINIEE|PROXY|DSH_HOME|MINERU_API_TOKEN/i.test(k)))
})

test('plugin choices take precedence and changing an exported URL reports the next-start override',()=>{
  const {env,folder,bin}=fixture()
  const interpreter=join(bin,process.platform==='win32'?'python.exe':'python')
  const processEnv={...env,[variables.api]:'http://localhost:18000',
    [variables.python]:interpreter, WORKBENCH_PYTHON:'unknown'}
  const service=new ToolEnvironment(processEnv,folder)
  const first=service.dispatch(scan)
  const next=service.dispatch({type:'tools.v1',command:'configure',address:'http://localhost:18001',
    revision:first.revision,remember:true})
  assert.match(next.notice!,/环境变量优先/)
  assert.equal(service.values()[variables.api],'http://127.0.0.1:18001')
  assert.equal(service.values()[variables.python],interpreter)
  assert.equal(new ToolEnvironment(processEnv,folder).values()[variables.api],'http://127.0.0.1:18000')
  assert.equal(new ToolEnvironment({},folder).values()[variables.api],'http://127.0.0.1:18001')
  const legacy=new ToolEnvironment({MINERU_API_URL:'http://localhost:19008'},folder)
  legacy.dispatch({type:'tools.v1',command:'configure',address:'',remember:true,revision:legacy.dispatch(scan).revision})
  assert.equal(new ToolEnvironment({MINERU_API_URL:'http://localhost:19008'},folder).values()[variables.api],undefined)
})

function ready(){
  const {folder,bin,env}=fixture()
  const paddle=join(bin,process.platform==='win32'?'paddleocr.exe':'paddleocr')
  const programFiles=join(folder,'Program Files')
  const home=join(programFiles,'Tesseract-OCR')
  const lang=join(home,'tessdata')
  const models=join(folder,'models','official_models')
  const z=join(programFiles,'Zotero')
  mkdirSync(z,{recursive:true})
  mkdirSync(lang,{recursive:true})
  const tess=join(home,process.platform==='win32'?'tesseract.exe':'tesseract')
  // Placeholders deliberately cannot run. A discovery operation must never launch them.
  for(const p of [paddle,tess,join(z,'zotero.exe'),join(lang,'eng.traineddata'),join(lang,'chi_sim.traineddata')])writeFileSync(p,'fixture')
  for(const kind of ['det','rec']){
    const dir=join(models,'PP-OCRv6_medium_'+kind)
    mkdirSync(dir,{recursive:true})
    for(const part of ['inference.yml','inference.json','inference.pdiparams'])writeFileSync(join(dir,part),'fixture')
  }
  const options={...env,ProgramFiles:programFiles,PADDLEOCR_HOME:folder,
    ...(process.platform==='win32'?{}:{TESSERACT_EXE:tess})}
  return {folder,env:options,paddle,tess,models,lang}
}
test('local OCR scans the real program, matched models and language packs, not wrappers or a PATH entry alone',()=>{
  const {folder,env,paddle,tess,models,lang}=ready()
  const service=new ToolEnvironment(env,folder)
  const {items}=service.dispatch(scan)
  const p=items.find(t=>t.id==='paddle')!
  const t=items.find(t=>t.id==='tesseract')!
  assert.equal(p.state,'available')
  assert.equal(p.value,paddle)
  assert.deepEqual(p.choices,[{value:paddle,profile:'PP-OCRv6_medium',data:models}])
  assert.equal(t.state,'available')
  assert.equal(t.value,tess)
  assert.deepEqual(t.choices?.map(c=>c.profile),['chi_sim+eng','chi_sim','eng'])
  if(process.platform==='win32')assert.equal(items.find(t=>t.id==='zotero')?.state,'available')
  assert.equal(service.values().DSH_TRANSLATION_PADDLEOCR_MODELS,models)
  assert.equal(service.values().DSH_TRANSLATION_TESSDATA,lang)
  assert.equal(service.values().DSH_TRANSLATION_TESSERACT_LANG,'chi_sim+eng')
  assert.ok(!Object.keys(workerEnv()).some(k=>/ACROBAT|ZOTERO/.test(k)))
  const bad=fixture()
  writeFileSync(join(bad.bin,process.platform==='win32'?'paddleocr.exe':'paddleocr'),'fixture')
  writeFileSync(join(bad.bin,process.platform==='win32'?'tesseract.exe':'tesseract'),'fixture')
  const miss=new ToolEnvironment(bad.env,bad.folder)
  const missing=miss.dispatch(scan)
  assert.equal(missing.items.find(t=>t.id==='paddle')?.issue,'models')
  if(process.platform==='win32')assert.equal(missing.items.find(t=>t.id==='tesseract')?.issue,'languages')
  assert.equal(miss.values()[variables.paddle],undefined)
})
test('only a current host option can be applied, restored, or saved across launches',()=>{
  const {folder,env,paddle,tess,lang}=ready()
  const service=new ToolEnvironment(env,folder)
  const first=service.dispatch(scan)
  const pick={type:'tools.v1',command:'select',id:'tesseract',revision:first.revision,pick:2,remember:false}
  for(const patch of [{id:'api'},{id:'constructor'},{pick:-1},{pick:8},{pick:0.1},{pick:tess},{value:tess},{profile:'eng'},{id:'acrobat'}]){
    assert.throws(()=>service.dispatch({...pick,...patch}))
  }
  const one=service.dispatch(pick)
  assert.equal(one.items.find(t=>t.id==='tesseract')?.state,'configured')
  assert.throws(()=>service.checkProfile('tesseract','chi_sim+eng'),{code:'OCR_SETUP'})
  service.checkProfile('tesseract','eng')
  service.checkProfile('paddleocr','PP-OCRv6_medium')
  assert.equal(service.values().DSH_TRANSLATION_TESSERACT_LANG,'eng')
  assert.throws(()=>service.dispatch(pick),{code:'CHANGED'})
  const two=service.dispatch({...pick,revision:one.revision,id:'paddle',pick:0,remember:true})
  assert.equal(service.values().DSH_TRANSLATION_TESSERACT_LANG,'eng')
  const fresh=new ToolEnvironment({},folder)
  assert.equal(fresh.values()[variables.paddle],paddle)
  assert.equal(fresh.values()[variables.tesseract],undefined)
  const saved=service.dispatch({...pick,revision:two.revision,pick:1,remember:true})
  const restart=new ToolEnvironment({},folder)
  assert.equal(restart.values()[variables.tesseract],tess)
  assert.equal(restart.values().DSH_TRANSLATION_TESSERACT_LANG,'chi_sim')
  assert.equal(restart.values().DSH_TRANSLATION_TESSDATA,lang)
  const cleared=service.dispatch({...pick,revision:saved.revision,pick:'auto',remember:true})
  assert.equal(cleared.items.find(t=>t.id==='tesseract')?.state,'available')
  assert.equal(service.values().DSH_TRANSLATION_TESSERACT_LANG,'chi_sim+eng')
  assert.equal(new ToolEnvironment({},folder).values()[variables.tesseract],undefined)
  assert.doesNotMatch(readFileSync(join(folder,'tool-environment.json'),'utf8'),/never-expose|TESSERACT|TESSDATA|TOKEN|KEY/)
  writeFileSync(join(lang,'chi_tra.traineddata'),'fixture')
  assert.throws(()=>service.dispatch({...pick,revision:cleared.revision}),{code:'CHANGED'})
})
