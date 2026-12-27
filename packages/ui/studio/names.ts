import {ruleSet,type Person,type RuleSet} from '../../contracts/rules.ts'

const systems=new Map<string,Person['system']>([
  ['han','han'],['汉字','han'],['汉字姓名','han'],
  ['latin','latin'],['拉丁','latin'],['拉丁姓名','latin'],
  ['other','other'],['其他','other'],['其他体系','other'],
  ['unknown','unknown'],['待核实','unknown'],['','unknown'],
])

// Clipboard text only. Never read the system clipboard or evaluate cell contents.
export function readNames(text:string,rules:RuleSet,mode:'append'|'replace') {
  if(text.length>36000)throw Error('表格太长，请只粘贴人名相关列。')
  const next:Person[]=[]
  let first=true
  for(const [i,line] of text.split(/\r\n?|\n/).entries()){
    if(!line.trim())continue
    const fields=line.split('\t').map(s=>s.trim())
    const [source,chinese,latin='',value='']=fields
    const where='第 '+(i+1)+' 行'
    const header=first&&((source==='原名'&&chinese==='中文译名')||(source==='source'&&chinese==='chinese'))
    first=false
    if(header)continue
    if(fields.length<2||fields.length>4)throw Error(where+'需要 2 至 4 列，请从表格复制。')
    if(!source)throw Error(where+'缺少原名。')
    const system=systems.get(value.toLowerCase())
    if(!system)throw Error(where+'姓名体系请用汉字、拉丁、其他或待核实。')
    if(fields.some(s=>s.length>96||/[\u0000-\u001f<>⟦⟧]/u.test(s)))throw Error(where+'有不支持的字符或超过 96 字。')
    next.push({source,chinese,latin,system})
  }
  if(!next.length)throw Error('没有找到可用的人名。')
  const people=mode==='append'?[...rules.people,...next]:next
  if(people.length>80)throw Error('合计超过 80 人，请减少条目或切换为替换。')
  const result=ruleSet.safeParse({...rules,people})
  if(!result.success){
    const err=result.error.issues[0]
    throw Error(err.code==='custom'?err.message:'请核对表格和已有条目。')
  }
  return {count:next.length,people:result.data.people}
}
