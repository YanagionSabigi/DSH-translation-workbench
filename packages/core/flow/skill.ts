import {z} from 'zod'
import {ensure} from '../../contracts/index.ts'
import {isAudit} from '../../contracts/agents.ts'
import type {Scope,Unit} from '../../contracts/flow.ts'
import {slots} from './document.ts'
import type {RecordState} from './record.ts'
import {validateDraft,validateTerms,type Task} from './tasks.ts'
import {guides} from './skill/guides.ts'

import type {AgentTrace as Trace} from '../../contracts/studio.ts'
export type Procedure={
  role:Scope['role']|'layout',name:Trace['skill'],guide:string,system:string,
  material:unknown,parameters:object,lookup:(index:number)=>unknown,
  accept:(candidate:unknown)=>unknown,trace?:Trace
}
const string={type:'string'}
const integer={type:'integer'}
const number={type:'number'}
const object=(properties:Record<string,unknown>,required=Object.keys(properties))=>({
  type:'object',properties,required,additionalProperties:false
})
const array=(items:object)=>({type:'array',items})
const choice=(...values:string[])=>({type:'string',enum:values})
const term=object({source:string,target:string,kind:choice('name','term')})
const review=object({
  outcome:choice('keep','change','clarify'),category:choice('meaning','name','term','punctuation','format','style','other'),
  source_quote:string,feedback_ids:array(string),
})
const entry=z.strictObject({
  text_index:z.int().positive(),translated_text:z.string(),reason:z.string().optional(),review:z.unknown().optional()
})
const rowsSchema=z.strictObject({items:z.array(entry)})
const short=(v:string,n:number)=>v.slice(0,n).toWellFormed()

/** Resolve stable block IDs once per run. A protected field can live inside
 * a title, table cell, note or partially translated text block. Neither the
 * agent's nearby-text tool nor its layout samples may re-expose that field. */
export function agentContext(p:RecordState){
  const fields=slots(p.book)
  const hidden=new Set<string>()
  let hideTitle=p.book.metadata.preserveTitle===true
  for(const [i,u] of p.units.entries()){
    if(!u.keep&&!u.folio)continue
    const {path}=fields[i]
    const c=path[0]==='notes'?p.book.notes![Number(path[1])]:p.book.chapters[Number(path[1])]
    if(path[2]==='blocks')hidden.add(c.blocks[Number(path[3])].id)
    else{
      hidden.add(c.id)
      if('title' in c&&c.title===p.details.title)hideTitle=true
    }
  }
  return {hidden,hideTitle,inline:fields.map(f=>f.inline)}
}

/** The language model never has to copy opaque UUIDs, nor can it invent a
 * target outside the assigned passage. Original IDs stay in the ledger. */
export function translationProcedure(p:RecordState,scope:Scope,rows:Unit[],task:Task,allowed?:Set<string>,info=agentContext(p)):Procedure{
  const role=scope.role
  const extract=role==='extract',audit=role!=='extract'&&isAudit(role)
  const payload=JSON.parse(task.prompt)
  const segments=payload.segments.map(({segment_id:_,...s}:Record<string,unknown>,i:number)=>({
    text_index:i+1,inline:info.inline[rows[i].no-1],kind:rows[i].kind,page:rows[i].page,note:rows[i].noteLabel,ref:rows[i].referencedNotes,...s
  }))
  const previous=new Set(rows.map(u=>u.id))
  const nearby=(index:number)=>{
    const row=rows[index-1]
    ensure(row,'INDEX','请指定本次材料中存在的 text_index。')
    return p.units.slice(Math.max(0,row.no-5),row.no+4)
      .filter(u=>!u.keep&&!u.folio&&u.chapter===row.chapter&&(!allowed||allowed.has(u.id)))
      .map(u=>({relative:u.no-row.no,inline:info.inline[u.no-1],page:u.page,kind:u.kind,source:short(u.source,1800),
        translation:u.target&&!u.keep?short(u.target,1800):undefined}))
  }
  const context=p.units.slice(Math.max(0,rows[0].no-4),rows.at(-1)!.no+2)
    .filter(u=>!u.keep&&!u.folio&&!previous.has(u.id)&&rows[0].chapter===u.chapter&&(!allowed||allowed.has(u.id)))
  const wanted=scope.role==='translate'?['text_index','translated_text']:
    ['text_index','translated_text','reason',...audit?['review']:[]]
  const schema=extract?term:object({text_index:integer,translated_text:string,reason:string,...audit?{review}:{}},wanted)
  // Rewrite only the protocol owned by the workbench. User presets can
  // contain field names or literal examples and must round-trip verbatim.
  const start=task.system.lastIndexOf('【工作台固定约束】')
  const system=extract?task.system:task.system.slice(0,start)+
    task.system.slice(start).replaceAll('segment_id','text_index').replaceAll('输入 UUID','输入的整数编号')
      .replaceAll('"text_index":"输入的整数编号"','"text_index":1').replaceAll('"text":','"translated_text":')
      .replace('每段 text ','每段 translated_text ')
  return {
    name:'ainiee-translate',role,system,
    guide:(extract?'先理解本书的领域、论证和语体，按原文逐字摘录需要全书统一的专名和专业概念，给出唯一首选译法。保留术语的限定语，按语境区别学术概念与同形常用词。同一条目只列一次，不拆开人名。排除虚词、普通动词、装饰文字、数字和版心。不要为凑数加入一般词。':
      guides.translation+'\n以本次 policy.glossary 和 name_map 为锁定表，按 source → target 读取。翻译前先通读章节语境和相邻译文，核对省略主语、修辞、否定范围和引语归属。保留文体差异，避免英语句法照搬。正文和标题须译，纯数字或非语言符号原样保留；孤立的页码、序号或字母不补写成句，不推测章节含义。可在 reason 简短指出不确定处。')+
      '\n相同 inline.group 对应一段、一处标题或同一表格单元。按 part 顺序通读整句，再把译文分别写回各项。保留强调位置，不给每个碎片加句号。before、after 标示相邻的脚注、图或代码位置，无需补写。'+
      '\n'+guides.names+'\n以上是参考规则。已批准译名和本项目的明确语言偏好优先。只处理 segments。'+
      (extract?'词条用 source、target、kind 表示，不附段号。':'编号是本次 text_index。')+'按提交工具的字段名返回。',
    material:{...payload,book:info.hideTitle?'本书':p.details.title,chapter:scope.pages||info.hidden.has(rows[0].chapter)?undefined:p.book.chapters.find(c=>c.id===rows[0].chapter)?.title,
      context:[...context.slice(0,3),...context.slice(3).slice(-2)].map(u=>({
        side:u.no<rows[0].no?'before':u.no>rows.at(-1)!.no?'after':'within',
        inline:info.inline[u.no-1],source:short(u.source,650),translation:u.target&&!u.keep?short(u.target,650):undefined
      })),segments},
    parameters:object({items:array(schema)}),
    lookup:nearby,
    accept(raw){
      if(role==='extract'){
        const result=validateTerms(rows,raw)
        ensure(!result.skipped,'TERM','词条的 source 必须逐字摘自 segments，请移除没有原文依据的词或改正拼写。')
        return raw
      }
      const data=rowsSchema.safeParse(raw)
      ensure(data.success&&data.data.items.length===rows.length,'ROWS','按顺序提交全部 '+rows.length+' 个段落，每项含整数 text_index 和完整 translated_text。')
      const items=data.data.items.map(({text_index,translated_text,...etc},i)=>{
        ensure(text_index===i+1,'ORDER','第 '+(i+1)+' 项的 text_index 应为 '+(i+1)+'。')
        return {segment_id:rows[i].id,text:translated_text,...etc}
      })
      validateDraft(p,{...scope,role},rows,{items})
      return {items}
    },
  }
}

export function layoutProcedure(request:Pick<Task,'prompt'|'system'>,validate:(raw:unknown)=>unknown):Procedure{
  const material=JSON.parse(request.prompt)
  const blocks:{id:string,kind:string,page:number,text:string}[]=material.samples
  return {
    name:'pdf-to-epub',role:'layout',system:request.system,
    guide:guides.publication+'\n本次只能进行排版校对。不要增删、改写正文或执行文件操作。先判断作品类型、层次和读者，结合原页与相邻段判断小标题、引文和正文。没有充分依据时保留原稿。手工版式优先，沿用图表、注释和公式的绑定。提出适合本书的排版方案，并给出具体依据。',
    material,
    parameters:object({
      reason:string,
      layout:object({font:choice('song','hei','kai','fang'),size:number,leading:number,indent:{type:'boolean'},
        palette:choice('lake','earth','ocean'),quote:choice('rule','tint','frame','plain')}),
      marks:array(object({id:string,kind:choice('heading','quote','paragraph')})),
      breaks:array(object({id:string,before:string})),
    },['reason','layout','marks']),
    lookup(index){
      const at=blocks.findIndex(b=>b.id==='p'+index)
      ensure(at!==-1,'INDEX','请按 p 后的整数指定本次材料中的段落。')
      return blocks.slice(Math.max(0,at-2),at+3).map(({id,kind,page,text})=>({id,kind,page,text:short(text,3000)}))
    },
    accept(raw){validate(raw);return raw},
  }
}
