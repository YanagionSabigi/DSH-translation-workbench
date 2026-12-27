import {projectStyles} from './flow/project-style.ts'
import {flowStyles} from './flow/style.ts'
import {toolStyles} from './tool-styles.ts'
import {roleStyles} from './agents/style.ts'
import {studioControls} from './studio/controls-css.ts'
import {studioPreview} from './studio/preview-css.ts'
import {editionStyles} from './edition-styles.ts'
/* The panel shares DSH light/dark semantic colors. Never style the surrounding shell. */
export const styles = `
.dwt {
  --paper:var(--dsw-alias-bg-base,#fff);
  --ink:var(--dsw-alias-label-primary,rgb(15,17,21));
  --mute:var(--dsw-alias-label-secondary,rgb(97,102,107));
  --gold:var(--dsw-static-amber-500,rgb(245,158,11));
  --pine:color-mix(in srgb,#15796b 78%,var(--ink));
  --paperwash:color-mix(in srgb,#15796b 8%,var(--paper));
  --pine-ring:color-mix(in srgb,var(--pine) 22%,transparent);
  --brand:var(--dsw-alias-state-business-primary,rgb(65,118,230));
  --accent:color-mix(in srgb,var(--brand) 64%,var(--ink));
  --ok:color-mix(in srgb,var(--dsw-alias-state-success-primary,rgb(34,197,94)) 44%,var(--ink));
  --warn:color-mix(in srgb,var(--dsw-alias-state-error-primary,firebrick) 64%,var(--ink));
  --wash:color-mix(in srgb,var(--brand) 7%,var(--paper));
  --soft:color-mix(in srgb,var(--ink) 4%,var(--paper));
  --line:color-mix(in srgb,var(--ink) 13%,var(--paper));
  --edge:color-mix(in srgb,var(--ink) 23%,var(--paper));
  --round:var(--dsw-radius-md,9px);
  --gutter:clamp(16px,4.5cqi,40px);
  container:dwt / inline-size;
  width:100%;height:100%;min-height:0;min-width:0;
  display:flex;flex-direction:column;isolation:isolate;overflow:hidden;
  color:var(--ink);background:var(--paper);text-align:left;
  font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei UI","PingFang SC",sans-serif;
  overflow-wrap:anywhere;letter-spacing:normal;user-select:text;
}
.dwt:fullscreen{width:100vw;height:100vh}
.dwt *,.dwt *::before,.dwt *::after{box-sizing:border-box}
.dwt :is(h1,h2,p,dl,dd,blockquote,pre,form){margin:0}
.dwt h1,.dwt h2{color:var(--ink);font-weight:600;line-height:1.36;letter-spacing:0}
.dwt h1{font-size:24px}.dwt h2{font-size:16px}
.dwt small,.dwt .subtle,.dwt .eyebrow,.dwt .num{font-size:12px;color:var(--mute);line-height:1.65}
.dwt b,.dwt strong,.dwt .num{font-weight:600}
.dwt .good{color:var(--ok);font-size:13px;font-weight:600}
.dwt .warn,.dwt [role=alert]{color:var(--warn)}
.dwt button {
  display:inline-flex;align-items:center;justify-content:center;gap:6px;flex-shrink:0;
  border:1px solid var(--edge);background:var(--paper);color:var(--ink);
  border-radius:var(--round);padding:6px 12px;min-height:34px;
  font:inherit;font-size:13px;line-height:20px;font-weight:500;cursor:pointer;text-decoration:none;
}
.dwt button:hover:not(:disabled){background:var(--soft);border-color:var(--mute)}
.dwt button.quiet{background:transparent;color:var(--mute);border-color:transparent;padding-inline:8px}
.dwt button.quiet:hover:not(:disabled){color:var(--ink);border-color:transparent}
.dwt button.primary{background:var(--accent);border-color:transparent;color:var(--paper);font-weight:600;padding-inline:16px}
.dwt button.primary:hover:not(:disabled){background:color-mix(in srgb,var(--ink) 22%,var(--accent));border-color:transparent}
.dwt button:disabled{cursor:not-allowed;color:var(--mute);background:var(--soft);border-color:transparent}
.dwt :is(button,summary,input,textarea,p[tabindex]):focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.dwt input[type=file][hidden]{display:none}
.dwt :is(input:not([type=checkbox]):not([hidden]),textarea){
  width:100%;max-width:100%;display:block;color:var(--ink);background:var(--paper);
  font:inherit;border:1px solid var(--edge);border-radius:var(--round);padding:9px 12px;resize:vertical;margin-top:6px;user-select:text
}
.dwt textarea{line-height:1.7}
.dwt input[type=checkbox]{margin:0;width:16px;height:16px;accent-color:var(--accent)}
.dwt label{display:block;font-size:13px;font-weight:500}
.dwt label :is(input,textarea){font-weight:400}
.dwt .row{display:flex;align-items:center;gap:8px}
.dwt .spread{justify-content:space-between}.dwt .end{justify-content:flex-end}.dwt .wrapRow{flex-wrap:wrap}
.dwt .stack{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
.dwt .scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.dwt .wrap{max-width:1120px;margin:0 auto;padding:24px var(--gutter) 56px}
.dwt .library .wrap{max-width:760px;display:flex;flex-direction:column;gap:24px}
.dwt .brand{color:var(--ink);font-size:17px;font-weight:600;gap:12px}
.dwt :is(.library,.flow,.flow-top,.ed-view) :is(button,summary,input:not([type=range]),textarea,select,p[tabindex]):focus-visible{
  outline:2px solid var(--pine);outline-offset:2px;box-shadow:0 0 0 4px var(--pine-ring)
}
.dwt .library .brand svg{color:var(--pine)}
.dwt .book{
  display:flex;justify-content:space-between;align-items:center;border-radius:16px;overflow:hidden;
  background:var(--wash);padding:28px clamp(20px,5cqi,40px);gap:8px
}
.dwt .book .eyebrow{color:var(--accent);font-weight:600;letter-spacing:1px}
.dwt .book h1{margin:12px 0 4px;font-size:clamp(26px,6cqi,32px);font-family:"Songti SC","Noto Serif CJK SC","SimSun",serif;font-weight:700}
.dwt .book p{font-size:13px;color:var(--mute)}
.dwt .book button{margin-top:20px;min-height:38px;gap:12px}
.dwt .book .plate{width:min(38%,196px);height:auto;color:var(--accent)}
.dwt .guide{padding:16px 20px;background:var(--soft);border-radius:12px}
.dwt .guide p,.dwt .env small,.dwt .toolbar p,.dwt .projectList>p,.dwt .empty p{color:var(--mute);font-size:13px}
.dwt .guide p{margin:4px 0 10px}
.dwt .steps{display:flex;gap:6px;margin-bottom:10px}
.dwt .steps button{padding:0;flex:1;min-height:24px;background:none;border:0}
.dwt .steps button::after{content:'';height:4px;width:100%;background:var(--edge);border-radius:6px}
.dwt .steps button.on::after,.dwt .steps button:hover::after{background:var(--brand)}
.dwt .library .steps button.on::after,.dwt .library .steps button:hover::after{background:var(--pine)}
.dwt .projectList{margin-top:-12px;display:grid;gap:8px}
.dwt .projectList>p{padding:16px 0}
.dwt .projectList button{font-size:15px;text-align:left;white-space:normal;justify-content:start;gap:12px;border-color:var(--line);padding:16px}
.dwt .projectList button span{flex:1}
.dwt .projectList button small{white-space:nowrap}
.dwt .env{padding-top:20px;border-top:1px solid var(--line)}
.dwt .env dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 12px;font-size:13px;margin:16px 0}
.dwt .env dt{color:var(--mute)}.dwt .env dd{text-align:right}
.dwt .projectHead{flex:none;width:100%;border-bottom:1px solid var(--line)}
.dwt .projectHead>.row,.dwt .projectHead nav{max-width:1120px;margin:0 auto;padding:0 var(--gutter)}
.dwt .projectHead>.row{padding-block:16px 8px}
.dwt .headTitle{flex:1;min-width:0}.dwt .headTitle h1{font-size:16px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.dwt button.icon{width:36px;height:36px;padding:4px}
.dwt .mode,.dwt nav span{color:var(--accent);background:var(--wash);border-radius:6px;padding:2px 8px;font-size:12px;font-weight:600}
.dwt nav{display:flex;gap:clamp(8px,4cqi,28px)}
.dwt nav button,.dwt nav button:hover:not(:disabled){font-size:14px;padding:10px 4px;min-height:40px;border:0;border-radius:0;background:transparent;color:var(--mute);font-weight:500}
.dwt nav button[aria-pressed=true],.dwt nav button:hover:not(:disabled){color:var(--accent);box-shadow:inset 0 -2px var(--accent);font-weight:600}
.dwt nav span{padding:0 6px}
.dwt .toolbar{margin-bottom:20px;gap:12px}
.dwt .toolbar h2{margin:4px 0;font-size:20px}
.dwt .entry{padding-block:20px;display:grid;grid-template-columns:minmax(0,1fr);gap:12px;border-top:1px solid var(--line)}
.dwt .num{font-variant-numeric:tabular-nums;letter-spacing:1px}
.dwt .copy{white-space:pre-wrap;line-height:1.85;font-size:16px;color:var(--ink);overflow-wrap:anywhere;cursor:text;user-select:text}
.dwt .source,.dwt .source .copy{font:18px/1.6 Georgia,"Times New Roman",serif}
.dwt .source .row{font:14px/1.6 "Segoe UI","Microsoft YaHei UI",sans-serif}
.dwt .copy::selection{background:color-mix(in srgb,var(--brand) 24%,var(--paper))}
.dwt .brand svg,.dwt .icon svg,.dwt .projectList svg{color:var(--accent)}
.dwt mark,.dwt ins,.dwt del{color:inherit}
.dwt mark{background:color-mix(in srgb,var(--gold) 24%,var(--paper));box-shadow:0 1px var(--gold)}
.dwt ins{
  background:color-mix(in srgb,var(--pine) 13%,var(--paper));
  font-weight:500;padding:1px 2px;border-radius:3px;
  text-decoration-line:underline;text-decoration-thickness:1.5px;
  text-decoration-color:color-mix(in srgb,var(--pine) 68%,transparent);text-underline-offset:3px
}
.dwt del{
  background:color-mix(in srgb,var(--warn) 11%,var(--paper));
  color:color-mix(in srgb,var(--ink) 78%,var(--paper));
  padding:1px 2px;border-radius:3px;
  text-decoration-line:line-through;text-decoration-thickness:1px;
  text-decoration-color:color-mix(in srgb,var(--warn) 45%,transparent)
}
.dwt .layers,.dwt .diff{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.dwt .layer>.row{margin-bottom:6px}
.dwt .layer .quiet{font-size:12px;padding:4px 6px;min-height:28px;color:var(--accent)}
.dwt .translation,.dwt .diff>div,.dwt .note,.dwt .composer,.dwt .plan,.dwt .conflict{padding:16px;background:var(--soft);border-radius:12px}
.dwt .diff{margin-top:8px}.dwt .diff .copy,.dwt .translation .copy{margin-top:6px}
.dwt .composer,.dwt .note{display:grid;gap:10px;background:color-mix(in srgb,var(--gold) 8%,var(--paper))}
.dwt .composer blockquote,.dwt .note blockquote,.dwt blockquote{padding:4px 12px;border-left:3px solid var(--gold);color:var(--mute);font-size:13px;white-space:pre-wrap}
.dwt .composer blockquote{max-height:110px;overflow:auto}
.dwt .note p,.dwt .reason{white-space:pre-wrap}
.dwt .entry .reason{font-size:13px;color:var(--mute)}
.dwt .plan{margin-bottom:20px;background:var(--wash)}
.dwt .scope{margin-top:6px;column-gap:16px}
.dwt .scope label{display:flex;align-items:center;gap:6px;cursor:pointer;min-height:32px}
.dwt .error,.dwt .notice,.dwt .status,.dwt .empty,.dwt .loading{padding:16px;border-radius:10px;background:var(--wash)}
.dwt .error,.dwt .notice{background:color-mix(in srgb,var(--warn) 8%,var(--paper));color:var(--warn)}
.dwt .status,.dwt .notice{margin-bottom:16px}
.dwt .empty{text-align:center;padding:40px 16px}.dwt .empty p{margin:8px 0 16px}
.dwt details{font-size:13px;overflow-wrap:anywhere}
.dwt details summary{cursor:pointer;color:var(--accent);padding:6px 0}
.dwt details :is(pre,code){display:block;white-space:pre-wrap;word-break:break-all;font:12px/1.65 Consolas,monospace;padding:12px;margin:6px 0;background:var(--soft);border-radius:8px}
.dwt details pre{max-height:300px;overflow:auto}
.dwt .ledger{border-bottom:1px solid var(--line);padding:6px 0}
.dwt .conflict{display:grid;gap:8px}
@container dwt (min-width: 760px){
  .dwt .layers:has(>:nth-child(2)),.dwt .diff{grid-template-columns:repeat(2,minmax(0,1fr));gap:32px}
  .dwt .entry{gap:16px;padding-block:24px}
  .dwt .layers>.copy:only-child{max-width:38em}
  .dwt .translation{background:none;padding:0;border-radius:0}
  .dwt .source,.dwt .source .copy{line-height:1.75}
}
@container dwt (max-width: 400px){
  .dwt{--gutter:11px}
  .dwt .wrap{padding:14px var(--gutter) 40px}
  .dwt .library .wrap{gap:16px}
}
@container dwt (max-width: 360px){
  .dwt .book .plate{width:30%}.dwt .book{padding:16px}
  .dwt .env dl{grid-template-columns:1fr;gap:4px}
  .dwt .env dd{text-align:left;margin-bottom:8px}
  .dwt nav{gap:6px}.dwt nav button{font-size:13px}
  .dwt .headTitle h1{font-size:14px}
}
@container dwt (max-width: 290px){.dwt .book .plate{display:none}.dwt .mode{max-width:58px}.dwt nav{overflow:auto}}
${editionStyles}
${studioControls}
${studioPreview}
${roleStyles}
${toolStyles}
${flowStyles}
${projectStyles}
`
