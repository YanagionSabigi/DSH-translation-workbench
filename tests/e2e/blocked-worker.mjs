// Disposable worker for T07. It never imports DSH or has a model credential.
import {randomUUID} from 'node:crypto'
import {ExecutionService} from '../../packages/adapters/dsh/service.ts'

import {fileURLToPath} from 'node:url'
import {reserveProjects} from '../../packages/adapters/dsh/ownership.ts'
import seed from '../fixtures/case.json' with {type:'json'}

const [testId] = process.argv.slice(2)
if (!process.send || !/^demo-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(testId)) {
  throw Error('T07 needs a disposable demo run and a parent driver')
}
const project_id=seed.project_id
const dir=fileURLToPath(new URL('../../.local/e2e/'+testId+'/projects/demo/',import.meta.url))
const release = reserveProjects(dir)
process.once('exit',release)
process.once('disconnect',()=>process.exit(1))
const service = new ExecutionService(dir,'fixture',async()=>new Promise(()=>{}),true)
const project = service.dispatch({type:'open',project_id})
const request = {operation:'propose_revision',segment_ids:[project.segments[1].segment_id],instruction:''}
const plan = service.dispatch({type:'preview',project_id,request})
const receipt = service.dispatch({type:'write',input:{command:'execute',project_id,
  idempotency_key:randomUUID(),request,input_hash:plan.input_hash}})
const job = service.dispatch({type:'open',project_id}).jobs.at(-1)
process.send({job,receipt})
// The driver terminates this process after the durable running receipt, before any answer.
setInterval(()=>{},30000)
