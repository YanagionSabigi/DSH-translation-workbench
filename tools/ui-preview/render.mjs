import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {parseArgs} from 'node:util'
import {renderer,sample} from './workbench.mjs'
import {scenes,setup,navigate} from './scenes.mjs'

const {values}=parseArgs({options:{scene:{type:'string',default:'home'},width:{type:'string',default:'375,960'},
  height:{type:'string',default:'1160'},list:{type:'boolean'},dark:{type:'boolean'}}})
if(values.list){
  for(const [key,label] of Object.entries(scenes))console.log(key.padEnd(15),label)
  process.exit(0)
}
const selected=values.scene==='all'?Object.keys(scenes):[...new Set(values.scene.split(','))]
const widths=[...new Set(values.width.split(',').map(Number))],height=Number(values.height)
for(const name of selected)if(!Object.hasOwn(scenes,name))throw Error('未知场景 '+name+'，用 --list 查看')
if(widths.some(w=>!Number.isInteger(w)||w<320||w>2560)||!Number.isInteger(height)||height<480||height>3600)
  throw Error('宽度范围 320–2560，高度范围 480–3600')

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const stamp=()=>({commit:git('rev-parse','HEAD'),branch:git('branch','--show-current')||'detached',
  dirty:Boolean(git('status','--porcelain','--untracked-files=normal'))})
const root=resolve('.local','ui-preview')
mkdirSync(root,{recursive:true})
const out=mkdtempSync(join(root,'run-'))
const images=[],failures=[] // Include every attempted viewport in the report.
const metadata={...stamp(),fixture:'offline',theme:values.dark?'dark-sample':'light',images,failures}
console.log(out)
const browser=await renderer()
try{
  for(const scene of selected)for(const width of widths){
    const book=await sample(scene.startsWith('reflow')?'reflow':'quick')
    try{
      const settings=setup(scene,book)
      const file=scene+'-'+width+'.png'
      const u=await browser.mount(book,{...settings,snapshot:true,width,height})
      const {page}=u
      try{
        if(values.dark)await page.addStyleTag({content:`:root{color-scheme:dark;
          --dsw-alias-bg-base:#18191c;--dsw-alias-label-primary:#f1f2f5;
          --dsw-alias-label-secondary:#a8acb3;--dsw-alias-state-business-primary:#8dacff}`})
        const anchor=await navigate(scene,u,book)
        await u.ready()
        await page.evaluate(()=>document.querySelectorAll('.dwt .scroll').forEach(el=>el.scrollTop=0))
        if(anchor)await page.locator(anchor).first().evaluate(el=>{
          const r=el.getBoundingClientRect()
          if(r.bottom>window.innerHeight-12)el.scrollIntoView({block:'center'})
        })
        await page.evaluate(()=>document.activeElement?.blur())
        await page.mouse.move(0,0)
        await u.ready()
        const overflow=await page.evaluate(()=>[...document.querySelectorAll('.dwt,.dwt .scroll,.dwt .wrap,.ed-scan,.ed-rescan,.q-rescan,.q-draft-result,.q-draft-ready,.q-compose,.q-lexicon,.q-decide,.q-round,.q-check-options,.q-review-panel,.q-visual,.v-card,.v-panel,.v-filters')]
          .filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+3).map(el=>el.className))
        await page.screenshot({path:join(out,file),animations:'disabled',caret:'hide'})
        images.push({scene,title:scenes[scene],width,height,file,overflow})
        if(overflow.length)throw Error('横向溢出 '+overflow.join(', '))
        console.log('OK',file)
      }catch(e){
        failures.push({scene,width,message:e.message})
        console.error('FAIL',file,e.message)
      }finally{await page.close()}
    }finally{await book.pub.close()}
  }
}finally{await browser.close()}
if(stamp().commit!==metadata.commit)failures.push({message:'截图中途提交发生变化，请重跑。'})
writeFileSync(join(out,'manifest.json'),JSON.stringify(metadata,null,2)+'\n')
const cards=images.map(({title,width,height,file,overflow})=>`<figure><figcaption>${title} · ${width} × ${height}${overflow.length?' · 有横向溢出':''}</figcaption>
  <a href="${file}"><img loading="lazy" src="${file}" alt="${title}"></a></figure>`).join('\n')
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>FLOW-01 离线截图</title>
<style>body{margin:2vw;font:16px system-ui;background:#f4f5f6;color:#222}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:18px}figure{margin:0}img{max-width:100%;height:auto;box-shadow:0 1px 6px #0002}figcaption{margin-bottom:8px}</style>
<h1>翻译工作台 · 离线截图</h1><p>${metadata.commit.slice(0,12)}${metadata.dirty?' · 含本地修改':''} · ${values.dark?'模拟深色':'浅色'} · ${images.length} 张 · ${failures.length} 项异常 · 点图查看原尺寸 · <a href="manifest.json">运行记录</a></p>
<main>${cards}</main></html>`
writeFileSync(join(out,'index.html'),html)
console.log(join(out,'index.html'))
if(failures.length)process.exitCode=1
