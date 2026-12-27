// Build in a fresh directory so an old dist/ can never leak into a release.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {bundle,root} from './dev-host/build.mjs'

const npm=process.env.npm_execpath
if(!npm)throw Error('Use npm run pack:plugin')
const dest=join(root,'.local','releases')
mkdirSync(dest,{recursive:true})
const dir=mkdtempSync(join(dest,'plugin-'))
const out=await bundle(join(dir,'package'))
const [{filename}]=JSON.parse(execFileSync(process.execPath,[npm,'pack','--ignore-scripts','--json','--pack-destination',dir],
  {cwd:out,encoding:'utf8',maxBuffer:1024*1024}))
const path=join(dir,filename)
const sha=createHash('sha256').update(readFileSync(path)).digest('hex')
writeFileSync(join(dir,'SHA256SUMS'),sha+'  '+filename+'\n',{flag:'wx'})
console.log(path+'\nSHA-256  '+sha)
