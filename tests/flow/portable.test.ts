import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {initializeWorkspace} from '../../packages/contracts/initialize.ts'
import {forOtherAgent,skillGithub,workbenchSkill,workbenchSource,workspaceAgentBlock} from '../../packages/contracts/portable.ts'
import {composeBookPrompt,type Choice} from '../../packages/contracts/compose-book.ts'

test('workspace and portable skill point to the matching package without altering task copies',()=>{
  const rootPkg=JSON.parse(readFileSync('package.json','utf8'))
  const lock=JSON.parse(readFileSync('package-lock.json','utf8'))
  assert.equal(rootPkg.version,'0.3.13')
  assert.equal(lock.version,rootPkg.version)
  assert.equal(lock.packages[''].version,rootPkg.version)
  const file=(path:string)=>readFileSync(join('skills',workbenchSkill,path),'utf8')
  const doc=file('SKILL.md').replaceAll('\r\n','\n')
  assert.ok(doc.startsWith('---\nname: '+workbenchSkill+'\ndescription: '))
  assert.ok(file('agents/openai.yaml').includes('$'+workbenchSkill))
  assert.equal(file('LICENSE'),readFileSync('LICENSE','utf8'))
  const pkg=JSON.parse(readFileSync('packages/adapters/dsh/package.json','utf8'))
  assert.equal(pkg.name,workbenchSkill)
  assert.equal(pkg.version,'0.3.13')
  assert.equal(pkg.version,rootPkg.version)
  assert.equal(pkg.engines.dsh,'>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.5 <0.4.0-0 || 0.4.0-rc.1 || 0.4.0-rc.2 || 0.4.1-alpha.1')
  for(const name of ['@deepseek-ai/dsh-home-paths','@deepseek-ai/dsh-llm','@deepseek-ai/dsh-typert-protocol'])
    assert.equal(pkg.peerDependencies[name],'^0.2.2-rc.5 || ^0.3.0-rc.5 || 0.4.0-rc.1 || 0.4.0-rc.2 || 0.4.1-alpha.1')
  assert.equal(pkg.peerDependencies['dsh-better-sidebar'],'0.32.1 || ^0.36.0 || ^0.37.0')
  assert.equal(workbenchSource,'https://github.com/YanagionSabigi/DSH-translation-workbench/tree/v0.3.13')
  assert.equal(skillGithub,'https://github.com/YanagionSabigi/DSH-translation-workbench/tree/v0.3.13/skills/'+workbenchSkill)
  assert.deepEqual(workspaceAgentBlock.match(/^WORKBENCH_SKILL_GITHUB=.*$/gm),['WORKBENCH_SKILL_GITHUB='+skillGithub])
  assert.ok(doc.includes('WORKBENCH_SKILL_GITHUB='+skillGithub))
  assert.match(workspaceAgentBlock,/也可从上方已确认的 GitHub 来源下载对应版本/)
  assert.match(doc,/draft-v1[\s\S]*restore[\s\S]*redraw[\s\S]*review/)
  assert.ok(doc.includes('version: "'+rootPkg.version+'"'))
  assert.match(doc,/draft-v2[\s\S]*扫描版.*电子版.*formula \+ keep.*formula \+ review.*uncertain.*suspect.*error/)
  assert.match(file('agents/openai.yaml'),/图片与公式初筛/)
  assert.ok(readFileSync('docs/WORKSPACE.md','utf8').replaceAll('\r\n','\n').includes(workspaceAgentBlock))
  assert.match(initializeWorkspace,/保留已经填写的可信来源.*空占位.*禁用远程来源/)
  assert.ok(workspaceAgentBlock.includes('skills/'+workbenchSkill+'/'))
  assert.equal(initializeWorkspace.split(workspaceAgentBlock).length,2)
  assert.match(initializeWorkspace,/只补缺项.*初始化时不下载或安装技能/)
  const task='任务号 03\n使用原文件　「一册 #2」\n\n另存 译文/一册/01.md\n'
  const copy=forOtherAgent(task)
  assert.ok(copy.startsWith('$'+workbenchSkill+'\n'))
  assert.ok(copy.endsWith(task))
  assert.match(copy,/相同的书稿工作区/)
  assert.doesNotMatch(copy,/https?:\/\/|[A-Za-z]:[\\/]/)
})

test('portable install accepts an explicit skill root, verifies a retry and refuses local changes',()=>{
  mkdirSync('.local/tmp',{recursive:true})
  const root=mkdtempSync('.local/tmp/接收技能-')
  const run=()=>spawnSync(process.execPath,['tools/install-skill.mjs',root],{encoding:'utf8'})
  assert.equal(run().status,0)
  assert.equal(run().status,0)
  const target=join(root,workbenchSkill,'SKILL.md')
  assert.ok(readFileSync(target,'utf8').includes(skillGithub))
  writeFileSync(target,'local edit')
  assert.equal(run().status,1)
  assert.equal(readFileSync(target,'utf8'),'local edit')
})

test('a direct PDF prompt carries the chosen OCR strategy and never exports local service details',()=>{
  const book={input:'源文件/第一卷.PDF',project:'翻译项目/卷一',work:'翻译项目/卷一/工作文件',
    template:'预设配置/输出模板/EPUB',domain:'预设配置/翻译模组/数学'}
  const options:Choice={stage:'quick',domain:'math',format:'epub',template:'epub',checks:['math'],white:false,article:false}
  const scan={mode:'ocr',engine:'tesseract'} as const
  const direct=composeBookPrompt({...options,scan},book)
  assert.match(direct,/非空页都用本机 OCR 工具 .tesseract./)
  assert.match(direct,/以本次提示词指定的文字层策略和 OCR 工具为准/)
  const automatic=composeBookPrompt({...options,stage:'layout',scan:{mode:'auto',engine:'mineru-api'}},book)
  assert.match(automatic,/文字页先读文字层.*mineru-api/)
  const text=composeBookPrompt({...options,scan:{...scan,mode:'text'}},book)
  assert.match(text,/仅使用已有文字层/)
  assert.doesNotMatch(text,/tesseract/)
  for(const unrelated of [
    composeBookPrompt({...options,stage:'checks',scan},book),
    composeBookPrompt({...options,stage:'cover',scan},book),
    composeBookPrompt({...options,scan},{...book,input:'工作文件/cache.json',originalPdf:book.input}),
    composeBookPrompt({...options,scan:{...scan,engine:'http://127.0.0.1:1234'}},book),
  ])assert.doesNotMatch(unrelated,/本机 OCR 工具|tesseract|127\.0\.0\.1/)
})
