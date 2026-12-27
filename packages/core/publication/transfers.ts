import type {ProjectShelf} from '../flow/shelf.ts'
import {constants,copyFileSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {regular,digest,readPart} from '../files.ts'
import {ensure,id as editionId} from '../../contracts/index.ts'
import {blockBytes,type Edition,type PublicationRequest} from '../../contracts/publication.ts'
import type {EditionStore} from './store.ts'

type Begin=Extract<PublicationRequest,{command:'begin'}>
type Append=Extract<PublicationRequest,{command:'append'}>

/** File types and storage locations are fixed by the host, never supplied by a PDF or browser path. */
export class EditionTransfers {
  private root:string
  private store:EditionStore
  private shelf?:ProjectShelf
  constructor(root:string,store:EditionStore,shelf?:ProjectShelf) {
    this.shelf=shelf
    this.root=root
    this.store=store
  }

  folder(id:string) {
    const dir=join(this.root,editionId.parse(id))
    ensure(lstatSync(dir).isDirectory(),'STORAGE','本地作业目录无效，请检查文件。')
    return dir
  }

  begin(req:Begin) {
    const known=this.store.read(req.id)
    const {id,name,size,sha256}=req
    if (known) {
      ensure(!known.parent && known.intent===req.intent && known.name===name && known.size===size && known.sha256===sha256,
        'REUSED','这个任务号已经绑定其他文件。')
      return known
    }
    this.shelf?.reserve(id,name)
    const dir=join(this.root,id)
    mkdirSync(dir)
    writeFileSync(join(dir,'input.pdf'),'',{flag:'wx'})
    return this.store.save({id,intent:req.intent,name,size,sha256,received:0,updated:0,state:'uploading'})
  }

  indexed(req:Extract<PublicationRequest,{command:'indexed'}>){
    const existing=this.store.read(req.id)
    if(existing){
      ensure(existing.indexKey===req.key&&req.intent===existing.intent,'REUSED','这个任务号已经使用。')
      return existing
    }
    ensure(this.shelf,'SOURCE','请先打开 DSH 会话。')
    const src=this.shelf.pdf(req.key)
    ensure(src.size>=8,'SIZE','PDF 内容不完整。')
    const dir=join(this.root,req.id)
    mkdirSync(dir)
    copyFileSync(src.path,join(dir,'input.pdf'),constants.COPYFILE_EXCL|constants.COPYFILE_FICLONE)
    this.shelf.reserve(req.id,src.file,src.title)
    return this.store.save({id:req.id,name:src.file,size:src.size,sha256:src.sha256,intent:req.intent,
      indexKey:req.key,received:src.size,updated:0,state:'uploading'})
  }

  append(job:Edition,req:Append) {
    const file=join(this.folder(job.id),'input.pdf')
    const bytes=Buffer.from(req.data,'base64')
    ensure(bytes.toString('base64')===req.data && bytes.length<=blockBytes &&
      req.offset<=job.received && req.offset+bytes.length<=job.size,'CHUNK','文件块或写入位置无效。')
    regular(file,job.received)
    if (req.offset<job.received) {
      ensure(req.offset+bytes.length<=job.received && readPart(file,req.offset,bytes.length).equals(bytes),
        'CONFLICT','相同位置的文件内容不一致。')
      return job
    }
    ensure(job.state==='uploading','STATE','文件导入已结束。')
    writeFileSync(file,bytes,{flag:'a'})
    job.received+=bytes.length
    const result=this.store.save(job)
    if(job.received===job.size&&this.shelf&&digest(file,job.size)===job.sha256)
      this.shelf.original(job.id,file,job.name)
    return result
  }

  reopen(source:Edition,newId:string,intent?:Edition['next'],rescan?:true):Edition {
    const target=intent??source.next??source.intent
    const existing=this.store.read(newId)
    if (existing) {
      ensure(existing.parent===source.id&&existing.rescan===rescan&&existing.intent===target,'REUSED','新的任务号已被其他操作使用。')
      return existing
    }
    ensure(source.received===source.size && !['inspecting','running','uploading'].includes(source.state),
      'STATE','原文件尚未完整导入或正在使用。')
    const original=join(this.folder(source.id),'input.pdf')
    ensure(digest(original,source.size)===source.sha256,'CHANGED','原件副本已变化，请重新选择 PDF。')
    const dir=join(this.root,newId)
    mkdirSync(dir)
    copyFileSync(original,join(dir,'input.pdf'),constants.COPYFILE_EXCL|constants.COPYFILE_FICLONE)
    this.shelf?.resume(source.id,newId)
    return this.store.save({id:newId,intent:target,parent:source.id,rescan,priorOptions:source.options??source.priorOptions,
      name:source.name,size:source.size,sha256:source.sha256,received:source.size,updated:0,state:'uploading'})
  }

}
