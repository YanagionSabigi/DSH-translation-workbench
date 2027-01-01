import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {packTar} from 'modern-tar'
import {downloadPaper,type Getter} from '../../packages/core/publication/paper-download.ts'
import {publicAddress,requestUrl} from '../../packages/core/publication/paper-http.ts'
import {paperId} from '../../packages/contracts/paper.ts'

const a=paperId('arXiv:2201.00012v2'),doi=paperId('10.1234/a')
const pdf=Buffer.from('%PDF-1.7\n% Synthetic PDF envelope\n%%EOF\n')
const tex=Buffer.from('\\documentclass{article}\n\\begin{document}Test\\end{document}')
const html=Buffer.from('<!doctype html><title>Sign in</title>')
const get=(load:Getter,ref=a)=>downloadPaper(ref,new AbortController().signal,()=>{},load)

test('a single arXiv import keeps both versioned originals and readable TeX sources',async()=>{
  const requests:string[]=[]
  const body=gzipSync(await packTar([
    {header:{name:'main.tex',size:tex.length},body:tex},
    {header:{name:'sections/one.tex',size:4},body:'text'},
    {header:{name:'fig.pdf',size:pdf.length},body:pdf},
  ]))
  const result=await get(async(url,kind)=>{
    requests.push(url)
    return {status:200,body:kind==='pdf'?pdf:body}
  })
  assert.deepEqual(requests,['https://arxiv.org/pdf/2201.00012v2','https://arxiv.org/src/2201.00012v2'])
  assert.deepEqual(result.pdf,pdf)
  assert.deepEqual(result.source?.bytes,body)
  assert.equal(result.source?.extension,'.tar.gz')
  assert.deepEqual(result.source?.texts.map(t=>t.name),['main.tex','sections/one.tex'])
  assert.deepEqual(Buffer.from(result.source!.texts[0].data),tex)
  for(const src of [tex,gzipSync(tex)]){
    const data=await get(async(_,kind)=>({status:200,body:kind==='pdf'?pdf:src}))
    assert.deepEqual(data.source?.bytes,src)
    assert.equal(data.source?.extension,src===tex?'.tex':'.tex.gz')
  }
})

test('the untouched TeX archive survives unusual names and bounded readable copies',async()=>{
  for(const files of [['paper,final.tex','paper@revision.tex'],Array.from({length:513},(_,i)=>i+'.tex')]){
    const src=gzipSync(await packTar(files.map(name=>({header:{name,size:tex.length},body:tex}))))
    const data=await get(async(_,kind)=>({status:200,body:kind==='pdf'?pdf:src}))
    assert.ok(data.source)
    assert.deepEqual(data.source.bytes,src)
    assert.equal(data.source.texts.length,files.length===2?0:512)
    assert.match(data.notice!,/原始.*未.*展开/)
  }
})
test('valid PDF survives unavailable, malformed and PDF-only submissions without treating them as TeX',async()=>{
  for(const [status,raw] of [[403,html],[404,html],[200,pdf],[200,html],[200,gzipSync(pdf)],[200,Buffer.from([31,139,0])]] as const){
    const answer=await get(async(_,kind)=>kind==='pdf'?{status:200,body:pdf}:{status,body:raw})
    assert.deepEqual(answer.pdf,pdf)
    assert.equal(answer.source,undefined)
    assert.match(answer.notice!,/TeX/)
  }
})
test('untrusted archive names and support files can never become paths in the project',async()=>{
  const body=gzipSync(await packTar(['../out.tex','./safe.tex','con.TeX','C:/input.tex','/abs.tex','a.cmd','data:tmp.tex','a\\evil.tex']
    .map(name=>({header:{name,size:3},body:'xyz'}))))
  const result=await get(async(_,kind)=>({status:200,body:kind==='pdf'?pdf:body}))
  assert.ok(result.source?.texts.every(item=>item.name==='safe.tex')??result.notice?.includes('TeX'))
})
test('denied access, missing papers, rate limits, broken downloads and HTML are distinct',async()=>{
  for(const [status,re] of [[403,/未开放下载/],[404,/页面不存在/],[429,/频繁/],[503,/下载失败/],[200,/PDF/]] as const)
    await assert.rejects(()=>get(async()=>({status,body:html})),re)
  await assert.rejects(()=>get(async()=>({status:200,body:Buffer.from('%PDF-corrupt')})),/PDF/)
  await assert.rejects(()=>get(async()=>{throw Error('untrusted network details')}),/下载失败/)
})
test('DOI follows only open-access PDF locations for this identifier and can recover from a landing page',async()=>{
  const record={doi:'https://doi.org/10.1234/A',best_oa_location:{is_oa:true,pdf_url:'https://journals.example/login.pdf'},
    locations:[{is_oa:false,pdf_url:'https://journals.example/private'},{is_oa:true,pdf_url:'https://archive.example/open'}]}
  const seen:string[]=[]
  const result=await get(async(url,kind)=>{
    seen.push(url)
    return {status:200,body:kind==='metadata'?Buffer.from(JSON.stringify(record)):url.endsWith('open')?pdf:html}
  },doi)
  assert.deepEqual(result.pdf,pdf)
  assert.equal(result.source,undefined)
  assert.equal(seen.length,3)
  assert.match(seen[0],/^https:\/\/api\.openalex\.org\/works\//)
  assert.deepEqual(seen.slice(1),['https://journals.example/login.pdf','https://archive.example/open'])
  for(const r of [{...record,doi:'10.2222/b'}, {...record,best_oa_location:null,locations:[]}]){
    await assert.rejects(()=>get(async(_,kind)=>{assert.equal(kind,'metadata');return {status:200,body:Buffer.from(JSON.stringify(r))}},doi),/未开放下载|不匹配/)
  }
})
test('DOI prefers the published version and labels a fallback author manuscript',async()=>{
  const accepted={is_oa:true,version:'acceptedVersion',pdf_url:'https://archive.example/accepted'}
  const final={is_oa:true,version:'publishedVersion',pdf_url:'https://journal.example/published'}
  const record={doi:doi.code,best_oa_location:accepted,locations:[accepted,final]}
  for(const restricted of [false,true]){
    const order:string[]=[]
    const result=await get(async(url,kind)=>{
      if(kind==='metadata')return {status:200,body:Buffer.from(JSON.stringify(record))}
      order.push(url)
      return {status:restricted&&url===final.pdf_url?403:200,body:pdf}
    },doi)
    assert.deepEqual(order,restricted?[final.pdf_url,accepted.pdf_url]:[final.pdf_url])
    assert.match(result.notice!,restricted?/作者接受稿/:/出版版/)
  }
  await assert.rejects(()=>get(async()=>({status:403,body:html}),doi),/查询服务/)
})

test('paper transport pins public destinations and validates each redirected URL',()=>{
  for(const target of ['http://journal.example/file','https://user:secret@journal.example/','https://example.org:9999/file',
    'https://localhost/a','https://0x7f000001/','https://[::1]/','file:///tmp/a','https://10.1.2.3/'])
    assert.throws(()=>requestUrl(target))
  assert.throws(()=>requestUrl('https://arxiv.org.example.com/','https://arxiv.org/pdf/1234.01010','arxiv'))
  assert.equal(requestUrl('/docs/test','https://open.example.org/a').hostname,'open.example.org')
  for(const addr of ['127.0.0.1','192.168.0.9','10.1.2.3','172.16.0.1','169.254.169.254','100.64.0.2',
    '192.0.0.1','198.18.0.21','224.0.0.9','0.0.0.0','::1','::ffff:127.0.0.1'])
    assert.equal(publicAddress(addr),false,addr)
  assert.ok(publicAddress('8.8.8.8'))
})
