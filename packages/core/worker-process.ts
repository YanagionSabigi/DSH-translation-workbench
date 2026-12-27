import {spawn} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {delimiter,join} from 'node:path'
import {tools} from './tool-environment.ts'
import {variables} from './tool-discovery.ts'
import type {ZodType} from 'zod'

export function hasXeLaTeX() {
  return !!tools.values()[variables.tex]
}

// Pass only the runtime environment. Do not inherit the DSH home, web ticket,
// model credentials, Python config, proxy settings or developer shell hooks.
export function workerEnv() {
  const keys = new Set(['PATH','PATHEXT','SYSTEMROOT','SYSTEMDRIVE','WINDIR','COMSPEC','USERPROFILE',
    'LOCALAPPDATA','APPDATA','HOMEDRIVE','HOMEPATH','PROGRAMDATA','PROGRAMFILES','PROGRAMFILES(X86)',
    'PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','TEMP','TMP','TMPDIR','LANG','HOME','WORKBENCH_PUBLICATION_CONFIG'])
  const env:Record<string,string>={}
  for (const key of keys) if (process.env[key]) env[key]=process.env[key]!
  const local=tools.values()
  // Desktop readers are never launched or needed by conversion workers.
  delete local[variables.acrobat]
  delete local[variables.zotero]
  if (local[variables.tex]) env.PATH=local[variables.tex]+delimiter+(env.PATH || '')
  // Discovery has already considered publication.json. Do not let the worker
  // resurrect a legacy CLI path when the plugin override failed validation.
  return {...env,...local,WORKBENCH_TOOLS_MANAGED:'1',DSH_TRANSLATION_NODE:process.execPath}
}

export function launchWorker<T extends {status:string}>(dir:string,args:string[],schema:ZodType<T>,
  expected:string,onProgress:(e:T)=>void,failed:(message:string)=>T,seconds:number) {
  const cancel=join(dir,'cancel')
  const env=workerEnv()
  const python=tools.values()[variables.python]
  if(!python)throw Error('请检查 DSH_TRANSLATION_PDF_PYTHON 或本机 Python 路径。')
  const child = spawn(python,args,{
    stdio:['pipe','pipe','ignore'], windowsHide:true, cwd:dir, env, shell:false,
  })
  let timer:ReturnType<typeof setTimeout> | undefined
  let final:T|undefined
  let stopped=false
  function stop() {
    if (stopped) return
    stopped=true
    try {writeFileSync(cancel,'1',{flag:'wx'})} catch { /* hard stop below */ }
    timer = setTimeout(()=>child.kill(),5000)
  }
  const timeout=setTimeout(()=>{
    final=failed('本地处理超时，请缩小范围后重试。')
    stop()
  },seconds*1000)
  const completion=new Promise<T>(resolve=>{
    let buffer=''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (part:string)=>{
      if (stopped) return
      try {
        const lines=(buffer+part).split('\n')
        buffer=lines.pop()!
        if (buffer.length>240000) throw Error()
        for (const line of lines) {
          if (!line.trim()) continue
          if (final || line.length>240000) throw Error()
          const e=schema.parse(JSON.parse(line))
          if (e.status==='progress') onProgress(e)
          else final=e
        }
      } catch {
        final=failed('本机转换器返回的结果无效，请检查版本。')
        stop()
      }
    })
    child.once('error',()=>{final=failed('无法启动本地 Python，请检查 Python 3.11 及以上版本。')})
    child.once('close',code=>{
      clearTimeout(timeout)
      clearTimeout(timer)
      if (final?.status==='error') resolve(final)
      else if (code===0 && !buffer.trim() && final?.status===expected) resolve(final)
      else resolve(failed('本地转换器提前退出，请检查依赖和可用内存。'))
    })
  })
  return {stop,completion}
}
