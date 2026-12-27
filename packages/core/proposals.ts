import {randomUUID} from 'node:crypto'
import {ensure, checkTokens, type HumanCommand, type ResultRow} from '../contracts/index.ts'
import type {Job, Patch, Project, Proposal} from '../contracts/model.ts'
import {fingerprint, hash, segment} from './state.ts'
import {replaceTarget} from './review.ts'

/** Spans connecting multiple paragraphs must be reviewed and applied as a single change. */
function groups(p: Project, job: Job) {
  const components = job.plan.base.map(s => [s.segment_id])
  const notes = p.annotations.filter(a => job.plan.annotation_ids.includes(a.annotation_id))
  for (const note of notes) {
    const members = components.filter(group => note.spans.some(x => group.includes(x.segment_id)))
    for (const tail of members.slice(1)) {
      members[0].push(...tail)
      components.splice(components.indexOf(tail), 1)
    }
  }
  return components.map(group => ({
    targets:job.plan.base.filter(s => group.includes(s.segment_id)),
    notes:notes.filter(a => a.spans.some(x => group.includes(x.segment_id))),
  }))
}

function material(p: Project, q: Proposal) {
  const job=p.jobs.find(j=>j.job_id===q.job_id)
  return fingerprint({patches:q.patches, reason:q.reason, dependency_snapshot:q.dependency_snapshot,
    ...(job?.plan.agent?{plan:job.plan,findings:job.findings}:{}),
    annotations:p.annotations.filter(a => q.annotation_ids.includes(a.annotation_id)),
    sources:q.patches.map(x => segment(p, x.entity_id).source_hash)})
}

export function propose(p: Project, job: Job, rows: ResultRow[]) {
  const created: string[] = []
  const byId = new Map(rows.map(row => [row.segment_id, row]))
  for (const {targets, notes} of groups(p, job)) {
    if (targets.some(t => job.conflicts.some(c => c.base.segment_id === t.segment_id)) ||
        notes.some(note => note.status !== 'open')) {
      for (const base of targets) {
        if (!job.conflicts.some(c => c.base.segment_id === base.segment_id)) {
          job.conflicts.push({base, current:{...segment(p, base.segment_id)}, incoming:byId.get(base.segment_id)!})
        }
      }
      continue
    }
    if(targets.some(t=>byId.get(t.segment_id)?.review?.outcome==='clarify')||
        targets.every(t=>byId.get(t.segment_id)!.text===t.target_text))continue
    const patches = targets.map((s): Patch => ({
      entity_type:'segment', field:'target_text', entity_id:s.segment_id, expected_version:s.version,
      before_hash:s.target_hash, before:s.target_text, after:byId.get(s.segment_id)!.text,
      source_version:s.source_version, target_version:s.target_version,
    }))
    const q: Proposal = {proposal_id:randomUUID(), version:1, job_id:job.job_id, patches,
      reason:targets.map(t => byId.get(t.segment_id)!.reason).join('\n'),
      annotation_ids:notes.map(a => a.annotation_id), dependency_snapshot:job.plan.rule_snapshot_id,
      patch_hash:fingerprint(patches), display_material_hash:'', status:'proposed'}
    q.display_material_hash = material(p, q)
    p.proposals.push(q)
    created.push(q.proposal_id)
  }
  return created
}

function verify(p: Project, proposal_id: string, expected_version: number) {
  const q = p.proposals.find(q => q.proposal_id === proposal_id)
  ensure(q, 'NOT_FOUND', '找不到提案。')
  ensure(q.version === expected_version && q.status !== 'stale' &&
    q.dependency_snapshot === p.rule_snapshot_id && q.patch_hash === fingerprint(q.patches) &&
    q.display_material_hash === material(p, q), 'STALE', '提案内容或依赖已变化，请重新审核。')
  for (const patch of q.patches) {
    const s = segment(p, patch.entity_id)
    ensure(s.version === patch.expected_version && s.source_version === patch.source_version &&
      s.target_version === patch.target_version && s.target_hash === patch.before_hash &&
      hash(s.target_text) === patch.before_hash && s.target_text === patch.before,
      'STALE', '审核后段落已改动，未应用任何修改。')
  }
  return q
}

export function decide(p: Project, c: Extract<HumanCommand,{command:'decide'}>,receipt_id:string) {
  const q = verify(p, c.proposal_id, c.expected_version)
  ensure(q.status === 'proposed' && q.patch_hash === c.patch_hash &&
    q.display_material_hash === c.display_material_hash, 'STALE', '页面已过期，请重新核对差异。')
  const confirmed = c.action === 'accept' || c.action === 'edit'
  const patches = confirmed ? structuredClone(q.patches) : []
  if (c.action === 'edit') {
    ensure(patches.length === 1, 'GROUP_EDIT', '跨段提案须整体接受或退回。')
    checkTokens(segment(p, patches[0].entity_id).protected_tokens, c.final_content)
    patches[0].after = c.final_content
  }
  const decision_id = randomUUID()
  p.decisions.push({decision_id, proposal_id:q.proposal_id, proposal_version:q.version, actor:'owner',
    submitted_at:new Date().toISOString(), action:c.action, display_material_hash:q.display_material_hash,
    final_content:patches, patch_hash:fingerprint(patches), ...(c.action === 'comment' ? {comment:c.body} : {})})
  if (confirmed) q.status = 'approved'
  else if (c.action === 'keep') q.status = 'rejected'
  q.version++
  // The human can explicitly request both operations in one owner transaction.
  // Reuse the full application checks, including the frozen manual patch hash.
  if (confirmed && c.apply_now) {
    const result=apply(p,{command:'apply',project_id:c.project_id,idempotency_key:c.idempotency_key,
      proposal_id:q.proposal_id,expected_version:q.version,decision_id,patch_hash:fingerprint(patches)},receipt_id)
    return {ids:[decision_id,...result.ids]}
  }
  return {ids:[decision_id, q.proposal_id]}
}

export function apply(p: Project, c: Extract<HumanCommand,{command:'apply'}>, receipt_id: string) {
  const q = verify(p, c.proposal_id, c.expected_version)
  const d = p.decisions.find(d => d.decision_id === c.decision_id)
  ensure(q.status === 'approved' && d?.proposal_id === q.proposal_id && d.proposal_version + 1 === q.version &&
    (d.action === 'accept' || d.action === 'edit') && d.actor === 'owner',
    'NOT_APPROVED', '请先由审核人批准这份修改。')
  ensure(d.display_material_hash === q.display_material_hash && d.patch_hash === c.patch_hash &&
    d.patch_hash === fingerprint(d.final_content) && d.final_content.length === q.patches.length &&
    (d.action === 'edit' || d.patch_hash === q.patch_hash), 'STALE', '批准指纹不匹配，未写入。')
  for (const [i, patch] of d.final_content.entries()) {
    ensure(fingerprint({...patch, after:q.patches[i].after}) === fingerprint(q.patches[i]),
      'STALE', '目标版本或内容不匹配。')
    checkTokens(segment(p, patch.entity_id).protected_tokens, patch.after)
  }
  // All preconditions checked, still within the same BEGIN IMMEDIATE transaction.
  q.status = 'applied'
  q.version++
  for (const note of p.annotations.filter(a => q.annotation_ids.includes(a.annotation_id))) {
    note.status = 'resolved'
    note.version++
  }
  for (const patch of d.final_content) replaceTarget(p, segment(p, patch.entity_id), patch.after, 'reviewed')
  const apply_id = randomUUID()
  p.applications.push({apply_id, decision_ids:[d.decision_id], idempotency_key:c.idempotency_key,
    base_versions:d.final_content.map(x => x.expected_version), patch_hashes:[d.patch_hash],
    before_revision:p.project_revision, after_revision:p.project_revision+1, status:'applied', receipt_id})
  return {ids:[apply_id, q.proposal_id, ...d.final_content.map(x => x.entity_id)]}
}
