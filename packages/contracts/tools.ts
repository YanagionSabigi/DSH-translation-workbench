import {z} from 'zod'

const type=z.literal('tools.v1')
// Only base URLs of a local HTTP server, never a user-supplied path, credential or proxy.
const address=z.string().max(64).regex(/^http:\/\/(?:localhost|127\.0\.0\.1):[1-9]\d{0,4}(?:\/v1)?\/?$/i)
export function localMineruBase(value:string) {
  const parsed=address.safeParse(value.trim())
  if (!parsed.success) return
  const port=Number(parsed.data.split(':')[2].split('/')[0])
  if (port>=1024 && port<=65535) return 'http://127.0.0.1:'+port
}
const tool=z.enum(['mineru','paddle','tesseract','tex','python','acrobat','zotero'])
const revision=z.string().regex(/^[0-9a-f]{64}$/)
export type LocalTool=z.infer<typeof tool>
export const toolRequest=z.discriminatedUnion('command',[
  z.strictObject({type,command:z.literal('scan')}),
  z.strictObject({type,command:z.literal('configure'),address:z.union([address,z.literal('')]),
    revision,remember:z.boolean()}),
  // Select only an entry from the exact discovery snapshot shown to the owner.
  z.strictObject({type,command:z.literal('select'),id:tool,pick:z.union([z.literal('auto'),z.int().min(0).max(127)]),
    revision,remember:z.boolean()}),
])
export type ToolRequest=z.infer<typeof toolRequest>
export type ToolCandidate={value:string,data?:string,profile?:string}
export type ToolChoice={id:LocalTool|'api',name:string,choices?:ToolCandidate[],index?:number,
  state:'available'|'configured'|'missing'|'invalid',note:string,variable:string,value?:string,
  issue?:'runtime'|'models'|'languages'}
export type ToolsSnapshot={wereadConfigured?:boolean,items:ToolChoice[],saved:boolean,canSave:boolean,revision:string,notice?:string}
type Action<T>=T extends unknown?Omit<T,'type'>:never
export type ToolClient=(command:Action<ToolRequest>)=>Promise<ToolsSnapshot>
