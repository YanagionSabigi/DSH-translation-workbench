import {randomUUID} from 'node:crypto'
import {existsSync,lstatSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {z} from 'zod'
import {roles as promptRoles,rolePrompt,type Roles,defaults} from '../../contracts/agents.ts'
import {id,version,ensure,text} from '../../contracts/index.ts'
import type {Mode,Source,Details,Term,Unit,FlowView} from '../../contracts/flow.ts'
import {aiStyle,bookDetails,builtins,type AiStyle} from '../../contracts/studio.ts'
import {fromText,type Book} from '../rules/book.ts'
import {fingerprint} from '../state.ts'
import {mediaUpload,slots,makeUnit,normalizeBook,alignPages} from './document.ts'
import {folder,type Imports,type Bundle} from './uploads.ts'
import {markImported} from './quality.ts'
import {sampleText,sampleTitle,samplePairs} from './sample.ts'

const documentId=z.string().min(1).max(512).optional()
const fileHash=z.string().regex(/^[a-f0-9]{64}$/i).toLowerCase().optional()
const revision=z.union([z.int(),z.string().min(1).max(128)]).optional()
const fileMeta=z.object({document_id:documentId,source_sha256:fileHash,source_revision:revision})
const bookMeta=z.object({document_id:documentId,source_sha256:fileHash,revision})
const item=z.object({source_text:text,translated_text:z.string().max(12000).refine(t=>t.isWellFormed()).optional(),
  translation_status:z.union([z.number(),z.string()]).optional(),
  extra:z.object({ainiee_pdf:z.object({document_id:documentId,translation_policy:z.string().optional(),
    slot_path:z.array(z.union([z.string(),z.int()])).max(15),source_refs:z.array(z.object({page:z.int().positive().max(1000000).optional()})).optional()
  }).optional()}).nullish()})
const legacy=z.object({document_id:documentId,files:z.record(z.string(),z.object({items:z.array(item),
  extra:z.object({ainiee_pdf:fileMeta.optional()}).nullish()}))})
type LegacyRow=z.infer<typeof item>
const commonItem=z.object({source:text,target:z.string().max(12000),keep:z.boolean(),page:z.int().positive().max(1000000),
  priorDraft:text.optional(),sameAsSource:z.literal(true).optional()})
const restored=z.object({schema:z.literal('dsh.cache.v1'),book:z.unknown(),details:bookDetails.omit({cover:true}),
  items:z.array(commonItem).max(100000),
  glossary:z.array(z.object({source:z.string().min(1).max(96).regex(/^[^\x00-\x1f<>⟦⟧]+$/),
    target:z.string().min(1).max(96).regex(/^[^\x00-\x1f<>⟦⟧]+$/),kind:z.enum(['name','term'])})).max(100000),
  cover:z.object({name:z.string(),sha256:z.string(),crop:bookDetails.shape.cover.unwrap().shape.crop}).optional()})
const current=restored.extend({layoutPrompt:rolePrompt.optional(),manual:aiStyle.partial().optional(),schema:z.literal('dsh.cache.v2'),glossaryVersion:version,roles:promptRoles,extractPrompt:rolePrompt.optional(),
  items:z.array(commonItem.extend({id,autoFolio:z.literal(true).optional(),chapter:z.string(),initial:text.optional(),initialSource:text.optional(),sourceChanged:z.boolean().optional(),initialGlossary:version.optional(),
    unitVersion:version.optional(),initialVersions:z.strictObject({version,sourceVersion:version,targetVersion:version}).optional(),
    status:z.enum(['pending','preserved','draft','edited']),sourceVersion:version,targetVersion:version})).max(100000)})
const portable=z.discriminatedUnion('schema',[restored,current])
function status(keep:boolean,target:string,initial?:string){
  return keep?'preserved':!target?'pending':initial===target?'draft':'edited'
}
export function readSnapshot(data:unknown){
  if(!['dsh.cache.v1','dsh.cache.v2'].includes((data as {schema?:string})?.schema??''))return
  const {checksum,...plain}=data as Record<string,unknown>
  ensure(checksum===fingerprint(plain),'CHANGED','快照校验不一致，请从原项目重新保存。')
  const decoded=portable.safeParse(data)
  ensure(decoded.success,'CACHE','快照结构或版本无效，请选择完整的工作区。')
  return decoded.data
}

// The review code edits a private JSON copy. Recompute only derived fields
// for changed translations. Never re-sign a damaged or unverified snapshot.
export function reviewSnapshot(data:unknown){
  const before=readSnapshot(data)
  if(!before)return
  const snapshot=data as typeof before & {checksum:string}
  return {items:snapshot.items,finish(){
    for(const [i,item] of snapshot.items.entries()){
      const prior=before.items[i]
      if(item.target===prior.target)continue
      if(prior.keep||prior.priorDraft)return '快照中受保护或待确认的单元不能直接改译。'
      if(!valid(item.target)||!item.target.trim()||item.target.length>12000)return '修订译文超出快照允许的长度或含无效字符。'
      if(item.target===prior.source)item.sameAsSource=true
      else delete item.sameAsSource
      if(snapshot.schema==='dsh.cache.v2'){
        const row=snapshot.items[i]
        row.unitVersion=Math.max(row.unitVersion??0,row.sourceVersion,row.targetVersion)+1
        row.targetVersion++
        row.status=status(row.keep,row.target,row.initial)
      }
    }
    const {checksum,...body}=snapshot
    snapshot.checksum=fingerprint(body)
  }}
}
export type Manuscript={book:Book,work:string}
export type Workspace={proofPages:number[],book:Book,formats:FlowView['formats'],units:Unit[],origin:string,terms:Term[],
  details:Details,sourceId?:string,sample:boolean,importedGlossaryVersion?:number,importedRoles?:Roles,importedExtract?:string,layoutPrompt?:string,importedLayoutPrompt?:string,manual?:Partial<AiStyle>}
const valid=(s:string)=>s.isWellFormed()&&!/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(s)
function legacyRows(cache:unknown,bundle:Bundle){
  const data=legacy.safeParse(cache)
  ensure(data.success,'CACHE','请选择 DSH 工作台或 AiNiee 生成的 cache.json。')
  const files=Object.values(data.data.files)
  const items=files.flatMap(f=>f.items)
  ensure(items.length&&items.length<=100000,'CACHE','旧缓存为空或过大。')
  const companion=!!bundle.read('book.json')
  const paired=companion&&items.some(x=>x.extra?.ainiee_pdf)
  // A file-level identity remains binding when legacy rows have no slot metadata.
  const raw=companion?bundle.json('book.json'):undefined
  const meta=bookMeta.safeParse(companion?raw:{})
  ensure(meta.success,'CACHE','配套书稿的文档身份无效。')
  const ids=new Set<string>()
  if(data.data.document_id)ids.add(data.data.document_id)
  for(const file of files){
    const info=file.extra?.ainiee_pdf
    if(info?.document_id)ids.add(info.document_id)
    // A row's source digest and revision refer to that unit, never to the PDF.
    if(info?.source_sha256&&meta.data.source_sha256)
      ensure(info.source_sha256===meta.data.source_sha256,'CACHE','旧缓存与书稿的源文件摘要不一致。')
    if(info?.source_revision!==undefined&&meta.data.revision!==undefined)
      ensure(String(info.source_revision)===String(meta.data.revision),'CACHE','旧缓存与书稿的源文版本不一致。')
    for(const row of file.items){
      const id=row.extra?.ainiee_pdf?.document_id
      if(id)ids.add(id)
    }
  }
  const identified=!!meta.data.document_id&&ids.size>0
  if(meta.data.document_id)ids.add(meta.data.document_id)
  ensure(ids.size<=1,'CACHE','旧缓存与书稿的文档编号不一致，已停止复用。')
  return {items,paired,raw,identified}
}
// Absence is the pre-status format. Unknown states cannot safely authorize translating a passage.
function legacyState(row:z.infer<typeof item>){
  if(row.extra?.ainiee_pdf?.translation_policy==='preserve_source')return 'keep'
  switch(row.translation_status?.toString().trim().toUpperCase()){
    case '7':case 'EXCLUDED':return 'keep'
    case '0':case 'UNTRANSLATED':return 'pending'
    case undefined:case '1':case '2':case 'TRANSLATED':case 'POLISHED':
      return row.translated_text?.trim()?'translated':'pending'
    default:ensure(false,'CACHE','旧缓存含无法识别的翻译状态。请核对是否有已排除的段落。')
  }
}
function attachLegacy(book:Book,fields:ReturnType<typeof slots>,units:Unit[],items:LegacyRow[],paired:boolean,refs:Map<number,number[]>){
  const lookup=new Map(fields.map((f,i)=>[JSON.stringify(f.path),units[i]]))
  const aligned=new Set<string>()
  let untranslated=0,preserved=0,drafts=0,titleSeen=false
  for(const [i,row] of items.entries()){
    const info=row.extra?.ainiee_pdf
    const state=legacyState(row)
    if(paired&&info?.slot_path[0]==='metadata'&&info.slot_path[1]==='title'){
      ensure(!titleSeen&&info.slot_path.length===2&&book.metadata.title===row.source_text,'CACHE','旧缓存的书名或位置不一致。')
      titleSeen=true
      if(state==='keep')book.metadata.preserveTitle=true
      if(state==='translated')book.metadata.title=row.translated_text!.slice(0,160).toWellFormed()
      continue
    }
    const unit=paired&&info?lookup.get(JSON.stringify(info.slot_path)):units[i]
    ensure(unit&&!aligned.has(unit.id)&&unit.source===row.source_text,'CACHE','旧缓存与书稿的段落或位置不一致，已停止复用。')
    aligned.add(unit.id)
    if(info?.source_refs?.length)refs.set(unit.no,info.source_refs.flatMap(v=>v.page?[v.page]:[]))
    if(unit.keep||state==='keep'){
      unit.keep=true;unit.target=unit.source;unit.targetVersion=1;preserved++
      continue
    }
    const value=row.translated_text??''
    ensure(valid(value),'CACHE','旧缓存含无效译文。')
    if(state==='translated'){
      unit.target=value
      unit.initial=value
      unit.sourceFallback=false
      unit.targetVersion=1
    }else{
      untranslated++
      if(value.trim()&&value!==unit.source){unit.priorDraft=value;drafts++}
    }
  }
  if(paired)ensure(units.every(u=>aligned.has(u.id)||u.keep),'CACHE','旧缓存没有覆盖完整工作稿。')
  book.issues.unshift('已按位置和原文核对 '+items.length+' 个缓存单元，按原策略保留 '+preserved+' 处。'+
    (untranslated?'其中 '+untranslated+' 处待译，重排将保留对应源文。':'')+
    (drafts?'有 '+drafts+' 处旧草稿仅供核对，未作为译文采用。':''))
}
type TakeCover=(file:NonNullable<ReturnType<Bundle['read']>>)=>{id:string,sha256:string}
export function loadWorkspace(mode:Mode,src:Exclude<Source,{kind:'indexed'}>,dir:string,imports:Pick<Imports,'bundle'>,
  edition:(id:string)=>Manuscript,takeCover:TakeCover):Workspace{
  folder(dir)
  let origin='',sourceId:string|undefined,raw:unknown,read:Bundle['read']=()=>undefined
  let old:LegacyRow[]|undefined,paired=false,identified=false
  let cache:z.infer<typeof portable>|undefined,bundle:Bundle|undefined
  if(src.kind==='sample'||src.kind==='text'||src.kind==='manuscript'){
    const title=src.kind==='sample'?sampleTitle:src.title
    const content=src.kind==='sample'?sampleText:src.kind==='text'?src.text:imports.bundle(src.upload).text('source.txt')
    ensure(content.trim()&&content.length<=8_000_000&&valid(content),'SIZE','请选择不超过 800 万字符的 UTF-8 稿件。')
    raw=fromText(content,title,randomUUID)
    origin=src.kind==='sample'?'内置双语样书':'文字稿'
  }else if(src.kind==='edition'){
    const {book,work}=edition(src.id)
    sourceId=src.id;raw=book
    read=name=>mediaUpload(work,name)
    origin='PDF 提取稿'
  }else{
    bundle=imports.bundle(src.upload)
    read=bundle.read
    if(read('cache.json')){
      const data=bundle.json('cache.json')
      cache=readSnapshot(data)
      if(cache){
        raw=cache.book
        origin='工作台缓存'
      }else{
        const match=legacyRows(data,bundle)
        old=match.items;paired=match.paired;identified=match.identified;raw=match.raw
        if(!paired){
          const b=fromText('# '+src.title,src.title,randomUUID)
          b.chapters[0].page_unknown=true
          b.chapters[0].blocks=old.map(row=>({kind:'paragraph',id:'b'+randomUUID(),page:1,page_unknown:true,inline:[{text:row.source_text}]}))
          b.issues.push('仅有旧缓存可用，按纯文字顺序复用。原书的图、脚注和章节需另行核对。')
          raw=b
        }
        origin='AiNiee '+(paired?'译稿与结构':'文字缓存')
      }
    }else{raw=bundle.json('book.json');origin='工作台提取记录'}
  }
  const {book,formats}=normalizeBook(raw,dir,read,cache?.schema==='dsh.cache.v2')
  const fields=slots(book),refs=new Map<number,number[]>()
  ensure(fields.length>0&&fields.length<=100000,'BOOK','没有有效正文或单元过多。')
  const units=fields.map((s,i)=>makeUnit(s,i,mode))
  if(src.kind==='sample'&&mode==='reflow')
    for(const u of units){u.target=samplePairsLookup(u.source);u.sourceFallback=false;if(!u.keep)u.initial=u.target}
  const terms:Term[]=[]
  if(old){
    if(!paired){
      units[0].target=units[0].source;units[0].targetVersion=1;units[0].keep=true
      attachLegacy(book,fields.slice(1),units.slice(1),old,false,refs)
    }else{
      attachLegacy(book,fields,units,old,true,refs)
      book.issues.unshift(identified?'已核对文档编号。':'缺少可相互比对的文档编号，已按原文和位置核对，请确认书稿来源。')
    }
  }
  let details:Details={
    title:(book.metadata.title||'未命名稿件').slice(0,160),author:book.metadata.creator.slice(0,160),
    series:'',subtitle:'',settings:structuredClone(builtins[mode==='reflow'?3:0].settings)}
  if(cache){
    ensure(units.length===cache.items.length,'CACHE','快照单元数量与书稿不一致。')
    ensure(new Set(cache.glossary.map(t=>t.source)).size===cache.glossary.length,'CACHE','快照的术语有重复。')
    if(cache.schema==='dsh.cache.v2')ensure(new Set(cache.items.map(x=>x.id)).size===units.length,'CACHE','快照单元编号重复。')
    let uncertain=0
    units.forEach((unit,i)=>{
      const {source,target,page,keep,priorDraft,sameAsSource}=cache!.items[i]
      ensure(valid(target)&&valid(source)&&(!unit.keep||keep)&&unit.source===source&&(!keep||!target||target===source),
        'CACHE','快照与源文或保护节点不符。')
      ensure(!sameAsSource||(!keep&&target===source),'CACHE','快照的同文标记与内容不符。')
      if(cache?.schema==='dsh.cache.v2'){
        const item=cache.items[i]
        ensure(item.chapter===unit.chapter&&item.status===status(keep,target,item.initial)&&
          (!item.initial||!keep&&!!target&&valid(item.initial))&&(!target||!!target.trim())&&
          (keep||target!==source||sameAsSource),'CACHE','快照章节或翻译状态与内容不一致。')
        if(item.autoFolio){
          ensure(!unit.keep&&keep&&target===source&&!item.initial&&!priorDraft&&item.sourceVersion===1&&item.targetVersion===1&&
            ['paragraph','heading'].includes(unit.kind)&&/^[1-9][0-9]{0,4}$/.test(source.trim())&&Number(source)<=page,
            'CACHE','快照页码与内容不一致。')
          if(mode!=='pro')unit.folio=true
        }
        unit.id=item.id
        unit.initial=item.initial
        unit.initialSource=item.initialSource
        unit.initialVersions=item.initialVersions
        unit.sourceChanged=item.sourceChanged
        unit.sourceVersion=item.sourceVersion
        unit.version=Math.max(unit.version,item.unitVersion??0,item.sourceVersion,item.targetVersion)
        if(item.initialVersions)ensure(!!item.initial&&item.initialVersions.version<=unit.version&&
          item.initialVersions.sourceVersion<=item.sourceVersion&&item.initialVersions.targetVersion<=item.targetVersion,
          'CACHE','快照中的初译版本与当前段落不一致。')
        unit.initialGlossary=item.initialGlossary
      }
      if(unit.page!==page)refs.set(unit.no,[page])
      unit.keep=keep
      if(keep)unit.target=source
      else if(target===source&&!sameAsSource){
        // Snapshots predating sourceFallback cannot distinguish borrowed source from a translation.
        unit.priorDraft=target;uncertain++
      }else if(target){
        unit.target=target;unit.sourceFallback=false
        if(cache?.schema==='dsh.cache.v1')unit.initial=target
      }
      unit.targetVersion=cache?.schema==='dsh.cache.v2'?cache.items[i].targetVersion:Number(!!unit.target)
      if(priorDraft){
        ensure(!keep&&!target&&valid(priorDraft),'CACHE','快照中的待译草稿与译文状态不一致。')
        unit.priorDraft=priorDraft
      }
    })
    if(uncertain)book.issues.unshift('旧快照有 '+uncertain+' 处原译同文，无法区分借用源文或正式译文。已保留作待译草稿，请逐段核对。')
    for(const t of cache.glossary)terms.push({...t,id:randomUUID(),state:'pending'})
    if(mode!=='quick'||cache.schema==='dsh.cache.v2'){
      details=cache.details
      if(details.settings.layout.cover==='photo'){
        const f=cache.cover&&read(cache.cover.name)
        ensure(f&&cache.cover&&/^cover(?:-[a-f0-9]{64})?\.(jpg|png|webp)$/.test(cache.cover.name)&&
          cache.cover.sha256===f.sha256,'COVER','工作区的封面缺失或校验失败。')
        details.cover={...takeCover(f),crop:cache.cover.crop}
      }
    }
  }
  alignPages(book,fields,units,refs)
  // Previous DSH snapshots did not retain all source pages. Never turn a
  // default page number from such a snapshot into new evidence on export.
  if(!cache||(raw as Book).structure_rules?.page_spans===1)book.structure_rules.page_spans=1
  else{
    book.metadata.preserveTitle=true
    if(mode==='quick'&&bundle){
      try{
        const ranges=read('book.json')&&recoverPages(book,bundle,false,true)
        if(ranges)restorePages(book,units,ranges)
      }catch{/* A bad optional page proof never invalidates an otherwise usable cache. */}
    }
  }
  if(!old&&!cache&&!['sample','edition','folder'].includes(src.kind)&&book.chapters.length===1&&
      units[0].kind==='title'&&units[0].source===details.title){
    units[0].target=units[0].source;units[0].targetVersion=1;units[0].keep=true
  }
  for(const unit of units){
    if(unit.keep)delete unit.sourceFallback
    if(cache||old)markImported(unit)
  }
  const b=bookDetails.parse(details)
  const proofPages=sourceId?((raw as {page_proofs?:{page:number}[]}).page_proofs??[]).map(p=>p.page):[]
  if(sourceId&&(raw as {cover_reference?:unknown}).cover_reference&&!proofPages.includes(1))proofPages.unshift(1)
  const imported=cache?.schema==='dsh.cache.v2'?{importedGlossaryVersion:cache.glossaryVersion,importedRoles:cache.roles,importedExtract:cache.extractPrompt,importedLayoutPrompt:cache.layoutPrompt,manual:cache.manual}:{}
  return {...imported,proofPages,book,formats,units,origin,sourceId,terms,details:b,sample:src.kind==='sample'}
}
/** Page ranges for pre-upgrade imports. Only the original structures and
 * positions are used. Existing IDs, text, translations and media stay put. */
type Span=[number,number?]
export type OriginalPages={spans:Span[],hideTitle?:true}
function positions(book:Book){
  return book.chapters.flatMap(c=>[c,...c.blocks])
}
export function recoverPages(saved:Book,bundle:Bundle,paired:boolean,companion=false):OriginalPages|undefined{
  const old=paired?legacyRows(bundle.json('cache.json'),bundle):undefined
  if(old&&!old.paired)return
  const {book}=normalizeBook(old?.raw??bundle.json('book.json'),null,()=>undefined)
  const fields=slots(book),prior=slots(saved)
  const units=fields.map((s,i)=>makeUnit(s,i,'quick'))
  const refs=new Map<number,number[]>()
  if(old)attachLegacy(book,fields,units,old.items,true,refs)
  if(book.metadata.title!==saved.metadata.title||fields.length!==prior.length||book.chapters.length!==saved.chapters.length||
    book.chapters.some((c,i)=>c.blocks.length!==saved.chapters[i].blocks.length)||
    fields.some((f,i)=>f.text!==prior[i].text||f.kind!==prior[i].kind||JSON.stringify(f.path)!==JSON.stringify(prior[i].path)))return
  alignPages(book,fields,units,refs)
  if(!book.chapters.some(c=>(!c.page_unknown&&(c.title.trim()||c.title_inline?.length))||
    c.blocks.some(b=>!b.page_unknown)))return
  if(companion){
    // A new, user-supplied companion lacks the original inbox receipt.
    // Check the full ordered structure and every illustrated resource too.
    const identity=(b:Book)=>{
      const asset=(a:import('../rules/book.ts').Asset)=>{ensure(a.sha256,'CACHE','缺少插图校验信息。');return a.sha256}
      const inline=(items:import('../rules/book.ts').Inline[])=>items.map(x=>[x.text,x.asset&&asset(x.asset),x.label,x.styles])
      return b.chapters.map(c=>[c.title,c.title_inline&&inline(c.title_inline),c.blocks.map(block=>[
        block.kind,inline(block.inline),block.asset&&asset(block.asset),
        block.rows?.map(row=>row.map(cell=>typeof cell==='string'?cell:inline(cell.inline))),
      ])])
    }
    if(fingerprint(identity(book))!==fingerprint(identity(saved)))return
  }
  const spans=positions(book).map((b):Span=>{
    const n='page' in b?b.page:b.first_page
    return b.page_unknown?[0]:b.last_ref_page?[n,b.last_ref_page]:[n]
  })
  if(companion){
    // A matching paragraph is not proof of the same pagination. Keep every
    // known page of the old block, including any conflicting unit reference.
    const current=positions(saved)
    if(spans.some(([first,last=first],i)=>{
      const b=current[i]
      if(b.page_unknown)return false
      const from='page' in b?b.page:b.first_page
      const to=b.last_ref_page??from
      if(!first)return to!==1 // synthetic page 1 becomes explicitly unlocated
      return first>from||last<to
    }))return
  }
  return {spans,hideTitle:book.metadata.preserveTitle}
}
export function restorePages(book:Book,units:Unit[],evidence:OriginalPages){
  const rows=positions(book)
  ensure(rows.length===evidence.spans.length,'CACHE','原稿页码与当前结构不符。')
  for(const [i,b] of rows.entries()){
    const [page,last]=evidence.spans[i]
    if('page' in b)b.page=page||1
    else b.first_page=page||1
    delete b.page_unknown
    delete b.last_ref_page
    if(!page)b.page_unknown=true
    if(last)b.last_ref_page=last
  }
  if(evidence.hideTitle)book.metadata.preserveTitle=true
  for(const [i,f] of slots(book).entries())if(f.path[0]==='chapters')units[i].page=f.page
  book.structure_rules.page_spans=1
}
function samplePairsLookup(source:string){
  return samplePairs.find(row=>row[0]===source)?.[1]??source
}

/** Materialize a versioned cache as an exchange artifact. SQLite remains
 * authoritative. Never write edits into an imported directory. */
export function snapshot(dir:string,book:Book,units:Unit[],details:Details,terms:Term[],revision:number,
  cover?:{name:string,sha256:string},glossaryVersion=0,roles:Roles=defaults,extractPrompt?:string,layoutPrompt?:string,manual?:Partial<AiStyle>){
  const {cover:photo,...settings}=details
  const data={schema:'dsh.cache.v2',revision,book,details:settings,roles,extractPrompt,layoutPrompt,manual,glossaryVersion,
    items:units.map(u=>{
      const {id,chapter,source,keep,page,priorDraft,initial,initialSource,sourceChanged,initialGlossary,sourceVersion,targetVersion}=u
      const target=u.sourceFallback||priorDraft?'':u.target
      return {id,chapter,source,target,initial,initialSource,sourceChanged,initialGlossary,keep,page,sourceVersion,targetVersion,
        autoFolio:u.folio||undefined,unitVersion:u.version,initialVersions:u.initialVersions,
        status:status(keep,target,initial),...(!keep&&target===source&&u.sourceFallback===false?{sameAsSource:true}:{}),
        ...(priorDraft?{priorDraft}:{})}
    }),
    // This is a list of reusable translations, never a portable approval.
    glossary:terms.filter(t=>t.state!=='ignored'&&!!t.target).map(({source,target,kind})=>({source,target,kind})),
    ...(cover&&photo?{cover:{...cover,crop:photo.crop}}:{})}
  const path=join(dir,'cache.json'),temp=join(dir,'cache-'+randomUUID()+'.tmp')
  if(existsSync(path))ensure(lstatSync(path).isFile(),'STORAGE','缓存路径不可用。')
  const encoded=JSON.stringify({...data,checksum:fingerprint(data)})
  ensure(Buffer.byteLength(encoded)<=96*1024*1024,'SIZE','快照超过可导入的 96 MiB。')
  writeFileSync(temp,encoded,{flag:'wx'})
  renameSync(temp,path)
}
