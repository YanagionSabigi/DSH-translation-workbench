import {test} from 'node:test'
import assert from 'node:assert/strict'
import {paperId,paperRequest} from '../../packages/contracts/paper.ts'
import {randomUUID} from 'node:crypto'

test('arXiv identifiers, versioned links and arXiv DOIs all use the source-aware route',()=>{
  for(const [example,code] of [
    [' 2307.01234 ','2307.01234'],['arXiv:2307.01234v2','2307.01234v2'],['ARXIV： 1209.1234 [math.CO]','1209.1234'],
    ['arxiv:0704.0001','0704.0001'],['https://arxiv.org/abs/2307.01234v12','2307.01234v12'],
    ['http://www.arxiv.org/pdf/2307.01234.pdf?download=1#page=2','2307.01234'],
    ['arxiv.org/html/2307.01234v1/','2307.01234v1'],['https://arxiv.org/src/2402.12345','2402.12345'],
    ['https://export.arxiv.org/e-print/math.GT/0309136','math/0309136'],['hep-th/9901001v3','hep-th/9901001v3'],
    ['arxiv:math/0309136','math/0309136'],['10.48550/arXiv.1706.03762','1706.03762'],
    ['https://doi.org/10.48550/arxiv.hep-th/9901001','hep-th/9901001'],
  ])assert.deepEqual(paperId(example),{kind:'arxiv',code},example)
})
test('DOI links are decoded once and preserve meaningful punctuation and case',()=>{
  for(const sample of ['10.1234/A-b_c.(3)','DOI: 10.1234/A-b_c.(3)','doi.org/10.1234/A-b_c.%283%29',
    'https://dx.doi.org/10.1234/A-b_c.(3)?ref=library#page=2'])
    assert.deepEqual(paperId(sample),{kind:'doi',code:'10.1234/A-b_c.(3)'})
  assert.equal(paperId('doi:10.55555/foo/bar;z').code,'10.55555/foo/bar;z')
})
test('a paper identifier never serves as an arbitrary URL or filesystem path',()=>{
  for(const value of ['arXiv:','arxiv:2413.00001','2501.123','2306.00001v0','foo/2501999',
    'https://arxiv.org.example.org/abs/2307.01234','https://example.org/pdf/2404.00021','http://localhost',
    'https://arxiv.org@private.example/abs/2307.01234','https://user@arxiv.org/abs/2307.01234',
    'https://doi.org:3000/10.1234/ab','https://doi.org/10.1234/%0a','10.1234/../root','10.1234/bad\\path',
    '10.1234/a\nb','10.1/test','10.1016/','x'.repeat(516),'https://arxiv.org/abs/2307.01234/..']){
    assert.throws(()=>paperId(value),/arXiv|DOI/,value)
  }
  const req={type:'paper.v1',command:'begin',id:randomUUID(),identifier:'2307.01234'}
  assert.ok(paperRequest.safeParse(req).success)
  assert.equal(paperRequest.safeParse({...req,url:'https://localhost/'}).success,false)
})
