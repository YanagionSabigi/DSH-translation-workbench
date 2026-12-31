import {createHash,randomUUID} from 'node:crypto'
import {lstatSync,writeFileSync} from 'node:fs'
import {join,relative} from 'node:path'
import {taskNames,type Stage} from '../../contracts/book-draft.ts'
import {guideFor} from '../../contracts/book-manual.ts'
import {digest} from '../files.ts'
import {child} from './shelf.ts'
import {stamp,type Home} from './materials.ts'

const labels={quick:'初翻',resume:'续译',trial:'试译',terms:'术语',polish:'润色',layout:'排版',
  repair:'排版修复',checks:'规格检查',review:'审校',cover:'封面'}
export function composeGuide(home:Home,stage:Stage,selectedPages=false){
  const config=child(home.root,'预设配置',true)
  const dir=stage==='cover'?child(child(config,'输出模板',true),'封面制作提示词',true):child(config,'任务指南',true)
  const body=Buffer.from(guideFor(stage))
  const sha=createHash('sha256').update(body).digest('hex')
  // A user can have an edited copy. Never overwrite it or present it as bundled instructions.
  let path=join(dir,taskNames[stage]+'.md')
  for(let i=0;;i++){
    const old=lstatSync(path,{throwIfNoEntry:false})
    if(!old){writeFileSync(path,body,{flag:'wx'});break}
    if(old.isFile()&&old.nlink===1&&old.size===body.length&&digest(path,old.size)===sha)break
    path=join(dir,taskNames[stage]+'-'+sha.slice(0,10)+(i?'-'+i:'')+'.md')
  }
  // Only propose a unique location. An unsent draft must never create a version.
  const label=stage==='repair'&&selectedPages?'试译修复':labels[stage]
  const edition=label+'-'+stamp()+'-'+randomUUID().slice(0,6)
  if(stage==='cover')child(home.work!,'封面',true)
  return {guide:relative(home.root,path).replaceAll('\\','/'),edition}
}
