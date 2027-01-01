// Run with node --test tests/ui/guide-tools.mjs. Only synthetic tools and a local inbox.
import assert from 'node:assert/strict'
import {before,after,test} from 'node:test'
import {initializeWorkspace} from '../../packages/contracts/initialize.ts'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {renderer,sample} from '../../tools/ui-preview/workbench.mjs'

const scan={
  items:[
    ['mineru','MinerU','available','C:/Fixture/secret-dir'],
    ['api','MinerU API','missing'],
    ['paddle','PaddleOCR','available','C:/Fixture/secret-dir/paddleocr.exe'],['tesseract','Tesseract','missing'],
    ['acrobat','Adobe Acrobat','missing'],['zotero','Zotero','available','C:/Fixture/Zotero/zotero.exe'],
    ['tex','TeX Live','invalid'],['python','Python','available'],
  ].map(([id,name,state,value])=>({id,name,state,value,variable:'DEMO_'+id,note:'test only'})),
  revision:'f'.repeat(64),wereadConfigured:false,canSave:true,saved:false,
}
let browser,book
before(async()=>{browser=await renderer();book=await sample()})
after(async()=>{await book?.pub.close();await browser?.close()})

async function home(t,width=960,height=800,overrides={}){
  const u=await browser.mount(book,{width,height,indexed:true,
    after(q,data){if(q.type==='tools.v1')Object.assign(data,scan)},...overrides})
  t.after(async()=>{await u.page.close();assert.deepEqual(u.errors,[])})
  await u.button('初始化').waitFor()
  await u.ready()
  return u
}
async function fits(page,selector){
  const clipped=await page.locator(selector).evaluateAll(nodes=>nodes
    .filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+1)
    .map(el=>[el.className,el.clientWidth,el.scrollWidth]))
  assert.deepEqual(clipped,[])
}
// ModePicker keeps polling the workspace while a modal is open.
function actions(requests){
  return requests.filter(q=>q.type!=='workspace.v1'&&
    !(q.command==='list'&&(q.type==='flow.v1'||q.type==='publication.v1')))
}

const tools='.flow-settings>summary'
const prompts='.tg-prompts>summary'

test('settings can check, install the offered build and opt into automatic updates without touching a chat draft',async t=>{
  let enabled=false,phase='idle'
  const {page,chat,click,label,requests}=await home(t,320,800,{
    after(q,data){
      if(q.type!=='update.v1')return
      if(q.command==='check')phase='checking'
      if(q.command==='status')phase=phase==='checking'?'available':'restart'
      if(q.command==='install')phase='prepared'
      if(q.command==='apply')phase='installing'
      if(q.command==='automatic'){enabled=q.enabled;phase='current'}
      Object.assign(data,{enabled,phase,latest:phase==='current'?undefined:'1.2.0'})
    },
  })
  await page.locator(tools).click()
  await chat.evaluate(el=>{el.value='保留这份草稿'})
  const auto=label('自动更新')
  await auto.waitFor()
  assert.equal(await auto.isChecked(),false)
  await auto.check()
  await page.getByText('已是最新版本',{exact:true}).waitFor()
  await auto.uncheck()
  await click('检查更新')
  await page.getByRole('button',{name:'更新至 1.2.0'}).waitFor()
  await fits(page,'.flow-settings,.plugin-updates,.plugin-updates .row')
  await click('更新至 1.2.0')
  await page.getByText(/已安装 1\.2\.0.*重启 DSH/).waitFor()
  assert.deepEqual(requests.filter(q=>q.type==='update.v1'&&q.command!=='status'),[
    {type:'update.v1',command:'visit'},{type:'update.v1',command:'automatic',enabled:true},
    {type:'update.v1',command:'automatic',enabled:false},{type:'update.v1',command:'check'},
    {type:'update.v1',command:'install',version:'1.2.0'},{type:'update.v1',command:'apply',version:'1.2.0'},
  ])
  assert.equal(await chat.inputValue(),'保留这份草稿')
})

test('automatic installation waits for the user to leave the book and return home',async t=>{
  let calls=0,finished=false
  const {page,button,click,requests}=await home(t,375,850,{after(q,data){
    if(q.type!=='update.v1')return
    if(q.command==='visit')calls++
    if(q.command==='apply')finished=true
    Object.assign(data,{enabled:true,latest:'1.2.1',phase:finished?'installed':calls>1?'prepared':'downloading'})
  }})
  await click('翻译')
  await button('导入 PDF').waitFor()
  await page.waitForTimeout(1400)
  assert.equal(requests.filter(q=>q.type==='update.v1'&&q.command==='apply').length,0)
  await click('返回主页')
  await page.locator(tools).click()
  await page.getByText(/已安装 1\.2\.1/).waitFor()
  assert.equal(requests.filter(q=>q.type==='update.v1'&&q.command==='apply').length,1)
})

test('automatic installation recovers a missed status while waiting for background tasks',async t=>{
  let idle=false,disconnected=false
  const {page,requests}=await home(t,375,850,{after(q,data){
    if(q.type!=='update.v1')return
    if(idle&&!disconnected&&q.command==='status'){
      disconnected=true
      throw Error('临时断线')
    }
    Object.assign(data,{enabled:true,latest:'1.2.1',phase:!idle?'deferred':q.command==='apply'?'installed':'prepared'})
  }})
  await page.locator(tools).click()
  await page.getByText(/后台任务结束后/).waitFor({timeout:5000})
  assert.equal(requests.some(q=>q.command==='apply'),false)
  idle=true
  await page.getByText(/已安装 1\.2\.1/).waitFor({timeout:12000})
  assert.equal(disconnected,true)
  assert.equal(requests.filter(q=>q.command==='apply').length,1)
})

for(const interruption of ['status error','session switch']){
  test('installation keeps the home locked through a '+interruption,async t=>{
    let phase='idle',retried=false,fail=true,release,blocked
    const gate=new Promise(r=>{release=r}),sent=new Promise(r=>{blocked=r})
    const {page,button}=await home(t,375,850,{async after(q,data){
      if(q.type!=='update.v1')return
      if(q.command==='check')phase='prepared'
      else if(q.command==='apply')phase='installing'
      else if(phase==='installing'){
        if(interruption==='status error'&&fail){fail=false;blocked();throw Error('连接中断')}
        retried=true
        await gate
        phase='restart'
      }
      Object.assign(data,{enabled:true,latest:'1.2.2',phase})
    }})
    await page.locator(tools).click()
    await button('检查更新').click()
    const lock=page.getByText('正在更新翻译工作台，请稍候…',{exact:true})
    await lock.waitFor()
    try{
      if(interruption==='status error')await sent
      else{
        await page.evaluate(()=>window.showPreviewSession('new-session'))
        await page.locator('.flow-settings:not([open])').waitFor()
      }
      await page.waitForTimeout(300)
      assert.equal(await lock.isVisible(),true)
      assert.equal(await button('翻译').count(),0)
    }finally{release()}
    await button('翻译').waitFor({timeout:7000})
    assert.equal(retried,true)
  })
}

test('The user can jump between eight chapters, choose individual frames and close via Escape',async t=>{
  const {page,click,button,chat,requests}=await home(t)
  const before=actions(requests)
  await chat.fill('保留原内容')
  await click('使用引导')
  const modal=page.getByRole('dialog',{name:'使用引导'})
  assert.equal(await modal.evaluate(el=>el.matches(':modal')),true)
  assert.equal(await modal.locator('.steps button').count(),8)
  const first=modal.getByRole('heading',{name:'首次使用？初始化工作区',exact:true})
  assert.equal(await first.innerText(),'首次使用？初始化工作区')
  assert.equal(await modal.getByRole('button',{name:'初始化工作区',exact:true}).getAttribute('aria-current'),'step')
  assert.equal(await modal.locator('.tg-chapters [aria-current] span').innerText(),'00')
  await click('核查与审校')
  await modal.getByRole('heading',{name:'核查与审校'}).waitFor()
  assert.match(await modal.locator('.tg-lesson p').first().innerText(),/批注 PDF.*微信读书.*Zotero.*图片与公式/)
  await button('播放演示').waitFor() // the offline harness prefers reduced motion
  await modal.getByRole('button',{name:/^画面 3/}).click()
  assert.match(await modal.locator('.tg-caption p').innerText(),/接受建议、沿用上一版/)
  assert.deepEqual(await modal.locator('.tg-pair').last().locator('span').allTextContents(),['沿用上一版','接受'])
  await click('上一步')
  await modal.getByRole('heading',{name:'选择版式与封面'}).waitFor()
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'detached'})
  assert.equal(await button('使用引导').evaluate(e=>e===document.activeElement),true)
  assert.equal(await chat.inputValue(),'保留原内容')
  assert.deepEqual(actions(requests),before)
  await click('使用引导')
  await click('跳过')
  await click('使用引导')
  for(let i=1;i<8;i++)await click('下一步')
  await click('完成引导')
  assert.equal(await modal.count(),0)
  assert.equal(await page.locator('.flow-settings').evaluate(el=>el.open),false)
})

test('Step 00 reuses the existing plan without sending or replacing a draft',async t=>{
  const {page,click,chat,requests}=await home(t,375)
  const before=actions(requests)
  await click('使用引导')
  const guide=page.getByRole('dialog',{name:'使用引导'})
  assert.match(await guide.locator('.tg-lesson p').first().innerText(),/配置工具/)
  await click('填入初始化方案')
  assert.equal(await chat.inputValue(),initializeWorkspace)
  await click('返回会话')
  await chat.fill('我的草稿')
  await click('使用引导')
  await click('填入初始化方案')
  await guide.getByText(/已有草稿，已保留原内容/).waitFor()
  assert.equal(await chat.inputValue(),'我的草稿')
  await click('追加到末尾')
  assert.equal(await chat.inputValue(),'我的草稿\n'+initializeWorkspace)
  await click('返回演示')
  await guide.getByRole('button',{name:/^画面 1/}).waitFor()
  await click('跳过')
  assert.deepEqual(actions(requests),before)
})

test('On a host without presets, a custom tool can be previewed and filled manually',async t=>{
  const {page,click,chat,label,requests}=await home(t,375)
  await page.locator(tools).click()
  const creator=page.locator('.tg-creator')
  const before=actions(requests)
  await creator.locator(':scope>summary').click()
  await creator.getByText(/手动选择「创造模式」/).waitFor()
  await creator.getByText('预览创造模式提示词').click()
  const preview=label('创造模式提示词预览')
  assert.match(await preview.inputValue(),/请先问我/)
  await label('工具与用途（选填）').fill('本地读取文献目录')
  const prompt=await preview.inputValue()
  assert.match(prompt,/本地读取文献目录/)
  assert.match(prompt,/DeepSeek Harness 创造模式/)
  assert.match(prompt,/dsh-doc/)
  assert.doesNotMatch(prompt,/secret-dir|DEMO_/)
  assert.equal(await chat.inputValue(),'')
  await click('仅填入当前草稿')
  assert.equal(await chat.inputValue(),prompt)
  await label('工具与用途（选填）').fill('添加目录检查')
  await click('仅填入当前草稿')
  await creator.getByText(/已有草稿，已保留原内容/).waitFor()
  assert.equal(await chat.inputValue(),prompt)
  assert.deepEqual(actions(requests),before)
})

test('Animation pauses, plays to the last frame without leaving the chapter, and replays',async t=>{
  const {page,click,button}=await home(t)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.clock.install()
  await click('使用引导')
  await click('暂停演示')
  await page.clock.fastForward(5000)
  const frame=page.locator('.tg-frames [aria-pressed=true]')
  assert.equal(await frame.innerText(),'1')
  await click('下一步')
  await button('播放演示').waitFor()
  await click('播放演示')
  await page.clock.fastForward(3200)
  await page.locator('.tg-frames [aria-pressed=true]').filter({hasText:'2'}).waitFor()
  await page.clock.fastForward(3200)
  await button('重播演示').waitFor()
  assert.equal(await frame.innerText(),'3')
  await click('重播演示')
  assert.equal(await frame.innerText(),'1')
  await button('暂停演示').waitFor()
})

test('Smallest viewport keeps navigation reachable and can focus the collapsed settings directly',async t=>{
  const {page,button,click}=await home(t,320,480)
  await click('使用引导')
  await click('目录')
  await click('接着改上一版')
  await button('完成引导').waitFor()
  assert.equal(await button('目录').evaluate(e=>e===document.activeElement),true)
  for(let i=7;i>=0;i--){
    for(const n of [1,2,3]){
      await page.locator('.tg-frames button').nth(n-1).click()
      await fits(page,'.tg-guide,.tg-guide-main,.tg-scene,.tg-lesson,.tg-bottom,.tg-top,.tg-caption,.tg-demo,.tg-stage')
    }
    const box=await page.locator('.tg-bottom').boundingBox()
    assert.ok(box.y+box.height<=480)
    if(i)await click('上一步')
  }
  await click('配置工具')
  await page.waitForFunction(()=>document.activeElement===document.querySelector('.flow-settings>summary'))
  assert.equal(await page.locator('.flow-settings').evaluate(el=>el.open),true)
  await page.locator(prompts).click()
  await click('微信读书批注')
  await page.locator('.tg-weread>summary').click()
  const official=page.locator('.tg-weread a')
  assert.equal(await official.getAttribute('href'),'https://weread.qq.com/r/weread-skills')
  assert.match(await official.getAttribute('rel'),/noreferrer/)
  assert.ok(await page.locator('.tg-weread').getByText('npx skills add Tencent/WeChatReading -g',{exact:true}).isVisible())
  assert.equal(await page.locator('.tg-reader-settings').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
  await click('清空选择')
  await page.locator(prompts).click()
  await click('选用微信读书配置预设')
  assert.ok(await page.locator('.tg-prompts').evaluate(el=>el.open))
  assert.deepEqual(await page.locator('.tg-options label:has(input:checked)').allTextContents(),['微信读书 Skill','微信读书 API'])
  await page.locator('.tg-mineru>summary').click()
  await page.locator('.tg-creator>summary').click()
  await fits(page,'.library,.flow-settings,.tg-tools,.tg-group,.tg-tool,.tg-prompts,.tg-builder,.tg-options,.tg-weread,.tool-settings,.tg-setup,.tg-creator')
})

test('Session home opens and returns without the shared text catalog, even if that catalog fails',async t=>{
  const {page,requests,click,button}=await home(t,375,800,{
    before(q){if(q.type==='catalog'||q.type==='open')throw Error('no standalone projects')},
    after(q,data){if(q.type==='tools.v1')Object.assign(data,scan)},
  })
  for(const mode of ['翻译','排版']){
    await page.locator(tools).click()
    const settings=page.locator('.flow-settings')
    assert.equal(await settings.locator(':scope > section').count(),1)
    await settings.getByRole('region',{name:'已加载工具'}).waitFor()
    assert.equal(await settings.locator('.env,.flow-legacy').count(),0)
    assert.doesNotMatch(await settings.textContent(),/当前环境|短文项目|旧版工具|新建文本项目|审校样例|预设样书试排/)
    await click(mode)
    await button('导入 PDF').waitFor()
    await click('返回主页')
    await button('初始化').waitFor()
    assert.equal(await page.locator('.flow-settings').evaluate(el=>el.open),false)
  }
  assert.deepEqual(requests.filter(q=>['catalog','open','init'].includes(q.type)),[])
})

test('Vertical groups distinguish available, missing and reserved tools without querying an account',async t=>{
  const {page,button,click,label,requests}=await home(t)
  assert.equal(await page.getByText('微信读书',{exact:true}).isVisible(),false)
  await page.locator(tools).click()
  assert.deepEqual(await page.locator('.tg-group h3').allTextContents(),['OCR 工具','审阅与批注','排版与运行环境'])
  const shelf=page.getByRole('region',{name:'已加载工具'})
  for(const title of ['本地部署 MinerU','在线 MinerU','PaddleOCR','Tesseract','TeX Live','Python','微信读书','Zotero','Adobe Acrobat']){
    assert.equal(await shelf.locator('.tg-group').getByText(title,{exact:true}).count(),1,title)
  }
  assert.deepEqual(await shelf.locator('[data-state=reserved]').allInnerTexts(),['—'])
  assert.equal(await shelf.locator('[data-tool=paddle] .tg-state').innerText(),'已找到')
  assert.equal(await shelf.locator('[data-tool=tesseract] .tg-state').innerText(),'未找到')
  assert.match(await shelf.locator('[data-tool=zotero]').textContent(),/只检测桌面程序.*主动搜索本机文库.*预览批注/)
  const rows=await shelf.locator('.tg-tool').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().top))
  assert.ok(rows.every((y,i)=>!i||y>rows[i-1]))
  await shelf.locator('.tg-weread>summary').click()
  await shelf.getByText('宿主未提供检查').waitFor()
  await shelf.getByText('未检测到密钥').waitFor()
  assert.equal(await shelf.locator('.tg-weread input').count(),0)
  await click('重新扫描')
  await shelf.getByText('已重新检查本机路径。').waitFor()
  await page.locator('.tg-mineru>summary').click()
  const address=label('MinerU 本机 API 地址')
  await address.fill('https://outside.invalid:8800')
  assert.ok(await button('保存到工作台').isDisabled())
  await address.fill('http://localhost:8080/v1/')
  await shelf.getByText('http://127.0.0.1:8080',{exact:true}).waitFor()
  assert.ok(await button('保存到工作台').isEnabled())
  assert.deepEqual(requests.filter(q=>q.type==='tools.v1').map(q=>q.command),['scan','scan'])
})

test('Presets, custom choices and preview change only the selected configuration draft',async t=>{
  const {page,click,label,button,chat,requests}=await home(t,375)
  await page.locator(tools).click()
  await page.locator(prompts).click()
  const action=button('生成配置提示词')
  assert.ok(await action.isDisabled())
  await click('在线识别')
  assert.ok(await label('在线 MinerU').isChecked())
  assert.match(await label('配置提示词预览').inputValue(),/在线直连接口仍预留/)
  assert.doesNotMatch(await label('配置提示词预览').inputValue(),/DSH_TRANSLATION_MINERU_ROOT/)
  await click('PDF 批注')
  assert.ok(await label('PDF 批注读取').isChecked())
  assert.ok(!await label('在线 MinerU').isChecked())
  await click('微信读书批注')
  await label('微信读书 Skill').uncheck()
  await label('Python 与 PDF 依赖').check()
  await page.getByText('预览提示词',{exact:true}).click()
  const text=await label('配置提示词预览').inputValue()
  assert.match(text,/WEREAD_API_KEY/)
  assert.match(text,/PyMuPDF/)
  assert.doesNotMatch(text,/npx skills|微信读书 Skill|MinerU|TeX Live|secret-dir|DEMO_|Zotero|Acrobat/)
  assert.equal(await chat.inputValue(),'')
  const before=actions(requests)
  await action.click()
  assert.equal(await chat.inputValue(),text)
  await page.getByText(/配置提示词已填入当前会话/).waitFor()
  await click('清空选择')
  assert.ok(await action.isDisabled())
  assert.equal(await page.getByText(/配置提示词已填入当前会话/).count(),0)
  await click('PDF 排版')
  await action.click()
  await page.getByText(/已有草稿，已保留原内容/).waitFor()
  assert.equal(await chat.inputValue(),text)
  await click('追加到末尾')
  assert.ok((await chat.inputValue()).startsWith(text+'\n#'))
  assert.match(await chat.inputValue(),/XeLaTeX/)
  await click('扫描书识别')
  await action.click()
  await click('替换聊天框草稿')
  assert.match(await chat.inputValue(),/DSH_TRANSLATION_MINERU_ROOT/)
  assert.doesNotMatch(await chat.inputValue(),/WEREAD_API_KEY|secret-dir|XeLaTeX/)
  assert.deepEqual(actions(requests),before)
})

test('Failed discovery, an empty response and an old host allow a retry and a safe draft',async t=>{
  let count=0
  const {page,click,button,chat}=await home(t,375,760,{
    before(q){if(q.type==='tools.v1'&&++count===1)throw Error('test only')},
    after(q,data){if(q.type==='tools.v1'&&count===3)Object.assign(data,scan,{wereadConfigured:true,canSave:false})},
  })
  await page.locator(tools).click()
  await page.getByText(/工具发现暂不可用/).waitFor()
  await click('重新扫描')
  await page.getByText('已重新检查本机路径。').waitFor()
  await page.locator('.tg-weread>summary').click()
  await page.locator('.tg-weread').getByText('未知',{exact:true}).waitFor()
  assert.equal(await page.locator('.tg-mineru>summary').count(),0)
  await page.locator(prompts).click()
  await click('微信读书批注')
  await click('生成配置提示词')
  assert.match(await chat.inputValue(),/weread-skills/)
  await click('重新扫描')
  await page.getByText('检测到密钥',{exact:true}).waitFor()
  await page.locator('.tg-mineru>summary').click()
  assert.ok(await button('保存到工作台').isDisabled())
  assert.equal(await button('检查 Skill').count(),0)
})

test('Manual Skill checks are separate from credentials, expire safely and preserve a blocked draft',async t=>{
  // A dedicated client fixture covers optional host capabilities not present in the shared preview.
  const host=await chromium.launch({headless:true})
  t.after(()=>host.close())
  const page=await host.newPage({viewport:{width:375,height:760}})
  page.setDefaultTimeout(4000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.clock.install()
  await page.setContent('<main id="main"></main>')
  const bundle=await build({bundle:true,platform:'browser',write:false,target:'es2022',
    define:{'process.env.NODE_ENV':'"production"'},
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import React from 'react'
      import {createRoot} from 'react-dom/client'
      import {LoadedTools} from './packages/ui/LoadedTools.tsx'
      import {styles} from './packages/ui/styles.ts'
      const data=${JSON.stringify(scan)}
      window.log=[]
      const send=async command=>{
        window.log.push(command)
        if(command.command==='configure'){
          data.items.find(t=>t.id==='api').state='configured'
          data.items.find(t=>t.id==='api').value='http://127.0.0.1:14781'
          data.saved=command.remember
        }
        return structuredClone(data)
      }
      const session={
        draft:()=> 'blocked',
        weReadSkill:async signal=>{
          window.log.push('check')
          if(window.state==='hang')return new Promise(resolve=>{
            signal.addEventListener('abort',()=>{window.log.push('abort');resolve('model')})
          })
          if(window.state==='error')throw Error('sensitive detail')
          return window.state
        }
      }
      const root=createRoot(document.getElementById('main'))
      root.render(<div className="dwt"><style>{styles}</style><LoadedTools home send={send} session={session}/></div>)
    `}})
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const button=name=>page.getByRole('button',{name,exact:true})
  const check=button('检查 Skill')
  await page.locator('.tg-weread>summary').click()
  await page.getByText('未检测到密钥').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.log),[{command:'scan'}])
  for(const [state,label] of [['model','会话模型可调用'],['user','仅用户可调用'],['absent','目录未列出'],['error','无法确认'],['hang','无法确认']]){
    await page.evaluate(v=>{window.state=v},state)
    await check.click()
    if(state==='hang'){
      await button('正在检查…').waitFor()
      await page.clock.fastForward(6500)
    }
    await page.getByText(label,{exact:true}).waitFor()
    assert.ok(await check.isEnabled())
    assert.ok(await page.getByText('未检测到密钥').isVisible())
  }
  assert.equal(await page.getByText('sensitive detail').count(),0)
  assert.equal(await page.evaluate(()=>window.log.at(-1)),'abort')
  await page.locator(prompts).click()
  await button('微信读书批注').click()
  await button('生成配置提示词').click()
  await button('复制配置提示词').waitFor()
  await page.getByText('查看配置提示词').click()
  const instructions=await page.getByLabel('配置提示词',{exact:true}).inputValue()
  assert.ok(instructions.includes('https://weread.qq.com/r/weread-skills'))
  assert.equal(instructions.split('npx skills add Tencent/WeChatReading -g').length,2)
  assert.match(instructions,/WEREAD_API_KEY/)
  assert.match(instructions,/不访问个人书架/)
  await page.locator(prompts).click()
  await page.locator('.tg-mineru>summary').click()
  await page.getByLabel('MinerU 本机 API 地址').fill('http://localhost:14781')
  await button('保存到工作台').click()
  await page.getByText(/已保存到工作台/).waitFor()
  assert.deepEqual(await page.evaluate(()=>window.log.at(-1)),{
    command:'configure',address:'http://localhost:14781',revision:scan.revision,remember:true,
  })
  assert.deepEqual(errors,[])
})

test('All presets are selectable without sending detected paths or changing tools',async t=>{
  const {page,click,label,chat,requests}=await home(t,320)
  await page.locator(tools).click()
  const list=page.locator('.tg-group')
  for(const [id,title] of [['paddle','PaddleOCR'],['tesseract','Tesseract'],['zotero','Zotero'],['acrobat','Adobe Acrobat'],['online','在线 MinerU']]){
    const row=list.locator('[data-tool='+id+']')
    await row.locator('summary').click()
    await row.locator('button.tg-suggest').click()
    assert.equal(await label(title).isChecked(),true)
    assert.equal(await page.locator('.tg-options input:checked').count(),1)
    await page.locator(prompts).click()
    await row.locator('summary').click()
  }
  await page.locator(prompts).click()
  await click('全部工具')
  const selected=page.locator('.tg-options input:checked')
  assert.equal(await selected.count(),11)
  await click('生成配置提示词')
  const draft=await chat.inputValue()
  for(const word of ['PaddleOCR','Tesseract','Zotero','Acrobat','微信读书','在线 MinerU','XeLaTeX','Python'])assert.ok(draft.includes(word))
  assert.match(draft,/自行搜索本机文库.*配置时不查询个人文库/)
  assert.doesNotMatch(draft,/secret-dir|C:\/Fixture|DEMO_/)
  assert.deepEqual(requests.filter(q=>q.type==='tools.v1').map(q=>q.command),['scan'])
  await fits(page,'.tg-group,.tool-settings,.tg-setup,.tg-prompts,.tg-options,.tg-install')
})

test('Local configuration uses revision-bound choices, preserves other edits, and keeps failed selection visible',async t=>{
  const host=await chromium.launch({headless:true})
  t.after(()=>host.close())
  const page=await host.newPage({viewport:{width:320,height:650}})
  page.setDefaultTimeout(4000)
  await page.setContent('<main id="main"></main>')
  const data=structuredClone(scan)
  const value='C:/Example/long-only-for-layout/'+('t'.repeat(70))+'/tesseract.exe'
  const item=data.items.find(t=>t.id==='tesseract')
  Object.assign(item,{index:0,value,state:'available',choices:['chi_sim+eng','eng'].map(profile=>({value,data:'C:/Example/tessdata',profile}))})
  Object.assign(data.items.find(t=>t.id==='paddle'),{index:0,choices:[{value:'C:/Example/paddleocr.exe',profile:'PP-OCRv6_medium',data:'C:/Example/models'}]})
  const harness=await build({bundle:true,platform:'browser',write:false,target:'es2022',
    define:{'process.env.NODE_ENV':'"production"'},
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import React from 'react'
      import {createRoot} from 'react-dom/client'
      import {LoadedTools} from './packages/ui/LoadedTools.tsx'
      import {styles} from './packages/ui/styles.ts'
      const data=${JSON.stringify(data)}
      window.log=[]
      const send=async q=>{
        window.log.push(q)
        if(q.command==='select'){
          if(window.fail)throw Error('工具配置已变化，请重新扫描后确认。')
          const t=data.items.find(t=>t.id===q.id)
          t.index=q.pick==='auto'?0:q.pick
          t.state=q.pick==='auto'?'available':'configured'
          data.revision='b'.repeat(64)
        }
        return structuredClone(data)
      }
      createRoot(document.getElementById('main')).render(<div className="dwt"><style>{styles}</style><LoadedTools home send={send}/></div>)
    `}})
  await page.addScriptTag({content:harness.outputFiles[0].text})
  const button=name=>page.getByRole('button',{name,exact:true})
  await page.locator('.tg-mineru>summary').click()
  const address=page.getByLabel('MinerU 本机 API 地址')
  await address.fill('http://localhost:18456')
  const row=page.locator('[data-tool=tesseract]')
  await row.locator('summary').click()
  const select=page.getByLabel('Tesseract 识别语言')
  await select.selectOption({label:'英文'})
  await button('Tesseract 仅本次使用').click()
  await row.getByText(/本次会话已更新/).waitFor()
  assert.deepEqual(await page.evaluate(()=>window.log.at(-1)),{command:'select',id:'tesseract',revision:scan.revision,pick:1,remember:false})
  assert.equal(await address.inputValue(),'http://localhost:18456')
  await select.selectOption({label:'恢复自动检测'})
  await page.evaluate(()=>{window.fail=true})
  await button('Tesseract 保存到工作台').click()
  await row.getByRole('alert').waitFor()
  assert.equal(await select.inputValue(),'auto')
  assert.deepEqual(await page.evaluate(()=>window.log.at(-1)),{command:'select',id:'tesseract',revision:'b'.repeat(64),pick:'auto',remember:true})
  await page.evaluate(()=>{window.fail=false})
  await button('Tesseract 保存到工作台').click()
  await row.getByText(/已保存到工作台/).waitFor()
  assert.equal(await row.locator('.tg-state').innerText(),'已找到')
  await page.locator('[data-tool=paddle]>summary').click()
  await page.getByLabel('PaddleOCR 识别模型').waitFor()
  await fits(page,'.tg-group,.tool-settings,.tg-install,.tg-save,.tg-install dl,.tg-install dd')
})

test('automatic installation waits for the user to finish custom module editing and return home',async t=>{
  let prepared=false,finished=false
  const {page,click,requests}=await home(t,375,850,{after(q,data){
    if(q.type!=='update.v1')return
    if(q.command==='status')prepared=true
    if(q.command==='apply')finished=true
    Object.assign(data,{enabled:true,latest:'1.2.1',phase:finished?'installed':prepared?'prepared':'downloading'})
  }})
  await click('创建模组')
  await page.getByLabel('创建要求').fill('沿用选中的规则。')
  await page.waitForTimeout(1600)
  assert.equal(prepared,true)
  assert.equal(requests.filter(q=>q.type==='update.v1'&&q.command==='apply').length,0)
  assert.equal(await page.getByLabel('创建要求').inputValue(),'沿用选中的规则。')
  await click('返回主页')
  await page.locator(tools).click()
  await page.getByText(/已安装 1\.2\.1/).waitFor()
  assert.equal(requests.filter(q=>q.type==='update.v1'&&q.command==='apply').length,1)
})
