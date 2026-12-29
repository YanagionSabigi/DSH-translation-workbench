import {ensure} from '../../contracts/index.ts'
import type {VisualTranslationDecision} from '../../contracts/visual-review.ts'
import {notation} from '../../math/notation.ts'
import {markdownAttribute,readStructure,visitMarkdown,type Occurrence,type TextPosition} from './visual-document.ts'

type TranslationTarget=TextPosition&{current:string,replacement:string,mirrors?:Occurrence['mirrors']}
export type ProseDecision={id:string,translation?:VisualTranslationDecision,translation_target?:TranslationTarget}
export function translationTarget(id:string,translation:VisualTranslationDecision,item:Pick<Occurrence,'context'|'position'|'kind'|'mirrors'|'attribute'>):TranslationTarget{
  const {context,position}=item
  ensure(position&&context&&context.trim(),'STALE','无法在副本中准确定位 '+id+' 的译文，请重新核对。')
  ensure(!/!\[|<\s*(?:image|img|svg)\b/i.test(translation.proposal),'INPUT','条目 '+id+' 的译文不能插入图片。请重新核对。')
  // The vote records what the reviewer saw, including the old math. Only
  // carry the approved words over to the verified, already edited copy.
  const before=notation(translation.current),after=notation(context)
  const old=before.filter(p=>'source' in p),final=after.filter(p=>'source' in p)
  const conflict='条目 '+id+' 的译文与副本中的公式或上下文无法一一核对。请重新确认译文和图文决定。'
  let at=0
  ensure((item.kind!=='formula'||final.length)&&old.length===final.length&&
    before.map(p=>'text' in p?p.text:final[at++].source).join('')===context,'INPUT',conflict)
  at=0
  const replacement=notation(translation.proposal).map(piece=>{
    if('text' in piece)return piece.text
    const from=old[at],to=final[at++]
    ensure(to&&piece.display===to.display&&(piece.expression===from.expression||piece.expression===to.expression),'INPUT',conflict)
    return to.source
  }).join('')
  const check=notation(replacement).filter(p=>'source' in p)
  ensure(at===final.length&&check.length===at&&check.every((piece,i)=>piece.source===final[i].source),'INPUT',conflict)
  return {...position,current:context,replacement:item.attribute?markdownAttribute(replacement,item.attribute):replacement,
    ...(item.mirrors?.length?{mirrors:item.mirrors}:{})}
}

const stale='副本中的译文位置已变化，请重新核对。'
const conflict=(id:string)=>'条目 '+id+' 的译文决定与其他条目重叠，请核对并撤销冲突的译文决定。'
const unsafe='译文替换会改变副本中的图片、公式或表格结构，请重新核对。'
type Range=Extract<TextPosition,{start:number}>&{id:string,replacement:string}

function marks(markdown:string){
  const list:string[]=[]
  visitMarkdown(markdown,item=>{
    list.push(item.kind==='image'?'image:'+item.source?.path:(item.display?'block:':'inline:')+item.quote)
    return undefined
  })
  return list
}

function cellCount(line:string){
  return line.replace(/\\[^\n]/g,'').split('|').length
}

function previewMarkdown(draft:string,ranges:Range[]){
  const chunks:string[]=[]
  let end=0
  for(const edit of ranges.sort((a,b)=>a.start-b.start)){
    ensure(edit.start>=end,'INPUT',conflict(edit.id))
    const current=draft.slice(edit.start,edit.end)
    if(current.includes('|')||edit.replacement.includes('|')){
      const before=current.split('\n').map(cellCount),after=edit.replacement.split('\n').map(cellCount)
      ensure(before.length===after.length&&before.every((count,i)=>after[i]===count),'INPUT',unsafe)
    }
    chunks.push(draft.slice(end,edit.start),edit.replacement)
    end=edit.end
  }
  chunks.push(draft.slice(end))
  // A fence or a broken title can hide a later entry even when the local
  // expression count is unchanged. Read the combined result before export.
  const before=marks(draft),after=marks(chunks.join(''))
  ensure(before.length===after.length&&before.every((value,i)=>value===after[i]),'INPUT',unsafe)
}

export function checkTranslations(decisions:Iterable<ProseDecision>,draft:string){
  const seen=new Map<string,TranslationTarget>(),ranges:Range[]=[]
  let document:unknown
  for(const {id,translation_target:target} of decisions){
    ensure(target,'STALE','副本中缺少 '+id+' 的译文位置，请核对是否删除或替换了相应图注。')
    for(const pos of [target,...target.mirrors??[]]){
      const key='path' in pos?JSON.stringify(pos.path):pos.start+','+pos.end
      const other=seen.get(key)
      if(other){
        ensure(other.current===target.current&&other.replacement===target.replacement,'INPUT',conflict(id))
        continue
      }
      if('start' in pos){
        ensure(draft.slice(pos.start,pos.end)===target.current,'STALE',stale)
        ranges.push({start:pos.start,end:pos.end,id,replacement:target.replacement})
      }else{
        // Only positions from the verified book walker reach this private copy.
        document??=JSON.parse(draft)
        let owner:unknown=document
        for(const field of pos.path.slice(0,-1)){
          ensure(owner&&typeof owner==='object'&&Object.hasOwn(owner,field),'STALE',stale)
          owner=Reflect.get(owner,field)
        }
        const field=pos.path.at(-1)!
        ensure(owner&&typeof owner==='object'&&Object.hasOwn(owner,field)&&Reflect.get(owner,field)===target.current,'STALE',stale)
        Reflect.set(owner,field,target.replacement)
      }
      seen.set(key,target)
    }
  }
  if(document)readStructure(document)
  if(ranges.length)previewMarkdown(draft,ranges)
}
