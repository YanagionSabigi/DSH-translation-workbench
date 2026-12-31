import {z} from 'zod'

const type=z.literal('update.v1')
export const updateRequest=z.union([
  z.strictObject({type,command:z.enum(['visit','status','check'])}),
  z.strictObject({type,command:z.literal('automatic'),enabled:z.boolean()}),
  z.strictObject({type,command:z.enum(['install','apply']),version:z.string().max(64)}),
])
export type UpdateRequest=z.infer<typeof updateRequest>
type Body<T>=T extends UpdateRequest?Omit<T,'type'>:never
export type UpdateAction=Body<UpdateRequest>
export type UpdateStatus={
  enabled:boolean
  phase:'idle'|'checking'|'current'|'available'|'downloading'|'deferred'|'prepared'|'installing'|'restart'|'installed'|'error'|'unavailable'
  latest?:string
  message?:string
}
export type UpdateClient=(action:UpdateAction)=>Promise<UpdateStatus>
