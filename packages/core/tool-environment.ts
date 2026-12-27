import {createHash,randomUUID} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync,writeFileSync,unlinkSync} from 'node:fs'
import {dirname,isAbsolute,join} from 'node:path'
import {ensure,WorkbenchError} from '../contracts/index.ts'
import {toolRequest,localMineruBase,type LocalTool,type ToolsSnapshot} from '../contracts/tools.ts'
import {asVariables,discoverTools,keysFor,toolKeys,variables} from './tool-discovery.ts'

const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
type Values=Record<string,string>
function readSettings(file?:string):Values {
  if (!file || !existsSync(file)) return {}
  const meta=lstatSync(file)
  if (!meta.isFile() || meta.nlink!==1 || meta.size>32768) throw Error()
  const data=JSON.parse(readFileSync(file,'utf8'))
  if (data.version!==1 || !data.variables || Array.isArray(data.variables) || typeof data.variables!=='object' ||
    Object.keys(data.variables).some(k=>!toolKeys.includes(k) || typeof data.variables[k]!=='string')) throw Error()
  return data.variables
}

function setTool(values:Values,id:LocalTool,option:Values){
  for(const key of keysFor(id)){
    delete values[key]
    if(option[key])values[key]=option[key]
  }
}

/** Host-private tool environment. No setx, global process mutation or credential import. */
export class ToolEnvironment {
  private env:NodeJS.ProcessEnv
  private file?:string
  private address?:string
  private selected=new Map<LocalTool,Values>()
  private current?:Values

  constructor(env=process.env,folder=env.WORKBENCH_TOOLS_DIR) {
    this.env=env
    if (folder && isAbsolute(folder)) this.file=join(folder,'tool-environment.json')
  }

  // Native DSH knows its data root at plugin startup. Launcher overrides win.
  useDefaultFolder(folder:string) {
    if (!this.file && isAbsolute(folder)) this.file=join(folder,'tool-environment.json')
  }

  private snapshot():ToolsSnapshot {
    let settings:Values={}
    let invalid=false
    try {settings=readSettings(this.file)} catch {invalid=true}
    const savedSettings={...settings}
    const overrides:Values={}
    for(const [id,option] of this.selected){
      if(!Object.keys(option).length)setTool(savedSettings,id,{})
      Object.assign(overrides,option)
    }
    const items=discoverTools(this.env,savedSettings,this.address,overrides)
    const values=asVariables(items)
    const explicit=this.env[variables.api]
    const conflict=(this.address!==undefined && !!explicit && localMineruBase(explicit)!==(this.address||undefined)) ||
      Object.keys(overrides).some(key=>this.env[key]&&this.env[key]!==overrides[key])
    const saved=!!this.file && existsSync(this.file) && !invalid &&
      Object.entries(settings).every(([key,value])=>value===(values[key]??'')) &&
      [...this.selected].every(([id,option])=>Object.keys(option).length
        ? keysFor(id).every(k=>values[k]===settings[k])
        : keysFor(id).every(k=>!Object.hasOwn(settings,k))) &&
      (this.address===undefined||this.address===(settings[variables.api]??''))
    const revision=hash(JSON.stringify([items,settings,invalid,this.address,overrides]))
    this.current=values
    return {items,revision,saved,wereadConfigured:!!this.env.WEREAD_API_KEY?.trim(),canSave:!!this.file && !invalid,
      notice:invalid?'本地配置损坏或格式不兼容，已忽略。请先检查 tool-environment.json。':
        conflict?'本次使用新设置。下次启动时已有的插件环境变量优先。':undefined}
  }

  values(){
    if (!this.current) this.snapshot()
    return {...this.current}
  }

  checkProfile(engine:string,profile:string){
    const id=engine==='paddleocr'?'paddle':engine==='tesseract'?'tesseract':undefined
    ensure(id&&this.values()[keysFor(id)[2]]===profile,'OCR_SETUP','本机识别模型或语言已变化，请刷新识别器后重新选择。')
  }

  private save(change:(values:Values)=>void){
    ensure(this.file,'SETUP','当前无法保存工具环境，请检查工作台的本地设置。')
    const tmp=this.file+'.'+randomUUID()
    try {
      const values=readSettings(this.file)
      change(values)
      const text=JSON.stringify({version:1,variables:values},null,2)+'\n'
      if(Buffer.byteLength(text)>32768)throw Error()
      mkdirSync(dirname(this.file),{recursive:true})
      writeFileSync(tmp,text,{flag:'wx',mode:0o600})
      try {renameSync(tmp,this.file)} catch (error) {unlinkSync(tmp);throw error}
    } catch {throw new WorkbenchError('STORAGE','工具配置写入失败，请检查工作台本地目录。')}
  }

  dispatch(input:unknown):ToolsSnapshot {
    const req=toolRequest.parse(input)
    const prior=this.snapshot()
    if (req.command==='scan') return prior
    ensure(req.revision===prior.revision,'CHANGED','工具配置已变化，请重新扫描后确认。')
    if(req.remember)ensure(prior.canSave,'SETUP','当前无法保存工具环境，请检查工作台的本地设置。')
    if(req.command==='select'){
      const item=prior.items.find(t=>t.id===req.id)
      const option:Values={}
      if(req.pick!=='auto'){
        const choice=item?.choices?.[req.pick]
        ensure(item&&choice,'INVALID_INPUT','请重新扫描并选择已发现的配置。')
        Object.assign(option,asVariables([{...item,value:choice.value,index:req.pick}]))
      }
      if(req.remember)this.save(values=>setTool(values,req.id,option))
      this.selected.set(req.id,option)
    }else{
      const address=req.address===''?'':localMineruBase(req.address)
      ensure(address!==undefined,'INVALID_INPUT','请输入本机 HTTP 地址和 1024 到 65535 之间的端口。')
      if(req.remember)this.save(values=>{
        // Preserve the original save-detected-tools behavior, without persisting another tool's session override.
        const defaults=asVariables(discoverTools(this.env,values))
        for(const [key,value] of Object.entries(defaults)){
          if(!Object.hasOwn(values,key)&&![...this.selected.keys()].some(id=>keysFor(id).includes(key)))values[key]=value
        }
        if(address || this.env.MINERU_API_URL || this.env.MINERU_API_BASE || this.env[variables.api] || values[variables.api])
          values[variables.api]=address
      })
      this.address=address
    }
    return this.snapshot()
  }
}
export const tools=new ToolEnvironment()
