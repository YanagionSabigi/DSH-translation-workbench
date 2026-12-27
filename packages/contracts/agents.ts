import {z} from 'zod'

export const operations=['translate','propose_revision','check_rules','review_feedback'] as const
export type Operation=typeof operations[number]
export const labels:Record<Operation,string>={
  translate:'初译',propose_revision:'校润',check_rules:'规格检查',review_feedback:'反馈审校',
}
export const isAudit=(role:Operation)=>role==='check_rules'||role==='review_feedback'
export const rolePrompt=z.string().trim().min(1).max(6000)
  .regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/u).refine(s=>s.isWellFormed()&&s.length<=6000)
export const roles=z.strictObject({
  translate:rolePrompt,propose_revision:rolePrompt,check_rules:rolePrompt,review_feedback:rolePrompt,
})
export type Roles=z.infer<typeof roles>
export const promptFile=z.strictObject({schema:z.literal('dsh.prompts.v1'),roles})
export type PromptVersion={version:number,roles:Roles,saved_at:string}
export type Agent={role:Operation,version:number,from:'once'|'project'|'default',text:string,hash:string}

export const defaults:Readonly<Roles>=Object.freeze({
  translate:[
    '你负责初翻。先通读本批原文，理清指代、术语、条件、因果和否定范围，再逐段译成自然的简体中文。',
    '依原意重组长句，保持论证顺序和作者语气。保留不确定性、例外和量词。不得补写背景、结论、译注或删去重复内容。',
    '同一人物和概念在本批内保持一致，遵守给定人名表与标点规则。遇到无法确认的专名保留原文，在 reason 中指出待核实处。不要合并或拆分输入段落。',
  ].join('\n'),
  propose_revision:[
    '你负责双语校润。先对照原文核实漏译、错译、条件、数字和指代，再从中文读者的角度检查语序、搭配、重复和语气。',
    '核查本段命中的术语与人名，前后译法一致，逐一核对是否使用约定译名，遇到歧义说明依据。',
    '把现译作为底稿。逐条考虑选区、批注和上一轮意见。若意见与原意矛盾，在理由中指出原文依据。没有批注时仍对所选段完整校读。',
    '改动限于有依据的地方。保留已准确的句子和作者有意保留的歧义。返回整段建议稿，逐段说明具体问题、依据和效果。无需修改时原样返回并说明理由。',
  ].join('\n'),
  check_rules:[
    '你负责逐段核查当前译稿与指定规则的一致性。检查人名表命中项、术语一致性、全半角、引号层级、中西文间距、单位、链接及占位符。',
    '以本次明确选择的规则为准。半角或直角引号是有意设置时不要反向纠正。机械检查只作线索，区分正文与小数、公式、代码和链接。没有要求的地方不要润色。',
    '指出具体规则、原文依据和违例位置。确定违规时只做必要改动。无违规原样返回。姓名体系不明、缺少译名或规则相互矛盾时保留现译并标为需核实。',
  ].join('\n'),
  review_feedback:[
    '你负责把阅读反馈整理为双语审校表。逐条阅读被选中的划线、读者想法、备选写法与此前意见，回到原文核实含义、语境和叙述者语气。',
    '每段给出最短且可定位的原文引文，解释反馈与原意的关系。区分读者发现的问题与其建议的具体改法。多个意见要分别回应，不能按时间覆盖或把留言当作批准。',
    '能确定时提供改动尽量小的完整替换段落。原译更准确时保留并说明。证据缺失、意见相斥且无法裁定时维持现译并列出需要人决定的问题。只处理选定反馈涉及的内容。',
  ].join('\n'),
})
export const categories={meaning:'原意',name:'人名',term:'术语',punctuation:'标点',format:'格式',style:'措辞',other:'其他'}
export const outcomes={change:'建议修改',keep:'建议保留',clarify:'需核实'}
export const review=z.strictObject({
  outcome:z.enum(['change','keep','clarify']),
  category:z.enum(['meaning','name','term','punctuation','format','style','other']),
  source_quote:z.string().max(12000).refine(s=>s.isWellFormed()),
  feedback_ids:z.array(z.uuid()).max(50),
})
export type Review=z.infer<typeof review>
