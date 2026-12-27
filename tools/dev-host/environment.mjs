/** Explicit, user-scoped environment export. Never invoked by a web request or automatic startup. */
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline/promises'
import {ToolEnvironment} from '../../packages/core/tool-environment.ts'
import {toolKeys} from '../../packages/core/tool-discovery.ts'

const local=fileURLToPath(new URL('../../.local/',import.meta.url))
const env={...process.env,WORKBENCH_PUBLICATION_CONFIG:join(local,'publication.json')}
const service=new ToolEnvironment(env,local)
const snapshot=service.dispatch({type:'tools.v1',command:'scan'})
const values=service.values()
const keys=toolKeys.filter(k=>values[k])
if(process.argv.includes('--check')){
  for(const row of snapshot.items)console.log(row.variable,row.state)
  console.log('只读检查结束，未写入 Windows。')
}else if(!process.argv.includes('--windows-user')||process.platform!=='win32'){
  console.log('工作台会自动为转换进程生成工具变量。可使用 --check 查看结果。')
}else {
  // Names come from the fixed preset list. Values are passed in the child environment,
  // never interpolated into executable PowerShell. Recheck immediately before each write.
  const exe=join(process.env.SYSTEMROOT,'System32','WindowsPowerShell','v1.0','powershell.exe')
  function run(names,write) {
    const code=String.raw`
      $ErrorActionPreference='Stop'
      foreach ($key in $env:DSH_EXPORT_KEYS.Split(',')) {
        if (-not $key.StartsWith('DSH_TRANSLATION_')) { throw 'Invalid name' }
        if ($null -ne [Environment]::GetEnvironmentVariable($key,'User') -or
            $null -ne [Environment]::GetEnvironmentVariable($key,'Machine')) { continue }
        $value=[Environment]::GetEnvironmentVariable($key,'Process')
        if (!$value) { continue }
        if ($env:DSH_EXPORT_APPLY -eq 'yes') {
          [Environment]::SetEnvironmentVariable($key,$value,'User')
          if ([Environment]::GetEnvironmentVariable($key,'User') -ne $value) { throw 'Write failed' }
        }
        Write-Output $key
      }`
    const result=spawnSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',code],
      {shell:false,windowsHide:true,encoding:'utf8',timeout:30000,
       env:{SYSTEMROOT:process.env.SYSTEMROOT,WINDIR:process.env.WINDIR,TEMP:process.env.TEMP,
         TMP:process.env.TMP,PATH:process.env.PATH,USERPROFILE:process.env.USERPROFILE,
         ...values,DSH_EXPORT_KEYS:names.join(','),DSH_EXPORT_APPLY:write?'yes':'no'}})
    if(result.error||result.status!==0)throw Error('无法操作当前用户的环境变量，请先检查 Windows 设置。')
    return result.stdout.split(/\r?\n/).filter(k=>names.includes(k))
  }
  const missing=keys.length?run(keys,false):[]
  if (!missing.length) {
    console.log('没有需要新增的变量。已有值未修改。')
  }else{
    console.log('以下变量将新增到当前 Windows 用户。已存在的值、PATH、系统变量和密钥保持不变。')
    for(const key of missing)console.log(key+'='+values[key])
    const rl=createInterface({input:process.stdin,output:process.stdout})
    try{
      const answer=await rl.question('输入 YES 并回车确认。直接回车取消。 ')
      if(answer.trim()==='YES'){
        const saved=run(missing,true)
        console.log('已写入 '+saved.length+' 项。请在新开的终端中使用。')
      }else console.log('已取消，未写入。')
    }finally{rl.close()}
  }
}
