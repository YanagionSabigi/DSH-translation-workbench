import {z} from 'zod'
import {id,sha,version} from './index.ts'
import {blockBytes} from './publication.ts'
import {ruleSet} from './rules.ts'

const line=(n:number)=>z.string().trim().max(n).regex(/^[^\u0000-\u001f]*$/u).refine(t=>t.isWellFormed())
const required=(n:number)=>line(n).refine(s=>!!s)
export const pages={
  a5:{label:'A5',width:148,height:210},
  b5:{label:'B5',width:176,height:250},
  a4:{label:'A4',width:210,height:297},
  pocket:{label:'口袋本',width:120,height:180},
  reader:{label:'电子书',width:160,height:256},
} as const
export const fontList={
  song:{label:'宋体',css:'"Songti SC","SimSun","Noto Serif CJK SC",serif'},
  hei:{label:'黑体',css:'"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif'},
  kai:{label:'楷体',css:'"KaiTi","STKaiti","Kaiti SC",serif'},
  fang:{label:'仿宋',css:'"FangSong","STFangsong",serif'},
} as const
export const palettes={
  lake:{label:'松烟',ink:'#183F3D',accent:'#14685D',wash:'#EBF2EE',paper:'#FFFFFF',gold:'#D5B274'},
  earth:{label:'朱印',ink:'#492E26',accent:'#A43F2B',wash:'#F7EDE2',paper:'#FFFBF4',gold:'#C7734B'},
  ocean:{label:'靛蓝',ink:'#172D50',accent:'#28559C',wash:'#E9F0FB',paper:'#FFFFFF',gold:'#91BCE8'},
} as const
export const covers={folio:'松间书简',seal:'朱印文集',orbit:'星轨图鉴',photo:'上传图片',none:'不加封面'}
export const headers={pair:'书名与章节',title:'仅书名',chapter:'仅章节',custom:'自定义',none:'无页眉'}
export const folios={center:'页脚居中',outer:'页脚外侧',top:'页眉外侧',none:'隐藏页码'}
export const quoteKinds={rule:'左侧竖线',tint:'浅色底纹',frame:'细线边框',plain:'仅缩进'}
const layout=z.strictObject({
  paper:z.enum(['a5','b5','a4','pocket','reader']),font:z.enum(['song','hei','kai','fang']),
  size:z.number().min(9).max(18).multipleOf(.5),leading:z.number().min(1.25).max(2.2).multipleOf(.05),
  indent:z.boolean(),embed:z.boolean(),palette:z.enum(['lake','earth','ocean']),
  cover:z.enum(['folio','seal','orbit','photo','none']),
  coverOutput:z.union([z.literal('print'),z.int().min(640).max(4800)]).optional(),
  header:z.enum(['pair','title','chapter','custom','none']),customHeader:line(50),rule:z.boolean(),
  folio:z.enum(['center','outer','top','none']),number:z.enum(['arabic','dash','total']),
  start:z.int().min(1).max(9999),quote:z.enum(['rule','tint','frame','plain']),
})
export const profile=z.strictObject({version:z.literal(1),rules:ruleSet,layout})
export type Profile=z.infer<typeof profile>
export type Layout=Profile['layout']
// Output pixels may change independently from the physical trim and crop.
export function coverPixels(layout:Pick<Layout,'paper'|'coverOutput'>) {
  const trim=pages[layout.paper]
  const edge=layout.coverOutput
  if(typeof edge==='number'&&Number.isInteger(edge)&&edge>=640&&edge<=4800)
    return {width:Math.round(edge*trim.width/trim.height),height:edge}
  const density=edge==='print'?300/25.4:10
  return {width:Math.round(trim.width*density),height:Math.round(trim.height*density)}
}
export const samplePeople:Profile['rules']['people']=[
  {source:'Newton',chinese:'牛顿',latin:'Newton',system:'latin'},
  {source:'夏目漱石',chinese:'夏目漱石',latin:'Natsume Sōseki',system:'han'},
  {source:'Анна',chinese:'安娜',latin:'Anna',system:'other'},
]
const baseLayout:Layout={paper:'a5',font:'song',size:11,leading:1.65,indent:true,embed:false,
  palette:'lake',cover:'folio',header:'pair',customHeader:'',rule:true,folio:'center',
  number:'arabic',start:1,quote:'rule'}
const baseRules:Profile['rules']={punctuation:'full',quotes:'follow',spacing:true,mode:'A',people:[],extra:''}
export const builtins:{name:string,settings:Profile}[]=[
  {name:'中文书稿',settings:{version:1,rules:baseRules,layout:baseLayout}},
  {name:'文学随笔',settings:{version:1,rules:{...baseRules,quotes:'corner',mode:'D'},
    layout:{...baseLayout,cover:'seal',palette:'earth',font:'kai',size:12,leading:1.75,
      quote:'tint',rule:false,folio:'outer',number:'dash'}}},
  {name:'学术读本',settings:{version:1,rules:{...baseRules,punctuation:'half',mode:'B'},
    layout:{...baseLayout,paper:'b5',cover:'orbit',palette:'ocean',font:'fang',
      leading:1.55,indent:false,quote:'frame',folio:'top',number:'total'}}},
  {name:'保留原文',settings:{version:1,rules:{...baseRules,punctuation:'source',mode:'C',spacing:false,quotes:'preserve'},
    layout:{...baseLayout,cover:'none',quote:'plain',header:'none'}}},
]
const crop=z.strictObject({x:z.number().min(0).max(1),y:z.number().min(0).max(1),zoom:z.number().min(1).max(4),
  rotation:z.enum(['0','90','180','270'])})
export type Crop=z.infer<typeof crop>
export const centered:Crop={x:.5,y:.5,zoom:1,rotation:'0'}

// x and y express fractions of the spare extent, so a changed paper size
// never exposes the area outside an image. Width and height are post-rotation.
export function cropBox(w:number,h:number,tw:number,th:number,c:Pick<Crop,'x'|'y'|'zoom'>) {
  const scale=Math.min(w/tw,h/th)/c.zoom
  const cw=Math.min(w,tw*scale),ch=Math.min(h,th*scale)
  return {x:(w-cw)*c.x,y:(h-ch)*c.y,w:cw,h:ch}
}
export const maxStudioText=64_000
const source=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('edition'),id}),
  z.strictObject({kind:z.literal('flow'),id,revision:version,purpose:z.enum(['reading','final','sample','initial','direct','trial']),
    section:z.string().min(1).max(96).optional(),stamp:sha.optional(),copy:z.enum(['source','initial','current']).optional()}),
  z.strictObject({kind:z.literal('text'),text:z.string().max(maxStudioText).regex(/\S/u)
    .refine(s=>s.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s))}),
])
export const bookDetails=z.strictObject({
  title:required(160),author:line(160),subtitle:line(160),series:line(50),keepPageNumbers:z.boolean().optional(),
  settings:profile,
  cover:z.strictObject({id,sha256:sha,crop}).optional(),
})
export const design=bookDetails.extend({format:z.enum(['epub','pdf','all','tex']),source}).superRefine((d,ctx)=>{
  if(d.source.kind==='flow'){
    const s=d.source
    if(s.purpose==='sample'?(!s.section||!s.stamp||d.format!=='epub'):!!(s.section||s.stamp))
      ctx.addIssue({code:'custom',message:'章节试读需要指定完整的章节与版本。'})
    if(s.purpose==='trial'&&d.format!=='epub')ctx.addIssue({code:'custom',message:'选页试译仅生成 EPUB。'})
    if(s.copy&&s.purpose!=='direct')ctx.addIssue({code:'custom',message:'请选择当前版本。'})
  }
  const {layout:l}=d.settings
  if((l.cover==='photo')!==!!d.cover)ctx.addIssue({code:'custom',message:'请先选择封面图片。'})
  if(l.header==='custom'&&!l.customHeader)ctx.addIssue({code:'custom',message:'请填写页眉内容或改用其他页眉。'})
})
export type Design=z.infer<typeof design>
export const maxCover=16*1024*1024
const type=z.literal('studio.v1')
const file=z.enum(['epub','pdf','tex','report','cover','reader','preview1','preview2','preview3','preview4','preview5','preview6'])
const data=z.string().min(4).max(blockBytes*4/3).regex(/^[a-zA-Z0-9+/]+={0,2}$/)
export const studioRequest=z.discriminatedUnion('command',[
  z.strictObject({type,command:z.literal('list')}),
  z.strictObject({type,command:z.literal('save'),id,name:required(40),settings:profile}),
  z.strictObject({type,command:z.literal('peek'),id}),
  z.strictObject({type,command:z.literal('image'),id,size:z.int().min(16).max(maxCover),sha256:sha}),
  z.strictObject({type,command:z.literal('upload'),id,offset:version,data}),
  z.strictObject({type,command:z.literal('original'),id,offset:version}),
  z.strictObject({type,command:z.literal('start'),id,input:design}),
  z.strictObject({type,command:z.literal('get'),id}),
  z.strictObject({type,command:z.literal('cancel'),id}),
  z.strictObject({type,command:z.literal('download'),id,file,offset:version}),
])
export type StudioRequest=z.infer<typeof studioRequest>
export type FileKind=z.infer<typeof file>
export type Download=Exclude<FileKind,`preview${number}`|'reader'>
const artifact=z.strictObject({size:z.int().positive(),sha256:sha})
export type Artifact=z.infer<typeof artifact>
export const doneEvent=z.strictObject({status:z.literal('done'),files:z.partialRecord(file,artifact),
  pages:version,issues:z.array(z.string().max(340)).max(16)})
export const studioEvent=z.discriminatedUnion('status',[doneEvent,
  z.strictObject({status:z.literal('progress'),stage:z.enum(['prepare','typeset','compile','package','verify'])}),
  z.strictObject({status:z.literal('error'),message:z.string().max(400)})])
export type StudioEvent=z.infer<typeof studioEvent>
export type ProfileEntry={id:string,name:string,revision:number,settings:Profile}
export type Picture=Artifact & {id:string,received:number}
export type Sample={kind:string,text:string}
export type Stats={changed:number,replaced:number,protectedCount:number,unpaired:number,missing:string[],
  examples:{before:string,after:string}[]}
export const defaultLayoutPrompt='你是图书排版编辑。按原顺序审读正文、标题、图注和注释，结合书名、目录和版面统计，判断体裁与阅读场景，为本书选择统一的字体、字号、行距、首行缩进、引文样式和配色。对确有证据的小标题或引文补充结构标记。在 OCR 把多个自然段粘在一起时核对原句边界。尊重原文、手工设置和现有章节。'
export const aiStyle=layout.pick({font:true,size:true,leading:true,indent:true,palette:true,quote:true})
export type AiStyle=z.infer<typeof aiStyle>
export type AgentTrace={session:string,skill:'ainiee-translate'|'pdf-to-epub',digest:string,
  requests:number,reads:number,lookups:number,corrections:number}
export type LayoutReceipt={
  fullPass?:true,agent?:AgentTrace,
  model:string,provider:string,reason:string,layout:AiStyle,
  marks:{id:string,kind:'heading'|'quote'|'paragraph'}[],cuts?:{id:string,offset:number}[],agents?:AgentTrace[],signature:string,requestHash:string,replyHash:string,
  samples:number,reused?:string
}
export type StudioJob={ai?:LayoutReceipt,layoutProgress?:{done:number,total:number},layoutModel?:string,id:string,state:'running'|'failed'|'cancelled'|'done'|'interrupted',updated:number,
  input:Design,snapshot:string,stats:Stats,stage:string,error?:string,result?:z.infer<typeof doneEvent>}
export type StudioList={presets:ProfileEntry[],jobs:(Pick<StudioJob,'id'|'updated'|'state'>&{title:string})[],
  xelatex:boolean}
export type Peek={title:string,author:string,samples:Sample[],chapters:number,overview?:string[]}
type Action<T>=T extends unknown?Omit<T,'type'>:never
export type StudioAction=Action<StudioRequest>
type Answer<T>=T extends {command:'list'} ? StudioList :
  T extends {command:'save'}?ProfileEntry:T extends {command:'peek'}?Peek:
  T extends {command:'image'|'upload'}?Picture:
  T extends {command:'download'|'original'}?{offset:number,data:string,size:number}:StudioJob
export type Studio=<T extends StudioAction>(action:T)=>Promise<Answer<T>>
