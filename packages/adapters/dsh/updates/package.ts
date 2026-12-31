import {gunzip} from 'node:zlib'
import {promisify} from 'node:util'
import {unpackTar} from 'modern-tar'
import semver from 'semver'
import {z} from 'zod'
import {ensure} from '../../../contracts/index.ts'
import {workbenchSkill} from '../../../contracts/portable.ts'

const manifest=z.object({
  name:z.literal(workbenchSkill),version:z.string(),main:z.literal('./host.js'),
  dsh:z.object({manifestVersion:z.literal(1),bundle:z.object({patch:z.literal('./cordis.patch.yml')})}),
  engines:z.object({dsh:z.string(),node:z.string()}),
  peerDependencies:z.record(z.string(),z.string()),
  scripts:z.never().optional(),dependencies:z.never().optional(),optionalDependencies:z.never().optional(),
})
const invalid='安装包内容异常，未安装。请核对正式版附件。'
export type Runtime={dsh:string,sidebar:string}

/** Inspect in memory. Only DSH's installer unpacks the original, verified bytes. */
export async function verifyPlugin(bytes:Buffer,version:string,runtime:Runtime){
  const tar=await promisify(gunzip)(bytes,{maxOutputLength:64*1024*1024})
  const entries=new Set<string>()
  const [pkg]=await unpackTar(tar,{strict:true,filter:header=>{
    const path=header.name.toLowerCase(),parts=path.split('/')
    ensure(header.type==='file'&&parts[0]==='package'&&parts.length>1&&entries.size<2048&&!entries.has(path)&&
      parts.every(p=>p&&p!=='.'&&p!=='..'&&p!=='node_modules'&&!/[\\:\0]|[. ]$/.test(p)),'UPDATE',invalid)
    entries.add(path)
    return header.name==='package/package.json'
  }})
  ensure(pkg?.data&&pkg.data.length<=65536&&['host.js','client.js','typert.js','cordis.patch.yml']
    .every(f=>entries.has('package/'+f)),'UPDATE',invalid)
  const parsed=manifest.safeParse(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(pkg.data)))
  ensure(parsed.success&&parsed.data.version===version,'UPDATE',invalid)
  const {engines,peerDependencies}=parsed.data
  ensure(semver.satisfies(runtime.dsh,engines.dsh,{includePrerelease:true})&&semver.satisfies(process.versions.node,engines.node)&&
    semver.satisfies(runtime.sidebar,peerDependencies['dsh-better-sidebar']??'invalid'),'UPDATE',
    '此版本与当前 DSH、Better Sidebar 或 Node.js 不兼容，已保留当前版本。')
}
