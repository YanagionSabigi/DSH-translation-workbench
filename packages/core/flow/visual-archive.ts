import {readdirSync} from 'node:fs'
import {extname,join} from 'node:path'
import {archivedRequest,type VisualArchive} from '../../contracts/visual-review.ts'
import {textLimit} from '../../contracts/book-material.ts'
import {checkedText,describe,type Home} from './materials.ts'
import {child} from './shelf.ts'
import {projectPath,redrawPrompt,visualChat,type StoredRound} from './visual-files.ts'
import {evidence,type Inventory} from './visual-inventory.ts'

type Match={file:VisualArchive,round:StoredRound}

export function orderFiles(home:Home,prefix:'图文工单-'|'图文初筛-'){
  let root:string,names:string[]
  try{
    root=visualChat(home)
    names=readdirSync(root).filter(n=>n.startsWith(prefix)&&/^[0-9a-f]{16}$/.test(n.slice(prefix.length))).sort()
  }catch{return}
  let remaining=4*textLimit
  return {root,names,take(bytes:number){
    if(bytes>remaining)return false
    remaining-=bytes
    return true
  }}
}

/** Never search sibling projects or reuse an archived prompt. A task can
 * describe a pending request, never human decisions or a published copy. */
export function archivedVisuals(home:Home,book:Inventory,key?:string):Match[]{
  const files=orderFiles(home,'图文工单-')
  if(!files)return []
  const {root,names}=files
  const rows=new Map(book.rows.map(r=>[r.id,r]))
  const matches:Match[]=[]
  for(const name of names){
    try{
      const dir=child(root,name),source=describe(home,join(dir,'本轮任务.json'),'record')
      if(key&&source.item.key!==key)continue
      if(source.item.size>textLimit||!files.take(source.item.size))continue
      const file=checkedText(home,source),result=archivedRequest.safeParse(JSON.parse(file.text))
      if(!result.success)continue
      const {source:path,sha256,request_id:requestId,items,round:number,drawing,imageNote,formulaNote}=result.data
      if(path!==book.source.path||sha256!==book.sha||name!=='图文工单-'+requestId.replaceAll('-','').slice(0,16))continue
      const ids=new Set(items.map(t=>t.id))
      if(items.length!==ids.size||items.some(t=>{
        const row=rows.get(t.id),media=book.files.get(t.id)
        if(!row||row.kind!==t.kind||row.display!==t.display||row.caption!==t.caption||row.quote!==t.quote||
          row.editIssue||t.kind==='formula'&&t.mode!=='redraw'||t.kind==='image'&&!media)return true
        const expected=media?t.id+extname(media.item.name).toLowerCase():undefined
        if(t.original_sha256!==media?.sha||t.original!==(expected?'原图/'+expected:undefined))return true
        if(key&&expected&&media)evidence(home,join(child(dir,'原图'),expected),media.sha)
        return false
      }))continue
      const images=items.some(t=>t.kind==='image'&&t.mode!=='text')
      if(images&&!drawing)continue
      const directory=projectPath(home,dir)
      const prompt=redrawPrompt(directory,requestId,number,{images,archived:true,retry:false,
        automatic:items.some(t=>t.mode==='auto'),texts:items.some(t=>t.mode!=='redraw'),formulas:items.some(t=>t.kind==='formula')})
      matches.push({file:{key:source.item.key,count:items.length,number,updated:source.item.updated},
        round:{requestId,directory,number,prompt,imageNote,formulaNote,drawing,taskSha:file.sha,translationReview:true,
          status:'waiting',items:items.map(({id,note,mode})=>({id,note,mode}))}})
    }catch{/* An unreadable job never prevents access to the actual manuscript. */}
  }
  return matches.sort((a,b)=>b.file.updated-a.file.updated)
}
