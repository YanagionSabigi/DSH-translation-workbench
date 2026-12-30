import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import type {Edition,RecentEdition} from '../../contracts/publication.ts'

/** The only persistence layer for PDF editions. Studio shares the connection, not the table. */
export class EditionStore {
  readonly db:DatabaseSync
  constructor(root:string) {
    mkdirSync(root,{recursive:true})
    this.db=new DatabaseSync(join(root,'publication.sqlite'))
    try {
      this.db.exec(`CREATE TABLE IF NOT EXISTS editions (
        id TEXT PRIMARY KEY, state TEXT NOT NULL, updated INTEGER NOT NULL, payload TEXT NOT NULL
      )`)
      const open=this.db.prepare("SELECT payload FROM editions WHERE state IN ('inspecting','running','uploading')").all()
      for (const row of open) this.save({...JSON.parse(String(row.payload)),state:'interrupted',
        error:'上次任务意外中断。已完整导入的原件可以重新选页。'})
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  save(job:Edition):Edition {
    job.updated=Date.now()
    this.db.prepare('INSERT INTO editions VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET '+
      'state=excluded.state,updated=excluded.updated,payload=excluded.payload')
      .run(job.id,job.state,job.updated,JSON.stringify(job))
    return job
  }

  read(id:string):Edition|undefined {
    const row=this.db.prepare('SELECT payload FROM editions WHERE id=?').get(id)
    if (row) return JSON.parse(String(row.payload))
  }

  previouslyExtracted(sha:string){
    return !!this.db.prepare("SELECT 1 FROM editions WHERE state='done' AND json_extract(payload,'$.sha256')=? "+
      "AND json_extract(payload,'$.result.sourceHash')=? LIMIT 1").get(sha,sha)
  }

  list():RecentEdition[] {
    // The inspection can contain a route per page. Never send or parse those
    // large arrays in the home-page progress poll.
    const rows=this.db.prepare(`SELECT json_object('id',id,'state',state,'updated',updated,
      'name',json_extract(payload,'$.name'),'title',json_extract(payload,'$.options.title'),
      'intent',json_extract(payload,'$.intent'),'project',json_extract(payload,'$.project'),
      'next',json_extract(payload,'$.next'),'received',json_extract(payload,'$.received'),
      'size',json_extract(payload,'$.size'),'progress',json_extract(payload,'$.progress'),
      'rescan',CASE WHEN json_extract(payload,'$.rescan')=1 THEN json('true') END,
      'parent',json_extract(payload,'$.parent')) AS brief FROM editions ORDER BY updated DESC, rowid DESC`).all()
    return rows.map(row=>JSON.parse(String(row.brief),(_,value)=>value===null?undefined:value) as RecentEdition)
  }

  close() {
    if (this.db.isOpen) this.db.close()
  }
}
