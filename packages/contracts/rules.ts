import {z} from 'zod'

const word=z.string().trim().max(96).regex(/^[^\u0000-\u001f<>⟦⟧]*$/u).refine(s=>s.isWellFormed())
const person=z.strictObject({
  source:word.refine(s=>!!s && /[\p{L}\p{N}]/u.test(s),'请填写人名原文'),
  chinese:word,latin:word,system:z.enum(['han','latin','other','unknown']),
})
export type Person=z.infer<typeof person>
export type NameMode='A'|'B'|'C'|'D'
export function nameTarget(p:Person,mode:NameMode) {
  switch(mode) {
    case 'A':return p.chinese
    case 'B':return p.latin
    case 'C':return p.source
    case 'D':return p.system==='han'?p.chinese:p.system==='latin'?p.source:p.system==='other'?p.latin:''
  }
}
export const ruleSet=z.strictObject({
  punctuation:z.enum(['source','full','half']),
  quotes:z.enum(['follow','corner','preserve']),spacing:z.boolean(),
  mode:z.enum(['A','B','C','D']),people:z.array(person).max(80),
  extra:z.string().max(1200).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f]*$/u).refine(s=>s.isWellFormed()),
}).superRefine(({people,mode},ctx)=>{
  const sources=new Set(people.map(p=>p.source))
  if(sources.size!==people.length)ctx.addIssue({code:'custom',message:'同一个原名只能填写一次。'})
  for(const p of people) {
    const target=nameTarget(p,mode)
    if(target && target!==p.source && sources.has(target))
      ctx.addIssue({code:'custom',message:'译名也出现在其他原名中，请先消除连续替换。'})
  }
})
export type RuleSet=z.infer<typeof ruleSet>
