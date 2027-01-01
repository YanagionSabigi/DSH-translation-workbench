import assert from 'node:assert/strict'
import {test} from 'node:test'
import dns from 'node:dns/promises'
import https from 'node:https'
import {syncBuiltinESMExports} from 'node:module'
import {PassThrough} from 'node:stream'
import {publicGet} from '../../packages/core/publication/paper-http.ts'

type Options={
  servername:string,agent:unknown,signal:AbortSignal,headers:Record<string,string>
  lookup:(host:string,options:object,done:(error:Error|null,ip:string,family:number)=>void)=>void
}

test('paper HTTPS uses the validated address per hop, bounds the response and never follows a private destination',async t=>{
  const answers:string[]=[],requests:string[]=[]
  const ip='93.184.216.34'
  const signal=new AbortController().signal
  t.mock.method(dns,'lookup',async(host:string)=>{
    answers.push(host)
    return [{address:ip},...(host==='blocked.example'?[{address:'10.0.0.19'}]:[])]
  })
  t.mock.method(https,'get',(url:URL,options:Options,receive:(res:PassThrough)=>void)=>{
    requests.push(url.href)
    assert.equal(options.agent,false)
    assert.equal(options.signal,signal)
    assert.equal(options.servername,url.hostname)
    assert.equal(options.headers['Accept-Encoding'],'identity')
    assert.equal(options.headers.Authorization,undefined)
    assert.equal(options.headers.Cookie,undefined)
    let address:string|undefined
    options.lookup(url.hostname,{},(error,value,family)=>{
      assert.equal(error,null)
      assert.equal(family,4)
      address=value
    })
    assert.equal(address,ip)
    const req=Object.assign(new PassThrough(),{setTimeout:()=>{}})
    const redirects:Record<string,string>={'/start':'https://pdf.example/doc','/inside':'https://blocked.example/',
      '/downgrade':'http://pdf.example/doc','/loop':'/loop','/other':'https://external.example/'}
    const location=redirects[url.pathname]
    queueMicrotask(()=>{
      const headers=location?{location}:url.pathname==='/over'?{'content-length':'104857600'}:{}
      const res=Object.assign(new PassThrough(),{headers,statusCode:location?302:200})
      receive(res)
      if(!res.destroyed)res.end(url.pathname==='/large'?Buffer.alloc(2*1024**2+1):'synthetic')
    })
    return req
  })
  // This test file runs in its own Node test process. Keep the real publicGet and
  // replace only DNS and TLS I/O. Never open a socket, even for redirects.
  syncBuiltinESMExports()
  try{
    const read=(path:string)=>publicGet('https://oa.example/'+path,'metadata',signal)
    assert.equal((await read('start')).body.toString(),'synthetic')
    assert.deepEqual(answers,['oa.example','pdf.example'])
    assert.deepEqual(requests,['https://oa.example/start','https://pdf.example/doc'])
    await assert.rejects(read('inside'),/地址不可用/)
    assert.ok(!requests.some(u=>u.includes('blocked.example')))
    await assert.rejects(read('downgrade'),/地址不可用/)
    await assert.rejects(publicGet('https://api.openalex.org/other','metadata',signal,'openalex'),/地址不可用/)
    await assert.rejects(read('over'),/在线导入上限/)
    await assert.rejects(read('large'),/在线导入上限/)
    await assert.rejects(read('loop'),/重复跳转/)
    assert.equal(requests.filter(u=>u.endsWith('/loop')).length,5)
    const n=answers.length
    await assert.rejects(publicGet('https://oa.example/a','pdf',AbortSignal.abort()))
    assert.equal(answers.length,n)
  }finally{
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
})
