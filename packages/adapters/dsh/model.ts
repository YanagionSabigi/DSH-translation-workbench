import {sample} from '../../core/review-sample.ts'
import {isAudit} from '../../contracts/agents.ts'
import {reviewFixture} from './review-fixture.ts'
import {formatter} from '../../core/rules/format.ts'
import {WorkbenchError, ensure} from '../../contracts/index.ts'
import type {Plan} from '../../contracts/model.ts'
import mock from '../../../tests/fixtures/mock-result.json' with {type:'json'}

export type Model = (plan: Plan, signal: AbortSignal) => Promise<unknown>
type Chunk = {type: string, text?: string, reason?: {kind: string, failure?: {code?: string}}}
export type DshStream = (request: {
  provider: string, model: string, system: string, signal: AbortSignal, tools: never[],
  messages: {role: 'user', content: {type: 'text', text: string}[]}[], maxTokens: number,
}) => AsyncIterable<Chunk>

/** Official one-shot API. No chat transcript, agent tools, paths or review commands. */
export function createModel(stream: DshStream): (plan:Pick<Plan,'model_id'|'prompt'|'system'>&{provider?:string},signal:AbortSignal)=>Promise<unknown> {
  return async (plan, signal) => {
    const chunks = stream({provider:plan.provider??'deepseek-official', model:plan.model_id, system:plan.system,
      messages:[{role:'user', content:[{type:'text', text:plan.prompt}]}], tools:[], signal, maxTokens:6000})
    let text = '', ended = false
    for await (const chunk of chunks) {
      signal.throwIfAborted()
      ensure(!ended, 'INVALID_RESULT', '流结束后出现额外数据。')
      if (chunk.type === 'text-delta') {
        text += chunk.text ?? ''
        ensure(text.length <= 100000, 'INVALID_RESULT', '返回内容超出短任务上限。')
      }
      if (chunk.type !== 'finish') continue
      const reason = chunk.reason
      if (reason?.kind !== 'stop') {
        const code = reason?.kind === 'max-tokens' ? 'MAX_TOKENS' :
          reason?.kind === 'tool-calls' ? 'TOOL_CALL' : reason?.failure?.code ?? 'INCOMPLETE'
        const message=code==='ACCOUNT_SIGN_IN_REQUIRED'?'请先在当前 DSH 登录账户，再继续任务。':
          code==='MISSING_CREDENTIAL'?'请在 DSH 的模型设置中配置凭据，或选用已登录的账户模型。':
          code==='MAX_TOKENS'?'模型输出达到上限，本批未写入。':'模型未正常完成，请检查 DSH 的模型和连接。'
        throw new WorkbenchError(code,message)
      }
      ended = true
    }
    ensure(ended, 'INCOMPLETE', '模型连接已中断。')
    const trimmed = text.trim()
    const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
    try {return JSON.parse(fence?.[1] ?? trimmed)}
    catch {throw new WorkbenchError('INVALID_RESULT','返回内容不是完整的 JSON。')}
  }
}

/** Explicit demo only. Never a fallback from a failed model request. */
export const fixtureModel: Model = async plan => {
  const revision = plan.request.operation === 'propose_revision'
  const examples = [
    '群未必是交换群。1.25 是小数。此处以 https://example.org/a.b 为例，链接保持原样。',
    '受保护的表达式为 ⟦AT:math:m01⟧，其后是脚注标记 ⟦AT:footnote:n01⟧。',
    '这句话第一次出现。它一共出现两次。用 α 和 🙂 检查字符偏移量。',
    '这句话第二次出现。它一共出现两次。此处批注应留在本段，不能移到 P3。',
    '本段跨越插图标记 ⟦AT:figure:f01⟧。把图放在整段之后，不能将段落拆开。',
  ]
  const format=plan.request.rules&&formatter(plan.request.rules)
  return {items:plan.base.map(s => {
    if(isAudit(plan.request.operation))return reviewFixture(plan,s)
    const example=sample.segments.find(x=>x.segment_id===s.segment_id)
    if(example){
      ensure(example.source_text===s.source_text,'INVALID_SCOPE','样例原文已更改，不能套用预置结果。')
      const value=revision&&example.draft!==s.target_text?s.target_text:example.final
      return {segment_id:s.segment_id,text:format?format(value).text:value,reason:value===s.target_text?'本地演示保留当前文字。':example.why}
    }
    const n = mock.items.findIndex(row => row.segment_id === s.segment_id)
    ensure(n >= 0, 'UNKNOWN_ID', '没有对应的演示数据。')
    const item=revision ? {segment_id:s.segment_id,text:examples[n],reason:'演示提案，调整语序并保留原文的保护标记。'} : mock.items[n]
    return format?{...item,text:format(item.text).text}:item
  })}
}
