import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import type {Material} from '../../contracts/book-material.ts'
import {domains,type Domain} from '../../contracts/book-draft.ts'
import {fileSize} from '../edition-file.ts'
import {fileDate,displayName,shortName,versionLabel,editionName,message,type Library} from './library.ts'
import {kindNames,stateNames,levels,preferredTerms,vocabulary,type Entry,type Dispute} from './vocabulary.ts'
import {termSheet} from '../../contracts/round-sheet.ts'
import {wording,type ReviewRow} from '../../contracts/review-round.ts'
import {RoundBar,ChoiceFields,Move,Comparison,useRound,type Round} from './Rounds.tsx'
import {ReviewProgress,ReviewText,ReviewSnippet,Speech} from './ReviewMarkup.tsx'
import {reviewColor} from './StructuralEdits.tsx'
import {notation} from '../../math/notation.ts'
import {lexiconStyles} from './lexicon-style.ts'
import {termPageSize,useTermBatch} from './TermBatch.tsx'
import {Mini,Pager} from './Materials.tsx'

type Context={library:Library,select:(item:Material)=>void,archive?:React.ReactNode}
export function canSelectVersion(item:Material,layoutOnly:boolean){
  return !layoutOnly||item.group!=='terms'&&item.group!=='review'
}
const phases=['全部','排版','翻译','润色','审校','规格检查','术语表','封面']
function phase(file:Material){
  if(file.group==='terms')return '术语表'
  if(file.group==='review'||file.group==='record')return '审校'
  if(file.group==='cover')return '封面'
  if(file.group==='issues')return '规格检查'
  if(file.group==='product')return '排版'
  const value=editionName(file)+'/'+file.name
  if(/规则|核查|检查/.test(value))return '规格检查'
  if(/审校|批注|反馈/.test(value))return '审校'
  if(/润色|校润|校对/.test(value))return '润色'
  if(/排版|出版|\.epub$|\.tex$/i.test(value))return '排版'
  if(/翻译|试译|初翻|初译|续译|cache\.json/.test(value))return '翻译'
  return '工作稿'
}
function FileActions({library:l,item}:{library:Library,item:Material}){
  const [copy,mark]=useState('')
  return <div className="flow-actions q-file-actions">
    <button disabled={!!l.progress} onClick={()=>void l.download(item)}><Mini name="download"/>下载</button>
    <button className="quiet" onClick={async()=>{
      try{await navigator.clipboard.writeText(item.path);mark('已复制路径')}
      catch{mark('请手动复制下方路径')}
    }}>{copy||'复制路径'}</button>
    {copy.includes('手动')&&<small>{item.path}</small>}
  </div>
}

function FileView({library:l,item,select}:{library:Library,item:Material,select?:Context['select']}){
  const [body,set]=useState(''),[error,warn]=useState('')
  const preview=/\.(md|txt|tex|csv|tsv|json|jsonl|ndjson)$/i.test(item.name)&&item.size<=1024**2
  useEffect(()=>{
    if(!preview)return
    const ctl=new AbortController()
    l.text(item,ctl.signal).then(s=>set(s.length>6000?s.slice(0,6000)+'\n…':s))
      .catch(e=>{if(!ctl.signal.aborted)warn(message(e))})
    return ()=>ctl.abort()
  },[l.text,item.key,preview])
  return <section className="q-file-body">
    <small>{new Date(item.updated).toLocaleString('zh-CN')} · {fileSize(item.size)}</small>
    <small>{item.path}</small>
    {body&&<pre>{body}</pre>}{error&&<small role="alert">{error}</small>}
    <FileActions library={l} item={item}/>
    {select&&item.group!=='record'&&<button className="q-select-file" onClick={()=>select(item)}>
      {item.group==='review'?'逐条对照审校':item.group==='terms'?'查看这份术语表':item.group==='issues'?'打开图片与公式':item.group==='cover'?'在排版中选用':'用作本次底稿'}
      <Mini name="arrow"/></button>}
  </section>
}
const genericDirs=new Set(['成品','本项目术语表','会话稿','封面','审校反馈','工作文件','源文件'])
function roundContext(item:Material){
  const v=versionLabel(item)
  const parent=editionName(item)
  if(v)return parent==='修订稿'?v.title+' · 修订稿':v.title
  return parent&&!genericDirs.has(parent)?parent:''
}

export function Versions({library:l,archive,select,layoutOnly=false}:Context&{layoutOnly?:boolean}){
  const [q,search]=useState(''),[filter,choose]=useState('全部'),[at,turn]=useState(0),[key,open]=useState('')
  const list=l.items.filter(v=>!['feedback','proof'].includes(v.group))
  const nameCounts=useMemo(()=>{
    const map=new Map<string,number>()
    for(const item of list){
      const title=displayName(item)
      map.set(title,(map.get(title)??0)+1)
    }
    return map
  },[list])
  const rows=list.filter(v=>(filter==='全部'||filter===phase(v))&&(v.path+' '+shortName(v)+' '+roundContext(v)).toLowerCase().includes(q.trim().toLowerCase()))
  const index=Math.min(at,Math.max(0,Math.ceil(rows.length/12)-1))
  return <div className="stack q-versions">
    {!!list.length&&<>
      <div className="q-tools-row">
        <input type="search" placeholder="搜索文件或版本" aria-label="搜索历史版本" value={q} onChange={e=>{turn(0);search(e.target.value)}}/>
        <select aria-label="版本类型" value={filter} onChange={e=>{turn(0);choose(e.target.value)}}>
          {[...phases,'工作稿'].filter(label=>!layoutOnly||label==='全部'||label===filter||list.some(m=>phase(m)===label))
            .map(label=><option value={label} key={label}>{label}</option>)}
        </select>
      </div>
      <small>{rows.length} 份文件 · 最近修改在前</small>
      <div className="q-editions" key={JSON.stringify([filter,q,index])}>
        {rows.slice(index*12,index*12+12).map(item=>{
          const ext=item.name.split('.').at(-1)?.toUpperCase()
          const title=displayName(item),tag=roundContext(item)
          const duplicated=(nameCounts.get(title)??0)>1
          const sub=tag||phase(item)
          return <div key={item.key}>
            <button className="q-row-toggle" aria-expanded={item.key===key} onClick={()=>open(key===item.key?'':item.key)}>
              <span className="q-ext">{ext}</span>
              <span><b>{title}{duplicated&&tag?' · '+tag:''}</b><small>{sub} · {fileDate(item)} · {fileSize(item.size)}</small></span>
              <Mini name="arrow"/>
            </button>
            {item.key===key&&<FileView library={l} item={item}
              select={canSelectVersion(item,layoutOnly)?select:undefined}/>}
          </div>
        })}
      </div>
      {!rows.length&&<small>没有匹配的版本。</small>}
      <Pager total={rows.length} index={index} pageSize={12} go={turn}/>
    </>}
    {!list.length&&!l.loading&&!l.error&&<div className="q-empty">
      <b>还没有保存的版本</b><small>会话写出工作稿、成品或报告后，点刷新即可查看。</small>
    </div>}
    {archive&&<details className="q-archive"><summary>早期工作台本地存档</summary><div className="stack">{archive}</div></details>}
  </div>
}

const lookup=(dict:Record<string,string>,value:string)=>Object.hasOwn(dict,value)?dict[value]:value
const level=(v:string)=>lookup(levels,v)
function Difference({item:d}:{item:Dispute}){
  return <div className="q-difference">
    {d.issue&&d.issue!==d.title&&<div><small>分歧说明</small><p>{d.issue}</p></div>}
    {(d.approved||d.draft)&&<div className="q-pair">
      {d.approved&&<div><small>已有译法</small><span>{d.approved}</span></div>}
      {d.draft&&<div><small>本轮建议</small><b>{d.draft}</b></div>}
    </div>}
    {d.recommendation&&<div className="q-advice"><small>处理建议</small><p>{d.recommendation}</p></div>}
    {d.location&&<small>{d.location}</small>}
  </div>
}
function Issue({item,indices,ctx,expanded,toggle,inspect}:{
  item:Dispute,indices:number[],ctx:Round,expanded:boolean,toggle:()=>void,inspect:(index:number)=>void
}){
  const links=indices.map(index=>{
    const row=ctx.sheet.rows[index],vote=ctx.choices[row.id]
    const choice=vote?.mode==='ask'?vote.prior:vote
    const current=wording(row,vote),original=row.proposal??row.before
    const edited=choice?.mode==='edit'&&current!==original
    const status=edited?'已修改':choice?.mode==='keep'?'沿用上版':choice?'已采用':''
    return {index,row,current,original,edited,status,asked:vote?.mode==='ask'}
  })
  const changed=links.filter(x=>x.edited).length
  return <div>
    <button className="q-row-toggle q-issue" aria-expanded={expanded} onClick={toggle}>
      <span>{item.title}</span>
      <small>{item.priority&&level(item.priority)+'优先级'}{!!changed&&<i>已修改 {changed}</i>}</small>
      <Mini name="arrow"/>
    </button>
    {expanded&&<div className="q-file-body q-dispute-body">
      <Difference item={item}/>
      {!!links.length&&<div className="q-linked-terms">
        <div className="q-link-head"><small>关联原词</small><small>当前译名</small><small>状态</small></div>
        {links.map(({index,row,current,original,edited,status,asked})=>
          <button type="button" className="quiet q-link-term" key={row.id} data-index={index}
            disabled={ctx.busy} onClick={()=>inspect(index)}>
            <span>{row.source}</span>
            <span><b className="q-live-term">{current||'待定'}</b>{edited&&original&&<del>{original}</del>}</span>
            <span>{status&&<i>{status}</i>}{asked&&<small>待答复</small>}{!status&&!asked&&<small>{ctx.file?'待审':'参考'}</small>}</span>
            <Mini name="arrow"/>
          </button>)}
      </div>}
    </div>}
  </div>
}
function Excerpt({label,text,source}:{label:string,text:string,source:string}){
  // Keep the original spelling. Skip embedded matches such as "art" in "chart".
  let at=source?text.indexOf(source):-1
  while(at>=0){
    const prefix=/\w/.test(text.charAt(at-1))&&/^\w/.test(source)
    const suffix=/\w$/.test(source)&&/\w/.test(text.charAt(at+source.length))
    if(!prefix&&!suffix)break
    at=text.indexOf(source,at+1)
  }
  return <blockquote><b>{label}</b>
    <p>{at<0||notation(text).some(part=>'expression' in part)?<ReviewText text={text}/>:<>{text.slice(0,at)}<mark>{source}</mark>{text.slice(at+source.length)}</>}</p>
  </blockquote>
}
function TermNotes({term:t,row:r}:{term:Entry,row:ReviewRow}){
  // A glossary note can be hand-written. Only a reply belongs to the AI discussion.
  const evidence=r.evidence!==t.context?r.evidence:''
  const note=r.question&&t.note===r.rationale?'':t.note
  const excerpt=t.context||evidence
  if(!excerpt&&!note&&!r.question)return null
  return <div className="q-term-notes">
    {excerpt&&<div className="q-excerpts">
      {t.context&&<Excerpt label="原文摘录" text={t.context} source={r.source}/>}
      {evidence&&<Excerpt label="原文依据" text={evidence} source={r.source}/>}
    </div>}
    {(note||r.question)&&<div className="q-term-discussion q-chat-group">
      {note&&<Speech label="译名说明" text={note}/>}
      {r.question&&<Speech label="我的意见" text={r.question}/>}
      {r.question&&r.rationale&&<Speech label="AI 答复与理由" text={r.rationale} reply/>}
    </div>}
  </div>
}
function TermDetails({term:t,row:r,ctx,onNext}:{term:Entry,row:ReviewRow,ctx:Round,onNext?:(informEnd?:boolean)=>void}){
  const issue=t.dispute
  const state=t.state==='candidate'?'候选':t.state?'文件标注“'+lookup(stateNames,t.state)+'”':''
  return <div className="q-review-detail q-term-detail">
    <small className="q-term-meta">{[lookup(kindNames,t.kind),state,t.count&&'出现 '+t.count+' 次',t.priority&&level(t.priority)+'优先级',t.location].filter(Boolean).join(' · ')}</small>
    {t.module_ref&&<small className="q-term-module-ref">模组来源　<code>{t.module_ref}</code></small>}
    {r.source!==t.source&&<div className="q-speech"><small>实际原词</small><p>{r.source}</p></div>}
    {r.question&&<Comparison before={r.before} after={r.proposal}/>}
    {r.question&&r.baseline&&r.baseline!==r.before&&<small>最初译名　{r.baseline}</small>}
    {!r.question&&ctx.choices[r.id]&&wording(r,ctx.choices[r.id])!==t.target&&<span>原译名　{t.target||'未译'}</span>}
    {t.labels&&<small className="q-term-labels">{t.labels}</small>}
    <TermNotes term={t} row={r}/>
    <ChoiceFields row={r} ctx={ctx} onNext={onNext}/>
    {t.aliases&&<small>别名　{t.aliases}</small>}
    {t.unresolved&&<small>分歧编号未能唯一对应，请核对原文件。</small>}
    {issue&&<><b>译法分歧 · {issue.title}</b><Difference item={issue}/></>}
  </div>
}

type ContentsProps={result:ReturnType<typeof vocabulary>,file?:Material,domain:Domain,select:Context['select'],
  library:Library,open:(item:Material)=>void,continueWith:Context['select']}
function Contents({result,file,domain,select,library,open,continueWith}:ContentsProps){
  const [q,search]=useState(''),[filter,refine]=useState(''),[page,go]=useState(0),[selected,pick]=useState('')
  const {terms,divergences}=result
  const [category,setCategory]=useState('')
  const categories=!file&&domain==='marxism'?result.categories:undefined
  const [disputes,change]=useState(!terms.length)
  const [linked,inspect]=useState<number>()
  const focus=disputes&&linked===undefined
  const groups=useMemo(()=>{
    const result=new Map<Dispute,number[]>()
    terms.forEach((t,index)=>{
      if(!t.dispute)return
      const group=result.get(t.dispute)
      if(group)group.push(index)
      else result.set(t.dispute,[index])
    })
    return result
  },[terms])
  const sheet=useMemo(()=>termSheet(result),[result])
  const ctx=useRound(library,file,sheet,open)
  const chosen=linked===undefined?selected:sheet.rows[linked].id
  const kinds=Array.from(new Set(terms.map(t=>lookup(kindNames,t.kind))))
  const find=q.trim().toLocaleLowerCase()
  const has=(...values:string[])=>!find||values.some(v=>v.toLocaleLowerCase().includes(find))
  const rows=sheet.rows.flatMap((r,index)=>{
    const t=terms[index],vote=ctx.choices[r.id]
    if(linked!==undefined)return index===linked?[{t,r,vote}]:[]
    const matches=ctx.match(r)&&(!filter||lookup(kindNames,t.kind)===filter)&&
      (!category||t.scope.category_ids?.includes(category))&&
      has(t.source,r.source,t.target,t.labels,t.note,t.aliases,t.context,t.location,r.before,r.question,r.rationale,r.evidence,wording(r,vote),vote?.mode==='ask'?vote.comment:'')
    return matches?[{t,r,vote}]:[]
  })
  const issues=divergences.filter(d=>has(d.title,d.issue,d.approved,d.draft,d.recommendation,d.location)||
    groups.get(d)?.some(i=>has(terms[i].source,terms[i].target,terms[i].aliases)))
  const total=focus?issues.length:rows.length
  const at=focus?-1:rows.findIndex(v=>v.r.id===chosen)
  const current=Math.min(page,Math.max(0,Math.ceil(total/termPageSize)-1))
  const start=current*termPageSize
  const visible=rows.slice(start,start+termPageSize)
  const batch=useTermBatch(ctx,rows,visible,current+1)
  const choosing=!!file&&!focus&&at<0&&!!ctx.state
  const list=useRef<HTMLDivElement>(null)
  // Keep the dispute browser intact while inspecting a linked term. A term
  // may live on another page or be hidden by the normal review filters.
  const origin=useRef<{index:number,inner:number,outer:number}>()
  const follow=(index:number)=>{
    const node=list.current
    if(!node)return
    origin.current={index,inner:node.scrollTop,outer:node.closest('.scroll')?.scrollTop??0}
    inspect(index)
  }
  const closeDetail=()=>linked===undefined?pick(''):inspect(undefined)
  useLayoutEffect(()=>{
    const node=list.current,saved=origin.current
    if(!node||!saved)return
    if(linked!==undefined){
      const back=node.parentElement?.querySelector<HTMLButtonElement>('.q-back-list')
      back?.focus({preventScroll:true})
      back?.scrollIntoView({block:'nearest'})
    }else{
      origin.current=undefined
      node.scrollTop=saved.inner
      const outer=node.closest('.scroll')
      if(outer)outer.scrollTop=saved.outer
      node.querySelector<HTMLButtonElement>('[data-index="'+saved.index+'"]')?.focus({preventScroll:true})
    }
  },[linked])
  const reading=useRef<{key:string,scrollTop:number}>()
  const listKey=JSON.stringify([file?.key??domain,q,filter,category,ctx.filter,current])
  useLayoutEffect(()=>{
    const saved=reading.current
    if(saved?.key!==listKey){
      reading.current=undefined
      return
    }
    if(at<0&&saved&&list.current){
      list.current.scrollTop=saved.scrollTop
      reading.current=undefined
    }
  },[at,listKey])
  const reset=()=>{go(0);pick('');batch.clear()}
  const view=(show:boolean)=>{
    if(linked!==undefined&&show){ctx.guard(closeDetail);return}
    origin.current=undefined;inspect(undefined)
    change(show);reset();search('');refine('');setCategory('')
  }
  const toggle=(id:string)=>ctx.guard(()=>{
    if(linked!==undefined){closeDetail();return}
    if(!focus&&at<0&&chosen!==id&&list.current)reading.current={key:listKey,scrollTop:list.current.scrollTop}
    pick(chosen===id?'':id)
  })
  function move(index:number){
    if(index<0||index>=rows.length)return
    pick(rows[index].r.id)
    go(Math.floor(index/termPageSize))
  }
  const sourceLabel=file?shortName(file):domains[domain]+' · 内置参考'
  return <>
    {!!divergences.length&&!!terms.length&&<div className="q-tabs q-views" role="group" aria-label="词表视图">
      <button aria-pressed={!focus} disabled={ctx.locked} onClick={()=>view(false)}>词条 {terms.length}</button>
      <button aria-pressed={focus} disabled={ctx.locked} onClick={()=>view(true)}>重点分歧 {divergences.length}</button>
    </div>}
    {linked===undefined&&<div className={'q-tools-row'+(focus?' q-wide':'')}>
      <input type="search" disabled={ctx.locked} placeholder={focus?'搜索分歧或译法':'搜索原词、译名或备注'} aria-label={focus?'搜索分歧':'搜索术语'} value={q}
        onChange={e=>{search(e.target.value);reset()}}/>
      {!focus&&<select disabled={ctx.locked} aria-label="词条类型" value={filter} onChange={e=>{refine(e.target.value);reset()}}>
        <option value="">全部类型</option>{kinds.map(s=><option key={s}>{s}</option>)}
      </select>}
    </div>}
    {!disputes&&!!categories?.length&&<label className="q-term-file">一级领域
      <select aria-label="一级领域" value={category} onChange={e=>{setCategory(e.target.value);reset()}}>
        <option value="">全部领域</option>
        {categories.map(({id,name})=><option key={id} value={id}>{name}（{terms.filter(t=>t.scope.category_ids?.includes(id)).length}）</option>)}
      </select>
    </label>}
    {!disputes&&<RoundBar ctx={ctx} reset={reset} useFile={continueWith}/>}
    {disputes&&ctx.error&&<small role="alert">{ctx.error}</small>}
    <div className={'q-term-count '+(at>=0?'q-detail-head':'row spread wrapRow')}>
      {at>=0&&<button type="button" className="quiet q-back-list" disabled={ctx.busy} onClick={()=>ctx.guard(closeDetail)}>
        <Mini name="back"/>{linked===undefined?'返回列表':'返回重点分歧'}
      </button>}
      {linked===undefined&&(at<0||!file||total<terms.length||!!result.skipped)&&<small>
        {at>=0&&total<terms.length?'筛选结果　':''}{total} / {focus?divergences.length:terms.length} 项{!file?' · 仅供参考':''}
        {!!result.skipped&&' · 未识别 '+result.skipped+' 项'}</small>}
      {at>=0&&(file?<ReviewProgress decided={ctx.decided} total={ctx.sheet.rows.length}/>:<span className="q-detail-source">{sourceLabel}</span>)}
      {at<0&&!disputes&&file&&!!terms.length&&<button className="quiet q-term-reference" disabled={ctx.locked} onClick={()=>select(file)}>选作任务参考词表<Mini name="arrow"/></button>}
      {choosing&&batch.controls}
    </div>
    {at<0&&!disputes&&file&&!!terms.length&&<small className="q-term-reference-note">只把路径加入提示词，不采用译名{ctx.decided&&!ctx.state?.published?'；有未另存决定，引用的是原文件':''}。</small>}
    <div ref={list} className={'q-term-list'+(focus?'':' q-pairs')+(at>=0?' q-inspect':'')} key={JSON.stringify([focus,filter,q,at>=0?'detail':current,ctx.filter])}>
      {focus?issues.slice(start,start+termPageSize).map((d,i)=>
        <Issue key={start+i} item={d} indices={groups.get(d)??[]} ctx={ctx} expanded={chosen===String(i)}
          toggle={()=>toggle(String(i))} inspect={follow}/>):<>
        <div className="q-term-heading">{choosing&&batch.all}<small>原词</small><small>译名</small></div>
        {(at>=0?[rows[at]]:visible).map(({t,r,vote},index)=>{
          const target=vote?wording(r,vote)||'待定':r.proposal??(file?'待定':'未译')
          const nextId=at>=0?rows[at+1]?.r.id:undefined
          const advance=at>=0?(informEnd?:boolean)=>{
            if(nextId){
              pick(nextId)
              const nextIdx=rows.findIndex(x=>x.r.id===nextId)
              if(nextIdx>=0)go(Math.floor(nextIdx/termPageSize))
            }else if(informEnd){
              ctx.setTailNote('已到本轮当前筛选末尾')
            }
          }:undefined
          return <div key={r.id} className={at>=0?'q-file-body':choosing?'q-term-selectable':undefined}>
            {choosing&&<label className="q-term-check" title={vote?'已有决定或提问':!batch.eligible(r)?'暂无可采用的译名':'勾选词条'}>
              <input type="checkbox" aria-label={'选择第 '+(start+index+1)+' 项 '+t.source}
                disabled={ctx.locked||!batch.eligible(r)} checked={batch.checked.has(r.id)&&batch.eligible(r)}
                onChange={e=>batch.toggle([r.id],e.target.checked)}/>
            </label>}
            <button className={'q-row-toggle'+reviewColor(vote)} disabled={ctx.busy} aria-expanded={chosen===r.id} onClick={()=>toggle(r.id)}>
              {at<0&&<small aria-hidden="true" className="q-term-number">{String(start+index+1).padStart(2,'0')}</small>}
              <span className="q-term-source" title={at<0?t.source:undefined}><ReviewSnippet text={t.source}/>{at<0&&r.source!==t.source&&<small> · {r.source}</small>}</span>
              <svg className="q-term-arrow" aria-hidden="true" width="24" height="16" viewBox="0 0 24 16" fill="none"
                stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2 8h19m-6-6 6 6-6 6"/></svg>
              <b className="q-term-target" title={at<0?target:undefined}><ReviewSnippet text={target}/></b>
              <span className="q-term-state">{vote&&<i>{vote.mode==='ask'?'待答':'已选'}</i>}<Mini name="arrow"/></span>
            </button>
            {chosen===r.id&&<><TermDetails term={t} row={r} ctx={ctx} onNext={nextId||ctx.autoNext&&sheet.profile!=='terms'?advance:undefined}/>
              {linked===undefined?<Move jumpLabel="跳至术语条目" busy={ctx.busy} guard={ctx.guard} at={at} total={total} go={move}/>:
                <button type="button" className="quiet q-issue-return" disabled={ctx.busy} onClick={()=>ctx.guard(closeDetail)}><Mini name="back"/>回到分歧</button>}</>}
          </div>
        })}
      </>}
      {!total&&<small>{category&&!terms.some(t=>t.scope.category_ids?.includes(category))?
        '这个领域暂未收录词条，可切换至其他领域。':'没有匹配的'+(focus?'分歧':'词条')+'。'}</small>}
    </div>
    {at<0&&<Pager label={focus?'重点分歧页码':'术语表页码'} total={total} pageSize={termPageSize}
      index={current} disabled={ctx.locked} go={p=>{go(p);pick('')}}/>}
  </>
}

export function Lexicon({library:l,select,archive,initial,domain,extract,continueWith}:Context&{
  continueWith:Context['select'],
  initial?:Material,domain:Domain,extract:(file:Material|undefined,domain:Domain)=>void}){
  const files=l.items.filter(v=>v.group==='terms')
  const [key,choose]=useState(initial?.key??'')
  const [loaded,mark]=useState('')
  const [result,set]=useState<ReturnType<typeof vocabulary>>(),[error,warn]=useState(''),[report,show]=useState('')
  const current=key||preferredTerms(files)?.key||domain
  const file=files.find(v=>v.key===current)
  const builtin=Object.hasOwn(domains,current)
  // Switching to a module changes the reference side of the comparison only.
  const [bookKey,rememberBook]=useState(initial?.key)
  const partner=builtin?(bookKey?files.find(f=>f.key===bookKey):preferredTerms(files)):file
  useEffect(()=>{
    mark('');set(undefined);warn('');show('')
    if(l.loading)return
    if(!file&&!builtin){warn('词表已变化，请重新选择。');return}
    const ctl=new AbortController()
    l.text(file??current as Domain,ctl.signal).then(s=>{
      if(ctl.signal.aborted)return
      mark(current)
      try{set(vocabulary(s,file?.name??'glossary.locked.json',builtin))}
      catch{
        if(file&&s.trim())show(s)
        else warn('没有找到可阅读的词条。请切换词表来源。')
      }
    }).catch(e=>{if(!ctl.signal.aborted)warn(message(e))})
    return ()=>ctl.abort()
  },[l.text,l.loading,current])
  const groups=[
    {label:'本项目术语表',items:files.filter(f=>!f.path.includes('/会话稿/'))},
    {label:'会话稿',items:files.filter(f=>f.path.includes('/会话稿/'))},
  ]
  return <div className="stack q-lexicon q-glossary">
    <style>{lexiconStyles}</style>
    <label className="q-term-file">词表来源<select disabled={l.editing} aria-label="词表来源" onChange={e=>{
      if(file)rememberBook(file.key)
      choose(e.target.value)
    }} value={current}>
      {!builtin&&!file&&<option value={current} disabled>文件已变化，请重新选择</option>}
      {groups.map(group=>!!group.items.length&&<optgroup label={group.label} key={group.label}>
        {group.items.map(v=><option value={v.key} key={v.key}>{group.label==='会话稿'?v.path.split('/会话稿/').at(-1):shortName(v)}</option>)}
      </optgroup>)}
      <optgroup label="内置参考">
        {Object.entries(domains).map(([id,name])=><option key={id} value={id}>{name} · 内置参考</option>)}
      </optgroup>
    </select></label>
    {error&&<small role="alert">{error}</small>}
    {key&&!builtin&&!file&&<button className="quiet" onClick={()=>choose('')}>查看最新词表</button>}
    {!error&&!report&&!result&&<small>正在读取词表…</small>}
    {loaded===current&&report&&<div className="q-file-body"><small>{file&&/\.(md|txt)$/i.test(file.name)?'原文预览':'原文件预览 · 未识别到词条'}</small><pre>{report}</pre></div>}
    {!l.loading&&loaded===current&&result&&(result.terms.length||result.divergences.length?
      <Contents key={'terms-'+current} {...{result,file,select,continueWith}} domain={builtin?current as Domain:domain} library={l} open={item=>choose(item.key)}/>:
      <div className="q-empty"><b>这份词表暂无条目</b><small>可以切换词表来源，或先与模组比对并提取术语。</small></div>)}
    <div className="q-lexicon-footer">
      {file&&<FileActions key={file.key} item={file} library={l}/>}
      {builtin&&bookKey&&!partner&&<small role="alert">本书词表已变化，请重新选择后比对。</small>}
      <div className="flow-actions"><button disabled={l.editing||l.loading||loaded!==current||!!error||!!bookKey&&builtin&&!partner}
        onClick={()=>extract(partner,builtin?current as Domain:domain)}>与模组比对并提取术语</button>{archive}</div>
    </div>
  </div>
}
