const splitter=new Intl.Segmenter('zh',{granularity:'grapheme'})
export const graphemes=(s:string)=>Array.from(splitter.segment(s),x=>x.segment)

export function difference(before: string, after: string) {
  return changedMiddle(graphemes(before),graphemes(after))
}

function changedMiddle(a:string[],b:string[]) {
  let start = 0, end = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  while (end < Math.min(a.length, b.length) - start && a.at(-end-1) === b.at(-end-1)) end++
  return {same:a.slice(0,start).join(''), removed:a.slice(start,a.length-end).join(''),
    inserted:b.slice(start,b.length-end).join(''), tail:a.slice(a.length-end).join('')}
}

type Chunk = {kind:'equal'|'add'|'remove',text:string}
/**
 * Myers' shortest edit script for long passages with sparse edits.
 * At cost d, slot j is the furthest x after j deletions and d-j insertions.
 * Cap the saved frontiers (under 300 KiB) for completely different passages.
 */
function longEdits(a:string[],b:string[]):Chunk[]|undefined {
  const budget=384
  if(Math.abs(a.length-b.length)>budget)return
  const trace:Int32Array[]=[]
  const inserted=(prev:Int32Array,j:number)=>j===0||j<prev.length&&prev[j-1]<prev[j]
  for(let d=0;d<=budget;d++){
    const prev=trace[d-1], next=new Int32Array(d+1)
    for(let j=0;j<=d;j++){
      let x=d===0?0:inserted(prev,j)?prev[j]:prev[j-1]+1
      let y=x-2*j+d
      while(x<a.length&&y<b.length&&a[x]===b[y]){x++;y++}
      next[j]=x
      if(x!==a.length||y!==b.length)continue
      const reversed:Chunk[]=[]
      let slot=j
      for(let cost=d;cost>0;cost--){
        const v=trace[cost-1],add=inserted(v,slot)
        if(!add)slot--
        const left=v[slot],right=left-2*slot+cost-1
        const sameFrom=add?left:left+1
        if(x>sameFrom)reversed.push({kind:'equal',text:a.slice(sameFrom,x).join('')})
        reversed.push(add?{kind:'add',text:b[right]}:{kind:'remove',text:a[left]})
        x=left
      }
      if(x)reversed.push({kind:'equal',text:a.slice(0,x).join('')})
      return reversed.reverse()
    }
    trace.push(next)
  }
}

/** LCS for short passages. Retain whole graphemes, even in the large rewrite fallback. */
export function compare(before:string,after:string,units=graphemes):Chunk[] {
  if(before===after) return [{kind:'equal',text:before}]
  const a = units(before), b = units(after)
  const out:Chunk[] = []
  function append(kind:Chunk['kind'],text:string) {
    if(!text) return
    const prev = out.at(-1)
    if(prev?.kind===kind) prev.text+=text
    else out.push({kind,text})
  }
  const width = b.length+1
  if ((a.length+1)*width > 500000) {
    const script=longEdits(a,b)
    if(script){
      for(const c of script)append(c.kind,c.text)
      return out
    }
    const {same,removed,inserted,tail} = changedMiddle(a,b)
    append('equal',same)
    append('remove',removed)
    append('add',inserted)
    append('equal',tail)
    return out
  }
  const lcs = new Uint16Array((a.length+1)*width)
  for(let i=a.length-1;i>=0;i--) for(let j=b.length-1;j>=0;j--){
    const n=i*width+j
    lcs[n]=a[i]===b[j]?1+lcs[n+width+1]:Math.max(lcs[n+1],lcs[n+width])
  }
  let i=0, j=0
  while(i<a.length || j<b.length){
    const n=i*width+j
    if(i<a.length && a[i]===b[j]) {append('equal',a[i++]);j++}
    else if(j===b.length || (i<a.length && lcs[n+width]>=lcs[n+1])) append('remove',a[i++])
    else append('add',b[j++])
  }
  return out
}

export function highlight(value: string, ranges: Array<{start:number,end:number}>) {
  const points = [...new Set([0,...ranges.flatMap(r => [r.start,r.end]), [...value].length])].sort((a,b) => a-b)
  const chars = [...value]
  const parts: {value:string, marked:boolean}[] = []
  points.slice(0,-1).forEach((start,i) => {
    const marked = ranges.some(range => range.start <= start && range.end > start)
    const part = chars.slice(start,points[i+1]).join('')
    const last = parts.at(-1)
    if (last && last.marked === marked) last.value += part
    else parts.push({value:part, marked})
  })
  return parts
}

const errors: Record<string,string> = {
  INVALID_EVIDENCE:'审校引文与原文不符，整批结果未写入。',INVALID_VERDICT:'审校结论与实际差异不符，已拒收。',
  INVALID_FEEDBACK:'反馈有遗漏或越界，整批结果未写入。',
  INVALID_RESULT:'模型返回的格式无效。请核对任务计划后重试。',
  UNKNOWN_ID:'结果包含范围外的段落。', DUPLICATE_ID:'结果包含重复的段落。',
  MISSING_ID:'结果缺少段落，未写入。', MISSING_REASON:'校润结果缺少修改理由。',
  PROTECTED_TOKEN:'链接、数字或保护标记被改动，已拒收。', AUTH:'模型鉴权失败，请检查本机配置。',
  RATE_LIMIT:'模型请求受限，请稍后重试。', TIMEOUT:'模型请求超时，外部计费状态未知。',
  MISSING_CREDENTIAL:'本机没有可用的模型凭据。', INVALID_CREDENTIAL:'本机模型凭据无效。',
  NO_ADAPTER:'DSH 找不到模型服务。', MAX_TOKENS:'模型返回被截断，请缩小范围。',
  NETWORK:'网络连接失败。', INCOMPLETE:'响应没有正常结束，未接收结果。',
  TOOL_CALL:'模型请求执行工具，已拒绝。', EXTERNAL_STATE_UNKNOWN:'宿主中断，外部状态未知。已核对本地回执，未自动重试。',
}
export const jobNotice = (error:string) => errors[error] ?? '任务未完成。请检查宿主、模型配置或网络。'
export const states = {
  running:'执行中', cancelling:'等待取消', cancelled:'已取消', interrupted:'已中断',
  failed:'执行失败', partial:'有冲突', succeeded:'已完成',
  empty:'待翻译', draft:'工作稿', reviewed:'已审核', stale:'需复核',
  proposed:'待审', rejected:'已拒绝', approved:'已批准', applied:'已应用',
}
