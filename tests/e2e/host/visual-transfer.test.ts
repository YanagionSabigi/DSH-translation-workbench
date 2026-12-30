import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createClient} from '../../../packages/adapters/dsh/bridge.ts'
import {VisualTransfers,type VisualPart} from '../../../packages/adapters/dsh/visual-transfer.ts'
import {materialRequest} from '../../../packages/contracts/book-material.ts'
import {blockBytes,textLimit} from '../../../packages/contracts/publication.ts'

const source={kind:'indexed',id:'a'.repeat(64)} as const
const key='b'.repeat(64),token='c'.repeat(64)
const reply=JSON.stringify({request_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',items:Array.from({length:1050},(_,i)=>({
  id:'img-'+i,kind:'decoration',reason:'页饰与污渍 📖 '.repeat(32),
}))})
const ids=Array.from({length:25000},(_,i)=>'img-'+String(i).padStart(5,'0'))

test('large manual replies and bulk decisions respect the DSH request limit on every call',async()=>{
  for(const operation of [{kind:'readScreen',token,reply},{kind:'omitDecorations',token,ids}] as const){
    assert.ok(JSON.stringify(operation).length>250000)
    const sent:VisualPart[]=[],transfers=new VisualTransfers()
    let applied=0
    const client=createClient(async raw=>{
      assert.ok(raw.length<=250000,'DSH refuses oversized envelopes')
      const {session,binding,body}=JSON.parse(raw)
      assert.equal(session,'active')
      if(body.type==='workspace.v1')return {ok:true,value:JSON.stringify({ok:true,data:{binding:'root'}})}
      assert.equal(binding,'root')
      sent.push(body)
      const result=transfers.accept(binding,body)
      if(result.request){
        const payload=materialRequest.parse(result.request)
        assert.deepEqual(payload,{type:'book-material.v1',source,action:{command:'visual',key,operation}})
        applied++
      }
      return {ok:true,value:JSON.stringify({ok:true,data:result.request?{applied}:result})}
    },{id:'active',draft:()=>'blocked'})
    const data=await client.session!.materials(source,{command:'visual',key,operation})
    assert.deepEqual(data,{applied:1})
    assert.ok(sent.length>1)
    // A partial transfer cannot be resumed under a different session, source or revision.
    const [first,second]=sent,other='e'.repeat(64)
    assert.throws(()=>transfers.accept('root',{...first,size:textLimit+1}))
    assert.throws(()=>transfers.accept('root',{...first,kind:'mark'}))
    assert.throws(()=>transfers.accept('root',{...first,data:'!'}))
    assert.deepEqual(transfers.accept('root',first),{received:blockBytes})
    assert.deepEqual(transfers.accept('root',first),{received:blockBytes})
    assert.throws(()=>transfers.accept('new binding',second),/中断/)
    for(const prop of [{token:other},{source:{...source,id:other}},{key:other},{sha256:other}]){
      assert.throws(()=>transfers.accept('root',{...second,...prop}),/中断/)
    }
    assert.throws(()=>transfers.accept('root',{...first,data:'AAAA'+first.data.slice(4)}),/中断/)
    transfers.close()
    assert.throws(()=>transfers.accept('root',second),/中断/)
    assert.throws(()=>sent.forEach(p=>transfers.accept('root',{...p,sha256:other})),/中断/)
    transfers.close()
  }
})

test('leaving the session between chunks never submits the final part',async()=>{
  let active=true,parts=0
  const client=createClient(async raw=>{
    const {body}=JSON.parse(raw)
    if(body.type==='workspace.v1')return {ok:true,value:JSON.stringify({ok:true,data:{binding:'root'}})}
    assert.equal(body.type,'visual-part.v1')
    parts++
    active=false
    return {ok:true,value:JSON.stringify({ok:true,data:{received:blockBytes}})}
  },{id:'active',draft:()=>'blocked',workspace:{bind(){},check:()=>active,invalidate(){},draftRevision:()=>1}})
  await assert.rejects(client.session!.materials(source,{command:'visual',key,operation:{kind:'readScreen',token,reply}}),/会话/)
  assert.equal(parts,1)
})
