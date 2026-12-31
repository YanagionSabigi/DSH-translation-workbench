import templateFiles from '../../packages/core/flow/template-files.json' with {type:'json'}
import {build} from 'esbuild'
import {copyFileSync, mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve, join, dirname} from 'node:path'
import {pluginName} from '../../packages/adapters/dsh/descriptor.mjs'

export const root = fileURLToPath(new URL('../../', import.meta.url))
export const dev = fileURLToPath(new URL('./', import.meta.url))
const adapter = join(root, 'packages/adapters/dsh')

export async function bundle(out = resolve(adapter, 'dist'), clientPlugins = []) {
  mkdirSync(out, {recursive: true})
  for (const name of ['package.json', 'cordis.patch.yml', 'icon.svg']) {
    copyFileSync(join(adapter, name), join(out, name))
  }
  for(const name of ['LICENSE','THIRD_PARTY.md','LICENSE-MIT.txt']){
    copyFileSync(join(root,name),join(out,name))
  }
  copyFileSync(join(root,'node_modules/@xmldom/xmldom/LICENSE'),join(out,'xmldom-LICENSE'))
  copyFileSync(join(root,'packages/core/flow/templates/ORIGIN.md'),join(out,'TEMPLATES.md'))
  // Only the reviewed, named resources are packaged. Never copy a workspace.
  for(const file of ['SKILL.md','agents/openai.yaml','LICENSE']){
    const resource=join('skills',pluginName,file)
    mkdirSync(dirname(join(out,resource)),{recursive:true})
    copyFileSync(join(root,resource),join(out,resource))
  }
  for(const [group,entries] of Object.entries(templateFiles)){
    for(const file of Object.keys(entries)){
      const to=join(out,'templates',group,file)
      mkdirSync(dirname(to),{recursive:true})
      copyFileSync(join(root,'packages/core/flow/templates',group,file),to)
    }
  }
  // Distribute only conversion code and static styles. Never recursively
  // include developer caches, personal engine paths or project data.
  const workerFiles=[
    'pdf_epub.py','reading_notes.py','studio.py','owned.py','document.py','native.py','pipeline.py','requirements.txt',
    'ocr/__init__.py','ocr/registry.py','ocr/batches.py','ocr/local_tasks.py','ocr/middle.py','ocr/mineru.py','ocr/windows.py','ocr/windows.ps1',
    'ocr/lines.py','ocr/paddle_runner.py',
    'export/__init__.py','export/writer.py','export/notes.py','export/math_assets.py','export/math_tex.py','export/design.py','export/typeset.py','export/plate.py','export/press.py','export/reader.py',
    ...['__init__.py','ORIGIN.md','assets/book.css','epub_build.py','epub_chemistry.py','epub_figures.py',
      'epub_navigation.py','epub_publication.py','support.py'].map(file=>'export/skill/'+file),
  ]
  for (const file of workerFiles) {
    const to=join(out,'workers',file)
    mkdirSync(dirname(to),{recursive:true})
    copyFileSync(join(root,'workers',file),to)
  }
  await build({
    entryPoints:[join(root,'packages/math/worker.ts')],outfile:join(out,'workers/export/math.cjs'),
    bundle:true,platform:'node',target:'node24',format:'cjs',minify:true,
  })
  for(const name of ['modern-tar','semver']){
    copyFileSync(join(root,'node_modules',name,'LICENSE'),join(out,name+'-LICENSE'))
  }
  copyFileSync(join(root,'node_modules/@noble/hashes/LICENSE'),join(out,'noble-hashes-LICENSE'))
  copyFileSync(join(root,'node_modules/mathjax-full/LICENSE'),join(out,'workers/export/MathJax-LICENSE'))
  await build({
    absWorkingDir: adapter, entryPoints: ['host.mjs', 'typert.mjs'], outdir: out, bundle: true,
    platform: 'node', format: 'esm', target: 'node24', external: ['@deepseek-ai/*', 'zod'],
  })
  await build({
    absWorkingDir: adapter, entryPoints: ['client.jsx'], outfile: join(out, 'client.js'), plugins: clientPlugins,
    bundle: true, platform: 'browser', target: 'es2022', format: 'cjs', jsx: 'transform',
    external: ['react', 'react-dom', 'zod'],
    banner: {js: 'window.__ModuleLoader__.load({ id: ' + JSON.stringify(pluginName) + ', factory(require) { const module = {exports: {}};'},
    footer: {js: 'return module.exports; } });'},
    define: {'process.env.NODE_ENV': '"production"'},
  })
  return out
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(await bundle())
