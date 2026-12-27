import {statSync,readFileSync} from 'node:fs'
import {delimiter,dirname,isAbsolute,join,basename} from 'node:path'
import {localMineruBase,type ToolChoice,type ToolCandidate,type LocalTool} from '../contracts/tools.ts'

export const variables={
  mineru:'DSH_TRANSLATION_MINERU_ROOT',api:'DSH_TRANSLATION_MINERU_API_URL',
  tex:'DSH_TRANSLATION_TEXLIVE_BIN',paddle:'DSH_TRANSLATION_PADDLEOCR_EXE',
  tesseract:'DSH_TRANSLATION_TESSERACT_EXE',python:'DSH_TRANSLATION_PDF_PYTHON',
  acrobat:'DSH_TRANSLATION_ACROBAT_EXE',zotero:'DSH_TRANSLATION_ZOTERO_EXE',
} as const
const resources={
  paddle:['DSH_TRANSLATION_PADDLEOCR_MODELS','DSH_TRANSLATION_PADDLEOCR_MODEL'],
  tesseract:['DSH_TRANSLATION_TESSDATA','DSH_TRANSLATION_TESSERACT_LANG'],
} as const
export function keysFor(id:ToolChoice['id']):string[]{
  return [variables[id],...((id==='paddle'||id==='tesseract')?resources[id]:[])]
}
export const toolKeys=Object.keys(variables).flatMap(id=>keysFor(id as ToolChoice['id']))
type Vars=Record<string,string|undefined>
function local(path:string) {
  return path.length<2048 && isAbsolute(path) && !/^(?:[\\/]{2})|[\u0000-\u001f"]/u.test(path)
}
function file(path:string) {
  try {return local(path) && !!statSync(path,{throwIfNoEntry:false})?.isFile()} catch {return false}
}
function directory(path:string) {
  try {return local(path) && !!statSync(path,{throwIfNoEntry:false})?.isDirectory()} catch {return false}
}
export const cliReady=(dir:string)=>{
  if(!local(dir))return false
  const bin=join(dir,'.venv','Scripts')
  return file(join(bin,'mineru-kit.exe')) && file(join(bin,'python.exe')) && directory(join(dir,'models'))
}
function installedRoot(env:Vars) {
  const path=env.WORKBENCH_PUBLICATION_CONFIG
  if (!path || !file(path)) return
  try {
    const config=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
    const root=config?.ocr?.find((item:{id:string})=>item?.id==='mineru')?.root
    if (typeof root==='string' && local(root)) return root
  } catch { /* Optional legacy config. */ }
}
const windows=process.platform==='win32'
const exe=windows?'.exe':''
function paths(list:(string|undefined)[]){
  const seen=new Set<string>()
  return list.filter((p):p is string=>{
    if(!p||!local(p))return false
    const key=windows?p.toLowerCase().replaceAll('/','\\'):p
    if(seen.has(key))return false
    seen.add(key)
    return true
  })
}
const binary=(dir:string|undefined,name:string)=>dir&&local(dir)?join(dir,name):undefined
const matches=(path:string,names:string[])=>names.includes(basename(path).toLowerCase())&&file(path)
const pythonNames=['python'+exe,'python3'+exe]
const paddleNames=['paddleocr'+exe,'paddleocr.cmd']
const tesseractNames=['tesseract'+exe]
const modelNames=['PP-OCRv6_medium','PP-OCRv6_small','PP-OCRv6_tiny','PP-OCRv5_server','PP-OCRv5_mobile','PP-OCRv4_server','PP-OCRv4_mobile']
function model(dir:string){
  return file(join(dir,'inference.pdiparams')) && file(join(dir,'inference.yml')) &&
    (file(join(dir,'inference.json')) || file(join(dir,'inference.pdmodel')))
}
// A .cmd is only a discovery hint. Never pass a batch script to the worker.
function paddleBinary(path:string){
  if(!matches(path,paddleNames))return
  if(!path.toLowerCase().endsWith('.cmd'))return path
  return [join(dirname(path),'paddleocr.exe'),join(dirname(dirname(path)),'.venv','Scripts','paddleocr.exe')].find(file)
}
function paddleChoices(value:string,env:Vars,saved:Vars):ToolCandidate[]{
  const [key]=resources.paddle
  const root=dirname(dirname(dirname(value)))
  const dirs=paths([env[key],saved[key],binary(env.PADDLE_PDX_CACHE_HOME,'official_models'),
    binary(env.PADDLEOCR_HOME,'models/official_models'),join(root,'models','official_models'),
    binary(env.USERPROFILE||env.HOME,'.paddlex/official_models')])
  return dirs.filter(directory).flatMap(data=>modelNames.filter(profile=>
    model(join(data,profile+'_det'))&&model(join(data,profile+'_rec'))).map(profile=>({value,data,profile})))
}
function tesseractChoices(value:string,env:Vars,saved:Vars):ToolCandidate[]{
  const [key]=resources.tesseract
  const dirs=paths([env[key],saved[key],env.TESSDATA_PREFIX,join(dirname(value),'tessdata'),
    ...(!windows?['/usr/share/tesseract-ocr/5/tessdata','/usr/share/tessdata']:[])])
  return dirs.filter(directory).flatMap(data=>{
    const langs=['chi_sim','chi_tra','eng'].filter(lang=>file(join(data,lang+'.traineddata')))
    const profiles=langs.includes('eng')?[...langs.filter(s=>s!=='eng').map(s=>s+'+eng'),...langs]:langs
    return profiles.map(profile=>({value,data,profile}))
  })
}

// Only inspect allowlisted local files. Never run programs, import modules or contact services during a scan.
export function discoverTools(env:Vars,saved:Vars={},sessionAddress?:string,overrides:Vars={}):ToolChoice[] {
  const folders=paths((env.PATH||env.Path||'').split(delimiter).map(dir=>dir.trim().replace(/^"|"$/g,'')))
  const fromPath=(names:string[])=>folders.flatMap(dir=>names.map(name=>join(dir,name)).filter(file))
  const programs=paths([env.ProgramFiles,env.PROGRAMFILES,env['ProgramFiles(x86)'],env['PROGRAMFILES(X86)'],binary(env.LOCALAPPDATA,'Programs')])
  const installed=(suffix:string)=>programs.map(p=>join(p,suffix))
  function choice(id:LocalTool,name:string,note:string,candidates:Array<string|undefined>,
    valid:(p:string)=>boolean,resolve:(p:string)=>ToolCandidate[]=value=>[{value}]):ToolChoice{
    const [variable,dataKey,profileKey]=keysFor(id)
    const explicit=overrides[variable]??env[variable]
    const preferred=explicit||saved[variable]
    const all=paths([preferred,env[variable],saved[variable],...candidates]).filter(valid)
    const values=id==='paddle'?paths(all.map(paddleBinary)).filter(p=>pythonNames.some(n=>file(join(dirname(p),n)))):all
    const choices=values.flatMap(resolve).slice(0,128)
    const data=dataKey&&(overrides[dataKey]??env[dataKey]??saved[dataKey])
    const profile=profileKey&&(overrides[profileKey]??env[profileKey]??saved[profileKey])
    const target=preferred&&id==='paddle'?paddleBinary(preferred):preferred
    const compatible=(c:ToolCandidate)=>(!data||c.data===data)&&(!profile||c.profile===profile)
    let index=choices.findIndex(c=>c.value===target&&compatible(c))
    if(index<0&&!explicit)index=choices.findIndex(compatible)
    if(index<0&&choices.length&&!explicit&&!(dataKey&&env[dataKey])&&!(profileKey&&env[profileKey]))index=0
    const base={id,name,variable,choices}
    if(index<0){
      if(all.length&&!choices.length&&id==='paddle')return {...base,state:'invalid',issue:values.length?'models':'runtime',
        note:values.length?'未找到配套的本地文字检测和识别模型。':'请检查 PaddleOCR 虚拟环境中的程序和 Python。'}
      if(all.length&&!choices.length&&id==='tesseract')return {...base,state:'invalid',issue:'languages',note:'请安装简体中文、繁体中文或英文语言包。'}
      return {...base,state:explicit||choices.length?'invalid':'missing',note:explicit||choices.length?'请检查 '+variable+' 及配套设置。':'未发现可用路径。'}
    }
    return {...base,index,value:choices[index].value,state:preferred&&choices[index].value===target?'configured':'available',note}
  }
  const assets={...saved,...overrides}
  const kits=fromPath(['mineru-kit.exe','mineru-api.exe'])
  const roots=[installedRoot(env),env.MINERU_ROOT,env.AINIEE_MINERU_ROOT,...kits.map(p=>dirname(dirname(dirname(p))))]
  const mineru=choice('mineru','MinerU','本地 CLI · CPU 模式',roots,cliReady)
  const configured=sessionAddress ?? env[variables.api] ?? saved[variables.api] ?? env.MINERU_API_URL ?? env.MINERU_API_BASE
  const api=localMineruBase(configured||'')
  const acrobat=['acrobat.exe','acrord32.exe']
  const zotero=['zotero'+exe]
  return [
    mineru,
    {id:'api',name:'MinerU API',variable:variables.api,state:api?'configured':configured?'invalid':'missing',
      note:api?'仅在指定识别器后使用':configured?'仅支持本机 HTTP 基址':'等待填写本机地址',value:api},
    choice('tex','TeX Live','XeLaTeX 排版程序',[env.TEXLIVE_BIN,...fromPath(['xelatex'+exe]).map(p=>dirname(p))],dir=>file(join(dir,'xelatex'+exe))),
    choice('python','Python','PDF 转换器解释器',[env.WORKBENCH_PYTHON,...fromPath(pythonNames)],p=>matches(p,pythonNames)&&!/[\\/]Microsoft[\\/]WindowsApps[\\/]/i.test(p)),
    choice('paddle','PaddleOCR','本地文字行识别，使用 CPU。',[env.PADDLEOCR_EXE,
      binary(env.PADDLEOCR_HOME,'.venv/Scripts/paddleocr.exe'),binary(env.PADDLEOCR_HOME,'bin/paddleocr.cmd'),
      ...fromPath(paddleNames)],p=>matches(p,paddleNames),p=>paddleChoices(p,env,assets)),
    choice('tesseract','Tesseract','本地文字行识别，使用已安装的语言包。',[env.TESSERACT_EXE,env.PDF_BOOKMARK_TESSERACT,
      ...fromPath(tesseractNames),...installed('Tesseract-OCR/tesseract.exe')],p=>matches(p,tesseractNames),p=>tesseractChoices(p,env,assets)),
    choice('acrobat','Adobe Acrobat','导出带批注的 PDF 后在审校中上传。',[env.ACROBAT_EXE,
      ...installed('Adobe/Acrobat DC/Acrobat/Acrobat.exe'),...installed('Adobe/Acrobat Reader DC/Reader/AcroRd32.exe'),
      ...fromPath(['Acrobat.exe','AcroRd32.exe'])],p=>matches(p,acrobat)),
    choice('zotero','Zotero','导出带批注的 PDF 后在审校中上传。',[env.ZOTERO_EXE,
      ...installed('Zotero/zotero.exe'),...fromPath(zotero)],p=>matches(p,zotero)),
  ]
}

export function asVariables(items:ToolChoice[]) {
  const values:Record<string,string>={}
  for(const item of items){
    if(!item.value)continue
    values[item.variable]=item.value
    const candidate=item.index===undefined?undefined:item.choices?.[item.index]
    const [,data,profile]=keysFor(item.id)
    if(data&&candidate?.data)values[data]=candidate.data
    if(profile&&candidate?.profile)values[profile]=candidate.profile
  }
  return values
}
