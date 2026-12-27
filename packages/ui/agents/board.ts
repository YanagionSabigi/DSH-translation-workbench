import {paperStyles} from './paper.ts'
import {suggestionOf} from '../../contracts/model.ts'
import {categories,labels,outcomes,type Operation} from '../../contracts/agents.ts'
import type {Annotation,Base,Job,Proposal,Segment,View} from '../../contracts/model.ts'
import type {ResultRow} from '../../contracts/index.ts'
import {compare,states} from '../reading.ts'

export const reviewStates={...states,keep:outcomes.keep,clarify:outcomes.clarify}
export type ReviewPart={base:Base,current:Segment,number:number,after:string,original:string,finding?:ResultRow}
export type ReviewItem={
  id:string,job:Job,proposal?:Proposal,notes:Annotation[],parts:ReviewPart[],reason:string,
  state:Proposal['status']|'keep'|'clarify',category:keyof typeof categories,manual:boolean,
}
export const reader=(n:Annotation)=>n.feedback?.reader??(n.author_id==='sample'?'样例读者':'本机批注')
export const location=(r:{parts:{number:number}[]})=>'第 '+r.parts.map(s=>s.number).join('、')+' 段'
export const selection=(n:Annotation)=>n.spans.map(x=>x.exact).join(' … ')

/** Always show the job's source text. Current text is a distinct comparison, never a new label on old evidence. */
export function board(p:View):ReviewItem[]{
  const results:ReviewItem[]=[]
  for(const job of p.jobs.slice().reverse()){
    if(job.plan.request.operation==='translate')continue
    const covered=new Set<string>()
    function part(base:Base,after:string,original:string):ReviewPart{
      const i=p.segments.findIndex(s=>s.segment_id===base.segment_id)
      return {base,current:p.segments[i],number:i+1,after,original,
        finding:job.findings?.find(f=>f.segment_id===base.segment_id)}
    }
    const notes=job.plan.notes??p.annotations.filter(a=>job.plan.annotation_ids.includes(a.annotation_id))
    const group:ReviewItem[]=[]
    for(const q of p.proposals.filter(q=>q.job_id===job.job_id)){
      const edit=p.decisions.find(d=>d.proposal_id===q.proposal_id&&d.action==='edit')
      const parts=q.patches.map((patch,i)=>{
        covered.add(patch.entity_id)
        const base=job.plan.base.find(b=>b.segment_id===patch.entity_id)!
        return part(base,edit?.final_content[i]?.after??patch.after,patch.after)
      })
      group.push({id:q.proposal_id,job,proposal:q,notes:notes.filter(n=>q.annotation_ids.includes(n.annotation_id)),
        parts,reason:q.reason,state:q.status,manual:!!edit,category:parts[0].finding?.review?.category??'style'})
    }
    for(const f of job.findings??[]){
      if(covered.has(f.segment_id))continue
      const base=job.plan.base.find(b=>b.segment_id===f.segment_id)!
      const value=part(base,f.text,f.text)
      const conflict=job.conflicts.some(c=>c.base.segment_id===f.segment_id)||value.current?.version!==base.version
      const held=f.text!==base.target_text
      group.push({id:job.job_id+'-'+base.segment_id,job,parts:[value],manual:false,
        notes:notes.filter(a=>a.spans.some(x=>x.segment_id===base.segment_id)),
        category:f.review?.category??'other',
        reason:(held&&!conflict?'跨段反馈中另有待核实项，整组暂不生成提案。\n':'')+(f.reason??''),
        state:conflict?'stale':held||f.review?.outcome==='clarify'?'clarify':'keep'})
    }
    results.push(...group.sort((a,b)=>a.parts[0].number-b.parts[0].number))
  }
  return results
}

type TextLayer=Pick<Base,'version'|'source_version'|'target_version'|'source_text'|'target_text'|'segment_id'>
export type SheetMeta={name:string,project_revision:number}
export type SheetRow=Pick<ReviewItem,'id'|'manual'|'state'|'reason'|'category'>&{
  proposal:boolean,role:Operation,task:number,
  notes:{quote:string,body:string,reader:string,suggestion?:string,source:boolean}[],
  parts:(Pick<ReviewPart,'number'|'after'|'original'>&{base:TextLayer,current:TextLayer,quote?:string})[]
}
function forSheet(p:View,rows:ReviewItem[]):SheetRow[]{
  return rows.map(r=>({
    id:r.id,role:r.job.plan.request.operation,task:p.jobs.indexOf(r.job)+1,manual:r.manual,
    state:r.state,reason:r.reason,category:r.category,proposal:!!r.proposal,
    notes:r.notes.map(n=>({reader:reader(n),body:n.body,quote:selection(n),source:n.spans[0].text_layer==='source',
      suggestion:suggestionOf(n)})),
    parts:r.parts.map(s=>({...s,quote:s.finding?.review?.source_quote})),
  }))
}
export function reviewPage(p:View,rows:ReviewItem[]){
  return sheetPage(p,forSheet(p,rows))
}
export function reviewPackage(p:View,rows:ReviewItem[],packageId?:string){
  return sheetPackage(p,forSheet(p,rows),packageId)
}

const block=(id:string,text:string)=>({type:'text' as const,id,text})
export function sheetPackage(p:SheetMeta,rows:SheetRow[],packageId='dsh-'+crypto.randomUUID()){
  const roles=[...new Set(rows.map(r=>r.role))]
  return {schema_version:'1',review_profile:'reading',package_id:packageId,title:p.name+' · 审校表',base_commit:null,
    groups:roles.map(id=>({id,title:labels[id]})),facets:[],assets:[],
    items:rows.map(r=>{
      const evidence=[
        ...r.parts.map(s=>block('source-'+s.number,s.base.source_text)),
        ...r.parts.filter(s=>s.quote).map(s=>block('hint-'+s.number,'原文提示　'+s.quote!)),
        ...r.parts.filter(s=>s.current.source_text!==s.base.source_text).map(s=>block('current-source-'+s.number,'当前原文　'+s.current.source_text)),
      ]
      if(r.notes.length){
        evidence.push(block('excerpt',r.notes.map(n=>n.quote).join('\n\n')))
        r.notes.forEach((a,i)=>evidence.push(block('thought-'+(i+1),a.reader+'\n'+a.body+
          (a.suggestion?'\n建议文字　'+a.suggestion:''))))
      }
      const propose=r.proposal&&!['stale','rejected'].includes(r.state)
      const chunks=(fn:(part:SheetRow['parts'][number])=>string)=>r.parts.map(s=>block('p-'+s.number,fn(s)))
      return {id:r.id,target_id:r.parts.length===1?r.parts[0].base.segment_id:'group-'+r.parts.map(s=>s.number).join('-'),
        location:location(r),group_id:r.role,facets:{},requires_human:true,
        before:chunks(s=>s.base.target_text),baseline:chunks(s=>s.current.target_text),
        proposal:propose?chunks(s=>s.after):null,evidence,rationale:r.reason,
        context:reviewStates[r.state]+' · '+categories[r.category]+' · '+(r.manual?'人工定稿':'工作台试用')}
    })}
}

export const escapeHtml=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;')

export function sheetPage(p:SheetMeta,rows:SheetRow[]){
  const esc=escapeHtml
  const nav=rows.map((r,i)=>'<a href="#item-'+(i+1)+'">'+(i+1)+' · '+location(r)+' · '+reviewStates[r.state]+'</a>').join('')
  const sections=rows.map((r,i)=>{
    const notes=r.notes.map(n=>{
      const suggest=n.suggestion
      return '<div class="pair notes"><div><h3>阅读选区 · '+(n.source?'原文':'译文')+
        '</h3><p>'+esc(n.quote)+'</p></div><div><h3>阅读想法 · '+esc(n.reader)+'</h3><p>'+esc(n.body)+
        (suggest?'\n建议替换为　'+esc(suggest):'')+'</p></div></div>'
    }).join('')
    const body=r.parts.map(s=>{
      const diff=compare(s.base.target_text,s.after)
      const left=diff.map(x=>x.kind==='remove'?'<del>'+esc(x.text)+'</del>':x.kind==='equal'?esc(x.text):'').join('')
      const right=diff.map(x=>x.kind==='add'?'<ins>'+esc(x.text)+'</ins>':x.kind==='equal'?esc(x.text):'').join('')
      const hint=s.quote
      const source=hint?s.base.source_text.split(hint).map(esc).join('<mark>'+esc(hint)+'</mark>'):esc(s.base.source_text)
      const after=r.manual?'修改后 · 人工定稿':!r.proposal?'返回文字 · 未成提案':'修改后 · 建议'
      const changes=s.after===s.base.target_text?
        '<div class="plain"><h3>现译 · 无改动 · v'+s.base.target_version+'</h3><p>'+left+'</p></div>':
        '<div class="pair change"><div><h3>修改前 · 译稿 v'+s.base.target_version+'</h3><p>'+left+'</p></div>'+
        '<div><h3>'+after+'</h3><p>'+right+'</p></div></div>'
      return '<div class="source"><h3>原文提示 · 第 '+s.number+' 段 · v'+s.base.source_version+'</h3>'+
        '<p lang="en">'+source+'</p>'+
        (s.current.source_version!==s.base.source_version?'<h3 class="current">当前原文 · v'+s.current.source_version+'</h3><p>'+esc(s.current.source_text)+'</p>':'')+
        '</div>'+changes+(s.original!==s.after?'<h3 class="current">原提案</h3><p>'+esc(s.original)+'</p>':'')+
        (s.current.version!==s.base.version?'<h3 class="current">当前译稿 · v'+s.current.target_version+'</h3><p>'+esc(s.current.target_text)+'</p>':'')
    }).join('')
    const flag=r.state==='clarify'||r.state==='stale'?' class="warn"':''
    return '<article id="item-'+(i+1)+'"><div class="meta"><div><small>'+labels[r.role]+
      '　/　'+categories[r.category]+'　/　第 '+(r.task)+' 次任务</small><h2>'+location(r)+'</h2></div>'+
      '<b'+flag+'>'+reviewStates[r.state]+'</b></div>'+notes+body+'<h3 class="why">审校理由</h3><p>'+esc(r.reason)+'</p></article>'
  }).join('')
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\'">'+
    '<title>'+esc(p.name)+' · 审校表</title><style>'+paperStyles+'</style></head><body>'+
    '<header id="top"><div class="top"><b>DSH　/　双语审校表</b><span>项目 v'+p.project_revision+'　·　'+rows.length+' 项　·　只读副本</span></div>'+
    '<h1>'+esc(p.name)+'</h1><div><small>对照原文与建议。审核和应用请返回工作台。</small>'+
    '<small><del>删除</del>　<ins>增加</ins>　<mark>原文依据</mark></small></div><nav aria-label="审校目录">'+nav+'</nav></header>'+
    '<main>'+sections+'</main><footer>本文件包含原译文和阅读意见。<a href="#top">返回目录</a></footer></body></html>'
}
