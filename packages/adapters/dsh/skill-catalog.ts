import type {WeReadSkillState} from '../../contracts/session.ts'

type SkillCatalog={
  list:(query:{sessionId:string},signal:AbortSignal)=>Promise<{
    ok:boolean,value?:{skills?:{name:string,modelInvocable:boolean}[]}
  }>
}

// Only the user-facing list for this tab. No skill body, file path, secret or account query.
export async function checkWeReadSkill(catalog:SkillCatalog|undefined,sessionId:string,signal:AbortSignal):Promise<WeReadSkillState>{
  if(!sessionId||!catalog?.list||signal.aborted)return 'unknown'
  try{
    const result=await catalog.list({sessionId},signal)
    const skills=result.value?.skills
    if(signal.aborted||!result.ok||!Array.isArray(skills))return 'unknown'
    const entry=skills.find(skill=>skill.name==='weread-skills')
    if(!entry)return 'absent'
    return entry.modelInvocable===true?'model':entry.modelInvocable===false?'user':'unknown'
  }catch{return 'unknown'}
}
