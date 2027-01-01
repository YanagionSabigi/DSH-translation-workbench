import {createHash} from 'node:crypto'
import {existsSync,lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {join,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import files from './template-files.json' with {type:'json'}
import {domains,templates,type Domain,type Template} from '../../contracts/book-draft.ts'
import {ensure} from '../../contracts/index.ts'
import {digest} from '../files.ts'

type Directory=(root:string,name:string,create?:boolean)=>string
const archive=fileURLToPath(new URL('./templates/',import.meta.url))
const sha=(s:Buffer|string)=>createHash('sha256').update(s).digest('hex')

// A PDF project may receive the logo before the actual publication. Require
// the bundled bytes too so a user's own book named logo.pdf remains visible.
export function isTemplateLogo(path:string,name:string,size:number){
  return name.toLowerCase()==='logo.pdf'&&size<=64*1024&&digest(path,size)===files.mathtranslations['book/logo.pdf']
}

// Preview images are plugin resources. A request can only name a manifest entry.
export function previewPage(key:unknown){
  const pages:Record<string,string>=files.preview
  ensure(typeof key==='string'&&Object.hasOwn(pages,key),'TEMPLATE','未找到对应的模板参考页。')
  const path=join(archive,'preview',key)
  const stat=lstatSync(path,{throwIfNoEntry:false})
  // pnpm may hard-link bundled assets. Verify the bytes against the shipped digest.
  ensure(stat?.isFile()&&stat.size<=180*1024,'TEMPLATE','模板参考页不可用。')
  const bytes=readFileSync(path)
  ensure(sha(bytes)===pages[key],'TEMPLATE','模板参考页校验失败。')
  return 'data:image/webp;base64,'+bytes.toString('base64')
}

export function referenceBytes(key:Domain){
  const bytes=readFileSync(join(archive,key,'glossary.locked.json'))
  ensure(sha(bytes)===files[key]['glossary.locked.json'],'TEMPLATE','内置术语表校验失败，请重新启动工作台。')
  return bytes
}

// Static files stay byte-identical, including the glossary/policy hash binding.
// A local edition may already exist. Do not update or merge the user's template.
export function provision(root:string,child:Directory,key:Domain|Template|'aiLogos'){
  const group=Object.hasOwn(domains,key)?'翻译模组':'输出模板'
  const name=key==='aiLogos'?'AI 模型标志':{...domains,...templates}[key]
  const entries=Object.entries(files[key])
  const parent=child(child(root,'预设配置',true),group,true)
  const tag=sha(JSON.stringify(entries)).slice(0,10)
  for(const label of [name,name+'（内置-'+tag+'）']){
    const candidate=join(parent,label)
    const existed=existsSync(candidate)
    if(existed&&!lstatSync(candidate).isDirectory())continue
    const base=child(parent,label,true)
    const missing:{path:string,bytes:Buffer}[]=[]
    let different=false
    for(const [file,expected] of entries){
      const parts=file.split('/'),leaf=parts.pop()!
      let dir=base
      for(const part of parts){
        if(existed&&!existsSync(join(dir,part))){different=true;break}
        dir=child(dir,part,true)
      }
      if(different)break
      const to=join(dir,leaf)
      const stat=lstatSync(to,{throwIfNoEntry:false})
      if(existed){
        if(!stat?.isFile()||stat.nlink!==1||stat.size>4*1024**2||digest(to,stat.size)!==expected){different=true;break}
      }else{
        const bytes=readFileSync(join(archive,key,file))
        ensure(sha(bytes)===expected,'TEMPLATE','内置模板不完整，请重新启动工作台。')
        missing.push({path:to,bytes})
      }
    }
    if(different)continue
    for(const {path,bytes} of missing)writeFileSync(path,bytes,{flag:'wx'})
    return relative(root,base).replaceAll('\\','/')
  }
  ensure(false,'TEMPLATE','已保留你修改过的两份同名模板。请将其中一份改名后重试。')
}
