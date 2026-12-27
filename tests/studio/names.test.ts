import test from 'node:test'
import assert from 'node:assert/strict'
import {builtins,samplePeople} from '../../packages/contracts/studio.ts'
import {readNames} from '../../packages/ui/studio/names.ts'

const r={...builtins[1].settings.rules,people:samplePeople}
test('tabular names use explicit systems, preserve existing entries and allow replacing this draft',()=>{
  const sheet='\ufeff原名\t中文译名\t拉丁转写\t姓名体系\r\nIsaac Newton\t艾萨克·牛顿\tIsaac Newton\t拉丁\r\n秋山\t秋山\tAkiyama\t汉字姓名\r\nMia\t米娅\r\nАнтон\t安东\tAnton\tother\n'
  const table=readNames(sheet,r,'append')
  assert.equal(table.count,4)
  assert.equal(table.people.length,7)
  assert.equal(table.people[3].source,'Isaac Newton')
  assert.deepEqual(table.people.slice(3).map(p=>p.system),['latin','han','unknown','other'])
  assert.equal(samplePeople.length,3)
  const next=readNames('Newton\t牛顿先生\tNewton\tLatin',r,'replace')
  assert.equal(next.people.length,1)
  assert.equal(next.people[0].chinese,'牛顿先生')
  assert.equal(samplePeople[0].chinese,'牛顿')
})
test('duplicate, malformed, missing, oversized and ambiguous rows are never partially imported',()=>{
  assert.throws(()=>readNames('Newton\t牛顿',r,'append'),/原名/)
  assert.throws(()=>readNames('Mia\t米娅\nMia\t米亚',r,'replace'),/原名/)
  assert.throws(()=>readNames('Mia\t米娅\n错误',r,'replace'),/第 2 行/)
  assert.throws(()=>readNames('Mia\t米娅\tMia\t随意',r,'append'),/姓名体系/)
  assert.throws(()=>readNames('\tMia\t米娅',r,'replace'),/原名/)
  assert.throws(()=>readNames('原名\t中文译名',r,'replace'),/没有/)
  assert.throws(()=>readNames(Array.from({length:80},(_,i)=>'P'+i+'\t甲').join('\n'),r,'append'),/80/)
  assert.equal(r.people.length,3)
})
