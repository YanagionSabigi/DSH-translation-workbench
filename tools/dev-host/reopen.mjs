// The SQLite lock in start.mjs is the sole authority to start a host.
// Its owner advertises only non-secret facts over a local, read-only pipe.
// Neither launcher persists or forwards a DSH login link.
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {createConnection,createServer} from 'node:net'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'

const windows=process.platform==='win32'
const run=promisify(execFile)
const system=name=>join(process.env.SystemRoot??'C:\\Windows','System32',name)
const endpoint=local=>windows?'\\\\.\\pipe\\dsh-flow-'+createHash('sha256').update(local.toLowerCase()).digest('hex').slice(0,24)
  :join(local,'host-info.sock')

export function announce(local,child,{port=17361,live=false,enabled=true}={}){
  const reply=JSON.stringify({port,live,enabled,pid:child.pid})
  const server=createServer(socket=>{
    socket.on('error',()=>{})
    socket.setTimeout(1000,()=>socket.destroy())
    socket.end(reply)
  })
  // A failed or unavailable status pipe must never release the host lock.
  server.on('error',()=>console.warn('本窗口仍可使用。再次打开时，请使用原浏览器中的工作台地址。'))
  server.listen(endpoint(local)).unref()
  return ()=>server.close()
}

function status(local){
  return new Promise(resolve=>{
    const socket=createConnection(endpoint(local))
    let text=''
    socket.setTimeout(800,()=>socket.destroy())
    socket.on('data',part=>{text+=part;if(text.length>256)socket.destroy()})
    socket.on('error',()=>resolve())
    socket.on('close',()=>resolve())
    socket.on('end',()=>{
      try{resolve(JSON.parse(text))}catch{resolve()}
    })
  })
}

async function listening(port,pid){
  if(windows){
    // An unrelated service on this port (including during startup) is never opened.
    const {stdout}=await run(system('netstat.exe'),['-ano','-p','tcp'],{windowsHide:true,timeout:3500,maxBuffer:4*1024*1024})
    return stdout.split(/\r?\n/).some(line=>{
      const fields=line.trim().split(/\s+/)
      return fields[1]==='127.0.0.1:'+port&&fields[2]==='0.0.0.0:0'&&fields.at(-1)===String(pid)
    })
  }
  return new Promise(resolve=>{
    const socket=createConnection({port,host:'127.0.0.1'})
    socket.setTimeout(800,()=>socket.destroy())
    socket.on('error',()=>resolve(false))
    socket.on('connect',()=>{resolve(true);socket.destroy()})
    socket.on('close',()=>resolve(false))
  })
}

async function browser(url){
  if(windows)await run(system('rundll32.exe'),['url.dll,FileProtocolHandler',url],{windowsHide:true})
  else await run(process.platform==='darwin'?'open':'xdg-open',[url])
}

export async function reopen(local,{port=17361,live=false,enabled=true},open=browser){
  // A rapid second double click may arrive while the first host is still bundling.
  const end=Date.now()+8000
  let active
  do{
    active=await status(local)
    if(active&&Number.isSafeInteger(active.pid)&&active.pid>0){
      if(active.live!==live||active.enabled!==enabled)throw Error('另一种模式正在运行。请先在原窗口按 Ctrl+C 退出，再切换模式。')
      if(active.port!==port)throw Error('工作台正在使用其他端口。请回到原窗口查看地址，或按 Ctrl+C 退出后重开。')
      if(await listening(port,active.pid).catch(()=>false)){
        const url='http://127.0.0.1:'+port+'/'
        try{await open(url)}catch{throw Error('工作台仍在运行。请在原浏览器中打开 '+url)}
        return
      }
    }
    await delay(350)
  }while(Date.now()<end)
  throw Error('工作台正在启动或旧窗口仍在运行。请查看原窗口，稍后再双击。无需删除项目文件。')
}
