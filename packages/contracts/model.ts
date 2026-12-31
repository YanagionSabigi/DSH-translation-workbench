import type {Agent,PromptVersion} from './agents.ts'
import type {Flow} from './flow.ts'
import type {Studio} from './studio.ts'
import type {Publisher} from './publication.ts'
import type {Envelope, HumanCommand, Init, PlanRequest, ResultRow, Span} from './index.ts'

export type TargetState = 'empty' | 'draft' | 'reviewed' | 'stale'
export type Base = {
  segment_id: string
  version: number
  source_version: number
  source_text: string
  source_hash: string
  target_version: number
  target_text: string
  target_hash: string
  protected_tokens: string[]
}
export type Segment = Base & {node_id: string, target_state: TargetState}
export type ProjectInfo = {
  project_id: string
  name: string
  kind: Init['kind']
  project_revision: number
}
export type ReadingRow=Pick<Base,'segment_id'|'version'|'source_version'|'target_version'|'source_text'|'target_text'>&{number:number}
export type Reading={
  schema:'dsh.reading.v1',project_id:string,document_id:string,package_id:string,
  title:string,material_hash:string,base_revision:number,rows:ReadingRow[],
}
export const suggestionOf=(note:Annotation)=>note.feedback?.suggestion??note.local_suggestion
export type Annotation = {
  local_suggestion?:string
  feedback?:{package_id:string,submission_id:string,entry_id:string,reader:string,suggestion?:string}
  annotation_id: string
  version: number
  project_id: string
  document_id: string
  base_revision: number
  author_id: string
  spans: Span[]
  body: string
  status: 'open' | 'resolved' | 'needs_reanchor'
}
export type Patch = {
  entity_type: 'segment'
  entity_id: string
  field: 'target_text'
  expected_version: number
  source_version: number
  target_version: number
  before_hash: string
  before: string
  after: string
}
export type Proposal = {
  proposal_id: string
  version: number
  job_id: string
  annotation_ids: string[]
  patches: Patch[]
  reason: string
  dependency_snapshot: string
  patch_hash: string
  display_material_hash: string
  status: 'proposed' | 'approved' | 'applied' | 'rejected' | 'stale'
}
export type Decision = {
  decision_id: string
  proposal_id: string
  proposal_version: number
  display_material_hash: string
  actor: 'owner'
  submitted_at: string
  action: 'accept' | 'keep' | 'edit' | 'comment'
  final_content: Patch[]
  patch_hash: string
  comment?: string
}
export type Candidate = {
  candidate_id: string
  job_id: string
  base: Base
  text: string
  status: 'pending' | 'adopted' | 'stale' | 'conflict'
}
export type Executor = 'dsh-agent' | 'fixture'
export type Plan = {
  agent?: Agent
  notes?: Annotation[]
  project_id: string
  executor: Executor
  model_id: string
  request: PlanRequest
  input_hash: string
  rule_snapshot_id: string
  task_rules_hash?: string
  base: Base[]
  annotation_ids: string[]
  system: string
  prompt: string
}
export type JobState = 'running' | 'cancelling' | 'cancelled' | 'succeeded' | 'failed' | 'partial' | 'interrupted'
export type Job = {
  job_id: string
  run_id: string
  request_id: string
  epoch: number
  version: number
  state: JobState
  plan: Plan
  created_at: string
  result_id?: string
  error?: string
  findings?: ResultRow[]
  conflicts: Array<{base: Base, current: Base, incoming: ResultRow}>
}
export type Receipt = {
  receipt_id: string
  status: 'ok' | 'partial' | 'ignored' | 'failed' | 'interrupted'
  resulting_revision: number
  changed_ids: string[]
  errors: string[]
}
export type ApplyRecord = {
  apply_id: string
  decision_ids: string[]
  idempotency_key: string
  patch_hashes: string[]
  base_versions: number[]
  before_revision: number
  after_revision: number
  status: 'applied'
  receipt_id: string
}
export type AuditEvent = {
  event_id: string
  project_revision: number
  actor: 'owner' | 'executor' | 'system'
  action: string
  entity_ids: string[]
  command_id: string
  receipt_id: string
  time: string
  before_versions: Record<string, number>
  after_versions: Record<string, number>
}
export type Project = ProjectInfo & {
  schema_version: 1
  document_id: string
  source_sha256: string
  rule_snapshot_id: string
  segments: Segment[]
  annotations: Annotation[]
  candidates: Candidate[]
  proposals: Proposal[]
  decisions: Decision[]
  applications: ApplyRecord[]
  readings?: Reading[]
  prompt_versions?: PromptVersion[]
  jobs: Job[]
}
export type View = Project & {events: AuditEvent[], receipts: Receipt[]}
export type Capabilities = {
  executor: Executor
  model: string
  translation: 'configured' | 'demo' | 'unconfigured'
  ocr: 'unconfigured'
  pdf: 'unconfigured'
}
export type Catalog = {projects: ProjectInfo[], capabilities: Capabilities}
export interface Workbench {
  session?:import('./session.ts').SessionAccess
  tools?:import('./tools.ts').ToolClient
  updates?:import('./updates.ts').UpdateClient
  publication?:Publisher
  studio?:Studio
  flow?:Flow
  catalog(): Promise<Catalog>
  init(input: Init): Promise<View>
  open(project_id: string): Promise<View>
  preview(project_id: string, request: PlanRequest): Promise<Plan>
  write(input: HumanCommand): Promise<Receipt>
}
/** Never exposed to the browser. Host binds the model output to the immutable run. */
export type RunIdentity = Omit<Envelope, 'result_id' | 'result'>
export function identity(job: Job): RunIdentity {
  return {project_id: job.plan.project_id, job_id: job.job_id, run_id: job.run_id,
    request_id: job.request_id, epoch: job.epoch, input_hash: job.plan.input_hash}
}
