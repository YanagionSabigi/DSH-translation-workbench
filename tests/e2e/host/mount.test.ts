import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mountTab} from '../../../packages/adapters/dsh/mount.ts'

test('T01 a disposable single-instance tab can be mounted again', () => {
  const tabs = new Set<string>()
  const sidebar = {registerTab(tab: {id: string, single: boolean}) {
    assert.equal(tab.single, true)
    assert(!tabs.has(tab.id))
    tabs.add(tab.id)
    return () => {tabs.delete(tab.id)}
  }}
  for (let i = 0; i < 2; i++) {
    const dispose = mountTab(sidebar, () => null)
    assert.deepEqual([...tabs], ['dsh-translation-workbench'])
    dispose()
    assert.equal(tabs.size, 0)
  }
})
