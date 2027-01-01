import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {classics,domains,hasPaperChoices,isClassic,type Classic,type DraftSelection} from '../../contracts/book-draft.ts'
import {canDelegate,defaultDelegation,composeBookPrompt,copyName,draftOutputs,matchDraftOutput,failureLocation,formats,needsDomain,needsOutput,usesGlossary,stages,wereadScopeErrors,
  defaultTitlePage,needsTitleLogos,restoreTitlePage,type Stage,type Choice,type Format,type TitlePageChoice} from '../../contracts/compose-book.ts'
import type {Material} from '../../contracts/book-material.ts'
import {active,checkIds,defaultOptions,publicationSpecs,restoreSpecs,selectedSpecs,restoreTranslation,translationDefaults,translationDefaultsFor,
  withTranslation,type TranslationSpecs,type Options} from '../../contracts/check-options.ts'
import {layoutKey,pageDefaults,typography,type Typography} from '../../contracts/typography.ts'
import {PaperVersion} from './PresetReference.tsx'
import {PagePreview,CoverGallery} from './PagePreview.tsx'
import {CheckOptions,LayoutSettings,TranslationSettings} from './CheckOptions.tsx'
import {mathTranslationsLogo} from './mathtranslations-logo.ts'
import {Mini,FileState,Refresh} from './Materials.tsx'
import {fileDate,shortName,useLibrary} from './library.ts'
import {ReviewReader} from './ReviewReader.tsx'
import {canSelectVersion,Lexicon,Versions} from './Versions.tsx'
import {VisualReview} from './VisualReview.tsx'
import {ReviewPanel,emptyReview,fileFeedback,type ReviewDraft} from './ReviewPanel.tsx'
import type {FlowView,Mode,TrialPages} from '../../contracts/flow.ts'
import type {SessionAccess} from '../../contracts/session.ts'
import {DraftResult,useFillDraft,type Receipt} from './Draft.tsx'
import {ModulePicker,type ResourceChoice} from './Workshop.tsx'
import {TitlePage} from './TitlePage.tsx'

export type TaskGroup='quick'|'layout'|'checks'|'review'
export type ComposerContext={subpage:boolean,stage:Stage,group:TaskGroup,hasContext:boolean,editing:boolean}
type Props={source:DraftSelection['source'],mode:Mode,session:SessionAccess,initial?:Stage,disabled?:boolean,
  onRescan?:()=>void,scan?:Choice['scan'],
  archive?:React.ReactNode,termArchive?:React.ReactNode,failure?:FlowView['formulaFailure'],uncertain?:boolean,
  range?:TrialPages,suggested?:TrialPages,onContextChange?:(ctx:ComposerContext)=>void}
type Preferences=Pick<Choice,'domain'|'format'|'article'|'white'>&{
  epub?:Classic,tex:'rosepine'|'mathemagic'|'mathtranslations'|Classic,magicWhite?:boolean,titlePage:TitlePageChoice
}
const classicOptions=Object.entries(classics).map(([id,name])=><option key={id} value={id}>{name}</option>)
type SavedRef={key:string,path:string,label:string}
type RefSlot='basis'|'lexicon'|'cover'
type SavedRefs=Partial<Record<RefSlot,SavedRef>>&{inheritLexicon?:true}
type FollowUp={outputs:ReturnType<typeof draftOutputs>,needsToolTip:boolean}
type Expectation=FollowUp&{createdAt:number,baselineKeys:Set<string>}

function printTemplate(id:unknown){
  return id==='mathtranslations'||id==='mathemagic'||isClassic(id)?id:'rosepine'
}
function settings(key:string,declaration?:string):Preferences{
  const defaults:Preferences={domain:'general',format:'epub',tex:'rosepine',article:false,white:false,titlePage:defaultTitlePage()}
  try{
    const value=JSON.parse(localStorage.getItem(key)??'null')
    if(value&&typeof value.domain==='string'&&Object.hasOwn(domains,value.domain)&&
      typeof value.format==='string'&&Object.hasOwn(formats,value.format)){
      const tex=printTemplate(value.tex)
      const epub=isClassic(value.epub)?value.epub:undefined
      const scoped=declaration&&localStorage.getItem(declaration)
      // Older versions only stored model credits. Never import a byline from an unscoped key.
      const legacy=value.titlePage
      const compatible=legacy?.additional||legacy?.people||Object.values(legacy?.companies??{}).includes('human')?undefined:legacy
      const titlePage=restoreTitlePage(scoped?JSON.parse(scoped):compatible)
      return {domain:value.domain,format:value.format,tex,epub,article:value.article===true,
        white:value.white===true,magicWhite:value.magicWhite!==false,titlePage}
    }
  }catch{/* Private browsing can disable storage. */}
  return defaults
}
function savedChecks(key:string,layoutOnly:boolean,source:string,legacy:string){
  try{
    const raw=localStorage.getItem(key)??localStorage.getItem(source)??localStorage.getItem(legacy)
    return restoreSpecs(JSON.parse(raw??'null'),layoutOnly)
  }
  catch{return defaultOptions(layoutOnly)}
}
type WritingPreference={value:TranslationSpecs,persistent:boolean,manualMarks:boolean}
function savedTranslation(key?:string,fallback?:string):WritingPreference{
  if(key)try{
    const raw=localStorage.getItem(key)??(fallback&&localStorage.getItem(fallback))
    const saved=JSON.parse(raw??'null')
    // Older projects stored the whole selection. Respect any previously saved width.
    const manualMarks=saved?.marks==='full'||saved?.marks==='half'
    return {value:restoreTranslation(saved),persistent:true,manualMarks}
  }catch{/* Storage can be disabled. Keep this book usable in memory. */}
  return {value:translationDefaults,persistent:false,manualMarks:false}
}
function samples(key:string,book?:string,source?:string){
  const out:Record<string,Typography>={}
  let migratedReader=false
  try{
    const scoped=(book&&localStorage.getItem(book))??(source&&localStorage.getItem(source))
    const raw=scoped??localStorage.getItem(key+':styles')
    for(const [name,style] of Object.entries(JSON.parse(raw??'{}'))){
      const parsed=typography.safeParse(style)
      if(parsed.success&&/^[a-z.-]+$/.test(name))out[name]=parsed.data
    }
    // The reader-specific edition was merged into the reference style.
    // Only seed an uncustomized style. Keep both existing choices intact.
    if(!out.epub&&out['epub.weread']&&JSON.parse(localStorage.getItem(key)??'null')?.compatible===true){
      out.epub=out['epub.weread']
      migratedReader=scoped==null
    }
  }catch{/* localStorage is optional. */}
  return {styles:out,migratedReader}
}
function loadRefs(key:string):SavedRefs{
  const out:SavedRefs={}
  try{
    const raw=JSON.parse(localStorage.getItem(key)??'null')
    if(raw&&typeof raw==='object'){
      if(raw.inheritLexicon===true)out.inheritLexicon=true
      for(const slot of ['basis','lexicon','cover'] as const){
        if(slot==='lexicon'&&out.inheritLexicon)continue
        const v=raw[slot]
        if(v&&typeof v.key==='string'&&typeof v.path==='string'&&typeof v.label==='string')
          out[slot]={key:v.key,path:v.path,label:v.label}
      }
    }
  }catch{/* localStorage is optional. */}
  return out
}
function persistRefs(key:string,refs:SavedRefs){
  try{
    if(refs.basis||refs.lexicon||refs.inheritLexicon||refs.cover)localStorage.setItem(key,JSON.stringify(refs))
    else localStorage.removeItem(key)
  }catch{/* Session-only references. */}
}
const isCandidateBasis=(item:Material)=>
  (item.group==='work'&&!/报告|校验|说明|日志|audit|report|summary|readme/i.test(item.name))||
  (item.group==='product'&&/\.(?:epub|tex)$/i.test(item.name))

const refTitles:Record<RefSlot,string>={basis:'底稿',lexicon:'参考词表',cover:'封面'}
const tabs=[['quick','翻译'],['layout','排版'],['checks','规格检查'],['review','审校']] as const
const layoutTabs=tabs.filter(([id])=>id==='layout'||id==='checks')
export function BookComposer({source,mode,onRescan,scan,session,initial,disabled,failure,range,suggested,uncertain,archive,termArchive,onContextChange}:Props){
  const layoutOnly=mode==='reflow'
  const key='dwt:book-prompt:'+source.id
  const library=useLibrary(session,source)
  // A legacy project may not have a folder until the first draft is prepared.
  const root=session.bookRootKey
  const project=library.projectKey?'dwt:book-prompt:'+library.projectKey:key
  const fallback=!layoutOnly&&root?key+':translation:'+root:undefined
  const translationKey=fallback?project+':translation:'+root:undefined
  const saved=useMemo(()=>savedTranslation(translationKey,fallback),[translationKey,fallback])
  const [chosen,setTranslation]=useState<WritingPreference>()
  const {value:writing,persistent,manualMarks}=chosen??saved
  const refsKey=key+':refs'
  const declaration=root?key+':declaration:'+root:undefined
  const [prefs,save]=useState(()=>{
    const last=settings(key,declaration)
    if(initial==='repair'&&failure&&failure.format!=='all')last.format=failure.format
    return last
  })
  const format=prefs.format
  const epub=format==='epub'
  const template=epub?(prefs.epub??'epub'):prefs.tex
  const defaults=translationDefaultsFor(template)
  const translation=useMemo(()=>manualMarks?writing:{...writing,marks:defaults.marks},[manualMarks,writing,defaults])
  const [requested,choose]=useState<Stage>(initial??(failure?'repair':layoutOnly?'layout':'quick'))
  const stage=layoutOnly&&requested!=='checks'&&requested!=='repair'?'layout':requested
  const [resources,pickResources]=useState<ResourceChoice>({})
  const [page,view]=useState<'tasks'|'versions'|'lexicon'|'readReview'|'visuals'>('tasks')
  const [visualFile,inspectVisual]=useState<Material>()
  const [visualVersion,rescan]=useState(0)
  const legacySpecs=key+':specs'
  const sourceSpecs=root?legacySpecs+':'+root:legacySpecs
  const bookSpecs=root?project+':specs:'+root:sourceSpecs
  const preset=useMemo(()=>{
    const previous=savedChecks(bookSpecs,layoutOnly,sourceSpecs,legacySpecs)
    if(layoutOnly)previous.modes.marks=translation.marks
    return layoutOnly?previous:withTranslation(previous,translation)
  },[bookSpecs,sourceSpecs,legacySpecs,layoutOnly,translation])
  const [overrides,pick]=useState<{options:Options,followMarks:boolean}>()
  // A change to another check (e.g. the note marker) must not pin the old template's punctuation.
  const checksForBook=!overrides?preset:overrides.followMarks?
    {...overrides.options,modes:{...overrides.options.modes,marks:translation.marks}}:overrides.options
  const [inventoryOnly,inspectInventory]=useState<Options>()
  const options=stage==='checks'&&inventoryOnly?inventoryOnly:checksForBook
  const [delegated,delegate]=useState<Partial<Record<Stage,boolean>>>({})
  const useAgents=(which:Stage)=>delegated[which]??defaultDelegation(which)
  const [review,feedback]=useState<ReviewDraft>(emptyReview)
  const [savedRefs,setSavedRefs]=useState<SavedRefs>(()=>loadRefs(refsKey))
  const [staleRefs,setStaleRefs]=useState<SavedRefs>({})
  const [basis,base]=useState<Material>(),[lexicon,refer]=useState<Material>(),[termsFile,inspect]=useState<Material>()
  const [report,setReport]=useState<Material>()
  const [cover,selectCover]=useState<Material>()
  const [reveal,showCover]=useState<string>()
  // Imports, extracted PDFs and shelf entries can give the same book different source ids.
  const sourceStyles=root?key+':styles:'+root:undefined
  const bookStyles=root?project+':styles:'+root:undefined
  const savedStyles=useMemo(()=>samples(key,bookStyles,sourceStyles),[key,bookStyles,sourceStyles])
  const [edits,design]=useState<{source?:string,styles:Record<string,Typography>}>()
  const changed=edits?.source===sourceStyles?edits?.styles:undefined
  const styles=changed??savedStyles.styles
  useEffect(()=>{
    if(!bookStyles||!changed)return
    try{localStorage.setItem(bookStyles,JSON.stringify(changed))}catch{/* Keep the in-memory sample. */}
  },[bookStyles,changed])
  const [expectation,setExpectation]=useState<Expectation>()
  const checks=active(options)
  const withGlossary=usesGlossary({stage,checks,options,layoutOnly})
  const attachment=fileFeedback(review.source)?review[review.source]:undefined
  const [start,from]=useState(String(suggested?.first??range?.first??1))
  const [end,to]=useState(String(suggested?.last??Math.min((range?.first??1)+2,range?.last??3)))
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  const [receipt,set]=useState<Receipt&{follow?:FollowUp}>()
  const mounted=useRef(false),pending=useRef(false)
  const panel=library.taskPanel
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const group:TaskGroup=stage==='review'?'review':stage==='checks'?'checks':stage==='layout'||stage==='repair'?'layout':'quick'
  const subpage=page!=='tasks'
  const hasContext=Boolean(basis||(!layoutOnly&&lexicon)||cover||library.editing||attachment)
  // The parent owns the exit controls. Lock them before painting an unsaved edit.
  useLayoutEffect(()=>{
    onContextChange?.({subpage,stage,group,hasContext,editing:library.editing})
  },[onContextChange,subpage,stage,group,hasContext,library.editing])

  function setRef(slot:RefSlot,item?:Material){
    if(slot==='basis')base(item)
    else if(slot==='lexicon')refer(item)
    else selectCover(item)
    setStaleRefs(prev=>{
      if(!prev[slot])return prev
      const copy={...prev};delete copy[slot];return copy
    })
    setSavedRefs(prev=>{
      const next={...prev}
      if(item)next[slot]={key:item.key,path:item.path,label:shortName(item)}
      else delete next[slot]
      if(slot==='lexicon'){
        if(item)delete next.inheritLexicon
        else next.inheritLexicon=true
      }
      persistRefs(refsKey,next)
      return next
    })
  }
  function dismissStale(slot:RefSlot){
    setRef(slot)
  }

  const references=useMemo(()=>library.items.concat(library.visualBases??[]),[library.items,library.visualBases])
  useEffect(()=>{
    if(!library.loaded||library.loading)return
    const nextStale:SavedRefs={}
    for(const slot of ['basis','lexicon','cover'] as const){
      if(layoutOnly&&slot==='lexicon')continue
      const ref=savedRefs[slot]
      if(!ref)continue
      const found=references.find(i=>i.key===ref.key)
      if(found){
        if(slot==='basis'&&basis?.key!==found.key)base(found)
        if(slot==='lexicon'&&lexicon!==found)refer(found)
        if(slot==='cover'&&cover?.key!==found.key)selectCover(found)
      }else{
        if(slot==='basis'&&basis)base(undefined)
        if(slot==='lexicon'&&lexicon)refer(undefined)
        if(slot==='cover'&&cover)selectCover(undefined)
        nextStale[slot]=ref
      }
    }
    setStaleRefs(nextStale)
  },[library.loaded,library.loading,references,layoutOnly])

  const termFiles=useMemo(()=>library.items.filter(i=>i.group==='terms'),[library.items])
  const reviewFiles=useMemo(()=>library.items.filter(i=>i.group==='review'),[library.items])

  // Only an unset preference can receive the host's newest verified edition.
  const latestRevised=termFiles.find(f=>f.reviewedGlossary)
  const verifiedSelection=termFiles.some(f=>f.key===lexicon?.key&&f.reviewedGlossary)
  // Retire held actions as soon as a referenced file changes, including while
  // prepare() is in flight. Text already in the chat belongs to the user.
  const draftVersion=useRef(0)
  const bindings=[basis,withGlossary?lexicon:undefined,needsOutput(stage)?cover:undefined,
    stage==='review'?attachment:undefined].map(m=>!m?'':references.some(f=>f.key===m.key)?m.key:'stale').join('|')
  const draftInputs=[resources,bindings,verifiedSelection,scan?.engine,scan?.mode,translation]
  const fillDraft=useFillDraft(session,...draftInputs)
  useLayoutEffect(()=>{
    draftVersion.current++
    set(undefined)
  },draftInputs)
  useEffect(()=>{
    if(stage!=='resume'||lexicon||savedRefs.lexicon||savedRefs.inheritLexicon||!library.loaded||library.loading)return
    if(latestRevised)setRef('lexicon',latestRevised)
  },[stage,lexicon,savedRefs.lexicon,savedRefs.inheritLexicon,library.loaded,library.loading,latestRevised])

  const first=Number(start),last=Number(end)
  const valid=stage!=='trial'||!!range&&Number.isInteger(first)&&Number.isInteger(last)&&
    first>=range.first&&last>=first&&last<=range.last
  const white=template==='mathemagic'?prefs.magicWhite!==false:prefs.white
  const styleKey=layoutKey(template,epub,white,prefs.article)
  // Saved pre-preset styles stay in manual mode, including per-book font overrides.
  const style=styles[styleKey]??{...pageDefaults(template),preset:true}
  const specs=publicationSpecs(checksForBook,epub)
  const label=stage==='quick'?'生成翻译提示词':stage==='review'?'生成审校提示词':stage==='layout'?'输出为 '+formats[format]:stage==='trial'?'试译并排版':stage==='checks'?'生成检查提示词':stages[stage]
  const status=()=>{warn('');set(undefined);setExpectation(undefined)}
  function update(fields:Partial<Preferences>){
    status()
    const next={...prefs,...fields}
    save(next)
    try{
      if(!changed&&savedStyles.migratedReader)localStorage.setItem(key+':styles',JSON.stringify(styles))
      const {titlePage,...general}=next
      if(declaration)localStorage.setItem(declaration,JSON.stringify(titlePage))
      localStorage.setItem(key,JSON.stringify(general))
    }catch{/* Session-only settings. */}
  }
  function task(s:Stage){status();inspectInventory(undefined);choose(s);view('tasks');library.clear()}
  function openReview(target:'lexicon'|'visuals'){
    if(target==='lexicon')inspect(lexicon)
    view(target)
  }
  function switchTask(next:Stage|'lexicon'|'visuals',fromMenu=false){
    // These shortcuts must leave the selected translation stage and draft intact.
    if(next==='lexicon'||next==='visuals')return openReview(next)
    task(next==='layout'&&failure&&!basis?'repair':next)
    if(fromMenu&&(next==='layout'||next==='checks'||next==='review')){
      // The translation selector unmounts. Transfer keyboard focus to the destination.
      const tab=panel.current?.querySelector<HTMLButtonElement>('[data-task="'+next+'"]')
      tab?.focus({preventScroll:true})
      tab?.scrollIntoView({block:'nearest'})
    }
  }
  function changeTranslation(next:TranslationSpecs,manualMarks:boolean){
    status()
    let stored=false
    try{
      if(translationKey){
        localStorage.setItem(translationKey,JSON.stringify(manualMarks?next:{...next,marks:undefined}))
        stored=true
      }
    }catch{/* Show the storage limitation next to the settings. */}
    setTranslation({value:next,persistent:stored,manualMarks})
    pick({options:withTranslation(checksForBook,next,translation),followMarks:true})
  }
  function changeChecks(next:Options){
    status()
    if(stage==='checks'&&inventoryOnly){inspectInventory(next);return}
    pick({options:next,followMarks:next.modes.marks===translation.marks})
    try{localStorage.setItem(bookSpecs,JSON.stringify(selectedSpecs(next)))}catch{/* Session only. */}
  }
  useEffect(()=>{
    if(!library.loaded||page!=='tasks'||group==='review')void library.refresh()
  },[library.loaded,page,group,library.refresh])
  function selectVersion(nextWhite:boolean){
    const target=layoutKey(template,epub,nextWhite,prefs.article)
    const previous=styles[target]??pageDefaults(template)
    update(template==='mathemagic'?{magicWhite:nextWhite}:{white:nextWhite})
    design({source:sourceStyles,styles:{...styles,[target]:{...previous,preset:!!style.preset}}})
  }
  function adjust(value:Typography){
    status()
    design({source:sourceStyles,styles:{...styles,[styleKey]:value}})
  }
  function select(item:Material){
    status()
    if(!canSelectVersion(item,layoutOnly))return
    if(item.group==='terms'){inspect(item);view('lexicon');return}
    if(item.group==='review'){setReport(item);choose('review');view('readReview');return}
    if(item.group==='issues'){inspectVisual(item);view('visuals');return}
    if(item.group==='cover'){setRef('cover',item);task(stage==='repair'?'repair':'layout');return}
    setRef('basis',item);task(stage==='repair'?'layout':stage)
  }
  function checkVisuals(file?:Material){
    if(file&&file.group!=='issues')setRef('basis',file)
    const next=defaultOptions(layoutOnly)
    for(const id of checkIds)if(id!=='math'&&id!=='images')next.fields[id]=[]
    task('checks')
    inspectInventory({...options,fields:next.fields,inventory:'all'})
  }
  const missingReview=stage==='review'&&(review.source==='terminology'?!lexicon||library.loading:
    fileFeedback(review.source)&&(!attachment||library.loading||!library.items.some(item=>item.key===attachment.key)))
  const missingLexicon=withGlossary&&!!savedRefs.lexicon&&
    (!lexicon||lexicon.key!==savedRefs.lexicon.key||!termFiles.some(f=>f.key===lexicon.key))
  const missingBasis=stage!=='repair'&&!!savedRefs.basis&&basis?.key!==savedRefs.basis.key
  const invalidWereadScope=stage==='review'&&(review.source==='account'||review.source==='weread')&&!review.allNotes&&
    Object.keys(wereadScopeErrors(review.wereadScope)).length>0
  const blocked=!valid||stage==='checks'&&!checks.length||missingReview||missingLexicon||missingBasis||!!library.progress||
    stage==='resume'&&(!library.loaded||library.loading||!!latestRevised&&!lexicon&&!savedRefs.inheritLexicon)||invalidWereadScope
  function followDraft(plan?:FollowUp){
    if(plan)setExpectation({...plan,createdAt:Date.now(),baselineKeys:new Set(library.items.map(i=>i.key))})
  }
  async function draft(which:Stage=stage){
    if(pending.current||disabled||blocked)return
    const version=draftVersion.current
    pending.current=true;wait(true);status()
    try{
      const pages=which==='trial'?{first,last}:which==='repair'?failure?.trial:undefined
      const files=await session.prepare({source,pages,stage:which,domain:needsDomain(which,layoutOnly)?prefs.domain:undefined,
        ...(needsDomain(which,layoutOnly)?resources:{}),
        template:needsOutput(which)?template:undefined,basis:which==='repair'?undefined:basis?.key,
        lexicon:usesGlossary({stage:which,checks,options,layoutOnly})?lexicon?.key:undefined,attachment:which==='review'?attachment?.key:undefined,
        cover:needsOutput(which)?cover?.key:undefined,logos:needsOutput(which)&&needsTitleLogos(prefs.titlePage)?true:undefined})
      if(!mounted.current||!panel.current?.isConnected||draftVersion.current!==version)return
      const choice:Choice={...prefs,white,stage:which,layoutOnly,template,failure,checks,pages,uncertain,options,style,scan,translation,
        delegate:useAgents(which),review:review.source,reading:review.reading,allNotes:review.allNotes,
        wereadScope:review.source==='account'||review.source==='weread'?review.wereadScope:undefined}
      const text=composeBookPrompt(choice,files)
      // An older host without a per-task edition cannot safely identify a return.
      const follow=files.edition?{outputs:draftOutputs(choice,files).filter(o=>o.group),
        needsToolTip:which==='checks'||(needsOutput(which)&&format==='pdf')||useAgents(which)}:undefined
      if(!panel.current.getClientRects().length)set({outcome:'blocked',text,follow})
      else await fillDraft(text,result=>{
        set({...result,follow})
        if(result.outcome==='applied')followDraft(follow)
      })
    }catch(e){if(mounted.current&&draftVersion.current===version)warn(e instanceof Error?e.message:'未能准备提示词，请重新打开项目。')}
    finally{pending.current=false;if(mounted.current)wait(false)}
  }

  const {detectedArtifact,coverCount}=useMemo(()=>{
    if(!expectation)return {detectedArtifact:undefined,coverCount:0}
    const {baselineKeys,createdAt,outputs}=expectation
    const fresh=library.items.filter(m=>!baselineKeys.has(m.key)&&m.updated>=createdAt)
    const coverCount=new Set(outputs.filter(o=>o.coverVariant&&matchDraftOutput([o],fresh)).map(o=>o.coverVariant)).size
    return {detectedArtifact:matchDraftOutput(outputs,fresh),coverCount}
  },[expectation,library.items])

  // The glossary and the first of two cover concepts are intermediate results.
  const awaiting=page==='tasks'&&!!expectation&&(detectedArtifact?.group==='cover'?coverCount<2:
    expectation.outputs.at(-1)?.group!==detectedArtifact?.group)
  useLayoutEffect(()=>{
    library.waitForTask.current=awaiting
    return ()=>{library.waitForTask.current=false}
  },[library.waitForTask,awaiting])
  const where=failure&&failureLocation(failure)
  const lock=!!(busy||disabled||library.progress||library.editing)
  const showBasisBar=['layout','checks','review','polish'].includes(stage)
  const latestCandidate=library.items.find(i=>i.group==='work'&&isCandidateBasis(i))??library.items.find(isCandidateBasis)
  const staleEntries=(Object.entries(staleRefs) as [RefSlot,SavedRef][]).filter(([slot,v])=>!!v&&(!layoutOnly||slot!=='lexicon')&&(slot!=='lexicon'||withGlossary))

  function chip(name:string,item:Material,remove:()=>void){
    return <div className="row spread q-chip">
      <span title={item.path}>{name} · {shortName(item)}</span>
      <button type="button" className="quiet" aria-label={'移除'+name+'选择'} onClick={()=>{status();remove()}}>取消</button>
    </div>
  }
  // Never offer a default prompt while the book's actual settings are loading.
  if(!library.loaded)return library.error?<FileState library={library}/>:<small role="status">正在读取本书规格…</small>
  if(page!=='tasks')return <section ref={library.reviewPanel} className="flow q-compose stack q-library">
    <div className="q-resources row spread">
      <button className="quiet" disabled={lock} onClick={()=>{
        library.clear()
        view('tasks')
        if(expectation)void library.refresh({silent:true})
      }}><Mini name="back"/>返回任务</button>
      <h2>{page==='versions'?'历史版本':page==='readReview'?'审校对照':page==='visuals'?'图片与公式':'术语表'}</h2>
      {page==='visuals'?<button className="quiet" disabled={lock} onClick={()=>{rescan(n=>n+1);void library.refresh()}}><Mini name="refresh"/>刷新</button>:<Refresh library={library}/>}
    </div>
    <FileState library={library}/>
    {page==='visuals'?<VisualReview library={library} initial={visualFile} basis={basis} storageKey={key+':visual'} version={visualVersion}
      select={inspectVisual} prepare={checkVisuals} useBasis={item=>{setRef('basis',item);task('layout')}}/>:
      page==='readReview'?<ReviewReader library={library} initial={report} notePosition={selectedSpecs(checksForBook).notePosition} useBasis={item=>{setRef('basis',item);task('layout')}}/>:page==='versions'?<Versions {...{library,archive,select,layoutOnly}}/>:<Lexicon library={library} initial={termsFile} domain={prefs.domain}
      archive={termArchive} continueWith={file=>{setRef('lexicon',file);task('resume')}}
      extract={(file,domain)=>{
        if(file)setRef('lexicon',file)
        if(domain!==prefs.domain){pickResources({...resources,customModule:undefined});update({domain})}
        task('terms')
      }}
      select={file=>{setRef('lexicon',file);task(needsDomain(stage)?stage:'quick')}}/>}
  </section>
  return <div className="flow q-compose stack" ref={panel}>
    <div className="q-resources row spread">
      <b>会话任务</b>
      <div className="row q-shortcuts">
        <button className="quiet" disabled={lock} onClick={()=>view('versions')}><Mini name="history"/>历史版本</button>
        {!layoutOnly&&<button className="quiet" disabled={lock} onClick={()=>openReview('lexicon')}><Mini name="glossary"/>术语表</button>}
        <button className="quiet" disabled={lock} onClick={()=>openReview('visuals')}><Mini name="visual"/>图片与公式</button>
      </div>
    </div>
    <div className={layoutOnly?'q-tabs q-layout-tabs':'q-tabs'} role="group" aria-label="会话任务">
      {(layoutOnly?layoutTabs:tabs).map(([key,name])=><button key={key} data-task={key} aria-pressed={key===group} disabled={lock}
        onClick={()=>{if(group!==key)switchTask(key)}}>{name}</button>)}
    </div>
    <FileState library={library}/>
    {staleEntries.map(([slot,ref])=><div key={slot} className="flow-hint q-stale-ref" role="alert">
      <small>上次选定的{refTitles[slot]}（{ref.label}）已更新或移除，请刷新后重新选择。</small>
      <div className="flow-actions">
        <button type="button" onClick={()=>{
          const visual=slot==='basis'&&library.visualBases?.find(i=>i.path===ref.path)
          // A root input is not a history entry. Keep the stale guard until
          // the reader explicitly confirms a replacement in the visual list.
          if(visual){inspectVisual(visual);view('visuals');return}
          if(slot!=='lexicon')dismissStale(slot)
          if(slot==='basis')view('versions')
          else if(slot==='lexicon')view('lexicon')
          else task('layout')
        }}>重新选择</button>
        <button type="button" className="quiet" onClick={()=>dismissStale(slot)}>忽略</button>
      </div>
    </div>)}
    {stage==='review'&&<button type="button" aria-label="查看审校建议"
      className={'q-open-review'+(reviewFiles.length?' has-reviews':' is-empty')} disabled={lock}
      onClick={()=>{setReport(undefined);view('readReview')}}>
      <Mini name="glossary"/>
      {reviewFiles.length?<b>查看审校建议（{reviewFiles.length} 份 · 最新 {fileDate(reviewFiles[0])}）</b>:
        <span>暂无审校建议<small>发送下方审校或润色任务后在此对照</small></span>}
      <Mini name="arrow"/>
    </button>}
    <fieldset className="stack" disabled={lock}>
      {showBasisBar?basis?<div className="q-basis-bar q-basis-locked">
        <span title={basis.path}><b>底稿</b> · {shortName(basis)}</span>
        <div className="row">
          <button type="button" className="quiet" onClick={()=>view('versions')}>切换</button>
          <button type="button" className="quiet" aria-label="移除底稿选择" onClick={()=>{status();setRef('basis',undefined)}}>取消</button>
        </div>
      </div>:latestCandidate?<div className="q-basis-bar">
        <div><span><b>底稿</b> · 未锁定</span><small title={latestCandidate.path}>最新可用：{shortName(latestCandidate)}</small></div>
        <div className="row wrapRow">
          <button type="button" className="quiet" onClick={()=>{status();setRef('basis',latestCandidate)}}>选用此稿</button>
          <button type="button" className="quiet" onClick={()=>view('versions')}>历史版本</button>
        </div>
      </div>:<div className="q-basis-bar">
        <span><b>底稿</b> · 原件 / 会话现有进度</span>
        <button type="button" className="quiet" onClick={()=>view('versions')}>从历史版本指定</button>
      </div>:basis&&stage!=='repair'&&chip('底稿',basis,()=>setRef('basis',undefined))}
      {lexicon&&withGlossary&&stage!=='resume'&&chip('参考词表',lexicon,()=>setRef('lexicon',undefined))}
      {cover&&needsOutput(stage)&&chip('封面',cover,()=>setRef('cover',undefined))}
      {group==='quick'&&<label>翻译任务<select aria-label="翻译任务" value={stage} onChange={e=>switchTask(e.target.value as Stage|'lexicon'|'visuals',true)}>
        <optgroup label="一键直达">
          {(range||stage==='trial')&&<option value="trial">选页试译（快速看几页排版效果）</option>}
          <option value="quick">整书翻译（一次性做完）</option>
        </optgroup>
        <optgroup label="分步与返工">
          <option value="terms">第 1 步 · 只提取术语表</option>
          <option value="lexicon">审校术语表</option>
          <option value="visuals">审校图片与公式</option>
          <option value="resume">第 2 步 · 采用词表并继续翻译</option>
          <option value="polish">第 3 步 · 润色校对（生成逐句建议）</option>
          <option value="checks">第 4 步 · 微调规格</option>
          <option value="layout">第 5 步 · 排版出书</option>
          <option value="review">第 6 步 · 审校返工</option>
        </optgroup>
      </select></label>}
      {stage==='resume'&&<div className="q-inline-lexicon stack">
        <label>本次使用的项目词表<select aria-label="本次使用的项目词表" value={staleRefs.lexicon?'stale':lexicon?.key??''}
          onChange={e=>{status();setRef('lexicon',termFiles.find(f=>f.key===e.target.value))}}>
          {staleRefs.lexicon&&<option value="stale" disabled>词表已变化，请重新选择</option>}
          <option value="">沿用项目内已确认词表</option>
          {termFiles.map(f=><option key={f.key} value={f.key}>{shortName(f)}</option>)}
        </select></label>
        <div className="row spread wrapRow">
          <small>{lexicon?(verifiedSelection?'已绑定人工修订词表':'已选作参考词表'):termFiles.length?'可从上方下拉选择一份项目词表':'尚无项目词表，可先提取术语'}</small>
          <button type="button" className="quiet" onClick={()=>openReview('lexicon')}>去术语表修改 →</button>
        </div>
      </div>}
      {stage==='polish'&&<div className="q-stage-guide row spread wrapRow">
        <small>会话将生成 审校建议.json，完成后在审校对照中逐句决定。</small>
        <button type="button" className="quiet" onClick={()=>{setReport(undefined);view('readReview')}}>前往审校对照 →</button>
      </div>}
      {stage==='repair'&&failure&&<div className="flow-hint">
        <b>上次导出遇到公式问题 · {failure.trial?'试译第 '+failure.trial.first+'–'+failure.trial.last+' 页':copyName[failure.copy]}</b>
        <p>{where?where+'。':''}提示词会请 AI 对照原件，在副本上修复后继续排版。</p>
        {failure.format==='all'&&<small>上次选择了多种格式。本次按下方选择输出为 {formats[format]}。</small>}
        {(failure.trial||failure.copy!=='current')&&<button type="button" className="quiet" onClick={()=>task('layout')}>改排当前整稿</button>}
      </div>}
      {stage==='layout'&&failure&&!basis&&<button type="button" className="quiet" onClick={()=>task('repair')}>恢复上次排版范围</button>}
      {needsDomain(stage,layoutOnly)&&<ModulePicker session={session} domain={prefs.domain} choice={resources}
        update={(domain,selection)=>{pickResources(selection);update({domain})}}/>}
      {group==='quick'&&<TranslationSettings value={translation} {...{defaults,manualMarks,persistent}} change={changeTranslation}/>}
      {stage==='trial'&&!range&&<small role="alert">旧稿缺少可靠页码。请重新打开原 PDF 试译，或切换为整书翻译。</small>}
      {stage==='trial'&&range&&<div>
        <small>PDF 物理页码，含封面{range?' · '+range.first+'–'+range.last:''}</small>
        <div className="q-range">
          <label>起始页<input type="number" min={range?.first??1} max={range?.last} value={start}
            onChange={e=>{status();from(e.target.value)}}/></label>
          <label>结束页<input type="number" min={range?.first??1} max={range?.last} value={end}
            onChange={e=>{status();to(e.target.value)}}/></label>
        </div>
        {!valid&&<small role="alert">请填写有效的起止页码。</small>}
      </div>}
      {needsOutput(stage)&&<>
        <div className="q-formats" role="group" aria-label="输出格式">
          {Object.entries(formats).map(([id,label])=><button type="button" key={id} aria-pressed={id===format}
            onClick={()=>update({format:id as Format})}>{label}</button>)}
        </div>
        {format==='epub'?<label>EPUB 模板<select aria-label="EPUB 模板"
          value={prefs.epub??'standard'} onChange={e=>{
            const id=e.target.value
            update({epub:isClassic(id)?id:undefined})
          }}>
          <option value="standard">标准 EPUB</option>
          {classicOptions}
        </select></label>:<div className="q-choices">
          <label>排版模板<select aria-label="排版模板" value={prefs.tex}
            onChange={e=>{
              const id=e.target.value
              update({tex:printTemplate(id)})
            }}>
            <option value="rosepine">玫瑰松</option>
            <option value="mathemagic">Mathemagic</option>
            <option value="mathtranslations">数译</option>
            {classicOptions}
          </select></label>
          <label>文档类型<select aria-label="文档类型" value={prefs.article?'article':'book'} onChange={e=>update({article:e.target.value==='article'})}>
            <option value="book">书籍</option><option value="article">文章</option>
          </select></label>
        </div>}
        {hasPaperChoices(template)&&group!=='layout'&&<PaperVersion white={white} value={style} selectVersion={selectVersion}/>}
        {template==='mathtranslations'&&<div className="q-math-brand">
          <img src={mathTranslationsLogo} alt="数译 MathTranslations"/>
        </div>}
        {specs.length>0&&<small className="q-spec-line">
          {specs.map(s=>s.title+' · '+s.label).join('　')}
        </small>}
      </>}
      {group==='layout'&&<>
        <LayoutSettings value={checksForBook} change={changeChecks}/>
        <TitlePage value={prefs.titlePage} change={titlePage=>update({titlePage})}/>
        <PagePreview {...{template,epub,selectVersion}} marks={translation.marks} load={session.templatePage} article={prefs.article} white={white}
          notes={selectedSpecs(checksForBook,epub)} value={style} change={adjust}/>
        <CoverGallery library={library} value={cover} reveal={reveal} shown={()=>showCover(undefined)}
          change={file=>{status();setRef('cover',file)}} generate={()=>void draft('cover')}/>
      </>}
      {stage==='checks'&&<>
        {!inventoryOnly&&onRescan&&<div className="q-rescan">
          <div><b>OCR 识别有误？</b><small>从原 PDF 另选页码和工具，另存提取稿。旧稿与译文保留。</small></div>
          <button type="button" onClick={onRescan}>重新扫描</button>
        </div>}
        {inventoryOnly&&<div className="row spread wrapRow q-stage-guide">
          <small>临时检查图文清单，不改本书的排版规格。</small>
          <button className="quiet" type="button" onClick={()=>task('checks')}>返回本书规格</button>
        </div>}
        <CheckOptions layoutOnly={layoutOnly} value={options} change={changeChecks} temporary={!!inventoryOnly}
          translation={layoutOnly||inventoryOnly?undefined:translation}/>
      </>}
      {stage==='review'&&<ReviewPanel library={library} value={review} change={v=>{status();feedback(v)}}/>}
      {stage==='review'&&review.source==='terminology'&&<label>复审词表
        <select aria-label="复审词表" value={lexicon?.key??''}
          onChange={e=>{status();setRef('lexicon',termFiles.find(f=>f.key===e.target.value))}}>
          <option value="">选择本书的术语表</option>
          {termFiles.map(f=><option key={f.key} value={f.key}>{f.name} · {fileDate(f)}</option>)}
        </select>
        {!termFiles.length&&<small>请先从术语表导入或提取一份词表。</small>}
      </label>}
      {canDelegate(stage)&&<div className="q-delegate">
        <label className="q-tick">
          <input type="checkbox" checked={useAgents(stage)} onChange={e=>{status();delegate({...delegated,[stage]:e.target.checked})}}/>
          {['quick','trial','resume'].includes(stage)?'让模型分派子智能体翻译':'让模型分派子智能体复核'}
        </label>
        {useAgents(stage)&&<small>{stage==='quick'?'分别整理术语、分章初翻、交叉复核和排版。新词表等你确认后再初翻。':'会话支持时并行分工，由主模型统一复核。'}可能增加用量。</small>}
      </div>}
      {uncertain&&stage!=='checks'&&<small role="alert">上次模型请求未收到完整回执。发送前请核对会话记录，避免重复计费。</small>}
      <button type="button" className="primary" onClick={()=>void draft()} disabled={blocked}>
        {busy?'准备提示词…':label}</button>
    </fieldset>
    {error?<p role="alert">{error}</p>:<>
      {receipt&&<DraftResult value={receipt} session={session} onApplied={()=>followDraft(receipt.follow)}/>}
      {expectation&&<div className={'q-expectation'+(detectedArtifact?' q-expectation-found':'')} role="status">
        {detectedArtifact?detectedArtifact.group==='terms'?<>
            <b>已检测到新术语表：{shortName(detectedArtifact)}</b>
            <button type="button" onClick={()=>{
              const products=expectation.outputs.filter(o=>o.group==='product')
              setExpectation(products.length?{...expectation,outputs:products}:undefined)
              inspect(detectedArtifact)
              view('lexicon')
            }}>打开术语表核对 →</button>
          </>:detectedArtifact.group==='review'?<>
            <b>已检测到新审校建议：{shortName(detectedArtifact)}</b>
            <button type="button" onClick={()=>{setExpectation(undefined);setReport(detectedArtifact);choose('review');view('readReview')}}>立即逐条对照 →</button>
          </>:detectedArtifact.group==='issues'?<>
            <b>已检测到核查清单：{shortName(detectedArtifact)}</b>
            <button type="button" onClick={()=>select(detectedArtifact)}>打开图片与公式 →</button>
          </>:detectedArtifact.group==='cover'?<>
            <b>{coverCount===2?'已收到绘制版和素材合成版':'已收到新封面'} · {detectedArtifact.name}</b>
            <button type="button" onClick={()=>{setExpectation(undefined);showCover(detectedArtifact.key)}}>在图库中查看 →</button>
          </>:<>
            <b>已检测到新产物：{shortName(detectedArtifact)}</b>
            <button type="button" onClick={()=>{setExpectation(undefined);view('versions')}}>去历史版本查看 →</button>
          </>:<>
          <small>{expectation.outputs[0].group==='cover'?'等待会话保存绘制版或素材合成版，可随时刷新封面。':'等待会话保存文件（预期位置：'+expectation.outputs[0].path+'）'}</small>
          {expectation.needsToolTip&&<small className="q-perm-tip">发送前请确认聊天框下方已开启项目目录写入/工具权限，并使用支持工具执行的模型。</small>}
        </>}
      </div>}
      {!receipt&&!expectation&&<small className="q-caption">{stage==='quick'?'确认词表后继续初翻与排版。':''}提示词填入聊天框，由你发送。</small>}
    </>}
  </div>
}
