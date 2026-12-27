import {chromium} from 'playwright'
import {once} from 'node:events'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {start} from '../../../tools/dev-host/start.mjs'
import {root} from '../../../tools/dev-host/build.mjs'

export const evidence = join(root, '.local/evidence')
export const entry = page => page.getByRole('button', {name: /^翻译工作台/})

// The retired reader and studio are exercised in a separate test bundle.
// No runtime switch or shortcut is added to the normal session client.
export function startStandaloneHost(options){
  if(!options.testId)throw Error('A disposable test profile is required')
  return start({...options,clientPlugins:[{
    name:'standalone-project-test',
    setup(build){
      build.onResolve({filter:/^\.\.\/\.\.\/ui\/Panel\.tsx$/},()=>({
        path:join(root,'packages','ui','StandalonePanel.tsx'),
      }))
    },
  }]})
}

/** Only the browser consumes the ephemeral web ticket. Never include it in test reports. */
export async function launchHost({port, enabled = true, live = false, testId, startHost=start}) {
  const child = await startHost({port, enabled, live, testId, stdio: ['ignore', 'pipe', 'pipe']})
  let log = ''
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('DSH did not print a loopback login link')), 90000)
    const read = data => {
      log = (log + data).slice(-8192)
      const url = log.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]+(?=\s)/)?.[0]
      if (url && new URL(url).port === String(port)) {
        clearTimeout(timeout)
        resolve(url)
      }
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.once('exit', code => {
      clearTimeout(timeout)
      reject(Error('Development host exited with code ' + code))
    })
  })
  const close = async () => {
    if (child.exitCode != null || child.signalCode != null) return
    const exited = once(child, 'exit')
    child.kill()
    await exited
  }
  try {return {url: await ready, close}}
  catch (error) {await close(); throw error}
}

export async function openSidebar(page, url) {
  await page.goto(url, {waitUntil: 'domcontentloaded'}).catch(() => {throw Error('Cannot reach the development host')})
  const button = name => page.getByRole('button', {name, exact: true})
  const next = button('继续')
  const login = page.getByRole('dialog', {name: '开始使用'})
  // DSH shows first-run dialogs asynchronously, sometimes after the sidebar is mounted.
  await page.addLocatorHandler(next, () => next.click(), {times: 1})
  await page.addLocatorHandler(login, () => login.getByRole('button', {name: '关闭', exact: true}).click())
  await next.or(login).or(button('打开右侧边栏')).or(button('收起右侧边栏')).first().waitFor()
  if (await next.isVisible() || await login.isVisible()) await page.locator('body').click({trial:true})
  const toggle = button('打开右侧边栏')
  await toggle.or(button('收起右侧边栏')).first().waitFor()
  if (await toggle.isVisible()) await toggle.click()
  await page.getByRole('tablist').first().waitFor()
}

export async function withWeb(options, fn) {
  mkdirSync(evidence, {recursive: true})
  const host = await launchHost(options)
  let browser
  try {
    browser = await chromium.launch({headless: true})
    const page = await browser.newPage({viewport: {width: 1460, height: 940}, locale: 'zh-CN'})
    page.setDefaultTimeout(36000)
    await openSidebar(page, host.url)
    await fn(page)
  } finally {
    await browser?.close()
    await host.close()
  }
}
