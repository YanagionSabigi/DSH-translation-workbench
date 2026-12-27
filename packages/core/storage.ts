import {DatabaseSync} from 'node:sqlite'
import {existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {ensure, id, initRequest, type Init} from '../contracts/index.ts'
import type {Catalog, Executor, Project, View} from '../contracts/model.ts'
import {sample} from './review-sample.ts'
import {demoId, projectFor, fingerprint, hash, initial} from './state.ts'

const ddl = `
  PRAGMA user_version = 1;
  CREATE TABLE revisions (
    revision INTEGER PRIMARY KEY,
    state TEXT NOT NULL CHECK(json_valid(state))
  ) STRICT;
  CREATE TABLE ledger (
    command TEXT NOT NULL,
    request_key TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    receipt TEXT NOT NULL CHECK(json_valid(receipt)),
    event TEXT NOT NULL CHECK(json_valid(event)),
    evidence TEXT,
    UNIQUE(command, request_key)
  ) STRICT;
`

function latest(db: DatabaseSync): Project {
  const row = db.prepare('SELECT state FROM revisions ORDER BY revision DESC LIMIT 1').get()
  ensure(row, 'CORRUPT', '项目缺少版本记录。')
  return JSON.parse(String(row.state))
}

/** Preserve the atomic directory handoff even if a scanner briefly holds a
 * Windows sharing lock. Never copy into, remove or replace an existing project. */
function publishProject(stage:string, destination:string) {
  const waits = [12,30,70,140]
  for (let attempt=0; ; attempt++) {
    // If another creator won, init will verify its manifest and original.
    if (existsSync(destination)) return
    try {
      renameSync(stage,destination)
      return
    } catch (error) {
      if (existsSync(destination)) return
      const code = (error as NodeJS.ErrnoException).code
      if (attempt>=waits.length || !code || !['EPERM','EACCES','EBUSY'].includes(code)) throw error
      // This short synchronous wait is outside a SQLite transaction. It is
      // limited to 252 ms across all attempts and only used on sharing errors.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,waits[attempt])
    }
  }
}

export class Storage {
  readonly root: string
  readonly executor: Executor
  readonly configured: boolean
  constructor(root: string, executor: Executor, configured = executor === 'fixture') {
    mkdirSync(root, {recursive:true})
    this.root = realpathSync(root)
    this.executor = executor
    this.configured = configured
  }

  init(raw: Init): View {
    const input = initRequest.parse(raw)
    const key = projectFor(input)
    ensure(input.kind === 'demo' || (key !== demoId && key !== sample.project_id), 'RESERVED', '该项目编号由演示项目保留。')
    const path = join(this.root, key)
    if (!existsSync(path)) {
      // Publish only after the original, manifest and first SQLite revision have all closed.
      const stage = mkdtempSync(join(this.root, '.create-'))
      const {state, original} = initial(input)
      const db = new DatabaseSync(join(stage, 'workbench.sqlite'))
      try {
        db.exec(ddl)
        db.prepare('INSERT INTO revisions VALUES(1,?)').run(JSON.stringify(state))
      } finally {db.close()}
      writeFileSync(join(stage, 'original.txt'), original, {flag:'wx'})
      const manifest = {schema_version: 1, project_id:key, document_id:state.document_id,
        source_sha256:state.source_sha256, init_hash:fingerprint(input)}
      writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {flag:'wx'})
      publishProject(stage,path)
    }
    const manifest = this.inspect(key)
    ensure(manifest.init_hash === fingerprint(input), 'EXISTS', '已有同一编号的项目，禁止覆盖。')
    return this.open(key)
  }

  private inspect(projectId: string) {
    const dir = join(this.root, id.parse(projectId))
    for (const file of ['', 'manifest.json', 'workbench.sqlite', 'original.txt']) {
      const path = join(dir, file)
      const stat = lstatSync(path, {throwIfNoEntry:false})
      ensure(stat && !stat.isSymbolicLink() && (file ? stat.isFile() && stat.nlink === 1 : stat.isDirectory()),
        'INVALID_PROJECT', '项目文件缺失或链接不安全。')
    }
    for (const suffix of ['-journal', '-wal', '-shm']) {
      const stat = lstatSync(join(dir, 'workbench.sqlite' + suffix), {throwIfNoEntry:false})
      ensure(!stat || stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1,
        'INVALID_PROJECT', '不能通过链接访问数据库附属文件。')
    }
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    ensure(manifest.schema_version === 1 && manifest.project_id === projectId &&
      manifest.source_sha256 === hash(readFileSync(join(dir, 'original.txt'), 'utf8')),
      'INVALID_PROJECT', '项目原件或清单校验失败。')
    return manifest
  }

  protected access<T>(key: string, write: boolean, fn: (db: DatabaseSync, p: Project) => T): T {
    const manifest = this.inspect(key)
    const db = new DatabaseSync(join(this.root, key, 'workbench.sqlite'), {readOnly: !write})
    try {
      db.exec('PRAGMA busy_timeout=4000; PRAGMA trusted_schema=OFF;')
      db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
      const project = latest(db)
      ensure(project.project_id === key && project.document_id === manifest.document_id &&
        project.source_sha256 === manifest.source_sha256 && project.schema_version === 1,
        'INVALID_PROJECT', '项目清单和数据库不匹配。')
      const result = fn(db, project)
      db.exec('COMMIT')
      return result
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw e
    } finally {db.close()}
  }

  catalog(): Catalog & {unavailable: string[]} {
    const projects: Catalog['projects'] = []
    const unavailable: string[] = []
    for (const key of readdirSync(this.root).filter(name => id.safeParse(name).success)) {
      try {
        projects.push(this.access(key, false, (_db, {project_id, name, kind, project_revision}) =>
          ({project_id, name, kind, project_revision})))
      } catch {unavailable.push(key)}
    }
    const {executor} = this
    return {projects, unavailable, capabilities: {executor, model:executor === 'fixture' ? 'demo-v1' : 'deepseek-v4-flash',
      translation: executor === 'fixture' ? 'demo' : this.configured ? 'configured' : 'unconfigured',
      ocr:'unconfigured', pdf:'unconfigured'}}
  }

  open(key: string): View {
    return this.access(key, false, (db, p) => {
      const rows = db.prepare('SELECT receipt, event FROM ledger ORDER BY rowid').all()
      return {...p, events: rows.map(r => JSON.parse(String(r.event))), receipts: rows.map(r => JSON.parse(String(r.receipt)))}
    })
  }
}
