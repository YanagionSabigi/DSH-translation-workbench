import {z} from 'zod'
import {id,sha,text,version} from './index.ts'
import {operations,roles,rolePrompt,review,type Operation,type Review} from './agents.ts'
import {aiStyle,bookDetails,type AiStyle,type Peek,type StudioJob} from './studio.ts'
import {blockBytes} from './publication.ts'
import type {Reading} from './model.ts'

export const defaultExtract='抽取有翻译价值的术语、缩写和人名，逐字引用原词并建议简体中文译法。优先收录跨段复现、专业含义明确、需要统一译名的词。排除常用词和书页装饰。'
export const formulaPicture='〔原图公式，待核对〕'
export const modes={quick:'翻译',pro:'旧项目',reflow:'排版'} as const
const mode=z.enum(['quick','pro','reflow'])
export type Mode=z.infer<typeof mode>
const type=z.literal('flow.v1')
const key={type,id},current={...key,revision:version},write={...current,op:id}
const label=z.string().trim().min(1).max(160).regex(/^[^\x00-\x1f]+$/).refine(s=>s.isWellFormed())
const word=z.string().trim().max(96).regex(/^[^\x00-\x1f<>⟦⟧]*$/).refine(s=>s.isWellFormed())
const term=z.strictObject({id,kind:z.enum(['term','name']),source:word.min(1),target:word,
  state:z.enum(['pending','approved','ignored'])})
const chapterId=z.string().regex(/^c[0-9a-f-]{36}$/)
const pageNumber=z.int().min(1).max(1_000_000)
export const trialPages=z.strictObject({first:pageNumber,last:pageNumber}).refine(v=>v.first<=v.last)
export type TrialPages=z.infer<typeof trialPages>
const scope=z.strictObject({role:z.enum([...operations,'extract']),chapter:chapterId.optional(),
  pages:trialPages.optional(),trial:z.boolean().optional(),resume:id.optional(),instruction:z.string().max(1500).optional()})
const input=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('edition'),id}),
  z.strictObject({kind:z.literal('sample')}),
  z.strictObject({kind:z.literal('indexed'),key:sha}),
  z.strictObject({kind:z.literal('text'),title:label,text:z.string().regex(/\S/).max(64000)}),
  z.strictObject({kind:z.literal('folder'),upload:id,title:label}),
  z.strictObject({kind:z.literal('manuscript'),upload:id,title:label}),
])
const shelfBook=z.strictObject({bookId:label,title:z.string().max(400),author:z.string().max(400)})
const reviewFilter=z.strictObject({
  state:z.enum(['pending','manual','applied','stale','rejected','all']),
  category:review.shape.category.optional(),chapter:chapterId.optional(),query:z.string().max(96).optional(),
})
export const flowRequest=z.discriminatedUnion('command',[
  z.strictObject({type,command:z.literal('list')}),
  z.strictObject({type,command:z.literal('archive'),archived:z.boolean(),target:z.discriminatedUnion('kind',[
    z.strictObject({kind:z.literal('book'),id}),z.strictObject({kind:z.literal('pdf'),id}),
    z.strictObject({kind:z.literal('indexed'),id:sha}),
  ])}),
  z.strictObject({...key,command:z.literal('create'),mode,input}),
  z.strictObject({...key,command:z.literal('open')}),
  z.strictObject({...key,command:z.literal('image'),unit:id,offset:version}),
  z.strictObject({...key,command:z.literal('section'),key:z.string().min(1).max(96),stamp:sha,offset:version}),
  z.strictObject({...key,command:z.literal('artwork'),asset:z.string().regex(/^i[0-9a-f-]{36}$/),offset:version}),
  z.strictObject({...key,command:z.literal('proof'),page:z.int().positive(),offset:version}),
  z.strictObject({...key,command:z.literal('file'),file:id,name:z.string().min(1).max(420),
    size:z.int().positive().max(96*1024*1024),sha256:sha}),
  z.strictObject({...key,command:z.literal('append'),file:id,offset:version,
    data:z.string().min(4).max(blockBytes*4/3).regex(/^[a-zA-Z0-9+/]+={0,2}$/)}),
  z.strictObject({...current,command:z.literal('units'),offset:version,chapter:chapterId.optional(),
    filter:z.enum(['all','pending','draft','empty','formula']).optional(),query:z.string().max(96).optional()}),
  z.strictObject({...current,command:z.literal('find'),ids:z.array(id).min(1).max(15)}),
  z.strictObject({...write,command:z.literal('configure'),details:bookDetails,roles:roles.optional(),extractPrompt:rolePrompt.optional(),layoutPrompt:rolePrompt.optional(),resetLayout:z.literal(true).optional(),adjustedLayout:z.array(aiStyle.keyof()).max(6).optional()}),
  z.strictObject({...write,command:z.literal('edit'),unit:id,layer:z.enum(['source','target']),value:text,correction:z.literal(true).optional()}),
  z.strictObject({...write,command:z.literal('prepare')}),
  z.strictObject({...write,command:z.literal('launch'),digest:sha,pages:trialPages.optional()}),
  z.strictObject({...current,command:z.literal('vocabulary'),offset:version,query:z.string().max(96).optional(),
    kind:z.enum(['term','name']).optional(),chapter:chapterId.optional(),
    filter:z.enum(['pending','approved','ignored','alternative','missing']).optional()}),
  z.strictObject({...write,command:z.literal('saveTerm'),term}),
  z.strictObject({...write,command:z.literal('acceptTerms'),digest:sha}),
  z.strictObject({...write,command:z.literal('confirm')}), // source checked
  z.strictObject({...write,command:z.literal('extract')}),
  z.strictObject({...write,command:z.literal('terms'),terms:z.array(term).max(100000),lock:z.boolean()}),
  z.strictObject({...current,command:z.literal('preview'),scope}),
  z.strictObject({...write,command:z.literal('run'),scope,hash:sha}),
  z.strictObject({...key,command:z.literal('cancel'),run:id}),
  z.strictObject({...write,command:z.literal('adopt'),digest:sha}),
  z.strictObject({...current,command:z.literal('reviewQueue'),filter:reviewFilter,offset:version}),
  z.strictObject({...current,command:z.literal('reviewEntry'),proposal:id}),
  z.strictObject({...write,command:z.literal('applyReviews'),filter:reviewFilter,digest:sha}),
  z.strictObject({...write,command:z.literal('decide'),unit:id,proposal:id,hash:sha,
    action:z.enum(['keep','accept','edit']),value:text.optional()}),
  z.strictObject({...write,command:z.literal('freeze')}),
  z.strictObject({...key,command:z.literal('reader'),reading:id,offset:version}),
  z.strictObject({...key,command:z.literal('shelf'),query:label}),
  z.strictObject({...current,command:z.literal('scan'),reading:id,
    source:z.union([z.strictObject({book:shelfBook}),z.strictObject({upload:id})])}),
  z.strictObject({...current,command:z.literal('candidates'),scan:id,offset:version}),
  z.strictObject({...write,command:z.literal('import'),scan:id,includeUncertain:z.boolean(),
    candidateIds:z.array(id).max(6000).optional(),candidateRows:z.array(z.int().min(0).max(29999)).max(30000).optional()}),
  z.strictObject({...write,command:z.literal('annotate'),unit:id,body:text,suggestion:text.optional()}),
  z.strictObject({...current,command:z.literal('notes'),offset:version,query:z.string().max(96).optional(),chapter:chapterId.optional(),filter:z.enum(['all','open','unbound','closed'])}),
  z.strictObject({...write,command:z.literal('resolve'),note:id,
    action:z.enum(['keep','bind','edit']),unit:id.optional(),value:text.optional()}),
  z.strictObject({...current,command:z.literal('cache'),offset:version}),
  z.strictObject({...current,command:z.literal('notices'),offset:version,page:z.int().positive().optional()}),
  z.strictObject({...current,command:z.literal('checks'),offset:version}),
  z.strictObject({...write,command:z.literal('check'),hash:sha}),
  z.strictObject({...current,command:z.literal('sheet'),offset:version}),
  z.strictObject({...current,command:z.literal('history'),offset:version}),
])
export type Request=z.infer<typeof flowRequest>
export type Action<C extends Request['command']>=Extract<Request,{command:C}>
export type Scope=z.infer<typeof scope>
export type Source=z.infer<typeof input>
export type Details=z.infer<typeof bookDetails>
export type Term=z.infer<typeof term>
export type TermContext=Term & {alternatives?:string[],example:string,hit:string,page:number,count:number,reason?:string}
/** Human term decisions override an automatic name substitution without
 * rewriting the reusable rule or the person's original spelling. */
export function editionDetails(details:Details,terms:Term[]):Details{
  const skipped=new Set(terms.filter(t=>t.state==='ignored'||t.state==='approved'&&t.target===t.source).map(t=>t.source))
  const {settings}=details,{rules}=settings
  const people=rules.people.filter(person=>!skipped.has(person.source))
  if(people.length===rules.people.length)return details
  return {...details,settings:{...settings,rules:{...rules,people}}}
}
export type ReviewFilter=z.infer<typeof reviewFilter>
export type ReviewItem={proposal:string,unit:string,no:number,chapter:string,state:SheetEntry['state'],excerpt:string,
  category:Review['category'],manual?:string,changed:boolean}
export type ReviewQueue=Page<ReviewItem>&{digest:string,applicable:number,manual:number}
export type Suggestion={id:string,hash:string,role:Operation,before:string,after:string,
  reason:string,quote:string,feedback:string[],run:string,version:number,category?:Review['category'],outcome?:Review['outcome']}
export type Unit={id:string,no:number,chapter:string,page:number,kind:string,source:string,target:string,
  version:number,sourceVersion:number,targetVersion:number,keep:boolean,folio?:boolean,suggestion?:Suggestion,
  initialVersions?:{version:number,sourceVersion:number,targetVersion:number},
  initial?:string,initialSource?:string,initialGlossary?:number,extractedVersion?:number,polished?:{round:string,version:number},priorDraft?:string,sourceFallback?:boolean,noteLabel?:string,referencedNotes?:string[],
  hasPicture?:boolean,importedTokens?:string,sourceChanged?:boolean,comments?:Pick<Note,'id'|'reader'|'quote'|'body'|'suggestion'|'layer'>[]}
export type Note={id:string,reader:string,chapter:string,quote:string,body:string,suggestion?:string,
  source:'local'|'offline'|'weread',layer?:'source'|'target',key:string,digest:string,revision:number,reading?:string,
  state:'open'|'unbound'|'closed'|'superseded',ids:string[],candidates:string[],before:string[],
  versions:number[],reason:string,spans?:{id:string,start:number,end:number}[],uncertain?:boolean}
export type SheetEvidence={
  unit:string,no:number,source:string,sourceVersion:number,targetVersion:number,
  suggestion:Suggestion,comments:NonNullable<Unit['comments']>
}
export type SheetDecision={proposal:string,hash:string,applied:boolean,manual:boolean,after:string}
export type SheetEntry=SheetEvidence & {
  current:Pick<Unit,'source'|'target'|'initial'|'version'|'sourceVersion'|'targetVersion'>,
  state:'applied'|'proposed'|'rejected'|'stale',decision?:SheetDecision,revision:number,decidedAt?:number,
}
export type Notice={message:string,page?:number,unit?:string,formula:boolean,target?:boolean}
export type Check={formula?:boolean,target?:boolean,page?:number,unit?:string,no?:number,level:'error'|'warning'|'change',message:string,source?:string,before?:string,after?:string}
export type Report={hash:string,totals:Record<Check['level'],number>,rows:Check[],count:number,covered:number}
export type SectionInfo={key:string,chapter:string,title:string,temporary:boolean,stamp?:string,remaining:number,conflict?:boolean}
export type SectionInline={text?:string,styles?:string[],note?:string,label?:string,asset?:SectionImage}
export type SectionImage={id?:string,alt?:string,sha256?:string}
export type SectionRow={id:string,kind:string,page:number,inline:SectionInline[],asset?:SectionImage,
  rows?:(string|{inline:SectionInline[],header?:boolean,rowspan?:number,colspan?:number})[][],noteLabel?:string}
export type ChapterInfo={id:string,title:string,units:number,empty:number,trial:boolean,polish:number,resumePolish:number}
export type RunInfo={agent?:import('./studio.ts').AgentTrace,id:string,scope:Scope,status:'running'|'done'|'cancelled'|'failed'|'interrupted',
  completed:number,total:number,message:string,model:string,provider?:string,round?:string,
  promptHash?:string,position?:string,unknown?:boolean,earlierUnknown?:true|TrialPages,settingsChanged?:boolean}
export type Card={id:string,mode:Mode,title:string,revision:number,updated:number,total:number,ready:number,
  status?:string,active?:boolean,sourceId?:string,sample?:boolean,initialComplete?:boolean,hasProduct?:boolean,archived?:boolean}
export type FlowView=Card & {
  formulaFailure?:{chapter?:number,page?:number,block?:number,possible?:boolean,
    copy:'initial'|'source'|'current',format:StudioJob['input']['format'],trial?:TrialPages}
  legacyPages?:boolean,unlocated?:boolean,folioCount?:number,pageRange?:TrialPages,suggestedTrial?:TrialPages,trial?:{pages:TrialPages,job?:string,download?:string},translation?:{ready:number,total:number},
  modelName?:string,provider?:string,layoutPrompt?:string,importedLayoutPrompt?:string,
  cacheIssue?:string,currentStyle?:AiStyle,currentFiles?:Record<string,string>,
  extractPrompt?:string,importedRoles?:z.infer<typeof roles>,importedExtract?:string,
  proofPages:number[],origin:string,sample:boolean,issues:string[],details:Details,roles:z.infer<typeof roles>,peek:Peek,
  translated:number,cacheFolder:string,noticeCount:number,borrowed:number,initialCount:number,initialMissing:number,sections:SectionInfo[],initialReading?:string,publicationError?:string,chapters:ChapterInfo[],confirmed:boolean,locked:boolean,glossaryVersion:number,terms:TermContext[],
  prepared?:boolean,termSummary:{digest:string,total:number,adopted:number,names:number,conflicts:number},
  pending:number,proposals:number,sheetCount:number,adoptHash:string,notes:{open:number,closed:number,unbound:number},
  run?:RunInfo,readings:{id:string,revision:number,title:string,date:number,book?:string,job?:string,copy?:'initial'|'current',differs?:boolean}[],
  checked:boolean,live:boolean,configured:boolean,weread:boolean,cache:boolean,sourceId?:string,
  formats:{figures:number,formulas:number,footnotes:number,scans:number},lastJob?:string,lastEpub?:string,
  lastEdition?:{format:StudioJob['input']['format'],copy:'source'|'current'|'initial'},
}
export type Scan={id:string,title:string,total:number,selected:number,uncertain:number,other:number,
  linked:number,unlinked:number,unavailable:number,more:boolean,duplicate:number,unique:number,ambiguous:number,
  missing:number,source:'offline'|'weread',examples:{quote:string,body:string,chapter:string}[]}
export type Page<T>={count:number,rows:T[]}
export type Audit={revision:number,date:number,event:string,details:string,unit?:string,before?:string,after?:string}
type Remove<T>=T extends unknown?Omit<T,'type'>:never
export type FlowAction=Remove<Request>
export type Answer<T>=T extends {command:'list'}?Card[]:
  T extends {command:'archive'}?{archived:boolean}:
  T extends {command:'section'}?Page<SectionRow>&{title:string}:
  T extends {command:'proof'|'image'|'artwork'}?{data:string,sha256:string,size:number,offset:number,mime:string}:
  T extends {command:'file'|'append'}?{received:number}:
  T extends {command:'units'|'find'}?Page<Unit>:
  T extends {command:'vocabulary'}?Page<TermContext>:
  T extends {command:'reviewQueue'}?ReviewQueue:
  T extends {command:'reviewEntry'}?SheetEntry:
  T extends {command:'sheet'}?Page<SheetEntry>:
  T extends {command:'history'}?Page<Audit>:
  T extends {command:'candidates'}?Page<Pick<Note,'id'|'chapter'|'quote'|'body'|'reason'>>:
  T extends {command:'notes'}?Page<Note>:
  T extends {command:'reader'}?Reading&{count:number}:
  T extends {command:'shelf'}?z.infer<typeof shelfBook>[]:
  T extends {command:'scan'}?Scan:
  T extends {command:'cache'}?{offset:number,size:number,data:string,sha256:string}:
  T extends {command:'notices'}?Page<Notice>:
  T extends {command:'checks'}?Report:
  T extends {command:'preview'}?{hash:string,total:number,segments:number,prompt:string,system:string,model:string,
    procedure?:{name:string,guide:string,material:string,system:string}}:FlowView
export type Flow=<T extends FlowAction>(action:T)=>Promise<Answer<T>>
export type WorkOutput=Pick<StudioJob,'id'|'state'|'result'>
