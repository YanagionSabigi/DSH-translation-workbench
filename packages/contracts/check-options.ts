import type {Template} from './book-draft.ts'
import {personCheck,personModes,markModes,markScope,markRule,markDashes,texDashes,followQuotes,mixedSpacing,mathPunctuation} from './check-guidance.ts'

// Each checked row contributes exactly its own instructions. The group heading
// only identifies the scope. Expanding a category is independent of selecting it.
export const checklist={
  names:['人名与术语','核对本次指定的写法。'],
  accuracy:['段落与数字','按原页、段号和表格位置核对。'],
  punctuation:['标点与空格','保护小数、公式、代码、网址、DOI 与书目。'],
  contents:['目录与章节','对照原书、正文及成品。'],
  notes:['注释与回链','按原页和注号核验。'],
  epub:['EPUB 格式','核对本次选定的 EPUB 包内文件和实际阅读效果。有多个版本且未选定时先询问。缺少成品或不能实测的部分标为未核验。'],
  math:['公式','对照原页与识别结果核查式子。'],
  images:['图片与表格','区分正文插图与扫描杂物。'],
  scholar:['学术规范','按原页及本书已有标记核对。'],
} as const
export type Check=keyof typeof checklist
export const checkIds=Object.keys(checklist) as Check[]
export function checkGroups(layoutOnly:boolean){
  return layoutOnly?(['punctuation',...checkIds.filter(id=>id!=='names'&&id!=='punctuation')] as Check[]):checkIds
}
const numberCheck='核对正负号、数量级、单位换算、有效数字、年份、上下标和范围。保留原书单位制、精度和不确定度记法，不擅自换算。'
export const details:Record<Check,Record<string,readonly [string,string]>>={
  names:{
    person:['人名写法',personCheck],
    term:['术语一致性','按完整词组、已标明的义项和适用范围核对本书已确认的译名、专名与冠名写法。只报有明确对应依据的写法不一致。同形异义、合理词形变化或仅与参考表不同不报错。未明确对应时跳过，不自行合并或另定译名。'],
    pronouns:['代词写法','对已采用 ta 或 ta 们 的位置，只查字母大小写和词内空格。ta 们 中的词内空格不受中西文间距设置影响。跳过引文、缩写、代码和公式。不推断人物身份或改换代词。'],
    first:['首次出现与别名','按全书正文首次出现复核必要的全称、括注和后文简称。目录、标题、书目不占用正文首现，分章不重置。原名已保留时不重复括注。仅供识别的别名不可直接认作首选。缺少前文时标为未核实。'],
  },
  accuracy:{
    missing:['缺段、重段与错位','用稳定段号、页码和章节核对原译对应，标出缺段、空译、重复和顺序异常。原语括注及按约定保留的外文不算漏译。不能仅凭长度差异判错。'],
    data:['数字与单位',numberCheck+'长整数从个位向左每三位用空格分组，年份、页码、编号、标识符和版本号不按长整数分组。'],
  },
  punctuation:{
    marks:['标点模式','保护词内撇号、文件名、TeX 语法和源文识别字段。省略号或 OCR 符号含义不清时回看原页，不按字形猜改。'],
    quotes:['引号样式','检查引号嵌套与配对。区分独立引文和嵌入句中的引语，核对句末点号、问号与叹号相对引号的位置。'],
    pauses:['句末点号与分号','查中文正文句末点号的漏用、重复和错位，以及分号是否误作句末点号。分项列举中若有一项已用句号，检查其余项末是否混用分号。保留并列分句和分项间用得恰当的分号，跳过标题、代码、公式、网址及照录的外文。仅报告可定位的标点问题，不改写句子。'],
    spacing:['中西文间距','核对跨斜体、链接、公式图片和行内标记的实际间隔，保护专名与标识符内部。'],
  },
  contents:{
    placement:['目录位置与层级','核对目录位置、标题层级与正文起点。'],
    order:['章节顺序与页码','核对章节顺序、缺章重章、起始页，区分物理页和印刷页码。'],
    links:['导航与书签','实际验证跳转、EPUB 导航与 spine 或 PDF 书签。'],
  },
  notes:{
    loss:['注释缺失与错配','逐页查丢失、孤立、重复或错配的脚注、尾注、译注及跨页续注。'],
    anchors:['标号与锚点','核对正文注号与锚点的对应关系。'],
    return:['跳转与返回','实际打开成品核查注释跳转和返回原段。'],
    notePosition:['注释位置','查注释是否混入正文、跨章错位或重复出现。'],
    noteMarker:['注号样式','核对正文注号与注释端的编号、符号、位置和双向链接。'],
  },
  epub:{
    epubFormula:['公式格式','核实行内式的基线、独立式的换行、编号和缩放后的可读性。'],
    epubContents:['目录格式','核对章节顺序、层级、跳转和阅读顺序，排查重复条目或混入目录的注号。'],
  },
  math:{
    formulas:['数学式识别','核对数学式中的运算符、负号、定界符、根号范围、上下标、矩阵行列和 OCR 误认。'],
    chemistry:['化学式识别','检查化学式的元素大小写、计量系数、下标、电荷、同位素和反应箭头。'],
    render:['编号与排版','核对编号、单位、交叉引用、断行、缺失、乱码、溢出和不可见内容。'+mathPunctuation],
  },
  images:{
    debris:['标志、污渍与扫描噪点','找出重复 logo、页眉水印、污渍、装订边、扫描阴影或误切出的空白图。结合图注和位置核实，不能仅因图小或重复就认定无用。'],
    captions:['插图与图注','核对缺图、重复、图注指向、裁边、清晰度和顺序。'],
    imagePosition:['图片位置','核对图片与图注是否成组、紧邻对应内容，检查段落、图号及交叉引用。'],
    tables:['表格与识别','复核表头、跨页续表、合并单元格、列错位和图表中的文字识别。'],
  },
  scholar:{
    abbreviations:['缩写与全称','核对本书明列的全称、大小写、expansion、别名和 keep_source。相同缩写可有不同全称，缩写与全称同译不算重复。'],
    citations:['引文与文献著录','查引文和说明性注释有无缺段，核对书目署名、题名、版次和标识符。按引文链核实 ibid.、ders.、ebd. 的指向。资料性著录保留原文不算漏译。'],
    markers:['占位符与结构标记','对照源段检查占位符、⟦AT:kind:id⟧ 等既有标记、行内标签、脚注号与相对资源路径的内容、数量及顺序。不要求原稿增加不存在的标记。'],
  },
}
export const policies={
  imagePosition:{
    source:['原位置','图片与图注作为一组保留在原文锚点，不顺延至段尾。'],
    afterParagraph:['顺延至自然段之间','段内图片连同图注移至本自然段末尾，接好正文。保留段间图片、图号、引用与行内公式原位。'],
  },
  notePosition:{
    foot:['脚注','印刷稿用当页脚注。EPUB 用 noteref 关联独立的 footnote 注释块，提供回链，不把注释排成正文段落。弹窗显示取决于阅读器。'],
    chapter:['章节尾注','在各章末集中列出该章注释，逐条回链至正文。'],
    book:['全书尾注','在全书正文结束后按章节和引用次序汇集尾注，保留章名、注号与逐条回链，区分各章重号。'],
    hybrid:['短注随文，长注章末','30 字以内的译者注紧随所注内容，写成〔译者注：注释正文〕。超过 30 字的注释置于本章章末，保留注号、锚点和逐条回链。按最终注释正文的可见字符计数，标点计入，不计空白、注号、标签、外层六角括号和排版标记。原注、编者注同样按长度分流，短注分别用〔原注：…〕或〔编者注：…〕，不得改署译者。随文短注不另加注号，不重复收入尾注，注号样式和回链仅适用于独立注释。'],
    source:['沿用原稿','沿用原稿的注释位置。'],
  },
  noteMarker:{
    source:['沿用原稿','沿用原稿的注号样式。'],
    number:['数字 1','注号用纯数字，如 1、2、3，不加括号。'],
    bracket:['方括号 [1]','注号用半角方括号，如 [1]。'],
    circle:['圆圈 ①','注号用带圈数字，如 ①、②、③。超出字库支持范围时用同样式的数字外圈，保留可访问的数字文本，不循环编号。'],
    han:['汉字 （一）','注号用全角圆括号和中文数字，如 （一）、（二）、（十一）。'],
  },
  epubFormula:{
    auto:['自动适配','简单式优先可选取的无损文本，复杂式按目标阅读器的支持情况处理。'],
    mathml:['原生公式（MathML）','使用原生 MathML，区分行内式和独立式，声明 mathml 属性，保留可访问的公式文本。'],
    png:['位图公式（PNG）','公式用清晰的 PNG 位图，行内式随文、独立式单列，按字号缩放，提供等价替代文本并保留公式源码。仅转换公式，不栅格化已审核的矢量插图。'],
  },
  epubContents:{
    auto:['自动适配','按 EPUB 版本及目标阅读器选用导航目录。'],
    nav:['EPUB 3 导航（nav）','采用 EPUB 3 的 nav.xhtml 导航目录，无需额外 NCX。'],
    ncx:['兼容目录（nav + NCX）','同时提供 nav.xhtml 与 toc.ncx，在 OPF 正确登记，二者同序、同层级、同目标。'],
  },
  person:personModes,
  marks:markModes,
  quotes:{follow:['跟随标点模式','引号跟随本次所选标点模式。'],corner:['直角引号','用「」和『』区分外内层。'],preserve:['保留原样','保留原有引号。']},
  spacing:{mixed:['中西文间留空',mixedSpacing],compact:['中西文紧排','中西文之间不额外加空格，保留约定的词内空格。'],source:['保留原样','保留原有间距。']},
} as const
export type RulePolicy=keyof typeof policies
type SpecModes={[K in RulePolicy]:keyof (typeof policies)[K] & string}
export type NotePosition=SpecModes['notePosition']
type Marker=SpecModes['noteMarker']
export const raisedMarker=(marker?:string,raised?:boolean)=>raised??(marker==='number'||marker==='bracket')
export function markerGuide(marker:Marker,raised?:boolean):readonly [string,string]{
  if(marker==='source')return policies.noteMarker.source
  const up=raisedMarker(marker,raised)
  const shape={number:'数字',bracket:'方括号',circle:'带圈数字',han:'汉字序号'}[marker]
  const label=shape+(up?'上标':'（基线）')
  let rule:string=policies.noteMarker[marker][1]
  if(up&&marker==='number')rule='注号用纯数字上标，如 ^{1}，不加括号。'
  else if(up&&marker==='bracket')rule='注号连同半角方括号整体上标，如 ^{[1]}。'
  else rule+=(up?'正文中的注号整体上标。':'正文中的注号与正文基线对齐，不作上标。')
  return [label,rule+'注释端使用相同的编号和符号，保留注号、锚点与原注的对应关系。']
}
export function reviewNotes(position?:NotePosition){
  if(!position)return '如需处理注释，先确认本书的注释位置。随文短注不另加注号和回链。'
  const [name,rule]=policies.notePosition[position]
  return '涉及注释时，注释位置采用「'+name+'」。'+rule
}
// Checking an existing layout can preserve source typography. A new
// translation only offers the two punctuation systems in the writing guide.
export const translationPolicies={
  person:personModes,
  marks:{full:markModes.full,half:markModes.half},
  quotes:{follow:policies.quotes.follow,corner:policies.quotes.corner},
  spacing:{mixed:['是','按「标点符号与空格」自动添加空格（U+0020）。'],off:['否','']},
} as const
export const translationDefaults={person:'D',marks:'full',quotes:'follow',spacing:'mixed'} as const
const mathemagicDefaults={...translationDefaults,marks:'half'} as const
export function translationDefaultsFor(template:Template):TranslationSpecs{
  return template==='mathemagic'?mathemagicDefaults:translationDefaults
}
type TranslationField=keyof typeof translationPolicies
export type TranslationSpecs={[K in TranslationField]:keyof (typeof translationPolicies)[K] & string}
export const translationFields=Object.keys(translationPolicies) as TranslationField[]

function validMode<K extends RulePolicy>(key:K,mode:unknown):mode is SpecModes[K]{
  return typeof mode==='string'&&Object.hasOwn(policies[key],mode)
}
function validTranslation<K extends TranslationField>(key:K,mode:unknown):mode is TranslationSpecs[K]{
  return typeof mode==='string'&&Object.hasOwn(translationPolicies[key],mode)
}
// A book's writing preferences are independent of one-off check overrides.
// Recover each known field separately so old and partially invalid books open.
export function restoreTranslation(saved:unknown):TranslationSpecs{
  const result:TranslationSpecs={...translationDefaults}
  if(!saved||typeof saved!=='object')return result
  const data=saved
  function read<K extends TranslationField>(key:K){
    if(!Object.hasOwn(data,key))return
    const value=Reflect.get(data,key)
    if(validTranslation(key,value))result[key]=value
    else if(key==='spacing'&&(value==='source'||value==='compact'))result.spacing='off'
  }
  translationFields.forEach(read)
  return result
}
// A fixed example, independent of the book. Show the Russian source once
// in D so that a verified transliteration is visible beside the original.
export function writingStyle({person,marks,quotes,spacing}:TranslationSpecs){
  const half=marks==='half'
  const corner=quotes==='corner'
  const gap=spacing==='mixed'?' ':''
  const [open,close,inner,end]=corner?['「','」','『','』']:half?['"','"',"'","'"]:['“','”','‘','’']
  const pad=half&&!corner?gap:''
  const names={
    A:['芥川龙之介、','普希金、','鲁迅和','西塞罗'],
    B:[gap+'Akutagawa Ryūnosuke、','Pushkin、','Lu Xun'+gap+'和',gap+'Cicero'+gap],
    C:['芥川龍之介、','Пушкин、','鲁迅和',gap+'Cicero'+gap],
    D:['芥川龍之介、','Pushkin'+(half?gap+'(Пушкин)':'（Пушкин）')+'、','鲁迅和',gap+'Cicero'+gap],
  }
  const phrases=['编辑说'+(half?': ':'：'),open+'第'+gap+'3'+gap+'期的',pad+inner+'经典选读'+end+pad,
    '收录了',...names[person],'的作品'+(half?'.':'。')+close]
  const quote=corner?'直角引号'+policies.quotes.corner[1]:'引号跟随标点模式'+(half?'。'+followQuotes.half:'（外“…”内‘…’）。')
  return {example:phrases.join(''),phrases,guidance:quote+translationPolicies.spacing[spacing][1]}
}
export function punctuationText(specs:TranslationSpecs){
  return '标点模式为'+policies.marks[specs.marks][0]+'，'+writingStyle(specs).guidance
}
export function translationText(specs:TranslationSpecs){
  if(translationFields.some(k=>!validTranslation(k,specs[k])))throw Error('请重新选择翻译规格。')
  const {person}=specs
  const name=policies.person[person][0]+(person==='D'?'（按已核实的姓名体系）':'')
  return '规格设定优先于模组默认，保留人工决定。人名翻译模式 '+name+'。'+
    punctuationText(specs)
}
export type Options={
  fields:Record<Check,string[]>
  modes:Record<RulePolicy,string>
  noteSuperscript?:boolean
  inventory:'suspects'|'all'
}
export function withTranslation(options:Options,translation:TranslationSpecs,previous?:TranslationSpecs):Options{
  const {spacing,...modes}=translation
  // "No" leaves spacing to the translator. An explicit check can still
  // opt in for this draft without changing the saved book preference.
  let punctuation=options.fields.punctuation
  if(spacing==='off')punctuation=punctuation.filter(k=>k!=='spacing')
  else if(previous?.spacing==='off'&&!punctuation.includes('spacing'))punctuation=[...punctuation,'spacing']
  return {...options,fields:{...options.fields,punctuation},modes:{...options.modes,...modes,spacing:'mixed'}}
}
export function checkFields(id:Check,layoutOnly=false){
  const items=Object.keys(details[id])
  if(!layoutOnly)return items
  if(id==='names')return []
  return id==='scholar'?items.filter(k=>k!=='abbreviations'):items
}
export function allFields(layoutOnly=false){
  return Object.fromEntries(checkIds.map(id=>[id,checkFields(id,layoutOnly)])) as Options['fields']
}
const placementDefaults={imagePosition:'afterParagraph',notePosition:'chapter'} as const
export function defaultOptions(layoutOnly=false):Options{
  const fields=allFields(layoutOnly)
  fields.names=fields.names.filter(k=>k!=='pronouns')
  if(!layoutOnly)fields.punctuation=fields.punctuation.filter(k=>k!=='pauses')
  fields.notes=fields.notes.filter(k=>k!=='noteMarker')
  fields.epub=[]
  fields.scholar=[]
  return {fields,modes:{...translationDefaults,
    ...placementDefaults,noteMarker:'source',epubFormula:'auto',epubContents:'auto'},inventory:'suspects'}
}
// Placement is a layout choice even when a one-off check skips it.
const publicationFields={imagePosition:'images',notePosition:'notes',noteMarker:'notes',epubFormula:'epub',epubContents:'epub'} as const
type PublicationField=keyof typeof publicationFields
export type PublicationSpecs=Partial<Pick<SpecModes,PublicationField>>&{noteSuperscript?:boolean}
const formatKeys=Object.keys(publicationFields) as PublicationField[]

export function selectedSpecs(options:Options,epub=true){
  const result:PublicationSpecs={}
  const modes={...placementDefaults,...options.modes}
  function select<K extends PublicationField>(key:K){
    const group=publicationFields[key]
    const position=key==='imagePosition'||key==='notePosition'
    if(position||(epub||group!=='epub')&&options.fields[group]?.includes(key)){
      const mode=modes[key]
      if(!validMode(key,mode))throw Error('请重新选择排版规格。')
      result[key]=mode
    }
  }
  formatKeys.forEach(select)
  if(result.noteMarker&&result.noteMarker!=='source'&&typeof options.noteSuperscript==='boolean')
    result.noteSuperscript=options.noteSuperscript
  return result
}
export function restoreSpecs(saved:unknown,layoutOnly=false){
  const result=defaultOptions(layoutOnly)
  if(saved&&typeof saved==='object')for(const key of formatKeys){
    const mode=Reflect.get(saved,key)
    if(validMode(key,mode)){
      const fields=result.fields[publicationFields[key]]
      if(!fields.includes(key))fields.push(key)
      result.modes[key]=mode
    }
  }
  if(result.modes.noteMarker!=='source'&&saved&&typeof saved==='object'){
    const raised=Reflect.get(saved,'noteSuperscript')
    if(typeof raised==='boolean')result.noteSuperscript=raised
  }
  return result
}
export function publicationSpecs(options:Options,epub:boolean){
  const selected=selectedSpecs(options,epub)
  return formatKeys.flatMap(key=>{
    const mode=selected[key]
    if(!mode)return []
    const choices:Record<string,readonly [string,string]>=policies[key]
    const [label,instruction]=key==='noteMarker'?markerGuide(selected.noteMarker!,selected.noteSuperscript):choices[mode]
    const rule=key==='notePosition'&&mode==='foot'?
      (epub?'用 noteref 关联独立的 footnote 注释块，提供回链，不把注释排成正文段落。':'在引用所在页下方排脚注，核对跨页续注。'):
      instruction
    return [{key,mode,label,rule,title:details[publicationFields[key]][key][0]}]
  })
}
export function active(options:Options){
  return checkIds.filter(id=>Object.keys(details[id]).some(field=>options.fields[id]?.includes(field)))
}
export function checkSpacing(options:Options,selected:Check[],layoutOnly=false){
  return layoutOnly||(selected.includes('punctuation')&&options.fields.punctuation.includes('spacing'))
}
export function checkTip(id:Check,field:string,layoutOnly=false,spacing=true){
  if(field==='data'&&!spacing)return numberCheck
  if(layoutOnly&&field==='missing')return '按页码、章节和段号对照原件及排版稿，排查缺段、重段、空白和阅读顺序错位。'
  if(layoutOnly&&field==='citations')return '对照原件核对引文、说明性注释和书目中的署名、题名、版次、标识符及位置。'
  return details[id][field][1]
}
export function checkText(id:Check,options:Options,layoutOnly=false,bookMarks:TranslationSpecs['marks']=translationDefaults.marks,spacing=true){
  const items=checkFields(id,layoutOnly).filter(k=>options.fields[id]?.includes(k))
  if(!items.length)throw Error('请勾选需要核查的细项。')
  const texts=items.map(key=>{
    const text=checkTip(id,key,layoutOnly,spacing)
    if(!Object.hasOwn(policies,key))return text
    const mode=key as RulePolicy
    const choices:Record<string,readonly [string,string]>=policies[mode]
    const value=options.modes[mode]
    if(!Object.hasOwn(choices,value))throw Error('请重新选择核查模式。')
    const [name,instruction]=key==='noteMarker'?markerGuide(value as Marker,options.noteSuperscript):choices[value]
    const prefix=Object.hasOwn(publicationFields,key)?details[id][key][0]+'按「'+name+'」核对。':''
    let rule=instruction
    if(key==='person')rule='人名翻译模式 '+value+'。'+rule
    if(key==='marks'&&(value==='full'||value==='half')){
      rule=markScope+markRule(value,spacing)+markDashes(spacing)+texDashes
    }
    if(key==='quotes'&&value==='follow'){
      const marks=items.includes('marks')?options.modes.marks:layoutOnly?'source':bookMarks
      if(!validMode('marks',marks))throw Error('请重新选择核查模式。')
      rule=followQuotes[marks]
    }
    if(key==='notePosition'&&value==='hybrid')return prefix+rule+'分别核对恰好 30 字和 31 字的归属，检查是否重复、误署或断链。'
    return prefix+rule+text
  })
  return '**'+checklist[id][0]+'**　'+checklist[id][1]+texts.join('')
}
