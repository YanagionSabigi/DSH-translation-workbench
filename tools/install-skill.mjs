// Local copy only. The caller chooses the agent's skills root, never a manuscript.
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {workbenchSkill} from '../packages/contracts/portable.ts'

const source=fileURLToPath(new URL('../skills/'+workbenchSkill+'/',import.meta.url))
const names=['agents/openai.yaml','LICENSE','SKILL.md']
function read(root,name) {
  const path=join(root,name)
  if(!lstatSync(path).isFile()||name.includes('/')&&!lstatSync(join(root,'agents')).isDirectory()){
    throw Error('需要普通文件 '+name)
  }
  return readFileSync(path)
}
function install(parent) {
  if(!parent||parent.startsWith('-')||process.argv.length!==3||!existsSync(parent)){
    throw Error('用法：node tools/install-skill.mjs <当前 Agent 已存在的技能父目录>')
  }
  const target=join(realpathSync(parent),workbenchSkill)
  const files=names.map(name=>[name,read(source,name)])
  if(!files.at(-1)[1].toString().replaceAll('\r\n','\n').startsWith('---\nname: '+workbenchSkill+'\n')){
    throw Error('SKILL.md 名称不匹配。')
  }
  const existing=lstatSync(target,{throwIfNoEntry:false})
  if(existing&&!existing.isDirectory())throw Error('同名目标不是普通目录，未写入。')
  if(!existing){
    mkdirSync(target)
    mkdirSync(join(target,'agents'))
    // Publish SKILL.md last so incomplete copies are not discovered.
    for(const [name,bytes] of files)writeFileSync(join(target,name),bytes,{flag:'wx'})
  }
  for(const [name,bytes] of files){
    if(!read(target,name).equals(bytes))throw Error('已有内容与该版本不同，请先核对。未覆盖 '+name)
  }
  console.log(workbenchSkill+' '+(existing?'已存在':'已安装')+'，文件核验通过。请在客户端确认技能可见。')
}
try{install(process.argv[2])}catch(error){
  console.error(error.code?'请检查目标目录、权限和现有文件。未覆盖已存在的文件。':error.message)
  process.exitCode=1
}
