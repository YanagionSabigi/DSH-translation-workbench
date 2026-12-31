import {randomUUID} from 'node:crypto'
import {lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {join,relative} from 'node:path'
import {z} from 'zod'
import {ensure,WorkbenchError} from '../../../contracts/index.ts'

const settings=z.strictObject({enabled:z.boolean(),attempted:z.int().nonnegative()})
const error='请检查工作台的更新设置文件和目录权限。'
const file='automatic.json'

export function prepareDirectory(dir:string){
  mkdirSync(dir,{recursive:true,mode:0o700})
  ensure(relative(dir,realpathSync.native(dir))==='','UPDATE',error)
}

export function preference(dir:string){
  const path=join(dir,file)
  try{
    const stat=lstatSync(path,{throwIfNoEntry:false})
    if(!stat)return {enabled:false,attempted:0}
    ensure(stat.isFile()&&stat.nlink===1&&stat.size<1024&&relative(path,realpathSync.native(path))==='','UPDATE',error)
    return settings.parse(JSON.parse(readFileSync(path,'utf8')))
  }catch{throw new WorkbenchError('UPDATE',error)}
}

export function savePreference(dir:string,enabled:boolean,attempted:number){
  const temp=join(dir,randomUUID()+'.tmp')
  try{
    prepareDirectory(dir)
    writeFileSync(temp,JSON.stringify({enabled,attempted}),{flag:'wx',mode:0o600})
    try{renameSync(temp,join(dir,file))}catch(e){unlinkSync(temp);throw e}
  }catch{throw new WorkbenchError('UPDATE',error)}
}
