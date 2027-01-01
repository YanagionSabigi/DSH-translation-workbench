export const flowStyles=`
.dwt .flow,.dwt .flow-top,.dwt .flow-modes,.dwt .flow-design {
  --pine:color-mix(in srgb,#15796b 78%,var(--ink));
  --paperwash:color-mix(in srgb,#15796b 7%,var(--paper));
}
.dwt .flow-pick{border-top:1px solid var(--line);padding:10px 0;align-items:start}
.dwt .flow-pick>span{display:grid;gap:5px;min-width:0;overflow-wrap:anywhere}
.dwt .flow-pick>span>span{max-height:10em;overflow:auto}
.dwt .flow-modes{display:grid;gap:12px}
.dwt button.flow-mode,.dwt .q-project-mode{
  --tone:#22766e;--spot:color-mix(in srgb,var(--tone) 80%,var(--ink));
}
.dwt button.flow-mode{
  text-align:left;justify-content:flex-start;gap:15px;
  background:color-mix(in srgb,var(--tone) 7%,var(--paper));
  border:1px solid color-mix(in srgb,var(--tone) 21%,var(--paper));
  border-radius:13px;padding:20px;min-width:0;min-height:104px;
  transition:background .15s,border-color .15s
}
.dwt button.flow-mode.reflow,.dwt .q-project-mode.reflow{--tone:#aa6d2a}
.dwt button.flow-mode:hover:not(:disabled){background:color-mix(in srgb,var(--tone) 13%,var(--paper));border-color:var(--spot)}
.dwt .flow-mode>svg{width:clamp(80px,24cqi,124px);height:80px;color:var(--spot);flex:none}
.dwt .flow-title>svg{width:52px;height:44px}
.dwt .flow-modes button.flow-mode{padding:14px 20px;gap:8px}
.dwt .flow-mode strong b{margin-left:8px}
@container dwt (min-width:640px){.dwt .flow-modes{grid-template-columns:repeat(2,minmax(0,1fr))}}
.dwt .flow-modes .q-workshop-entry{--tone:#68578e}
@container dwt (min-width:640px){
  .dwt .flow-modes:has(.q-workshop-entry){grid-template-columns:repeat(3,minmax(0,1fr))}
  .dwt .flow-modes:has(.q-workshop-entry) button.flow-mode{padding:12px 14px}
  .dwt .flow-modes:has(.q-workshop-entry) .flow-mode>svg{width:clamp(48px,9cqi,98px)}
}
@container dwt (min-width:640px) and (max-width:860px){
  .dwt .flow-modes:has(.q-workshop-entry) .flow-mode>svg{width:clamp(36px,6cqi,54px)}
  .dwt .flow-modes:has(.q-workshop-entry) .flow-mode strong{font-size:18px;white-space:nowrap}
  .dwt .flow-modes:has(.q-workshop-entry) .flow-mode b{margin-left:2px;font-size:18px}
  .dwt .flow-modes:has(.q-workshop-entry) .flow-mode small{font-size:12px}
}
.dwt .flow-modes .q-workshop-entry strong{white-space:nowrap}
.dwt .q-workshop{max-width:760px;width:100%;margin-inline:auto}
.dwt :is(.q-workshop fieldset,.q-distill){padding:0;border:0;margin:0;min-width:0}
.dwt .q-workshop fieldset{gap:18px}
.dwt .q-workshop h2,.dwt .q-workshop label{margin:0}
.dwt .q-workshop label{display:grid;gap:6px}
.dwt .q-workshop :is(input,textarea){margin:0}
.dwt .q-library-checks{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(min(100%,176px),1fr))}
.dwt .q-library-checks>div{background:var(--paper);border:1px solid var(--line);border-radius:8px;overflow-wrap:anywhere;min-width:0}
.dwt .q-library-checks>div.is-picked{background:var(--paperwash);border-color:var(--pine)}
.dwt .q-library-checks>div label{cursor:pointer;display:flex;align-items:center;gap:9px;color:var(--ink);padding:9px 12px}
.dwt .q-library-checks>div label input[type=checkbox]{margin:0;flex:none;width:16px;height:16px;accent-color:var(--pine)}
.dwt .q-library-checks>div small{display:block;padding:0 12px 10px;color:var(--mute);white-space:pre-wrap}
.dwt .q-module-picker>.row>button{min-height:28px;padding:3px 8px;gap:6px;color:var(--pine)}
.dwt .q-module-picker button[aria-expanded=true] svg{transform:rotate(90deg)}
.dwt .q-module-picker label{color:var(--mute)}
.dwt .q-compose .q-module-picker>select{margin:0;width:100%;min-width:0}
.dwt .q-workshop button.primary{min-height:44px;background:var(--pine);border-color:var(--pine)}
.dwt .q-compose :is(.q-memory-body,.q-distill){background:var(--soft);padding:12px;border:1px solid var(--line);border-radius:10px;margin-top:8px;gap:10px}
.dwt .q-distill legend{padding:0 6px;color:var(--pine);font-weight:600}
.dwt .q-compose :is(.q-distill,.q-memory-body) .q-tick{display:flex;gap:8px;align-items:center}
.dwt .q-round-bottom .q-distill-open{border-color:var(--pine);color:var(--pine)}

@container dwt (max-width:370px){.dwt .flow-modes button.flow-mode{padding:12px}.dwt .flow-mode>svg{width:72px}}
.dwt .flow-mode>span{display:grid;flex:1;gap:6px;min-width:0}
.dwt .flow-mode strong,.dwt .flow-sample b{font:700 21px/1.38 "Songti SC","SimSun",serif;color:var(--ink)}
.dwt .flow-mode b{font-size:21px;color:var(--spot);font-weight:400}
.dwt .flow-mode small{color:color-mix(in srgb,var(--mute) 80%,var(--ink));font-size:13px}
.dwt .q-space{display:grid;gap:8px}
.dwt .q-space .row>div{display:grid;gap:4px;min-width:0}
.dwt .q-space b{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwt .q-space small{overflow-wrap:anywhere;font-size:12px}
.dwt .q-space .row button{color:var(--pine);flex:none;border:1px solid color-mix(in srgb,var(--pine) 28%,var(--line));background:var(--paper);border-radius:8px;padding:6px 12px}
.dwt .q-space .row button:hover:not(:disabled){background:var(--paperwash);border-color:var(--pine)}
.dwt .q-space .q-space-tip{color:var(--mute);line-height:1.45}
.dwt .q-space pre{max-height:32vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}
.dwt .q-projects{gap:8px}
.dwt .q-location{display:block;overflow-wrap:anywhere;line-height:1.5}
.dwt .flow-recents .q-active{color:var(--ok);font-weight:600}
.dwt .flow-recents button b{overflow-wrap:anywhere}
.dwt .flow-recents button small{font-size:12px}
.dwt .flow-recents button>span small{line-height:1.5}
.dwt .flow-recents{display:grid;max-height:min(35vh,300px);overflow:auto;border-block:1px solid var(--line)}
.dwt .flow-recents button,.dwt .flow-sample{
  min-width:0;text-align:left;justify-content:space-between;padding:12px;gap:10px;white-space:normal;border:none
}
.dwt .flow-recents button+button{border-top:1px solid var(--line)}
.dwt .flow-recents button>span:first-child,.dwt .flow-sample>span:first-child{display:grid;min-width:0;gap:6px}
.dwt .flow-recents b{font-size:15px;color:var(--ink)}
.dwt .flow-recents span+span,.dwt .flow-recents button>small{flex:none}
.dwt .flow-sample{background:var(--paperwash);border:1px solid var(--line);padding:18px}
.dwt .flow-title{display:flex;gap:8px 12px;align-items:center;flex-wrap:wrap}
.dwt .flow-title h1,.dwt .flow-title h2{font-size:21px}
.dwt .flow-title svg{color:var(--pine)}
.dwt .flow-title p{width:100%;color:var(--mute)}
.dwt .flow .wrap{max-width:900px;padding-top:20px}
.dwt .flow-top nav{flex-wrap:wrap;gap:0 clamp(10px,2.8cqi,28px);padding-bottom:6px}
.dwt .flow-top nav button{padding:7px 2px;min-height:32px;font-size:13px}
.dwt .flow-top nav button:disabled{opacity:.62;background:transparent;color:var(--mute)}
.dwt .flow-top>.row{padding:12px var(--gutter) 4px}
.dwt .flow-top .back-home{padding-inline:0 6px;color:var(--pine)}
.dwt .flow-top button[aria-pressed=true]{color:var(--pine)}
.dwt .flow :is(input:not([type=checkbox]),textarea,select){min-width:0;max-width:100%}
.dwt .flow select,.dwt .ed-view select,.dwt .tg-install select{
  appearance:none;-webkit-appearance:none;
  font:inherit;font-size:13px;min-height:36px;padding:6px 30px 6px 10px;
  border:1px solid var(--edge);border-radius:8px;
  background-color:var(--paper);color:var(--ink);
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 20 20' fill='none' stroke='%2378828c' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 7.5 10 12.5 15 7.5'/%3E%3C/svg%3E");
  background-repeat:no-repeat;background-position:right 9px center;background-size:14px 14px;
  transition:border-color .15s,box-shadow .15s
}
.dwt .flow select:hover:not(:disabled),.dwt .ed-view select:hover:not(:disabled),.dwt .tg-install select:hover:not(:disabled){border-color:color-mix(in srgb,var(--pine) 55%,var(--edge))}
.dwt .flow label select{display:block;width:100%;margin:5px 0}
.dwt .flow textarea,.dwt .flow-design textarea{resize:vertical;width:100%}
.dwt .flow-import{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(132px,100%),1fr));gap:10px}
.dwt .flow-entry>.flow-title{justify-content:center}
.dwt .flow-entry>.flow-import{width:min(100%,520px);margin-inline:auto;grid-template-columns:repeat(2,minmax(0,1fr))}
.dwt .flow-entry>.flow-import>[role=alert]{grid-column:1/-1}
.dwt .flow-import button{min-height:48px;font-size:15px}
.dwt .flow-paper{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:stretch;gap:8px;margin-top:8px}
.dwt .flow-paper input{min-width:0;width:100%;font-size:14px}
.dwt .flow-paper small{grid-column:1/-1;text-align:center}
@container dwt (max-width:350px){.dwt .flow-paper{grid-template-columns:minmax(0,1fr)}}
.dwt .flow-resume{grid-column:1/-1;display:grid;gap:8px;padding-top:8px}
.dwt .flow-resume h2{margin-top:10px;font-size:15px}
.dwt .flow-resume>button{display:grid;justify-items:start;justify-content:start;gap:4px;padding:12px 16px}
.dwt .flow-resume small{font-size:13px}
.dwt button.back-home.icon{display:inline-grid;place-items:center;line-height:0;padding:0;color:var(--ink);flex:none}
.dwt button.back-home.icon>svg{display:block;margin:0}
.dwt :is(.library,.flow-top,.ed-view) button.back-home.icon svg{color:var(--pine)}
.dwt button.back-home.icon:hover:not(:disabled){color:var(--pine);background:var(--paperwash)}
.dwt .flow button.primary{background:#176459;color:white}
.dwt .flow button.primary:hover:not(:disabled){background:#0c5047}
.dwt .flow button:disabled{opacity:.58}
.dwt .flow p{line-height:1.78}
.dwt .flow button[aria-pressed=true]{color:var(--pine);background:var(--paperwash);border-color:var(--pine)}
.dwt .flow-box,.dwt .flow-hint,.dwt .flow-note{padding:16px;border:1px solid var(--line);border-radius:12px;min-width:0}
.dwt .flow-box summary{color:var(--ink);font-size:14px;font-weight:600}
.dwt .flow-hint,.dwt .flow-toast{background:var(--paperwash);border:0}
.dwt .flow-toast{background:var(--wash);padding:8px var(--gutter);font-size:13px}
.dwt .flow-hint p{color:var(--mute);font-size:13px}
.dwt .flow-hint b{color:var(--ink)}
.dwt .flow-hint>progress{display:block;width:100%;accent-color:var(--pine);margin:7px 0;height:9px}
.dwt .flow dialog.s-leave{width:min(90vw,720px);max-height:85vh;overflow:auto}
.dwt .flow dialog.s-leave textarea{width:100%;min-height:115px}
.dwt .flow-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.dwt .flow-filters{display:flex;gap:8px}
.dwt .flow-filters select:first-child{flex:1;min-width:0}
.dwt .flow-filters select+select{flex:none}
.dwt .flow-pager small{font-variant-numeric:tabular-nums}
.dwt .flow-pager button{min-height:30px;padding-block:3px}
.dwt .flow-check{display:flex;gap:12px;align-items:flex-start}.dwt .flow-check input{flex:none;margin-top:3px}
.dwt .flow-stick{position:sticky;bottom:-1px;z-index:2;background:var(--paper);padding:14px 0 9px;display:grid;gap:8px;
  border-top:1px solid var(--line);box-shadow:0 -7px 10px -8px color-mix(in srgb,var(--ink) 18%,transparent)}
.dwt .flow>div.wrap:has(.flow-stick){padding-bottom:8px}
.dwt .flow-plan{display:grid;gap:8px;min-width:0}
.dwt .flow-actions>.flow-plan{flex:1;min-width:min(180px,100%)}
.dwt .flow :is(.flow-box,.flow-note)>:is(label,summary)+*{margin-top:10px}
.dwt .flow-list{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(315px,100%),1fr))}
.dwt .flow-vocab{border:0;padding:0;margin:0;min-width:0}
.dwt .flow-term,.dwt .flow-note{display:flex;flex-direction:column;gap:10px}
.dwt .flow-term{padding:14px;border:1px solid var(--line);border-radius:10px;min-width:0}
.dwt .flow-term>.row:first-child{font-size:16px}
.dwt .flow-term blockquote{flex:1;border-left-color:var(--pine)}
.dwt .flow-term button.quiet{font-size:12px;padding:3px}
.dwt .flow :is(.flow-note,.flow-box) blockquote{max-height:220px;overflow:auto}
.dwt .wave{text-decoration-line:underline;text-decoration-color:#60b8eb;text-decoration-style:wavy;text-underline-offset:4px}
.dwt .flow-note blockquote{color:var(--ink);font-size:15px;line-height:2;border-left-color:#60b8eb}
.dwt .flow-proof{display:block;margin-top:10px;width:100%;min-width:0;background:white}
.dwt .flow-proof .q-zoom:not(.is-zoomed) img{max-height:54vh}
.dwt .flow .s-equation{display:block;padding:10px 0;text-align:center}
.dwt .flow .s-equation img{display:inline-block;max-width:100%;height:auto}
.dwt .flow .flow-formula-kind{display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:center}
.dwt .flow .s-equation[data-kind]{font-size:1.18em;overflow-wrap:anywhere}
.dwt .flow-metrics{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:13px}
.dwt .flow-design .s-head{padding-block:8px}
.dwt .flow-design .s-actions{display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap}
.dwt .flow-design .s-head h2{margin-right:auto}
.dwt .flow-cover-prompt{border-top:1px solid var(--line);padding-top:18px}
.dwt .flow-design .s-form+div{margin-top:18px}
@container dwt (max-width:520px){
  .dwt .flow-import{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dwt .flow-top nav{grid-template-columns:repeat(4,minmax(0,1fr));display:grid;gap:2px 4px;padding-inline:10px}
  .dwt .flow-top nav:has(>button:nth-child(5):last-child){display:flex;justify-content:center;gap:2px 1%}
  .dwt .flow-top nav:has(>button:nth-child(5):last-child)>button{width:32%;flex:none}
  .dwt .flow-top nav button{padding:5px 0;white-space:nowrap;font-size:12px;line-height:17px;min-height:30px}
  .dwt .flow-top>.row{gap:4px;padding-inline:10px}
  .dwt .flow-top button.quiet{padding-inline:5px;font-size:12px}
  .dwt .flow-top .headTitle small{font-size:11px}
  .dwt .flow-hint,.dwt .flow-box{padding:13px}
  .dwt .flow-modes{gap:9px}
  .dwt button.flow-mode{padding:14px;min-height:86px}
  .dwt .flow-mode strong{font-size:19px}
  .dwt .flow-mode small{font-size:12px}
}
@container dwt (max-width:300px){.dwt .flow-import,.dwt .flow-entry>.flow-import{grid-template-columns:minmax(0,1fr)}}
@container dwt (max-width:320px){
  .dwt .flow-top nav{grid-template-columns:repeat(3,minmax(0,1fr))}
  .dwt .flow-top>.row{flex-wrap:wrap}
  .dwt .flow-mode b{display:none}
  .dwt .flow-term,.dwt .flow-note{padding:10px}
}

/* Short path and two separate directories. Let the DSH panel, rather than
   the browser viewport, decide when to switch to the detail-only page. */
.dwt .flow-settings{padding-block:12px;border-top:1px solid var(--line)}
.dwt .flow-settings summary{font-size:13px;color:var(--mute)}
.dwt .flow-settings[open]>summary{margin-bottom:16px}
.dwt .plugin-updates{display:grid;gap:6px;border-block-end:1px solid var(--line);padding-bottom:14px;margin-bottom:12px}
.dwt .plugin-updates .row{flex-wrap:wrap;min-width:0}
.dwt .plugin-updates b{font-size:15px}
.dwt .plugin-updates button{font-size:13px;padding:6px 10px;min-height:34px;overflow-wrap:anywhere}
.dwt .plugin-updates label{display:inline-flex;align-items:center;gap:7px;cursor:pointer}
.dwt .plugin-updates small[role=status]{color:var(--pine)}
.dwt .plugin-updates small[role=alert]{color:var(--danger,var(--ink))}
.dwt .flow-top .quick-crumb{padding:0 var(--gutter) 8px}
.dwt .quick-crumb button{padding-inline:0}
.dwt .flow .quick{max-width:720px;margin:auto;gap:24px}
.dwt .quick-summary{background:color-mix(in srgb,var(--ink) 4%,var(--paper));padding:20px;border-radius:var(--round);display:grid;gap:12px}
.dwt .quick-summary h2{font-size:20px}
.dwt .quick-summary>.row h2{min-width:0;overflow-wrap:anywhere}
.dwt .quick-summary>.row button{flex-shrink:0}
.dwt .quick-summary>progress{display:block;width:100%;accent-color:var(--pine);height:10px}
.dwt .quick-summary h2+p,.dwt .quick-summary b+p{margin-top:4px}
.dwt .quick-summary details>summary{font-weight:500;font-size:13px}
.dwt .quick-summary .primary,.dwt .quick .primary,.dwt .q-vocab .primary{min-height:42px;font-size:14px}
.dwt .q-choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:12px;padding-block:8px}
.dwt .q-choices label{display:grid;gap:4px}
.dwt .q-choices select,.dwt .q-detail select,.dwt .q-filters select{width:100%;max-width:100%;min-width:0}
.dwt .q-cache{gap:4px}
.dwt .q-complete{gap:24px;max-width:620px;width:100%;margin:0 auto}
.dwt .q-formats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px}
.dwt .q-formats button{min-height:44px}
.dwt .q-compose{gap:12px}
.dwt .q-compose fieldset{margin:0;padding:0;border:0;min-width:0;gap:15px}
.dwt .q-compose .q-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:4px;background:var(--soft);border-radius:11px;margin-bottom:4px}
.dwt .q-compose .q-tabs button{border:none;font-size:14px;min-height:36px;background:none;color:var(--mute);padding:6px 3px}
.dwt .q-compose .q-tabs button[aria-pressed=true]{background:var(--paper);box-shadow:0 1px 3px #0001;color:var(--pine);font-weight:600}
.dwt .q-compose .q-formats{grid-template-columns:repeat(3,minmax(0,1fr))}
.dwt .q-compose .q-formats button{min-height:38px;padding:6px 0}
.dwt .q-compose .q-choices{padding:0;gap:8px;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr)}
.dwt .q-compose label{display:block;color:var(--mute)}
.dwt .q-compose label select{min-height:40px;font-size:14px;padding-block:8px;margin:6px 0 0}
.dwt .q-compose .q-checks{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(100%,130px),1fr))}
.dwt .q-compose .q-checks label{color:var(--ink);display:flex;align-items:center;gap:8px;min-height:32px;cursor:pointer;font-size:14px}
.dwt .q-compose .q-checks input{accent-color:var(--pine)}
.dwt .q-compose .primary{min-height:44px;font-size:15px}
.dwt .q-compose .q-caption,.dwt .q-compose .good{text-align:center;text-wrap:balance}
.dwt .q-draft-result{background:var(--soft);border-radius:12px;padding:12px;gap:8px}
.dwt .q-draft-ready{display:flex;align-items:center;justify-content:center;gap:4px 10px;flex-wrap:wrap}
.dwt .q-draft-ready small{min-width:0}
.dwt .q-draft-ready label,.dwt .q-draft-actions label{width:100%;min-width:0}
.dwt :is(.q-draft-ready,.q-draft-actions) .q-copy-agent{color:var(--pine);font-size:13px;min-height:28px;padding:3px 6px}
.dwt :is(.q-draft-ready,.q-draft-actions) textarea{display:block;width:100%;min-width:0}
.dwt .q-compose .q-tabs button:hover:not(:disabled){background:var(--paperwash)}
.dwt .q-compose .flow-hint p{font-size:13px}
.dwt .q-chat-book{width:100%;max-width:760px;margin:0 auto;gap:24px}
.dwt .q-chat-book>details,.dwt .q-local-tools{border-top:1px solid var(--line);padding:12px 0}
.dwt :is(.q-chat-book,.q-local-tools,.q-draft-result) summary{font-size:13px;color:var(--mute);cursor:pointer}
.dwt :is(.q-chat-book,.q-local-tools) details[open]>summary,.dwt .q-local-tools[open]>summary{margin-bottom:12px}
.dwt .q-copy{white-space:nowrap}
.dwt .q-copy select{min-width:0;flex:1}
.dwt .q-receipt{font-size:14px;overflow-wrap:anywhere}
.dwt .q-receipt summary{cursor:pointer;color:var(--pine);padding-block:4px}
.dwt .q-receipt p{line-height:1.65;margin-block:6px}
.dwt .q-complete h2{font:700 22px/1.45 "Songti SC","SimSun",serif}
.dwt .q-options h3{color:var(--mute);font-size:14px;font-weight:500;padding:0 0 8px}
.dwt .q-options button{width:100%;justify-content:space-between;text-align:left;font-size:15px;min-height:48px;
  background:transparent;border:0;border-radius:0;border-block-start:1px solid var(--line);padding:10px 4px}
.dwt .q-options button span{color:var(--pine);font-size:18px}
.dwt .q-options button:hover:not(:disabled){background:var(--paperwash);border-color:var(--line)}
.dwt .q-options summary,.dwt .q-export summary{padding:12px 4px;font-size:14px;color:var(--mute);cursor:pointer}
.dwt .q-options details{border-block:1px solid var(--line)}
.dwt .q-export{margin-top:-20px}
.dwt .q-export[open]>div{padding:8px}
@container dwt (max-width:510px){.dwt .q-formats{grid-template-columns:minmax(0,1fr)}}
.dwt .q-tools{display:flex;gap:8px;flex-wrap:wrap}
.dwt .q-tools button{min-height:38px}
.dwt .q-trial-select{border-top:1px solid var(--line);padding-top:6px}
.dwt .q-trial-select summary{cursor:pointer;color:var(--pine);padding:6px 0}
.dwt .q-trial-select[open]>div{padding:8px 0 0;gap:10px}
.dwt .q-range{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.dwt .q-range label{display:grid;gap:5px;color:var(--mute);font-size:13px}
.dwt .q-range input{min-width:0;width:100%;background:var(--paper);font-size:16px}
.dwt .q-trial{gap:16px;width:100%;max-width:660px;margin:auto}
.dwt .q-trial h2{font-size:18px}
.dwt .q-trial-reader{display:block;width:100%;height:clamp(240px,52vh,750px);background:white;border:1px solid var(--line);border-radius:var(--round)}
.dwt .q-rows{border-block:1px solid var(--line);overflow:auto;max-height:55vh}
.dwt .q-rows button{width:100%;text-align:left;display:grid;gap:12px;background:transparent;
  border:none;border-radius:0;color:var(--ink);font-size:14px;padding:12px 8px;min-height:44px;overflow-wrap:anywhere}
.dwt .q-rows button+button{border-top:1px solid var(--line)}
.dwt .q-rows .q-term{grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto}
.dwt .q-rows button[aria-pressed=true],.dwt .q-kinds button[aria-pressed=true]{color:var(--accent);background:var(--wash);font-weight:600}
.dwt .q-directory{display:grid;align-items:start;gap:12px;min-width:0}
.dwt .q-directory>*{min-width:0}
.dwt .q-filters{display:grid;gap:8px;padding:0;border:0;margin:0;grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.dwt .q-kinds{display:flex;flex-wrap:wrap;gap:4px;grid-column:1/-1}
.dwt .q-kinds button{border:none;padding:6px 8px;justify-content:space-between}
.dwt .q-kinds span{font-size:12px}
.dwt .q-directory .q-list{gap:8px}
.dwt .q-directory .q-list input{margin-top:0}
.dwt .q-placeholder,.dwt .q-directory.chosen>.q-list,.dwt .q-directory.chosen>.q-filters{display:none}
.dwt .q-directory .q-detail{gap:16px;background:var(--soft);border-radius:var(--round);padding:16px;min-width:0}
.dwt .q-word{font:600 20px/1.4 Georgia,"SimSun",serif}
.dwt .q-detail blockquote{line-height:1.85;white-space:pre-wrap}
.dwt .q-rows button.q-item{gap:4px;grid-template-columns:minmax(0,1fr)}
.dwt .q-rows .q-item>span,.dwt .q-rows .q-item>b{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.dwt .q-rows .q-item>span{color:var(--mute);font-size:13px}
.dwt .q-detail .entry,.dwt .q-detail .flow-note{border:none;background:transparent;padding:0}
.dwt .q-detail .diff{grid-template-columns:minmax(0,1fr);gap:12px}
.dwt .q-detail .flow-box{background:var(--paper)}
.dwt .q-tabs{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.dwt .q-tabs>button{min-height:36px}
.dwt .q-polish{padding:16px;background:var(--soft);border-radius:var(--round)}
.dwt .q-polish textarea{line-height:1.7}
.dwt .q-polish select{width:100%;min-width:0;max-width:100%}
.dwt .q-reader{max-width:640px;margin:auto}
.dwt .q-reader article{font:17px/2 Georgia,"Songti SC","SimSun",serif;padding:12px 0 32px}
.dwt .q-reader h2{font:600 24px/1.5 Georgia,"Songti SC","SimSun",serif;margin:0 0 24px}
.dwt .q-reader p,.dwt .q-reader blockquote{margin-bottom:16px}
.dwt .q-reader figure{margin:20px 0;text-align:center}
.dwt .q-reader img{max-width:100%;max-height:70vh;object-fit:contain}
.dwt .q-reader .q-endnote,.dwt .q-reader figcaption{font-size:14px;color:var(--mute)}
.dwt .q-equation{text-align:center;overflow:auto}
.dwt .q-grid-scroll{overflow:auto}
.dwt .q-grid-scroll td{padding:6px 12px;border-bottom:1px solid var(--line)}
@container dwt (min-width:820px){
  .dwt .flow>.wrap:has(.q-directory){max-width:1280px}
  .dwt .q-directory{grid-template-columns:168px minmax(0,1.2fr) minmax(280px,1fr);gap:20px}
  .dwt .q-directory .q-filters,.dwt .q-directory.chosen>.q-filters,.dwt .q-kinds{display:grid;grid-template-columns:minmax(0,1fr)}
  .dwt .q-directory.chosen>.q-list{display:flex;flex-direction:column}
  .dwt .q-directory .q-rows{max-height:54vh}
  .dwt .q-placeholder{display:block;padding:24px;line-height:2;color:var(--mute);background:var(--soft);border-radius:var(--round)}
}
@container dwt (max-width:520px){
  .dwt .quick-summary{padding:16px}
  .dwt .q-vocab:has(.q-directory.chosen)>.q-tabs,
  .dwt .q-vocab:has(.q-directory.chosen)>.q-polish,
  .dwt .q-vocab:has(.q-directory.chosen)>.flow-plan{display:none}
  .dwt .q-kinds button{padding-inline:6px;font-size:13px}
  .dwt .q-kinds span:empty{display:none}
  .dwt .q-detail .flow-actions{gap:6px}
  .dwt .quick-summary .primary,.dwt .quick .primary{flex-basis:100%}
  .dwt .q-rows .q-term{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 12px}
  .dwt .q-rows .q-term>small{grid-column:1/-1}
}
`
