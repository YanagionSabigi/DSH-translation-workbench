/** Local-only, printable review sheet. No external fonts, scripts, assets or network dependencies. */
export const paperStyles=`
*{box-sizing:border-box}
html{color-scheme:light;background:#f7f7f2}
body{margin:0 auto;padding:42px clamp(14px,5vw,60px);max-width:1120px;color:#1c3331;
  font:16px/1.75 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
header{padding-bottom:20px}
.top,.meta,header div,footer,nav{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.top,.meta,header div,footer{justify-content:space-between}
.top{border-bottom:1px solid #bdccc7;padding-bottom:12px}
.top b{color:#145d54;letter-spacing:.06em}
h1,h2{margin:0;font-family:Georgia,"Songti SC",SimSun,serif;line-height:1.45}
h1{font-size:clamp(24px,3vw,34px);margin:22px 0 10px}
h2{font-size:23px}
h3,small,.top,nav,footer{font:14px/1.65 system-ui,"Microsoft YaHei",sans-serif;color:#546964}
h3{margin:0 0 6px;color:#215d53;font-weight:600}
p{margin:0;white-space:pre-wrap}
nav{gap:8px;margin-top:20px}
a{color:#175d56;text-underline-offset:4px}
nav a{background:white;border:1px solid #c8d4cf;padding:6px 13px;border-radius:6px;text-decoration:none}
nav a:hover,nav a:focus{border-color:#175d56}
article{background:white;border:1px solid #d7dfda;border-radius:14px;margin-bottom:24px;
  padding:clamp(15px,3vw,32px);scroll-margin-top:16px}
article:target{border-color:#468775}
.meta{margin-bottom:18px}
.meta b{color:#14624f;font-size:14px;background:#e6f3ec;padding:2px 12px;border-radius:6px}
.meta b.warn{background:#fbefd5;color:#90511f}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.pair div,.plain{background:#f4f6f6;border-radius:8px;padding:14px 18px}
.notes{padding:14px 18px;background:#fbf6eb;border-radius:8px;margin-top:10px}
.notes div{background:none;padding:0}
.notes h3{color:#784d27}
.source{border-left:3px solid #d69f3e;padding-left:16px;margin:20px 0}
.source p{font:19px/1.55 Georgia,serif}
.current,.why{margin-top:16px}
.change div{font-size:18px}
.change div:first-child{border-top:2px solid #c48982}
.change div:last-child{border-top:2px solid #569386}
mark{background:#fff1c0;color:inherit;border-bottom:2px solid #d69f3e}
del{background:#fce3dd;color:#832e25}
ins{background:#d7f1e7;color:#075b43;text-underline-offset:3px}
footer{border-top:1px solid #dae3de;padding-top:12px}
@media(max-width:640px){
  .pair{grid-template-columns:minmax(0,1fr);gap:10px}
  .pair div,.plain,.notes{padding:12px}
  .notes div{padding:0}
  body{padding-top:22px;font-size:15px}
  nav a{padding:5px 10px;font-size:13px}
  .meta{gap:6px}
}
@page{margin:18mm 15mm}
@media print{
  html{background:white}
  body{margin:0;padding:0;font-size:11pt;print-color-adjust:exact}
  nav,footer a{display:none}
  header{padding-bottom:12px}
  article{padding:12px 0;border-width:1px 0 0;border-radius:0;break-inside:avoid;margin-bottom:12px}
  .pair{grid-template-columns:repeat(2,minmax(0,1fr))}
  h1{font-size:18pt}h2{font-size:15pt}h3{break-after:avoid}
  .change div,.source p{font-size:12pt}
  p{orphans:2;widows:2}
}
`
