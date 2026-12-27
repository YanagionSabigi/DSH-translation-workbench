import {randomUUID} from 'node:crypto'
import {ZodError} from 'zod'
import {apiRequest, resultEnvelope, WorkbenchError} from '../../contracts/index.ts'
import {identity, type Job, type Executor} from '../../contracts/model.ts'
import {Library} from '../../core/index.ts'
import type {Model} from './model.ts'

type Pending = {signal: AbortController, work: Promise<void>}

export class ExecutionService {
  private readonly db: Library
  private readonly model: Model
  private readonly timeoutMs: number
  private readonly tasks = new Map<string, Pending>()
  constructor(root: string, executor: Executor, model: Model, configured: boolean, timeoutMs = 150000) {
    this.model = model
    this.timeoutMs = timeoutMs
    this.db = new Library(root, executor, configured)
    this.db.recover()
  }

  dispatch(raw: unknown) {
    const r = apiRequest.parse(raw)
    switch (r.type) {
      case 'catalog': return this.db.catalog()
      case 'init': return this.db.init(r.input)
      case 'open': return this.db.open(r.project_id)
      case 'preview': return this.db.preview(r.project_id,r.request)
      case 'write': {
        const c = r.input
        const {receipt, fresh} = this.db.commitOwnerCommand(c)
        if (!fresh) return receipt
        if (c.command === 'cancel') this.tasks.get(c.job_id)?.signal.abort()
        if (c.command === 'execute') {
          const [id] = receipt.changed_ids
          const job = this.db.open(c.project_id).jobs.find(j => j.job_id === id)
          if (job?.state === 'running' && !this.tasks.has(id)) {
            const signal = new AbortController()
            const work = this.complete(job, signal.signal)
              .catch(() => {console.error('工作台未能保存执行回执，请重启后核对任务状态。')})
              .finally(() => {this.tasks.delete(id)})
            this.tasks.set(id,{signal,work})
          }
        }
        return receipt
      }
    }
  }

  private async complete(job: Job, cancel: AbortSignal) {
    const run = identity(job)
    const timeout = AbortSignal.timeout(this.timeoutMs)
    const signal = AbortSignal.any([cancel,timeout])
    // A provider may block indefinitely after cancellation. A late promise can
    // settle, but cannot write to the ledger or replace a newer generation.
    const stop = Promise.withResolvers<never>()
    // A cancel request only signals the worker. Do not announce its exit until
    // it actually returns or rejects. A missed deadline leaves the exit unknown.
    const abort = () => stop.reject(timeout.reason)
    timeout.addEventListener('abort',abort,{once:true})
    try {
      const result = await Promise.race([this.model(job.plan,signal),stop.promise])
      if (timeout.aborted) throw new WorkbenchError('TIMEOUT', '请求超时。')
      const packet = resultEnvelope.parse({...run, result_id:randomUUID(), result})
      this.db.receive(packet)
      if (cancel.aborted) this.db.settle(run,'cancelled')
    } catch (e) {
      const code = timeout.aborted ? 'TIMEOUT' : e instanceof WorkbenchError ? e.code :
        e instanceof ZodError ? 'INVALID_RESULT' : 'EXECUTION_FAILED'
      const outcome = !cancel.aborted ? 'failed' : timeout.aborted ? 'interrupted' : 'cancelled'
      this.db.settle(run, outcome, code)
    } finally {
      timeout.removeEventListener('abort',abort)
    }
  }

  async idle() {
    await Promise.all([...this.tasks.values()].map(t => t.work))
  }
}
