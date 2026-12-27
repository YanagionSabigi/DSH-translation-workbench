import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {reserveProjects} from '../../packages/adapters/dsh/ownership.ts'

test('T07 the host child owns the project lock even if its launcher is gone',()=>{
  const tmp=join(process.cwd(),'.local','tmp')
  mkdirSync(tmp,{recursive:true})
  const root=mkdtempSync(join(tmp,'owner-'))
  const a=reserveProjects(root)
  try {
    assert.throws(()=>reserveProjects(root),/其他宿主/)
  } finally {a()}
  const b=reserveProjects(root)
  b()
})
