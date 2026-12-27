// Create a pre-existing project through the original service. The new home
// has no entry for starting that workflow, but an old book must still open.
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {root} from '../../tools/dev-host/build.mjs'
import {PublicationService} from '../../packages/core/publication.ts'
import {transmit} from '../../packages/ui/flow/files.ts'

export async function prepareArchive(testId,files){
  const dir=join(root,'.local','e2e',testId),cwd=join(dir,'sandbox','deepseek-harness','default-workspace')
  mkdirSync(cwd,{recursive:true})
  const pub=new PublicationService(join(dir,'publication','demo'),join(root,'workers','pdf_epub.py'),{live:false},undefined,cwd)
  const send=action=>pub.books.dispatch({...action,type:'flow.v1'})
  try{
    const input=files?{kind:'folder',title:'早期项目',upload:await transmit(send,files,new AbortController().signal,()=>{})}:{kind:'sample'}
    const project=await send({command:'create',mode:'pro',id:randomUUID(),input})
    return project.title
  }finally{await pub.close()}
}
