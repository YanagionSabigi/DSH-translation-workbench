import {ensure,WorkbenchError} from '../../contracts/index.ts'
import {paperId,paperRequest,type PaperId,type PaperState} from '../../contracts/paper.ts'
import {downloadPaper,type PaperFiles,type Getter} from './paper-download.ts'
import type {EditionStore} from './store.ts'
import type {EditionTransfers} from './transfers.ts'

type Pending={id:string,binding:string,ref:PaperId,controller:AbortController,expires:NodeJS.Timeout,
  state:PaperState['state'],result?:PaperFiles,error?:WorkbenchError}

// Keep at most one bounded download in memory in this workspace. The final save is
// a separate, synchronous owner request, so a detached tab cannot write a project.
export class Papers{
  private current?:Pending
  private store:EditionStore
  private transfers:EditionTransfers
  private get?:Getter
  constructor(store:EditionStore,transfers:EditionTransfers,get?:Getter){
    this.store=store
    this.transfers=transfers
    this.get=get
  }
  get busy(){return !!this.current}
  close(){
    const previous=this.current
    if(!previous)return
    clearTimeout(previous.expires)
    previous.controller.abort()
    this.current=undefined
  }
  private start(id:string,ref:PaperId,binding:string){
    const controller=new AbortController()
    const pending:Pending={id,ref,binding,controller,state:'metadata',
      expires:setTimeout(()=>{if(this.current===pending)this.close()},180_000).unref()}
    this.current=pending
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(120_000)])
    void downloadPaper(ref,signal,state=>{pending.state=state},this.get).then(result=>{
      if(this.current!==pending)return
      pending.result=result
      pending.state='ready'
    },error=>{
      if(this.current!==pending)return
      pending.error=error instanceof WorkbenchError?error:new WorkbenchError('PAPER','下载失败，请稍后重试。')
    })
    return pending
  }
  dispatch(raw:unknown,binding:string):PaperState{
    ensure(typeof binding==='string'&&binding,'SESSION','请重新确认当前会话。')
    const req=paperRequest.parse(raw)
    const {id,command}=req
    const ref=req.command==='begin'?paperId(req.identifier):undefined
    const matches=(input?:PaperId)=>input&&(!ref||input.kind===ref.kind&&input.code===ref.code)
    const prior=this.store.read(id)
    if(prior){
      ensure(matches(prior.paper),'REUSED','这个任务号已绑定其他文件。')
      return {state:'saved'}
    }
    let current=this.current
    if(current?.id===id)ensure(current.binding===binding,'SESSION','请回到发起下载的会话继续。')
    if(command==='cancel'){
      if(current?.id===id)this.close()
      return {state:'cancelled'}
    }
    if(command==='begin'&&ref){
      if(current?.error&&current.id!==id){this.close();current=undefined}
      ensure(!current||current.id===id,'BUSY','当前项目区已有一篇论文正在导入，请稍后重试。')
      current??=this.start(id,ref,binding)
      ensure(matches(current.ref),'REUSED','这个任务号已绑定另一篇论文。')
    }
    ensure(current?.id===id,'PAPER_EXPIRED','下载任务已取消或过期，请重新导入。')
    if(current.error){this.close();throw current.error}
    if(command==='save'){
      ensure(current.result,'PAPER_WAIT','论文下载尚未完成。')
      this.transfers.paper(id,current.ref,current.result)
      this.close()
      return {state:'saved'}
    }
    return {state:current.state}
  }
}
