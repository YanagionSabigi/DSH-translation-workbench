// Real local PDF reader, no OCR, library accounts or chat sends.
import {test} from 'node:test'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sample} from '../../tools/ui-preview/workbench.mjs'

test('annotated PDF · highlight, comment, physical page and note preview, no source writes',async t=>{
  const b=await sample()
  t.after(()=>b.pub.close())
  const dir=join(b.project,'工作文件','审校反馈'),path=join(dir,'通读批注.pdf')
  mkdirSync(dir)
  execFileSync('python',['-E','-P','-B','-X','utf8','-c',[
    'import pymupdf as p,sys',
    'with p.open() as doc:',
    ' doc.new_page()',
    ' page=doc.new_page()',
    ' page.insert_text((40,70),"Recheck the harbour before sailing.")',
    ' mark=page.add_highlight_annot(page.search_for("harbour"))',
    ' mark.set_info(content="Port instead?")',
    ' mark.update()',
    ' page.add_text_annot((100,200),"Check tide")',
    ' doc.save(sys.argv[1])',
  ].join('\n'),path])
  const prior=readFileSync(path),file=b.list().find(f=>f.name==='通读批注.pdf')
  const preview=key=>b.pub.materials({type:'book-material.v1',source:b.source,action:{command:'pdf_notes',key}})
  const notes=await preview(file.key)
  assert.equal(notes.total,2)
  assert.equal(notes.pages,2)
  assert.equal(notes.sample[0].page,2)
  assert.equal(notes.sample[0].quote,'harbour')
  assert.equal(notes.sample[0].comment,'Port instead?')
  assert.equal(notes.sample[1].comment,'Check tide')
  assert.deepEqual(readFileSync(path),prior)
  await assert.rejects(async()=>preview(b.term.key),/PDF/)
  writeFileSync(path,'Replaced')
  await assert.rejects(async()=>preview(file.key),/PDF/)
})
