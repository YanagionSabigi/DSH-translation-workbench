import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {Library} from '../../packages/core/index.ts'
import type {HumanCommand, Intent} from '../../packages/contracts/index.ts'

export function library() {
  const tmp = join(process.cwd(), '.local', 'tmp')
  mkdirSync(tmp, {recursive:true})
  const root = mkdtempSync(join(tmp, 'library-'))
  const db = new Library(root, 'dsh-agent', true)
  const project = db.init({kind: 'demo'})
  const {project_id} = project
  const command = (body: Intent, key = randomUUID()): HumanCommand => ({...body, project_id, idempotency_key: key})
  const write = (body: Intent) => db.write(command(body))
  const view = () => db.open(project_id)
  return {root, db, project, project_id, command, write, view}
}

import {identity, type Job} from '../../packages/contracts/model.ts'
import type {PlanRequest} from '../../packages/contracts/index.ts'
import mock from '../fixtures/mock-result.json' with {type: 'json'}

export function workflow() {
  const client = library()
  const {project_id, db, write, view} = client
  function begin(operation: PlanRequest['operation'] = 'translate', count = 5) {
    const request = {operation, segment_ids: view().segments.slice(0,count).map(s => s.segment_id), instruction:''}
    const plan = db.preview(project_id, request)
    const receipt = write({command:'execute', request, input_hash:plan.input_hash})
    return view().jobs.find(j => j.job_id === receipt.changed_ids[0])!
  }
  const result = (job: Job) => ({...identity(job), result_id:randomUUID(),
    result:{items:structuredClone(mock.items.slice(0,job.plan.base.length))}})
  const adopt = (n: number) => {
    const s = view().segments[n]
    const candidate = view().candidates.find(c => c.base.segment_id === s.segment_id && c.status === 'pending')!
    return write({command:'adopt', candidate_id:candidate.candidate_id, segment_id:s.segment_id, expected_version:s.version})
  }
  return {...client, begin, result, adopt}
}

import type {Proposal, Decision} from '../../packages/contracts/model.ts'

export function reviewing(together = false) {
  const client = workflow()
  const {begin, db, result, adopt, view, write} = client
  db.receive(result(begin('translate', 2)))
  adopt(0)
  adopt(1)
  const spans = view().segments.slice(0, 2).map(s => ({
    segment_id:s.segment_id, source_version:s.source_version, text_layer:'target' as const,
    layer_version:s.target_version, start:0, end:[...s.target_text].length, exact:s.target_text, prefix:'', suffix:'',
  }))
  for (const group of together ? [spans] : spans.map(s => [s])) {
    write({command:'annotate',spans:group,body:'请修正措辞'})
  }
  const job = begin('propose_revision', 2)
  const packet = result(job)
  const items = packet.result.items.map((i,n) => ({...i, text:'修订'+n+' '+i.text,reason:'测试提案'}))
  db.receive({...packet, result:{items}})
  function decide(q: Proposal, action:'accept'|'keep'|'comment'|'edit', value = '') {
    const args = {command:'decide' as const, proposal_id:q.proposal_id, expected_version:q.version,
      patch_hash:q.patch_hash, display_material_hash:q.display_material_hash}
    if (action === 'edit') write({...args,action,final_content:value})
    else if (action === 'comment') write({...args,action,body:value})
    else write({...args,action})
    return view().decisions.at(-1)!
  }
  function apply(q: Proposal, d: Decision) {
    return client.command({command:'apply',proposal_id:q.proposal_id, expected_version:q.version,
      decision_id:d.decision_id, patch_hash:d.patch_hash})
  }
  return {...client, decide, apply, items}
}
