import {suggestionOf} from '../contracts/model.ts'
import {isAudit} from '../contracts/agents.ts'
import {formatter} from './rules/format.ts'
import {propose} from './proposals.ts'
import {randomUUID} from 'node:crypto'
import {ensure, planRequest, validateRows, type HumanCommand, type Envelope, type PlanRequest} from '../contracts/index.ts'
import type {Base, Executor, Job, Plan, Project, RunIdentity, Segment} from '../contracts/model.ts'
import type {Change} from './ledger.ts'
import {fingerprint, segment} from './state.ts'
import {replaceTarget} from './review.ts'

import {resolveAgent, roleSystem, objectives, checkEvidence} from './roles.ts'

function baseOf(s: Segment): Base {
  const {node_id: _node, target_state: _state, ...base} = s
  return base
}

export function preview(p: Project, input: PlanRequest, executor: Executor): Plan {
  const request = planRequest.parse(input)
  const ids = new Set(request.segment_ids)
  ensure(ids.size === request.segment_ids.length, 'DUPLICATE_ID', '选择范围中有重复段落。')
  const base = p.segments.filter(s => ids.has(s.segment_id)).map(baseOf)
  ensure(base.length === ids.size, 'UNKNOWN_ID', '所选段落不属于该项目。')
  const role=request.operation
  const agent=resolveAgent(p,request)
  const revision=role==='propose_revision'
  const reading=role==='review_feedback'
  const chosen=request.annotation_ids
  ensure(!chosen||reading,'INVALID_SCOPE','只有反馈审校可以指定反馈清单。')
  const notes=revision||reading?p.annotations.filter(a=>a.status==='open'&&
    (reading||!a.feedback)&&(!chosen||chosen.includes(a.annotation_id))&&a.spans.some(x=>ids.has(x.segment_id))):[]
  ensure(!chosen||chosen.length===notes.length&&new Set(chosen).size===notes.length,
    'INVALID_SCOPE','所选反馈已变化或与段落不符，请重新选择。')
  if(role==='translate'){
    ensure(base.every(s=>s.target_version===0),'HAS_TARGET','已有工作译稿，请选用校润提案。')
  }else{
    ensure(base.every(s=>s.target_version>0),'NO_TARGET','本任务需要现有译稿。')
    ensure(notes.every(a=>a.spans.every(x=>ids.has(x.segment_id))),'PARTIAL_SPAN','请选全跨段批注涉及的段落。')
    ensure(notes.length<=50,'INVALID_SCOPE','本次最多处理 50 条反馈，请缩小范围。')
    if(reading)ensure(base.every(s=>notes.some(a=>a.spans.some(x=>x.segment_id===s.segment_id))),
      'NO_ANNOTATION','反馈审校需要每段至少一条已提交且仍有效的反馈。')
  }

  const rules=request.rules
  const format=rules && formatter(rules)
  const policy=rules && format && {
    version:'style-v1',
    punctuation:{source:'保留原标点',full:'中文全角标点，半角数字',half:'半角标点，标点组后按需加一个空格，保留顿号'}[rules.punctuation],
    quotation:{follow:'跟随标点',preserve:'保留引号',corner:'直角引号，外层「」，内层『』'}[rules.quotes],
    spacing:rules.spacing?'汉字与西文或数字间加空格，数字与单位相连':'保留已有空格',
    name_mode:rules.mode,
    name_map:[...new Map(base.flatMap(s=>format(s.source_text).matches).map(m=>[m.source,m])).values()],
    style:rules.extra,
  }
  const system=roleSystem(agent,!!policy)
  const prompt = objectives[role] + '\n' + JSON.stringify({
    instruction: request.instruction,
    ...(policy?{policy}:{}),
    segments: base.map(s => ({
      segment_id:s.segment_id, source_text:s.source_text, protected_tokens:s.protected_tokens,
      ...(role!=='translate'?{target_text:s.target_text}:{}),
      ...(revision||reading ? {
        annotations:notes.filter(a=>a.spans.some(x=>x.segment_id===s.segment_id)).map(a=>({
          annotation_id:a.annotation_id,
          selections:a.spans.filter(x=>x.segment_id===s.segment_id)
            .map(x=>({layer:x.text_layer,quote:x.exact,start:x.start,end:x.end})),
          note:a.body,
          ...(suggestionOf(a)?{suggested_text:suggestionOf(a)}:{}),
        })),
        comments:p.decisions.filter(d => d.action === 'comment' && p.proposals.some(q =>
          q.proposal_id === d.proposal_id && q.status === 'proposed' &&
          q.patches.some(x => x.entity_id === s.segment_id))).map(d => d.comment),
      } : {}),
    })),
  }, null, 2)
  const data = {project_id:p.project_id, executor, model_id: executor === 'fixture' ? 'demo-v1' : 'deepseek-v4-flash',
    rule_snapshot_id:p.rule_snapshot_id, request, system, prompt, base,
    ...(rules?{task_rules_hash:fingerprint({version:'style-v1',rules})}:{}),
    agent,notes:structuredClone(notes),annotation_ids:notes.map(a=>a.annotation_id)}
  return {...data, input_hash:fingerprint(data)}
}

export function begin(p: Project, c: Extract<HumanCommand,{command:'execute'}>, executor: Executor) {
  ensure(!p.jobs.some(j => j.state === 'running' || j.state === 'cancelling'), 'BUSY', '本项目已有未完成的任务。')
  ensure(executor !== 'fixture' || p.kind === 'demo' || isAudit(c.request.operation), 'DEMO_ONLY', '演示执行器仅限内置样例。')
  const plan = preview(p, c.request, executor)
  ensure(plan.input_hash === c.input_hash, 'STALE', '材料已有变化，请重新预览任务。')
  const job_id = randomUUID()
  p.jobs.push({job_id, request_id:randomUUID(), run_id:randomUUID(), version:1, epoch:1, plan,
    created_at:new Date().toISOString(), state:'running', conflicts:[]})
  return {ids:[job_id]}
}

export function findRun(p: Project, run: RunIdentity): Job {
  const job = p.jobs.find(j => j.job_id === run.job_id)
  ensure(job && p.project_id === run.project_id && job.run_id === run.run_id &&
    job.request_id === run.request_id && job.plan.input_hash === run.input_hash,
    'WRONG_RUN', '回传与任务身份不符。')
  return job
}

export function receive(p: Project, input: Envelope): Change {
  const job = findRun(p, input)
  if (job.state !== 'running' || job.epoch !== input.epoch) {
    return {ids:[], status:'ignored', errors:['LATE_RESULT']}
  }
  const plan = job.plan
  const rows = validateRows(plan.base, input.result, plan.request.operation)
  checkEvidence(plan,rows)
  if(plan.request.operation!=='translate')job.findings=structuredClone(rows)
  const ids = [job.job_id]
  for (const [i, base] of plan.base.entries()) {
    const incoming = rows[i]
    const current = baseOf(segment(p, base.segment_id))
    if (fingerprint(base) !== fingerprint(current) || p.rule_snapshot_id !== plan.rule_snapshot_id) {
      job.conflicts.push({base, current, incoming})
      continue
    }
    if (plan.request.operation !== 'translate') continue
    const candidate_id = randomUUID()
    p.candidates.push({candidate_id, job_id:job.job_id, base, text:incoming.text, status:'pending'})
    ids.push(candidate_id)
  }
  if (plan.request.operation !== 'translate') ids.push(...propose(p, job, rows))
  job.state = job.conflicts.length ? 'partial' : 'succeeded'
  job.version++
  job.result_id = input.result_id
  return {ids, status:job.conflicts.length ? 'partial' : 'ok',
    errors:job.conflicts.map(c => 'CONFLICT:' + c.base.segment_id)}
}

export function adopt(p: Project, c: Extract<HumanCommand,{command:'adopt'}>) {
  const s = segment(p, c.segment_id)
  const candidate = p.candidates.find(x => x.candidate_id === c.candidate_id)
  ensure(candidate?.status === 'pending' && candidate.base.segment_id === s.segment_id &&
    c.expected_version === s.version && fingerprint(baseOf(s)) === fingerprint(candidate.base) && !s.target_version,
    'STALE', '候选已过期或译稿已变动。')
  candidate.status = 'adopted'
  replaceTarget(p, s, candidate.text, 'draft')
  return {ids:[s.segment_id,c.candidate_id]}
}

export function cancel(p: Project, c: Extract<HumanCommand,{command:'cancel'}>) {
  const job = p.jobs.find(j => j.job_id === c.job_id)
  ensure(job && job.version === c.expected_version && job.epoch === c.epoch && job.state === 'running',
    'STALE', '任务状态已经变化。')
  job.state = 'cancelling'
  job.epoch++
  job.version++
  return {ids:[job.job_id]}
}
