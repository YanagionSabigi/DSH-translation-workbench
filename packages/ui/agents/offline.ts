import type {Reading} from '../../contracts/model.ts'
import {escapeHtml} from './board.ts'
import {offlineRuntime} from './offline-runtime.ts'

export function readingPage(page:Reading):string{
  const nonce=crypto.randomUUID().replaceAll('-','')
  const data=JSON.stringify(page).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026')
  return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'nonce-${nonce}';base-uri 'none';form-action 'none'">
<title>${escapeHtml(page.title)} · 离线阅读</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f7f7f3;color:#172b2b;line-height:1.65;font-family:system-ui,"Microsoft Yahei",sans-serif;overflow-wrap:anywhere}
main,header{width:min(1160px,92%);margin:auto}
header{padding:30px 0 20px;border-bottom:1px solid #dce1dc}
h1,h2,h3,p,blockquote{margin:0}h1{font:700 28px/1.6 SimSun,serif;margin:4px 0}
small,header p,#where,#message{color:#586969;font-size:13px}
header b{color:#0a685a;font-size:14px}
main{display:grid;grid-template-columns:minmax(0,1fr) minmax(330px,34%);gap:5%;padding-bottom:48px}
.line,.bar{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
article{padding:23px 0;border-bottom:1px solid #dce1dc}
article h2{font-size:15px;color:#126359}
article p{white-space:pre-wrap;font-size:18px;line-height:1.85;margin:5px 0 10px}
[data-layer=source]{font:19px/1.7 Georgia,serif;color:#405050}
::selection{background:#ffe3a4;color:#222}
button,input,textarea,.file{font:inherit;font-size:14px;color:inherit;background:white;border-radius:7px;border:1px solid #c6d3cf;padding:8px 12px}
button,.file{cursor:pointer}
button:hover,.file:hover{background:#edf4f1}
button:disabled{opacity:.6;cursor:not-allowed}
button:focus-visible,input:focus-visible,textarea:focus-visible,.file:focus-within{outline:2px solid #137365}
.line button,section button{color:#126359;background:transparent;border-color:transparent;padding-inline:0;font-size:13px}
.line button:hover,section button:hover{text-decoration:underline}
.line{margin-top:4px}
aside{position:sticky;top:14px;max-height:calc(100vh - 28px);overflow:auto;align-self:start;padding:20px;background:white;border:1px solid #dce1dc;border-radius:12px;margin-top:22px}
aside h2{font-size:18px}
aside label{display:block;font-size:14px;margin:12px 0}
[hidden]{display:none!important}
textarea,input{display:block;margin-top:5px;width:100%;resize:vertical;line-height:1.6}
blockquote{margin:10px 0;padding:10px 12px;background:#fcf6e7;border-left:3px solid #b0843d;font-size:14px;white-space:pre-wrap;max-height:155px;overflow:auto}
.primary{background:#126359;color:white;border-color:#126359}.primary:hover{background:#0b4b43}
h3{font-size:15px;border-top:1px solid #dce1dc;margin-top:18px;padding-top:14px}
section{border-bottom:1px solid #e8eeeb;margin-bottom:12px}
section p{font-size:14px;white-space:pre-wrap}
section button{margin-right:18px}
.file{position:relative;display:inline-block;margin:0}
.file input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
#message{background:#f0f6f4;padding:10px 12px;margin-top:14px}
#list{margin-top:12px}
@media(max-width:839px){main{display:block}aside{position:static;max-height:none;padding:16px}header{padding:19px 0 15px}h1{font-size:23px}article p{font-size:17px}}
</style></head><body>
<header><div class="line"><b>翻译工作台　/　离线阅读</b><small>底稿 v${page.base_revision}　·　${page.rows.length} 段</small></div>
<h1>${escapeHtml(page.title)}</h1>
<p>在原文或译文上划线，跨段时请从同一种文字开始和结束。阅读想法只有下载成文件才能保存。交回正式反馈后，由工作台另行审校。</p></header>
<main><div id="pages"></div>
<aside id="editor"><div class="bar"><h2>阅读反馈</h2><span id="where"></span></div>
<blockquote id="quote"></blockquote>
<label>阅读想法<textarea id="thought" maxlength="2000" rows="3" placeholder="哪里有疑问？为什么想改？"></textarea></label>
<label id="replace-field">建议替换为<textarea id="replacement" rows="2" maxlength="12000" placeholder="选填，只替换上方划线"></textarea></label>
<div class="bar"><button id="clear">取消本条</button><button class="primary" id="add">加入反馈</button></div>
<p id="message" role="status">当前页面不自动保存。恢复时请使用同一份阅读页。</p>
<h3 class="line"><span>本轮意见</span><span id="count"></span></h3>
<label>读者署名<input id="reader" placeholder="可填写化名" maxlength="48"></label>
<div class="bar"><label class="file">恢复 JSON<input id="restore" type="file" accept=".json,application/json"></label>
<button id="save">下载草稿</button><button class="primary" id="submit">下载正式反馈</button></div>
<div id="list"></div></aside></main>
<script id="reading-data" nonce="${nonce}" type="application/json">${data}</script>
<script nonce="${nonce}">(${offlineRuntime.toString()})();</script></body></html>`
}
