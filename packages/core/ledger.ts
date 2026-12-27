import {randomUUID} from 'node:crypto'
import {Storage} from './storage.ts'
import {ensure, id} from '../contracts/index.ts'
import type {AuditEvent, Project, Receipt} from '../contracts/model.ts'
import {fingerprint} from './state.ts'

export type Change = {ids: string[], status?: Receipt['status'], errors?: string[]}

function versions(p: Project) {
  return Object.fromEntries([
    ...p.segments.map(s => [s.segment_id, s.version]),
    ...p.jobs.map(j => [j.job_id, j.version]),
    ...p.proposals.map(q => [q.proposal_id, q.version]),
    ...p.annotations.map(a => [a.annotation_id, a.version]),
  ]) as Record<string, number>
}

export class Ledger extends Storage {
  revision(projectId: string, revision: number): Project {
    return this.access(projectId, false, db => {
      const row = db.prepare('SELECT state FROM revisions WHERE revision = ?').get(revision)
      ensure(row, 'NOT_FOUND', '版本不存在。')
      return JSON.parse(String(row.state))
    })
  }

  /** Commands run synchronously inside one short SQLite write transaction. */
  protected transact(projectId: string, command: string, key: string, payload: unknown,
    actor: AuditEvent['actor'], change: (project: Project, receiptId: string) => Change) {
    id.parse(key)
    const digest = fingerprint(payload)
    return this.access(projectId, true, (db, state): Receipt => {
      const previous = db.prepare('SELECT payload_hash,receipt FROM ledger WHERE command=? AND request_key=?')
        .get(command, key)
      if (previous) {
        ensure(previous.payload_hash === digest, 'KEY_REUSED', '同一请求编号对应不同内容，已拒绝。')
        return JSON.parse(String(previous.receipt))
      }
      const receipt_id = randomUUID()
      const before_versions = versions(state)
      const {ids, status = 'ok', errors = []} = change(state, receipt_id)
      if (status !== 'ignored') {
        state.project_revision++
        db.prepare('INSERT INTO revisions VALUES (?, ?)').run(state.project_revision, JSON.stringify(state))
      }
      const receipt: Receipt = {receipt_id, status, resulting_revision: state.project_revision, changed_ids: ids, errors}
      const event: AuditEvent = {event_id: randomUUID(), project_revision: state.project_revision, actor,
        action: command, entity_ids: ids, command_id: key, receipt_id, time: new Date().toISOString(),
        before_versions, after_versions: versions(state)}
      db.prepare('INSERT INTO ledger VALUES(?,?,?,?,?,?)').run(command, key, digest,
        JSON.stringify(receipt), JSON.stringify(event), actor === 'executor' ? JSON.stringify(payload) : null)
      return receipt
    })
  }
}
