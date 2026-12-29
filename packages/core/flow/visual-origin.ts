import {ensure} from '../../contracts/index.ts'
import type {VisualRow} from '../../contracts/visual-review.ts'
import {notation} from '../../math/notation.ts'
import {captionText,markdownText,visitMarkdown,type Occurrence,type Visit} from './visual-document.ts'

// Private to the verified publication record. A manuscript or answer cannot
// supply its own numbers or attach an unrelated edition as "previous".
export type Origin={numbers:number[],highWater:number,previous:Record<number,string|null>}
export type Readback=(n:number,item:Occurrence)=>void
type Entry={kind:Occurrence['kind'],value?:string,row?:VisualRow,context?:string}
const mismatch='修订后的图文位置或公式边界无法一一核对。请检查定界符、图注和图片引用，原稿未变。'

export function revision(rows:VisualRow[],visit:Visit,origin:Origin|undefined,markdown:boolean){
  let index=0,replacedCaption=false
  const plan:Entry[]=[]
  function append(entry:Entry){
    ensure(plan.length<100000,'SIZE','修订后图文条目过多，请按章审校。')
    plan.push(entry)
  }
  function formulas(text:string){
    for(const item of notation(text))if('expression' in item)append({kind:'formula',value:item.expression})
  }
  const apply:Visit=item=>{
    const row=rows[index++],change=visit(item)
    // The walker still checks independent decisions on deleted children.
    // A retained inline caption moves after the restored content with its
    // original runs. Only its children can supply the old occurrence numbers.
    if(item.captionPart&&replacedCaption)return change
    const caption=change?.caption!==undefined&&item.caption!==change.caption
    if(!item.captionPart)replacedCaption=!!(change?.omit||caption)
    if(change?.omit)return change
    if(change?.text){
      const text=change.text
      if(markdown)visitMarkdown(markdownText(text),part=>{
        ensure(part.kind==='formula','IMAGE','恢复内容不能引入新的图片。')
        append({kind:'formula',value:part.quote})
        return undefined
      },true)
      else{
        if(text.rows)for(const line of text.rows)for(const cell of line)formulas(cell)
        else formulas(text.content)
        if(item.display){
          const label=captionText(text.caption)
          replacedCaption=label!==item.inlineCaption
          if(replacedCaption)formulas(label)
        }
      }
    }else{
      const value=item.kind==='formula'?change?.tex??item.quote:change?.asset?.path
      append({kind:item.kind,value,row,context:change?.tex||caption||row.current_translation?item.context:undefined})
      if(!markdown&&item.display&&caption)formulas(change!.caption!)
    }
    return change
  }
  function verify(walk:(check:Visit)=>void,readback?:Readback):Origin{
    // Reopen the actual result before any publication, validating changes in
    // traversal order, including repeated identical expressions and new math.
    const numbers:number[]=[],previous:Origin['previous']={}
    let highWater=origin?.highWater??rows.length
    walk(item=>{
      const entry=plan[numbers.length]
      ensure(entry&&entry.kind===item.kind&&entry.value===(item.kind==='formula'?item.quote:item.source?.path),'INPUT',mismatch)
      const {row,context}=entry
      const n=row?.n??++highWater
      numbers.push(n)
      if(row)readback?.(n,item)
      if(row&&item.context&&context){
        const before=item.context!==context?context:row.previous_translation
        if(before||row.current_translation)previous[n]=before??null
      }
      return undefined
    })
    ensure(index===rows.length&&numbers.length===plan.length,'INPUT',mismatch)
    return {numbers,highWater,previous}
  }
  return {apply,verify}
}
