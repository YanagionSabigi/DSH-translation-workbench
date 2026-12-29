import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import type {VisualOperation} from '../../packages/contracts/visual-review.ts'
import {project} from './review-fixture.ts'
import {fingerprint} from '../../packages/core/state.ts'

const json=(path:string)=>JSON.parse(readFileSync(path,'utf8'))

async function markdown(t:TestContext){
  const p=await project(t)
  mkdirSync(p.chat,{recursive:true})
  writeFileSync(join(p.chat,'译稿.md'),'A $x$.\r\n\r\nA $z$.\r\n')
  const key=p.send({command:'visual_sources'}).items.find(f=>f.name==='译稿.md')!.key
  const first=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  const opened=first({kind:'open'}),id=opened.rows[1].id
  const changed=first({kind:'mark',token:opened.token,id,choice:{mode:'edit',syntax:'tex',expression:'x'}})
  const saved=first({kind:'publish',token:changed.token}).published!.file!
  const run=(operation:VisualOperation)=>p.send({command:'visual',key:saved.key,operation})
  const revised=run({kind:'open'})
  assert.equal(revised.rows[1].current_translation,'A $x$.')
  return {...p,run,id,revised}
}

test('a translation follows its retained Markdown ID even when only a different line still matches the old text',async t=>{
  const {run,id,revised,cwd,resume}=await markdown(t)
  const waiting=run({kind:'request',token:revised.token,items:[{id,note:''}]})
  const {requestId,directory}=waiting.current!
  writeFileSync(join(cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
    {id,kind:'formula',syntax:'tex',expression:'y',reason:'修订',translation_proposal:'B $y$.'},
  ]}))
  const compared=run({kind:'receive',token:waiting.token})
  const formula=run({kind:'decide',token:compared.token,id,vote:'approve'})
  const both=run({kind:'translation',token:formula.token,id,vote:'approve'})
  const published=run({kind:'publish',token:both.token}).published!
  const draft=readFileSync(join(cwd,published.file!.path),'utf8')
  assert.equal(draft,'A $x$.\r\n\r\nA $y$.\r\n')
  const decision=json(join(cwd,published.directory,'图文决定.json')).decisions[0]
  assert.equal(decision.id,id)
  assert.deepEqual(decision.translation,both.translations![id])
  assert.deepEqual(decision.translation_target,{start:10,end:16,current:'A $y$.',replacement:'B $y$.'})
  assert.match(published.prompt!,/translation_target.*UTF-16.*replacement/)
  assert.doesNotMatch(published.prompt!,/唯一匹配 translation.current|精确替换为 translation.proposal/)
  await resume()
  assert.deepEqual(run({kind:'open'}).published,published)
})

test('previewing all approved Markdown changes stops a fence that would swallow formulas',async t=>{
  const {run,id,revised,cwd}=await markdown(t)
  const task=run({kind:'request',token:revised.token,items:[{id,note:'复核原句'}]})
  const {requestId,directory}=task.current!
  writeFileSync(join(cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
    {id,kind:'formula',syntax:'tex',expression:'x',reason:'核对',translation_proposal:'~~~\nRewrite $x$.'},
  ]}))
  const compared=run({kind:'receive',token:task.token})
  const kept=run({kind:'decide',token:compared.token,id,vote:'keep'})
  const approved=run({kind:'translation',token:kept.token,id,vote:'approve'})
  assert.throws(()=>run({kind:'publish',token:approved.token}),/译文.*公式/)
  assert.deepEqual(run({kind:'open'}).translations,approved.translations)
})

async function cacheReview(t:TestContext,target='先算 $x$'){
  const p=await project(t,'First calculate $x$.')
  const cache=join(p.work,'cache.json'),snapshot=json(cache)
  const unit=snapshot.items.find((u:{source:string})=>u.source.includes('calculate'))
  unit.target=target
  unit.initial='先计算 $x$'
  unit.status='edited'
  unit.targetVersion=2
  const {checksum,...body}=snapshot
  snapshot.checksum=fingerprint(body)
  writeFileSync(cache,JSON.stringify(snapshot))
  const key=p.send({command:'visual_sources'}).items.find(f=>f.name==='cache.json')!.key
  const run=(operation:VisualOperation)=>p.send({command:'visual',key,operation})
  return {...p,cache,snapshot,run}
}

test('a cache proposal can revise the prose without undoing an independent formula approval',async t=>{
  const p=await cacheReview(t),{cache,snapshot,run}=p
  const initial=run({kind:'open'}),id=initial.rows[0].id
  const waiting=run({kind:'request',token:initial.token,items:[{id,note:''}]})
  const {requestId,directory}=waiting.current!
  writeFileSync(join(p.cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
    {id,kind:'formula',syntax:'tex',expression:'y',reason:'修订',translation_proposal:'首先计算 $x$'},
  ]}))
  const compared=run({kind:'receive',token:waiting.token})
  const translated=run({kind:'translation',token:compared.token,id,vote:'approve'})
  const both=run({kind:'decide',token:translated.token,id,vote:'approve'})
  const published=run({kind:'publish',token:both.token}).published!
  const draft=json(join(p.cwd,published.file!.path))
  assert.equal(draft.chapters[0].blocks[0].inline[0].text,'先算 $y$')
  const decision=json(join(p.cwd,published.directory,'图文决定.json')).decisions[0]
  assert.deepEqual(decision.translation,translated.translations![id])
  assert.deepEqual(decision.translation_target,{path:['chapters',0,'blocks',0,'inline',0,'text'],current:'先算 $y$',replacement:'首先计算 $y$'})
  assert.match(published.prompt!,/path.*不得.*回滚.*公式/)
  const reopened=p.send({command:'visual',key:published.file!.key,operation:{kind:'open'}})
  assert.equal(reopened.rows[0].current_translation,'先算 $y$')
  assert.equal(reopened.rows[0].previous_translation,'先算 $x$')
  assert.deepEqual(json(cache),snapshot)
})

test('conflicting approvals on a shared field stop publication without losing the separate votes',async t=>{
  const {run,cwd}=await cacheReview(t,'先算 $x$，再算 $x$。')
  const initial=run({kind:'open'}),[a,b]=initial.rows
  const waiting=run({kind:'request',token:initial.token,items:[a,b].map(({id})=>({id,note:''}))})
  const {requestId,directory}=waiting.current!
  writeFileSync(join(cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
    {id:a.id,kind:'formula',syntax:'tex',expression:'y',reason:'第一项',translation_proposal:'先求 $x$，再求 $x$。'},
    {id:b.id,kind:'formula',syntax:'tex',expression:'z',reason:'第二项',translation_proposal:'先算 $x$，后算 $z$。'},
  ]}))
  let state=run({kind:'receive',token:waiting.token})
  for(const {id} of [a,b]){
    state=run({kind:'decide',token:state.token,id,vote:'approve'})
    state=run({kind:'translation',token:state.token,id,vote:'approve'})
  }
  assert.throws(()=>run({kind:'publish',token:state.token}),/译文.*重叠|同一.*译文/)
  assert.deepEqual(run({kind:'open'}),state)
  const undo=run({kind:'translation',token:state.token,id:b.id,vote:null})
  const keep=run({kind:'translation',token:undo.token,id:b.id,vote:'keep'})
  const saved=run({kind:'publish',token:keep.token}).published!
  const decisions=json(join(cwd,saved.directory,'图文决定.json')).decisions
  assert.equal(decisions[0].translation_target.current,'先算 $y$，再算 $z$。')
  assert.equal(decisions[0].translation_target.replacement,'先求 $y$，再求 $z$。')
  assert.equal(decisions[1].translation_target,undefined)
})

test('missing, extra or reordered formulas and added pictures cannot be approved through prose',async t=>{
  for(const proposal of ['先求 $x$。','先求 $x$，再求 $z$ 和 $x$。','先求 $z$，再求 $x$。','先求 $x$，再求 $z$。![新图](media/new.png)']){
    const {run,cwd}=await cacheReview(t,'先算 $x$，再算 $z$。')
    const initial=run({kind:'open'}),id=initial.rows[0].id
    const waiting=run({kind:'request',token:initial.token,items:[{id,note:''}]})
    const {requestId,directory}=waiting.current!
    writeFileSync(join(cwd,directory,'图文答复.json'),JSON.stringify({request_id:requestId,items:[
      {id,kind:'formula',syntax:'tex',expression:'y',reason:'修订',translation_proposal:proposal},
    ]}))
    const compared=run({kind:'receive',token:waiting.token})
    const formula=run({kind:'decide',token:compared.token,id,vote:'approve'})
    const both=run({kind:'translation',token:formula.token,id,vote:'approve'})
    assert.throws(()=>run({kind:'publish',token:both.token}),/译文.*公式|译文.*图片/,proposal)
    assert.deepEqual(run({kind:'open'}),both)
  }
})
