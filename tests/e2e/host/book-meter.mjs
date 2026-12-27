// Test-only preload for a fresh DSH process. No secret or request payload is logged.
// All provider POSTs, including retries, consume the same on-disk allowance.
import {appendFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

const live=process.env.FLOW_PROBE==='capped-live'
const cutoff=!live&&process.env.FLOW_PROBE_CUTOFF==='1'
const file=join(process.cwd(),'requests.jsonl')
if(!/[/\\]e2e[/\\]skill-[a-f0-9-]{36}[/\\]sandbox$/.test(process.cwd())||
    !['offline','capped-live'].includes(process.env.FLOW_PROBE))throw Error('Test directory required')

function stream(name,input,finish='tool_use'){
  const id='tool_'+randomUUID()
  const data=[
    {type:'message_start',message:{id:'msg_'+randomUUID(),type:'message',role:'assistant',
      content:[],model:'deepseek-flash',stop_reason:null,stop_sequence:null,usage:{input_tokens:100,output_tokens:0}}},
    {type:'content_block_start',index:0,content_block:{type:'tool_use',name,id,input:{}}},
    {type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:JSON.stringify(input)}},
    {type:'content_block_stop',index:0},
    {type:'message_delta',delta:{stop_reason:finish,stop_sequence:null},usage:{output_tokens:45}},
    {type:'message_stop'}
  ]
  return new Response(data.map(v=>'event: '+v.type+'\ndata: '+JSON.stringify(v)+'\n\n').join(''),
    {headers:{'content-type':'text/event-stream'}})
}

const send=globalThis.fetch
globalThis.fetch=async (url,init={})=>{
  const address=new URL(typeof url==='string'||url instanceof URL?url:url.url)
  if(['127.0.0.1','localhost','[::1]'].includes(address.hostname))return send(url,init)
  if(address.href!=='https://api.deepseek.com/anthropic/v1/messages'||init.method!=='POST')
    throw new Error('External access outside of probe denied')
  // DSH adds the current working directory as required runtime metadata.
  // Redact only the synthetic profile's exact path before test egress.
  const cwd=join(process.cwd(),'deepseek-harness','default-workspace')
  const path=JSON.stringify(JSON.stringify(cwd)).slice(1,-1)
  const payload=init.body.replaceAll(path,'[isolated-workspace]')
  const body=JSON.parse(payload)
  const calls=readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))
  const session=init.headers['x-deepseek-harness-session-id']
  const role=JSON.stringify(body.system).match(/workbench\/(extract|translate|layout)\b/)?.[1]
  const names=(body.tools??[]).map(t=>t.name).sort()
  const toolResults=body.messages.flatMap(m=>m.content).filter(c=>c.type==='tool_result')
  const current=calls.filter(c=>c.session===session)
  const results=toolResults.flatMap(t=>t.content)
  const textOnly=results.every(c=>c.type==='text'&&typeof c.text==='string')
  const skill=results.some(c=>{
    if(typeof c?.text!=='string')return false
    try{
      const d=JSON.parse(c.text)
      return d.skill===(role==='layout'?'pdf-to-epub':'ainiee-translate')&&
        typeof d.instructions==='string'&&d.instructions.length>100&&
        (role==='layout'?d.material.samples.some(row=>row.text.includes('望远镜')):
          d.material.segments.some(row=>row.source_text.includes('telescope')))
    }catch{return false}
  })
  const visible=JSON.stringify([body.system,body.messages,body.tools])
  const scoped=!/\.codex|[A-Za-z]:[\\/]+Users[\\/]+|OUTSIDE_WORKBENCH_SENTINEL|\.local[\\/]+e2e/iu.test(visible)
  const valid=scoped&&textOnly&&(!results.length||skill)&&!!session&&!!role&&names.join()==='lookup_book,read_book_skill,submit_book'&&
    !calls.some(c=>c.session===session&&c.role!==role||c.session!==session&&c.role===role&&!(cutoff&&role==='translate'))&&
    (role==='extract'||!visible.includes('the path was'))&&
    visible.includes('Orchard Light')
  const trace={session,role,names,valid,live,scoped,skill,textOnly,maxTokens:body.max_tokens,step:current.length+1,toolResults:toolResults.length,
    errors:toolResults.filter(c=>c.is_error).length,
    ...!live&&!scoped?{matches:[body.system,...body.messages,body.tools].map(chunk=>{
      const text=JSON.stringify(chunk)
      return {path:/\.codex/iu.test(text),outside:text.includes('OUTSIDE_WORKBENCH_SENTINEL'),book:text.includes('Orchard Light')}
    })}:{}}
  if(calls.length>=12||!current.length&&new Set(calls.map(c=>c.session)).size>=(cutoff?5:3))
    throw Error('Model request or session budget exhausted')
  appendFileSync(file,JSON.stringify(trace)+'\n')
  if(!valid)return new Response('Unexpected model request blocked',{status:400})
  if(!live&&role==='extract'&&results.length&&process.env.FLOW_PROBE_REJECT==='1')
    return new Response(JSON.stringify({type:'error',error:{type:'invalid_request_error',message:'Rejected test request'}}),{status:422,headers:{'Content-Type':'application/json'}})
  if(live)return send(url,{...init,body:payload,redirect:'error'})
  if(!toolResults.length)return stream('read_book_skill',{})
  if(role==='extract')return stream('submit_book',{items:[{source:'telescope',target:'望远镜',kind:'term'}]})
  if(role==='layout')return stream('submit_book',{reason:'果园散文采用清爽的宋体排版。',marks:[],
    layout:{font:'song',size:11,leading:1.6,indent:true,palette:'lake',quote:'rule'}})
  if(cutoff){
    const rows=JSON.parse(results[0].text).material.segments
    if(rows.length===2)return stream('submit_book',{items:[{text_index:1,translated_text:'截断候选，须丢弃。'}]},'max_tokens')
    if(rows.length!==1)throw Error('Expected one residual paragraph')
    const translated_text=rows[0].source_text.startsWith('At dusk')?'米拉把望远镜放在果园门边。':'透过望远镜，她看见月亮升起。'
    return stream('submit_book',{items:[{text_index:1,translated_text}]})
  }
  if(toolResults.length===1)return stream('lookup_book',{index:2})
  if(toolResults.length===2)return stream('submit_book',{items:[{text_index:1,translated_text:'遗漏其他段，应得到修正提示'}]})
  return stream('submit_book',{items:['薄暮时分，米拉把望远镜架在果园门边。','透过望远镜，她看见一弯新月从梨树上方升起。']
    .map((translated_text,i)=>({text_index:i+1,translated_text}))})
}
