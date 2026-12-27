import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {dirname,join} from 'node:path'
import {z} from 'zod'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {maxPdfBytes} from '../../contracts/publication.ts'
import type {PdfNotes} from '../../contracts/reader-sources.ts'
import {workerEnv} from '../worker-process.ts'
import {tools} from '../tool-environment.ts'
import {variables} from '../tool-discovery.ts'
import {describe,scan,type Home} from './materials.ts'

const preview=z.object({pages:z.int().nonnegative(),total:z.int().nonnegative(),limited:z.boolean(),
  sample:z.array(z.object({page:z.int().positive(),kind:z.string(),quote:z.string(),comment:z.string(),reply:z.boolean()})).max(12)})

export async function pdfNotes(worker:string,home:Home|undefined,key:string):Promise<PdfNotes>{
  const row=home&&scan(home).entries.find(v=>v.item.key===key)
  ensure(home&&row&&row.item.group==='feedback'&&/\.pdf$/i.test(row.item.name)&&row.item.size<=maxPdfBytes,
    'SOURCE','批注 PDF 已变化，请重新选择。')
  const python=tools.values()[variables.python]
  ensure(python,'SETUP','请在工具设置中配置 PDF 用的 Python。仍可将原附件交给会话读取。')
  let notes:PdfNotes
  try{
    const {stdout}=await promisify(execFile)(python,['-E','-P','-B','-X','utf8',join(dirname(worker),'reading_notes.py'),row.path],
      {env:workerEnv(),cwd:dirname(worker),windowsHide:true,timeout:45000,maxBuffer:256*1024})
    notes=preview.parse(JSON.parse(stdout))
  }catch{throw new WorkbenchError('INPUT','无法预览，请检查 PDF 口令及本机 PyMuPDF。仍可用原附件生成提示词。')}
  ensure(describe(home,row.path,'feedback').item.key===key,'STALE','批注 PDF 已变化，请重新选择。')
  return notes
}
