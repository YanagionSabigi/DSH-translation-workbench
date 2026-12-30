import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {dirname,join} from 'node:path'
import {project} from './review-fixture.ts'

test('checking a reply and preparing a selected draft do not walk unrelated evidence again',async t=>{
  const p=await project(t),dir=join(p.chat,'初稿')
  fs.mkdirSync(join(dir,'证据'),{recursive:true})
  const review=join(dir,'审校建议.json'),basis=join(dir,'底稿.md')
  fs.writeFileSync(basis,'潮水退了。')
  fs.writeFileSync(review,JSON.stringify({basis:'底稿.md',items:[
    {id:'r1',target_id:'s8',location:'第 3 页',before:'潮水退了。',proposal:'潮水涨了。',
      context:'船开始进港。',comment:'涨潮？',evidence:'The tide rose.',rationale:'rose 是上涨。'}]}))
  const files=p.send({command:'list'}).items
  const key=files.find(f=>f.name==='审校建议.json')!.key,markdown=files.find(f=>f.name==='底稿.md')!.key
  const open=()=>p.send({command:'round',key,operation:{kind:'open'}})
  const calls=t.mock.method(fs,'readdirSync')
  syncBuiltinESMExports()
  try{
    const {token}=open()
    const state=p.send({command:'round',key,operation:{kind:'choose',token,id:'r1',choice:{mode:'ask',comment:'参考哪页？'}}})
    const order=p.send({command:'round',key,operation:{kind:'request',token:state.token}})
    const output=join(p.cwd,order.waiting!.output)
    const task=JSON.parse(fs.readFileSync(join(dirname(output),'我的意见.json'),'utf8'))
    fs.writeFileSync(output,JSON.stringify({request_id:task.request_id,items:[{id:'r1',proposal:'涨潮了。',rationale:'符合简短叙述。'}]}))
    const answer=open().waiting!.answer!
    assert.ok(p.send({command:'round',key,operation:{kind:'receive',answer,token:state.token}}).next)
    assert.ok(p.layout(markdown).basis?.endsWith('底稿.md'))
    assert.equal(calls.mock.calls.filter(call=>String(call.arguments[0])===dir).length,0)
  }finally{calls.mock.restore();syncBuiltinESMExports()}
  fs.writeFileSync(basis,'已变更的底稿。')
  fs.writeFileSync(review,'{}')
  assert.throws(()=>p.layout(markdown),/刷新|已变化/)
  assert.throws(open,/刷新|已变化/)
})

test('a cached selection never bypasses pending-edition checks or survives a restart with a pending edition',async t=>{
  const p=await project(t),dir=join(p.chat,'图文修订-test')
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(join(dir,'底稿.md'),'潮水涨了。')
  const key=p.send({command:'list'}).items.find(f=>f.name==='底稿.md')!.key
  assert.ok(p.layout(key).basis)
  fs.writeFileSync(join(dir,'.图文待登记'),'')
  assert.throws(()=>p.layout(key),/变化|核对|刷新/)
  await p.resume()
  assert.throws(()=>p.layout(key),/变化|核对|刷新/)
})
