import type {HumanCommand, Intent} from '../contracts/index.ts'
import type {View, Workbench} from '../contracts/model.ts'
import {getLocal, setLocal} from './session-storage.ts'

// A connection loss can occur on either side of SQLite COMMIT. Keep only the digest
// and request key, never a second copy of the manuscript or the approval payload.
const memory = new Map<string,string>()
export async function submit(client:Workbench, scope:string, project_id:string, intent:Intent):Promise<View | null> {
  const bytes = new TextEncoder().encode(JSON.stringify([scope,project_id,intent]))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  const key = 'pending:'+Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')
  const id = intent.command==='import_feedback'?intent.feedback.submission_id:memory.get(key) || getLocal(key) || crypto.randomUUID()
  const command:HumanCommand = {...intent,project_id,idempotency_key:id}
  memory.set(key,id)
  setLocal(key,id)
  let view: View | null = null
  let committed = false
  try {
    const receipt = await client.write(command)
    committed = true
    view = await client.open(project_id)
    if(view.project_revision < receipt.resulting_revision) view = null
  } catch (error) {
    if (!committed) {
      // A submission number is public: an older receipt with this ID could have a different payload.
      if(intent.command==='import_feedback')throw error
      // Never automatically re-send a paid request. Reconcile the original owner's
      // receipt, or leave the same key for an explicit retry of this exact action.
      view = await client.open(project_id).catch(()=>null)
      const found = view?.events.some(e=>e.actor==='owner' && e.action===intent.command && e.command_id===id)
      if (!found) throw error
    }
  }
  if (memory.get(key)===id) {
    memory.delete(key)
    setLocal(key,'')
  }
  return view
}
