import {createHash} from 'node:crypto'
import semver from 'semver'
import {z} from 'zod'
import {ensure} from '../../../contracts/index.ts'
import {workbenchRepository,workbenchSkill} from '../../../contracts/portable.ts'

const api=workbenchRepository.replace('https://github.com/','https://api.github.com/repos/')+'/releases'
const asset=z.object({id:z.int().positive(),name:z.string(),state:z.string(),size:z.int().positive(),
  digest:z.string().nullable(),browser_download_url:z.string()})
const release=z.object({tag_name:z.string().regex(/^v\d+\.\d+\.\d+$/),
  draft:z.literal(false),prerelease:z.literal(false),assets:z.array(asset)})
const invalid='GitHub 发布信息不完整，请稍后再检查。'
type Asset={url:string,size:number,hash:string,name:string}
export type Release={version:string,archive:Asset,sums:Asset}

/** The owner can request a check, never supply an endpoint, header or package path. */
export class GitHubReleases {
  private readonly request:typeof fetch
  constructor(request:typeof fetch=fetch){this.request=request}

  private async bytes(url:string,max:number,signal:AbortSignal,asset=false){
    const read=(at:string)=>{
      signal.throwIfAborted()
      return this.request(at,{signal,redirect:'manual',credentials:'omit',
        headers:{'User-Agent':workbenchSkill,Accept:asset?'application/octet-stream':'application/vnd.github+json'}})
    }
    let reply=await read(url)
    if(asset&&[301,302,303,307,308].includes(reply.status)){
      await reply.body?.cancel()
      const to=new URL(reply.headers.get('location')??'')
      ensure(to.protocol==='https:'&&!to.username&&!to.password&&!to.port&&
        ['release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(to.hostname),'UPDATE',invalid)
      reply=await read(to.href)
    }
    const message='无法从 GitHub 读取更新，请稍后重试。'
    if(reply.status!==200||!reply.body||Number(reply.headers.get('content-length'))>max){
      await reply.body?.cancel()
      throw Error(message)
    }
    const chunks:Uint8Array[]=[]
    let size=0
    for await(const chunk of reply.body){
      size+=chunk.length
      ensure(size<=max,'UPDATE',invalid)
      chunks.push(chunk)
    }
    return Buffer.concat(chunks,size)
  }

  async download({sums,archive}:Release,signal:AbortSignal){
    const mismatch='安装包校验失败，未安装。请重新检查更新。'
    const timeout=AbortSignal.any([signal,AbortSignal.timeout(90000)])
    const read=async(a:Asset)=>{
      const body=await this.bytes(a.url,a.size,timeout,true)
      ensure(body.length===a.size&&createHash('sha256').update(body).digest('hex')===a.hash,'UPDATE',mismatch)
      return body
    }
    const entries=(await read(sums)).toString('utf8').split(/\r?\n/)
      .filter(line=>line.endsWith(' '+archive.name))
    ensure(entries.length===1&&entries[0]===archive.hash+'  '+archive.name,'UPDATE',mismatch)
    return read(archive)
  }

  async latest(current:string,signal:AbortSignal):Promise<Release|undefined>{
    const data=await this.bytes(api+'/latest',512*1024,AbortSignal.any([signal,AbortSignal.timeout(15000)]))
    const parsed=release.safeParse(JSON.parse(data.toString('utf8')))
    ensure(parsed.success,'UPDATE',invalid)
    const {tag_name,assets}=parsed.data,version=tag_name.slice(1)
    ensure(semver.valid(version)===version,'UPDATE',invalid)
    if(!semver.gt(version,current))return
    const find=(name:string,limit:number):Asset=>{
      const url=workbenchRepository+'/releases/download/'+tag_name+'/'+name
      const matches=assets.filter(a=>a.name===name)
      const a=matches[0]
      ensure(matches.length===1&&a.state==='uploaded'&&a.size<=limit&&a.browser_download_url===url&&
        a.digest&&/^sha256:[0-9a-f]{64}$/.test(a.digest),'UPDATE',invalid)
      return {url:api+'/assets/'+a.id,name,size:a.size,hash:a.digest.slice(7)}
    }
    return {version,archive:find(workbenchSkill+'-'+version+'.tgz',16*1024*1024),sums:find('SHA256SUMS',65536)}
  }
}
