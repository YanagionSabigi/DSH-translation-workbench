import React,{useEffect,useState} from 'react'
import type {SessionAccess} from '../contracts/session.ts'
import {ToolGroups,toolStatus} from './home/ToolGroups.tsx'
import {localMineruBase,type LocalTool,type ToolClient,type ToolsSnapshot} from '../contracts/tools.ts'

type Target=LocalTool|'api'|'scan'
export function LoadedTools({send,home=false,session}:{send:ToolClient,home?:boolean,session?:SessionAccess}) {
  const [info,show]=useState<ToolsSnapshot>()
  const [address,change]=useState('')
  const [busy,lock]=useState(true)
  const [target,place]=useState<Target>('scan')
  const [message,tell]=useState('')
  const [error,fail]=useState('')
  function setSnapshot(data:ToolsSnapshot,resetAddress=true){
    show(data)
    if(resetAddress)change(data.items.find(item=>item.id==='api')?.value??'')
  }
  useEffect(()=>{
    let active=true
    lock(true);place('scan');tell('');fail('')
    void send({command:'scan'}).then(data=>{if(active)setSnapshot(data)})
      .catch(()=>{if(active)fail('工具发现暂不可用，可以重新扫描。')})
      .finally(()=>{if(active)lock(false)})
    return ()=>{active=false}
  },[send])
  const api=localMineruBase(address)
  const invalid=!!address.trim() && !api
  const current=info?.items.find(t=>t.id==='api')?.value
  const edit=()=>{tell('');fail('')}
  async function request(id:Target,remember=false,pick:number|'auto'='auto'){
    if(busy||(!info&&id!=='scan'))return
    lock(true);place(id);edit()
    try {
      const next=await send(id==='scan'?{command:'scan'}:
        id==='api'?{command:'configure',revision:info!.revision,address:address.trim(),remember}:
        {command:'select',revision:info!.revision,id,pick,remember})
      setSnapshot(next,id==='api'||(id==='scan'&&address===(current??'')))
      tell(id==='scan'?'已重新检查本机路径。':!remember?'本次会话已更新。':
        next.notice?'已保存到工作台。请留意环境变量的优先级。':'已保存到工作台。下次启动将自动加载。')
    } catch(e) {fail(e instanceof Error?e.message:'设置未生效，请重试。')}
    finally {lock(false)}
  }
  const feedback=(id:Target)=>id===target&&<>
    {message&&<span role="status" className="good">{message}</span>}
    {error&&<span role="alert">{error}</span>}
    {info?.notice&&<small>{info.notice}</small>}
  </>
  const settings=info?.items.some(item=>item.id==='api')&&<>
    <label>MinerU 本机 API 地址
      <input aria-label="MinerU 本机 API 地址" type="url" autoComplete="off" spellCheck={false} disabled={busy}
        value={address} maxLength={64} placeholder="http://127.0.0.1:8000"
        onChange={e=>{change(e.target.value);edit()}}/></label>
    <small>仅支持本机 HTTP 服务。留空停用，保存时不会连接。</small>
    {invalid?<span role="alert">请用本机 HTTP 地址和 1024–65535 的端口，无需密钥或查询参数。</span>:
      api&&<span className="tg-path">{api}</span>}
    <div className="tg-save">
      <button type="button" disabled={busy||invalid} onClick={()=>request('api')}>仅本次使用</button>
      <button type="button" className="primary" disabled={busy||invalid||!info.canSave} onClick={()=>request('api',true)}>保存到工作台</button>
    </div>
    {feedback('api')}
    {current&&<small>已配置 {current} · 仅选用该接口并开始提取后连接</small>}
  </>
  return <section className={'tool-shelf'+(home?' tg-tools':'')} aria-label="已加载工具">
    <div className="row spread"><h2>已加载工具</h2>
      <button type="button" className="quiet" disabled={busy} onClick={()=>request('scan')}>{home?'重新扫描':'重新检测工具'}</button></div>
    {!info&&!error&&<small role="status">正在检查本机工具…</small>}
    {feedback('scan')}
    {home?<ToolGroups info={info} session={session} settings={settings}
      controls={{busy,edit,canSave:!!info?.canSave,feedback,apply:(id,pick,remember)=>request(id,remember,pick)}}/>:
      info&&<>
        <div className="tool-list">{info.items.filter(t=>!['acrobat','zotero'].includes(t.id)).map(t=>
          <div key={t.id} className={'tool-'+t.state} title={t.note}>
            <i aria-hidden="true"/><b>{t.name}</b><small>{toolStatus(t)}</small>
          </div>)}
          {info.wereadConfigured!==undefined&&<div className={info.wereadConfigured?'tool-configured':'tool-missing'}
            title="只检查密钥是否存在。查询个人书架和批注时才连接微信读书。">
            <i aria-hidden="true"/><b>微信读书</b><small>{info.wereadConfigured?'已配置':'待设置'}</small>
          </div>}
        </div>
        <small>在主页「设置与接口」更改程序、模型或语言后，点「刷新识别器」。</small>
        {settings&&<details><summary>设置 MinerU 本机 API 地址</summary><div className="tool-settings">{settings}</div></details>}
      </>}
  </section>
}
