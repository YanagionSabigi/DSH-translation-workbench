import {compact} from './weread.ts'

export type Piece={id:string,chapter:string,text:string}
export type Hit={ids:string[],start:number,end:number}
type Slice=Piece & {base:number,limit:number,offsets:number[]}

/** Use offsets in the local reading copy, never a foreign EPUB byte offset.
 * Boundary maps are Unicode code points, including astral symbols. */
export function anchorIndex(pieces:Piece[]){
  const chunks:string[]=[],ranges:Slice[]=[]
  let length=0,previous:string|undefined
  for(const p of pieces){
    if(!p.text)continue
    // Never glue the end of a chapter to the opening of the next chapter.
    if(previous&&p.chapter!==previous){chunks.push('\0');length++}
    previous=p.chapter
    const offsets:number[]=[],chars:string[]=[]
    let index=0
    for(const cp of p.text){
      const value=compact(cp)
      chars.push(value)
      for(let j=0;j<value.length;j++)offsets.push(index)
      index++
    }
    if(offsets.length){
      chunks.push(chars.join(''))
      ranges.push({...p,base:length,limit:length+offsets.length,offsets})
      length+=offsets.length
    }
  }
  const doc=chunks.join('')
  function at(offset:number){
    let lo=0,hi=ranges.length
    while(lo<hi){
      const mid=(lo+hi)>>>1
      if(ranges[mid].limit<=offset)lo=mid+1
      else hi=mid
    }
    return lo
  }
  return (excerpt:string,max=12,context?:string):Hit[]=>{
    const hits:Hit[]=[],needle=compact(excerpt)
    if(!needle||needle.includes('\0'))return hits
    const evidence=context&&compact(context)
    const loc=evidence?doc.indexOf(evidence):-1
    const anchored=!!evidence&&loc>=0&&doc.indexOf(evidence,loc+1)<0&&evidence.includes(needle)&&
      evidence.indexOf(needle)===evidence.lastIndexOf(needle)
    let pos=anchored?loc-1:-1
    while(hits.length<max&&(pos=doc.indexOf(needle,pos+1))!==-1){
      if(anchored&&hits.length)break
      const last=pos+needle.length-1
      const a=at(pos),b=at(last),left=ranges[a],right=ranges[b]
      hits.push({ids:ranges.slice(a,b+1).map(p=>p.id),
        start:left.offsets[pos-left.base],end:right.offsets[last-right.base]+1})
    }
    return hits
  }
}

/** Chapter names are from the exact frozen reading, never the live draft.
 * Use a chapter only if its normalized title is unique. An explicit title
 * that contradicts the quote cannot silently point into a different chapter. */
export function bookIndex(pieces:Piece[],titles:Map<string,string>){
  const ids=new Map<string,string|null>()
  for(const [id,name] of titles){
    const key=compact(name)
    if(key)ids.set(key,ids.has(key)?null:id)
  }
  const groups=new Map<string,Piece[]>()
  for(const piece of pieces){
    const group=groups.get(piece.chapter)??[]
    group.push(piece);groups.set(piece.chapter,group)
  }
  let whole:ReturnType<typeof anchorIndex>|undefined
  const indexes=new Map<string,ReturnType<typeof anchorIndex>>()
  return (quote:string,chapter:string,context?:string,max=16)=>{
    const id=ids.get(compact(chapter))
    if(!id){
      whole??=anchorIndex(pieces)
      return whole(quote,max,context)
    }
    if(!indexes.has(id))indexes.set(id,anchorIndex(groups.get(id)??[]))
    return indexes.get(id)!(quote,max,context)
  }
}
