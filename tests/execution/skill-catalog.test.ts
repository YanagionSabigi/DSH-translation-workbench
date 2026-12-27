import assert from 'node:assert/strict'
import {test} from 'node:test'
import {checkWeReadSkill} from '../../packages/adapters/dsh/skill-catalog.ts'
import {createClient} from '../../packages/adapters/dsh/bridge.ts'

test('WeRead catalog is explicit, session-scoped and separate from the tool and draft transport',async()=>{
  const {signal}=new AbortController()
  let queries=0
  const client=createClient(async()=>{throw Error('unexpected workbench command')},{
    id:'session-A',draft:()=>{throw Error('unexpected chat access')},
    weReadSkill:cancel=>checkWeReadSkill({list:async(query,sig)=>{
      queries++
      assert.deepEqual(query,{sessionId:'session-A'})
      assert.equal(sig,signal)
      return {ok:true,value:{skills:[{name:'weread-skills',modelInvocable:true,path:'never expose'}]}}
    }},'session-A',cancel),
  })
  assert.equal(queries,0)
  assert.equal(await client.session?.weReadSkill?.(signal),'model')
  assert.equal(queries,1)
  assert.equal(createClient(async()=>({ok:false}),{id:'old',draft:()=>'blocked'}).session?.weReadSkill,undefined)
})

test('WeRead catalog distinguishes a manual skill, a missing entry and an unavailable listing',async()=>{
  const {signal}=new AbortController()
  const query=(name:string)=>checkWeReadSkill({list:async()=>({ok:true,value:{skills:[{name,modelInvocable:false}]}})},'a',signal)
  assert.equal(await query('weread-skills'),'user')
  assert.equal(await query('weread-skills-helper'),'absent')
  assert.equal(await checkWeReadSkill(undefined,'a',signal),'unknown')
  assert.equal(await checkWeReadSkill({list:async()=>({ok:false})},'a',signal),'unknown')
  assert.equal(await checkWeReadSkill({list:async()=>{throw Error('private host detail')}},'a',signal),'unknown')
  const cancel=new AbortController()
  assert.equal(await checkWeReadSkill({list:async()=>{
    cancel.abort()
    return {ok:true,value:{skills:[]}}
  }},'a',cancel.signal),'unknown')
})
