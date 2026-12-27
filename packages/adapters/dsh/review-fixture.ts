import {suggestionOf} from '../../contracts/model.ts'
import {checkTokens,type ResultRow} from '../../contracts/index.ts'
import type {Base,Plan} from '../../contracts/model.ts'
import type {Review} from '../../contracts/agents.ts'
import {formatter} from '../../core/rules/format.ts'
import {sample} from '../../core/review-sample.ts'

export function reviewFixture(plan:Plan,s:Base):ResultRow {
  const notes=(plan.notes??[]).filter(a=>a.spans.some(x=>x.segment_id===s.segment_id))
  const rules=plan.request.rules
  const given=rules&&formatter(rules)(s.source_text)
  const format=rules&&formatter({...rules,people:rules.people.filter(p=>given?.matches.some(m=>m.source===p.source))})
  const original=s.target_text
  const answer=(text:string,reason:string,category:Review['category'],source_quote=s.source_text,uncertain=false):ResultRow=>{
    try{checkTokens(s.protected_tokens,text)}
    catch{uncertain=true;reason='建议可能改变受保护内容，请人工核对标记、链接和数值。'}
    if(!text.trim()||text.length>12000){uncertain=true;reason='建议稿超出本次范围，请人工核对。'}
    if(uncertain)text=original
    return {segment_id:s.segment_id,text,reason,review:{source_quote,category,
      outcome:uncertain?'clarify':text!==original?'change':'keep',feedback_ids:notes.map(a=>a.annotation_id)}}
  }
  if(plan.request.operation==='check_rules'){
    if(format&&given){
      const pass=format(original)
      const absent=given.matches.find(n=>n.missing||!pass.text.includes(n.target))
      if(absent)return answer(original,'原名对应的译名缺失或未在本段找到，保留现译待核实。','name',absent.source,true)
      if(pass.unpaired)return answer(original,'引号未成对，可能是跨段引用，请人工核实。','punctuation',s.source_text,true)
      const changed=given.matches.find(m=>m.target!==m.source&&original.includes(m.source)&&pass.text.includes(m.target))
      return answer(pass.text,pass.text===original?'所选机械规则没有产生改动。':
        changed?'按人名表改用“'+changed.target+'”，并依所选格式整理标点和间距。':'按所选规则核对标点、引号与间距。',
        changed?'name':'format',changed?.source)
    }
    // Conservative demo-v1 only. Never sweep commas inside a link, a formula or code.
    const text=/[\\$‵\x60⟦]|https?:\/\/|www\./iu.test(original)?original:
      original.replace(/(?<=\p{Script=Han})[,!?](?=\p{Script=Han}|$)/gu,c=>c===','?'，':c==='!'?'！':'？')
    return answer(text,text===original?'演示规则没有找到可直接转换的标点。':'中文正文的英文标点按项目默认规则转为全角。','punctuation')
  }
  const row=sample.segments.find(r=>r.segment_id===s.segment_id&&r.source_text===s.source_text)
  if(row&&row.draft===original&&notes.length===1&&notes[0].author_id==='sample'){
    return answer(row.final!==original&&format?format(row.final).text:row.final,row.why,'meaning',row.hint,row.final===original)
  }
  const ranges=notes.map(n=>({span:n.spans[0],text:suggestionOf(n)}))
  if(ranges.length&&ranges.every(r=>r.text)){
    const chars=[...original],sorted=ranges.sort((a,b)=>b.span.start-a.span.start)
    for(const [i,{span,text}] of sorted.entries()){
      if(i&&span.end>sorted[i-1].span.start){
        if(span.start===sorted[i-1].span.start&&span.end===sorted[i-1].span.end&&text===sorted[i-1].text)continue
        return answer(original,'读者的替换范围重叠且建议不一致。请分开选取意见或留言核实。','other',s.source_text,true)
      }
      chars.splice(span.start,span.end-span.start,text!)
    }
    return answer(chars.join(''),'试排读者明确填写的替换文字。演示未判断语义，请对照原文。','style')
  }
  return answer(original,'阅读想法需要语义判断。本地演示没有推断替换文字，请核实或在模型环境中重新审校。','other',s.source_text,true)
}
