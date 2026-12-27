import type {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {ensure,WorkbenchError} from '../../contracts/index.ts'
import type {Action} from '../../contracts/flow.ts'
import {digest,regular,readPart} from '../files.ts'

export function folder(dir:string){
  mkdirSync(dir,{recursive:true})
  ensure(lstatSync(dir).isDirectory(),'STORAGE','请核对项目目录。')
  return dir
}
export function localName(name:string){
  return /^(?:book\.json|cache\.json|notes\.json|source\.txt|cover(?:-[a-f0-9]{64})?\.(?:jpg|png|webp)|(?:mineru|media|assets|images)\/[\w./-]+\.(?:png|jpe?g))$/i.test(name)&&
    !name.split('/').some(p=>!p||p[0]==='.'||p.endsWith('.')||p.length>196)
}
type Item={name:string,file:string,size:number,received:number,sha256:string}
export type Uploaded={path:string,sha256:string,size:number}
export type Bundle={read:(s:string)=>Uploaded|undefined,json:(s:string)=>unknown,text:(s:string)=>string}
export class Imports{
  private base:string
  private db:DatabaseSync
  constructor(db:DatabaseSync,root:string){
    this.db=db
    this.base=join(root,'inbox')
    db.exec('CREATE TABLE IF NOT EXISTS flow_import (id TEXT,file TEXT PRIMARY KEY,name TEXT,size INTEGER,received INTEGER,sha256 TEXT,UNIQUE(id,name))')
  }
  private path(id:string,file:string){
    // Client names are only dictionary keys, never filesystem paths.
    return join(folder(join(folder(this.base),id)),file+'.part')
  }
  private item(id:string,file:string){
    return this.db.prepare('SELECT * FROM flow_import WHERE id=? AND file=?').get(id,file) as Item|undefined
  }
  begin({id,file,name,size,sha256}:Action<'file'>){
    ensure(localName(name),'FILE','只接收稿件、工作台快照和关联图片。')
    const old=this.item(id,file)
    if(old){
      ensure(name===old.name&&size===old.size&&sha256===old.sha256,'REUSE','文件编号已绑定。')
      return {received:old.received}
    }
    const totals=this.db.prepare('SELECT count(*) AS n,sum(size) AS bytes FROM flow_import WHERE id=?').get(id)!
    ensure(Number(totals.n)<10000&&size+Number(totals.bytes)<2*1024**3,'SIZE','工作区过大，请分卷导入。')
    writeFileSync(this.path(id,file),'',{flag:'wx'})
    this.db.prepare('INSERT INTO flow_import VALUES(?,?,?,?,0,?)').run(id,file,name,size,sha256)
    return {received:0}
  }
  append({id,file,offset,data}:Action<'append'>){
    const row=this.item(id,file),bytes=Buffer.from(data,'base64')
    ensure(row&&bytes.toString('base64')===data&&offset<=row.received&&offset+bytes.length<=row.size,
      'CHUNK','工作区文件分块不完整。')
    const path=this.path(id,file)
    regular(path,row.received)
    if(offset<row.received){
      ensure(offset+bytes.length<=row.received&&readPart(path,offset,bytes.length).equals(bytes),
        'CONFLICT','重复传输的内容不同。')
      return {received:row.received}
    }
    writeFileSync(path,bytes,{flag:'a'})
    const received=offset+bytes.length
    this.db.prepare('UPDATE flow_import SET received=? WHERE id=? AND file=?').run(received,id,file)
    return {received}
  }
  bundle(id:string,used?:Map<string,Uploaded>):Bundle{
    const read=(name:string)=>{
      const item=this.db.prepare('SELECT * FROM flow_import WHERE id=? AND name=?').get(id,name) as Item|undefined
      if(!item)return
      const path=this.path(id,item.file)
      ensure(item.received===item.size&&digest(path,item.size)===item.sha256,'CHANGED','工作区文件缺失或已更改。')
      const result={path,size:item.size,sha256:item.sha256}
      used?.set(name,result)
      return result
    }
    const text=(name:string)=>{
      const upload=read(name)
      ensure(upload,'MISSING','工作区缺少 '+name+'。')
      try{return new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(upload.path))}
      catch {throw new WorkbenchError('INVALID','请使用 UTF-8 编码的文本。')}
    }
    return {read,text,json(name){
      const s=text(name)
      try{return JSON.parse(s)}
      catch{throw new WorkbenchError('INVALID',name+' 不是完整的 JSON 文件。')}
    }}
  }
}
