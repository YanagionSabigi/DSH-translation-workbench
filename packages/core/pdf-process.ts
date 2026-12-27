import {launchWorker} from './worker-process.ts'
import {join} from 'node:path'
import {publicationEvent} from '../contracts/publication.ts'
import type {EditionOptions, PublicationEvent} from '../contracts/publication.ts'

type Progress = Extract<PublicationEvent,{status:'progress'}>
type Outcome = Exclude<PublicationEvent,Progress>
const failed = (message:string):Outcome=>({status:'error',code:'WORKER',message})

export function runPdfWorker(worker:string, dir:string, options:EditionOptions|undefined, onProgress:(e:Progress)=>void,reuse?:string) {
  const cancel = join(dir,'cancel')
  const args = ['-E','-P','-B','-X','utf8',worker,join(dir,'input.pdf'),'--json','--watch-host','--cancel-file',cancel]
  if (!options) args.push('--inspect')
  else args.push('--extract-only','--work',join(dir,'book.epub.work'),'--mode='+options.mode,'--title='+options.title,
    '--author='+options.author,'--pages='+options.pages)
  if (options?.engine) args.push('--engine='+options.engine)
  if (options?.apiPort) args.push('--api-port='+options.apiPort)
  if (options?.keepEmptyScans) args.push('--keep-empty-scans')
  if (reuse) args.push('--reuse-work',reuse)
  return launchWorker<PublicationEvent>(dir,args,publicationEvent,options?'done':'ready',
    e=>{if(e.status==='progress')onProgress(e)},failed,options?43200:1800)
}
