import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync} from 'node:fs'
import {join,resolve} from 'node:path'
import type {TestContext} from 'node:test'
import {PublicationService} from '../../packages/core/publication.ts'
import type {BookSource} from '../../packages/contracts/book-draft.ts'
import type {MaterialAction,MaterialAnswer} from '../../packages/contracts/book-material.ts'

export async function project(t:TestContext,text='The tide rose.') {
  const tmp=resolve('.local/tmp')
  mkdirSync(tmp,{recursive:true})
  const dir=mkdtempSync(join(tmp,'review-')),root=join(dir,'store'),cwd=join(dir,'work')
  mkdirSync(cwd)
  const start=()=>new PublicationService(root,resolve('workers/pdf_epub.py'),{live:false},undefined,cwd)
  let pub=start()
  t.after(()=>pub.close())
  const id=randomUUID(),title='灯塔与海浪'
  const {revision}=await pub.books.dispatch({type:'flow.v1',command:'create',mode:'quick',id,
    input:{kind:'text',title,text}}) as {revision:number}
  const source:BookSource={kind:'book',id,revision}
  const send=<A extends MaterialAction>(action:A)=>pub.materials({type:'book-material.v1',source,action}) as MaterialAnswer<A>
  const another=<A extends MaterialAction>(id:string,action:A)=>pub.materials({type:'book-material.v1',source:{kind:'indexed',id},action}) as MaterialAnswer<A>
  const prepare=(attachment:string)=>pub.prepareDraft({type:'book-draft.v1',source,stage:'review',domain:'math',attachment})
  const layout=(basis:string)=>pub.prepareDraft({type:'book-draft.v1',source,stage:'layout',template:'epub',basis})
  const work=join(cwd,'翻译项目',title,'工作文件'),chat=join(work,'会话稿')
  const resume=async()=>{await pub.close();pub=start()}
  return {cwd,work,chat,send,prepare,layout,resume,source,another,index:()=>pub.index()}
}
