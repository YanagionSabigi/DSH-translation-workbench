import {createReading,importFeedback} from './feedback.ts'
import {apply, decide} from './proposals.ts'
import {humanCommand, resultEnvelope, ensure, type HumanCommand, type PlanRequest, type Envelope} from '../contracts/index.ts'
import {identity, type RunIdentity} from '../contracts/model.ts'
import {Ledger} from './ledger.ts'
import {edit, annotate} from './review.ts'

import {preview, begin, receive, adopt, cancel, findRun} from './runs.ts'

const failureCodes = new Set([
  'INVALID_EVIDENCE', 'INVALID_FEEDBACK', 'INVALID_VERDICT', 'EXECUTION_FAILED', 'INVALID_RESULT', 'INVALID_SCOPE', 'UNKNOWN_ID', 'DUPLICATE_ID', 'MISSING_ID', 'MISSING_REASON',
  'PROTECTED_TOKEN', 'AUTH', 'RATE_LIMIT', 'TIMEOUT', 'MISSING_CREDENTIAL', 'INVALID_CREDENTIAL', 'NO_ADAPTER',
  'NETWORK', 'MAX_TOKENS', 'TOOL_CALL', 'INCOMPLETE', 'MODEL_UNAVAILABLE', 'ABORTED', 'NOT_CONFIGURED',
])
const runSchema = resultEnvelope.omit({result_id:true, result:true})

export class Library extends Ledger {
  preview(key: string, input: PlanRequest) {
    return this.access(key, false, (_db, state) => preview(state, input, this.executor))
  }

  receive(raw: Envelope) {
    const input = resultEnvelope.parse(raw)
    return this.transact(input.project_id, 'receive', input.result_id, input, 'executor', p => receive(p, input))
  }

  settle(raw: RunIdentity, outcome:'cancelled'|'failed'|'interrupted', diagnostic = '') {
    const run = runSchema.parse(raw)
    const error = outcome === 'interrupted' ? 'EXTERNAL_STATE_UNKNOWN' :
      outcome === 'cancelled' ? '' : failureCodes.has(diagnostic) ? diagnostic : 'EXECUTION_FAILED'
    return this.transact(run.project_id, 'settle', run.run_id, {run, outcome, error}, 'executor', p => {
      const job = findRun(p, run)
      const cancelling = job.state === 'cancelling'
      ensure(run.epoch === job.epoch - (cancelling ? 1 : 0), 'WRONG_EPOCH', '执行代次不匹配。')
      if (cancelling) {
        job.version++
        if (outcome === 'interrupted') {
          job.state = 'interrupted'
          job.error = error
          return {ids:[job.job_id], status:'interrupted', errors:[error]}
        }
        job.state = 'cancelled'
        return {ids:[job.job_id]}
      }
      if (job.state !== 'running' || job.epoch !== run.epoch) return {ids:[],status:'ignored'}
      ensure(outcome === 'failed', 'NOT_CANCELLED', '任务还未请求取消。')
      job.state = 'failed'
      job.error = error
      job.version++
      return {ids:[job.job_id],status:'failed',errors:[job.error]}
    })
  }

  // Called exactly once on ownership of an isolated project root, never on tab mount.
  recover() {
    for (const {project_id} of this.catalog().projects) {
      const before = this.open(project_id)
      for (const snapshot of before.jobs.filter(j => ['running','cancelling'].includes(j.state))) {
        const run = identity(snapshot)
        this.transact(project_id, 'recover', run.run_id, run, 'system', p => {
          const job = findRun(p, run)
          if (job.version !== snapshot.version || job.result_id) return {ids:[], status:'ignored'}
          job.state = 'interrupted'
          job.error = 'EXTERNAL_STATE_UNKNOWN'
          job.epoch++
          job.version++
          return {ids:[job.job_id],status:'interrupted',errors:[job.error]}
        })
      }
    }
  }

  write(raw: HumanCommand) {
    return this.commitOwnerCommand(raw).receipt
  }

  /** Host-only. A replay reads the old receipt and never runs the transaction callback.
   * The dispatcher sees fresh=true only after the same SQLite transaction commits. */
  commitOwnerCommand(raw: HumanCommand) {
    const c = humanCommand.parse(raw)
    // A submitted feedback file must retain its identity across devices and retries.
    if(c.command==='import_feedback')c.idempotency_key=c.feedback.submission_id
    let fresh = false
    const receipt = this.transact(c.project_id, c.command, c.idempotency_key, c, 'owner', (p, receiptId) => {
      fresh = true
      switch (c.command) {
        case 'create_reading': return createReading(p,c)
        case 'import_feedback': return importFeedback(p,c.feedback)
        case 'save_prompts': {
          const versions=p.prompt_versions??=[]
          ensure(c.expected_version===(versions.at(-1)?.version??0),'STALE','提示词已有新版本，请重新打开后核对。')
          versions.push({version:c.expected_version+1,roles:c.roles,saved_at:new Date().toISOString()})
          return {ids:[p.project_id]}
        }
        case 'edit': return edit(p, c)
        case 'annotate': return annotate(p, c)
        case 'adopt': return adopt(p, c)
        case 'execute':
          ensure(this.configured, 'NOT_CONFIGURED', '未配置模型，请检查隔离宿主的模型设置。')
          return begin(p, c, this.executor)
        case 'cancel': return cancel(p, c)
        case 'decide': return decide(p, c, receiptId)
        case 'apply': return apply(p, c, receiptId)
      }
    })
    return {receipt, fresh}
  }
}
