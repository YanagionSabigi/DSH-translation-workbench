import {join} from 'node:path'
import {anchoredProofs} from '../../contracts/review-actions.ts'
import type {Decisions,ReviewRow,SavedDecision} from '../../contracts/review-round.ts'
import {fingerprint} from '../state.ts'
import {describe,type Home} from './materials.ts'

type Stored=Record<string,SavedDecision&{proofVersion?:string}>

// A JSON path is not a picture version. Use the same checked file identities
// as the image viewer. Include missing pictures so a later arrival is visible.
export function reviewEvidence(home:Home,owner:string,rows:ReviewRow[],raw?:string){
  const files=new Map<string,string>(),versions=new Map<string,string>()
  function version(path?:string){
    if(!path)return ''
    if(!files.has(path)){
      try{files.set(path,describe(home,join(home.root,path),'proof').item.key)}
      catch{files.set(path,'missing')}
    }
    return files.get(path)!
  }
  for(const row of rows){
    if(!row.proofs)continue
    const refs=anchoredProofs(owner,row.proofs)!
    versions.set(row.id,fingerprint([version(refs.before),version(refs.proposal)]))
  }
  const stamp=versions.size?fingerprint([...versions]):undefined
  const stored:Stored=raw?JSON.parse(raw):{}
  const choices:Decisions={},stale=new Set<string>()
  for(const [id,{proofVersion,...vote}] of Object.entries(stored)){
    if(proofVersion!==versions.get(id))stale.add(id)
    else choices[id]=vote
  }
  function encode(current:Decisions){
    // A follow-up keeps the same unasked rows, including their pending
    // evidence checks. Do not recast a stale vote against a newer image.
    const saved:Stored={...stored}
    // Unrelated edits must not overwrite an old vote for a changed picture.
    for(const id of Object.keys(saved))if(!current[id]&&!stale.has(id))delete saved[id]
    for(const [id,vote] of Object.entries(current)){
      const proofVersion=versions.get(id)
      saved[id]=proofVersion?{...vote,proofVersion}:vote
    }
    return JSON.stringify(saved)
  }
  return {stamp,choices,stale,encode}
}
