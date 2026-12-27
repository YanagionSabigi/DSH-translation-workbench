import {createHash} from 'node:crypto'
import {closeSync, lstatSync, openSync, readSync} from 'node:fs'
import {ensure} from '../contracts/index.ts'

export function regular(path:string,size:number) {
  const file=lstatSync(path)
  ensure(file.isFile() && file.nlink===1 && file.size===size,'CHANGED','本地文件发生变化，请重新选择。')
}
export function digest(path:string,size:number) {
  regular(path,size)
  const hash=createHash('sha256')
  const buf=Buffer.alloc(1024*1024)
  const fd=openSync(path,'r')
  try {
    let bytes
    while ((bytes=readSync(fd,buf))) hash.update(buf.subarray(0,bytes))
  } finally {closeSync(fd)}
  return hash.digest('hex')
}
export function readPart(file:string,offset:number,n:number) {
  const fd=openSync(file,'r')
  const bytes=Buffer.alloc(n)
  try {
    ensure(readSync(fd,bytes,0,n,offset)===n,'SHORT_READ','文件不完整，请核对原件。')
    return bytes
  } finally {closeSync(fd)}
}
