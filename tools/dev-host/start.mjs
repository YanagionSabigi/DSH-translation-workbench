import {existsSync, readFileSync, mkdirSync, writeFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {spawn, spawnSync} from 'node:child_process'
import {isAbsolute,join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {dev, root, bundle} from './build.mjs'
import {announce,reopen} from './reopen.mjs'
import {pluginName} from '../../packages/adapters/dsh/descriptor.mjs'

function instance(testId) {
  if (testId !== undefined && (typeof testId !== 'string' || !/^[a-z0-9-]{1,64}$/.test(testId))) {
    throw Error('无效的测试实例标识')
  }
  return testId ? join('.local', 'e2e', testId) : '.local'
}

function publicationRoot(local, testId) {
  const privateEvidence=process.env.WORKBENCH_TEST_EVIDENCE
  if (testId && privateEvidence && isAbsolute(privateEvidence)) {
    return join(privateEvidence,testId,'publication')
  }
  const config = join(local,'publication.json')
  if (!testId && existsSync(config)) {
    try {
      const value=JSON.parse(readFileSync(config,'utf8').replace(/^\uFEFF/, '')).projectsRoot
      if (value===undefined) return join(local,'publication')
      if (typeof value==='string' && isAbsolute(value)) return value
    } catch { /* optional publication setup must not break G1 */ }
    return undefined
  }
  return join(local,'publication')
}

export function prepare({port = 17361, enabled = true, live = false, testId, openBrowser = false} = {}) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('请指定有效的开发端口')
  const location = instance(testId)
  const local = join(root, location)
  // Resolving from the profile finds the separately locked runtime in tools/dev-host.
  const home = join(dev, location, 'dsh-home-v1', live ? 'live' : 'demo')
  const agents = join(local, 'agents-home', live ? 'live' : 'demo')
  const cwd = join(local, 'sandbox')
  const projects = join(local, 'projects', live ? 'live' : 'demo')
  for (const dir of [home, agents, cwd, projects]) mkdirSync(dir, {recursive: true})
  const editions=publicationRoot(local,testId)
  const env = {...process.env, DSH_HOME: home, DSH_AGENTS_HOME: agents, WORKBENCH_PROJECTS: projects,
    WORKBENCH_TOOLS_DIR:local,
    WORKBENCH_PUBLICATION_CONFIG: join(root,'.local','publication.json'),
    WORKBENCH_PUBLICATION_DIR: editions ? join(editions,live?'live':'demo') : '',
    WORKBENCH_MODE: live ? 'dsh-agent' : 'fixture'}
  if (!live) delete env.DEEPSEEK_API_KEY
  // DSH otherwise creates a first-use workspace in the OS Documents directory.
  const patch = join(home, 'cordis.patch.yml')
  if (!existsSync(patch)) {
    const config = '- id: workspace-controller\n  name: "@deepseek-ai/dsh-api-workspace-controller"\n' +
      '  config:\n    documentsDirectory: ' + JSON.stringify(cwd) + '\n'
    writeFileSync(patch, config, {flag:'wx'})
  }
  const bin = join(dev, 'node_modules/@deepseek-ai/dsh/lib/bin.js')
  const web = join(home, 'profiles/web')
  const manifest = join(web, 'package.json')
  if (!existsSync(manifest)) {
    const init = spawnSync(process.execPath, [bin, 'web', '--help'], {env, cwd, encoding: 'utf8'})
    if (init.status !== 0) throw Error(init.stderr || '运行 npm --prefix tools/dev-host ci 后重试')
  }
  const profile = JSON.parse(readFileSync(manifest, 'utf8'))
  if (profile.name !== 'dsh-profile-web') throw Error('开发目录的 profile 与预期不符')
  const pkgs = JSON.parse(readFileSync(join(dev, 'package.json'), 'utf8')).dependencies
  const sidebar = 'dsh-better-sidebar'
  profile.dependencies[sidebar] = pkgs[sidebar]
  const bundles = profile.dsh.profile.bundles.filter(name => name !== sidebar && name !== pluginName)
  bundles.push(sidebar)
  if (enabled) {
    bundles.push(pluginName)
    profile.dependencies[pluginName] = JSON.parse(readFileSync(join(root, 'packages/adapters/dsh/package.json'))).version
  } else delete profile.dependencies[pluginName]
  profile.dsh.profile.bundles = bundles
  writeFileSync(manifest, JSON.stringify(profile, null, 2) + '\n')
  const args = [bin, 'web', '--host', '127.0.0.1', '--port', String(port)]
  if (!openBrowser) args.push('--no-open')
  return {args, env, cwd, output: join(web, 'node_modules', pluginName)}
}

export async function start(options) {
  // Hold an OS-backed SQLite lock before editing the profile or recovering jobs.
  // An abrupt exit releases the lock without deleting files or guessing a PID.
  const local = join(root, instance(options?.testId))
  mkdirSync(local,{recursive:true})
  const lock = new DatabaseSync(join(local,'host-lock.sqlite'))
  try {lock.exec('BEGIN EXCLUSIVE')}
  catch (error) {
    lock.close()
    if (error.errcode === 5) throw Object.assign(Error('此工作台实例已在运行，请先退出后再启动。'),{code:'WORKBENCH_BUSY'})
    throw error
  }
  try {
    const {args, env, cwd, output} = prepare(options)
    if (options?.enabled !== false) await bundle(output, options?.testId ? options.clientPlugins : undefined)
    const child = spawn(process.execPath, args, {cwd, env, windowsHide: true, stdio: options?.stdio ?? 'inherit'})
    const unpublish = announce(local,child,options)
    const release = () => {if (lock.isOpen) {unpublish();lock.close()}}
    child.once('exit', release)
    child.once('error', release)
    return child
  } catch (error) {
    lock.close()
    throw error
  }
}

export async function startOrReopen(options,open) {
  try {return await start(options)}
  catch (error) {
    if (error.code !== 'WORKBENCH_BUSY' || !options?.openBrowser) throw error
    await reopen(join(root,instance(options.testId)),options,open)
    return null
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.WORKBENCH_PORT ?? 17361)
  const live = process.argv.includes('--live')
  const openBrowser = process.argv.includes('--open')
  try {
    if (openBrowser) console.log('DSH 翻译工作台  ·  '+(live?'实机':'演示')+'  ·  本机端口 '+port)
    const child = await startOrReopen({port, enabled: !process.argv.includes('--without-plugin'), live, openBrowser})
    if (child) {
      if (openBrowser) {
        console.log('从右侧边栏打开“翻译工作台”。生成提示词只会填入草稿，由你发送。')
        if (live) console.log('请核对当前工作区和模型，发送后可能计费。')
        console.log('关闭网页后服务仍在运行。再次双击可回到工作台，完全退出请在本窗口按 Ctrl+C。')
      }
      let stopping=false
      for (const event of ['SIGINT', 'SIGTERM']) process.on(event, () => {stopping=true;child.kill()})
      child.on('exit', code => {process.exitCode = stopping ? 0 : code ?? 1})
      child.on('error', () => {console.error('启动 DSH 失败。请检查本机安装。');process.exitCode=1})
    } else console.log('已在原浏览器中重新打开工作台。')
  } catch (error) {
    console.error(error.message)
    process.exitCode=1
  }
}
