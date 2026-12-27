import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {join} from 'node:path'
import {Library} from '../../packages/core/index.ts'

function setup(){
  const tmp=join(process.cwd(),'.local','tmp')
  fs.mkdirSync(tmp,{recursive:true})
  const root=fs.mkdtempSync(join(tmp,'init-'))
  const db=new Library(root,'fixture')
  const input={kind:'text' as const,project_id:crypto.randomUUID(),name:'中文路径',paragraphs:['A sentence.']}
  return {db,input,path:join(root,input.project_id)}
}

function withRename(override:typeof fs.renameSync,body:()=>void){
  const original=fs.renameSync
  try {
    fs.renameSync=override
    syncBuiltinESMExports()
    body()
  } finally {
    fs.renameSync=original
    syncBuiltinESMExports()
  }
}
const error=(code:string)=>Object.assign(new Error(code),{code})

test('T02 a briefly busy stage is retried without exposing partial text or resetting the database',()=>{
  const {db,input,path}=setup()
  const original=fs.renameSync
  let attempts=0
  withRename((from,to)=>{
    assert.equal(fs.existsSync(path),false)
    assert.deepEqual(db.catalog().projects,[])
    assert.equal(fs.readFileSync(join(String(from),'original.txt'),'utf8'),'A sentence.')
    if(++attempts===1) throw error('EPERM')
    if(attempts===2) throw error('EBUSY')
    original(from,to)
  },()=>{
    const p=db.init(input)
    assert.equal(p.project_revision,1)
    assert.deepEqual(db.init(input),p)
    assert.equal(attempts,3)
  })
})
test('T02 persistent sharing failures are bounded and unrelated errors are not retried',()=>{
  for (const code of ['EACCES','ENOSPC']) {
    const {db,input,path}=setup()
    let attempts=0
    withRename(()=>{attempts++;throw error(code)},()=>{
      assert.throws(()=>db.init(input),{code})
    })
    assert.equal(fs.existsSync(path),false)
    assert.deepEqual(db.catalog().projects,[])
    if(code==='ENOSPC') assert.equal(attempts,1)
    else assert.ok(attempts>1 && attempts<=8)
  }
})
test('T02 a concurrent creator keeps its project intact while the original request fails closed',()=>{
  const {db,input,path}=setup()
  const original=fs.renameSync
  let calls=0
  withRename((from,to)=>{
    if (++calls===1) {
      db.init({...input,paragraphs:['Winner.']})
      throw error('EPERM')
    }
    original(from,to)
  },()=>assert.throws(()=>db.init(input),{code:'EXISTS'}))
  assert.equal(calls,2)
  assert.equal(fs.readFileSync(join(path,'original.txt'),'utf8'),'Winner.')
  assert.equal(db.open(input.project_id).segments[0].source_text,'Winner.')
})
