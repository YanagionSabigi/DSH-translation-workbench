export const visualStyles=`
.dwt .wrap:has(.q-visual),.dwt:has(.q-visual) .projectHead>:is(.row,nav){max-width:clamp(1060px,86cqi,1420px)}
.dwt :is(.q-compose,.q-chat-book):has(.q-visual){max-width:none}
.dwt .q-compose:has(>.q-visual)>.q-resources{display:grid;grid-template-columns:1fr auto 1fr}
.dwt .q-compose:has(>.q-visual)>.q-resources button{justify-self:start}
.dwt .q-compose:has(>.q-visual)>.q-resources button:last-child{justify-self:end}
.dwt .q-visual{
  --v-strong:color-mix(in srgb,var(--pine) 72%,var(--ink));
  --v-amber:color-mix(in srgb,var(--gold) 43%,var(--ink));
  --v-cream:color-mix(in srgb,var(--gold) 11%,var(--paper));
  --v-orange:#b45309;--v-orange-line:#e77715;
  --v-change:color-mix(in srgb,#f97316 12%,var(--paper));
  --v-orange-text:color-mix(in srgb,#f97316 48%,var(--ink));
  display:grid;gap:14px;min-width:0;font-variant-numeric:tabular-nums
}
.dwt .q-visual :is(h3,h4,ul){margin:0}
.dwt .q-visual h3{font-size:18px;line-height:1.5}
.dwt .q-visual h4{font-size:15px}
.dwt .q-visual :is(.v-sheet,.v-comparisons,.v-response,.v-editor){display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.dwt .q-visual :is(.v-intro,.v-actions,.v-heading,.v-batch,.v-position,.v-file,.v-notice,.v-title,.v-foot,.v-decision){
  display:flex;align-items:center;gap:8px;flex-wrap:wrap
}
.dwt .q-visual :is(.v-intro,.v-heading,.v-batch,.v-file,.v-notice,.v-foot,.v-decision){justify-content:space-between}
.dwt .q-visual .v-file:empty{display:none}
.dwt .q-visual .v-file label{flex:1 1 260px;display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:center;font-weight:600}
.dwt .q-visual .v-file select{font-weight:400;margin:0}
.dwt .q-visual .v-title{gap:0 10px}
.dwt .q-visual .v-review-head{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  position:sticky;top:0;z-index:2;background:var(--paper);padding-block:6px;border-bottom:1px solid var(--line)
}
.dwt .q-visual .v-review-head .v-title{min-width:4.5em}
.dwt .q-visual .v-progress{
  display:flex;align-items:center;flex:none;white-space:nowrap;
  background:var(--paperwash);color:var(--v-strong);border-radius:9px;padding-block:6px;font-size:14px
}
.dwt .q-visual .v-progress span{display:flex;align-items:center;gap:6px;padding-inline:12px}
.dwt .q-visual .v-progress span+span{border-left:1px solid var(--line);color:color-mix(in srgb,#e66a04 64%,var(--ink))}
.dwt .q-visual .v-progress b{font-size:22px;line-height:1.2}
.dwt .q-visual .v-review-head+.v-intro{justify-content:flex-start}
.dwt .q-visual .v-review-head+.v-intro .v-actions{display:contents}
.dwt .q-visual .v-review-head~:is(.v-intro,.v-comparisons,.v-grid) :is(.v-card,button,textarea,select,input){scroll-margin-top:90px}
.dwt .q-visual .v-pending-only{display:inline-flex;align-items:center;gap:7px;cursor:pointer;font-size:15px}
.dwt .q-visual .v-pending-only input{margin:0}
@container composer (max-width:375px){
  .dwt .q-visual .v-progress span{flex-direction:column-reverse;gap:0;padding-inline:10px;font-size:13px}
  .dwt .q-visual .v-progress b{font-size:20px}
}
.dwt .q-visual .v-title small{font-size:13px}
.dwt .q-visual .v-intro{padding-block:2px}
.dwt .q-visual .v-screen,.dwt .q-visual .v-screen-label{display:flex;gap:8px 12px;align-items:center;flex-wrap:wrap}
.dwt .q-visual .v-screen{justify-content:space-between}
.dwt .q-visual .v-first-pass{display:grid;gap:6px}
.dwt .q-visual .v-first-pass button[aria-pressed=true]{background:var(--paperwash);color:var(--v-strong);border-color:var(--pine)}
.dwt .q-visual .v-first-pass .quiet{margin-inline-start:auto}
.dwt .q-visual .v-first-pass b{font-size:16px;margin-inline-start:3px}
.dwt .q-visual .v-notice>div{min-width:0;overflow-wrap:anywhere}
.dwt .q-visual .v-notice .v-path{max-width:100%;word-break:break-all}
.dwt .q-visual .v-screen-label{font-size:14px;overflow-wrap:anywhere}
.dwt .q-visual .v-screen-label b{color:var(--v-strong)}
.dwt .q-visual .v-screen-label span{color:var(--mute)}
.dwt .q-visual .v-filters{display:grid;grid-template-columns:auto auto minmax(180px,1fr);gap:12px}
.dwt .q-visual .v-switch{display:flex;gap:3px;padding:3px;background:var(--soft);border-radius:9px}
.dwt .q-visual .v-switch button{border:none;background:none;min-height:30px;padding:3px 16px;flex:1;color:var(--mute);white-space:nowrap}
.dwt .q-visual .v-switch button[aria-pressed=true]{background:var(--paper);box-shadow:0 1px 3px #0002;color:var(--v-strong);font-weight:600}
.dwt .q-visual .v-filters input{margin:0;width:100%}
.dwt .q-visual .v-filters select{width:auto}
.dwt .q-visual .v-batch{padding:8px 12px;background:var(--paperwash);border-radius:10px}
.dwt .q-visual .v-batch button.quiet{color:var(--v-strong);padding-inline:6px}
.dwt .q-visual .v-grid,.dwt .q-visual .v-sides{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.dwt .q-visual .v-card,.dwt .q-visual .v-editor .v-panel{
  padding:18px;background:var(--paper);border:1px solid var(--line);border-radius:12px;
  box-shadow:0 2px 5px #172a3005
}
.dwt .q-visual .v-card{display:flex;flex-direction:column;gap:12px;min-width:0}
.dwt .q-visual .v-card.is-selected{box-shadow:0 0 0 2px color-mix(in srgb,var(--v-orange-line) 28%,transparent)}
.dwt .q-visual .v-card.is-decided{border-color:color-mix(in srgb,var(--pine) 55%,var(--line));background:color-mix(in srgb,var(--pine) 9%,var(--paper))}
.dwt .q-visual .v-card.is-omitted{border-color:#dc4747;background:color-mix(in srgb,#dc2626 10%,var(--paper))}
.dwt .q-visual .v-card:is(.is-selected,.is-redo){border-color:var(--v-orange-line);background:var(--v-change)}
.dwt .q-visual .is-omitted .v-badge{color:white;background:#b91c1c}
.dwt .q-visual :is(.is-selected,.is-redo) .v-badge{color:white;background:var(--v-orange)}
.dwt .q-visual .is-omitted .v-proof{opacity:.58}
.dwt .q-visual .v-position{gap:8px;color:var(--mute);font-size:13px}
.dwt .q-visual .v-position b{font-size:15px;color:var(--ink)}
.dwt .q-visual .v-position span+span{padding-left:10px;border-left:1px solid var(--line);max-width:28ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwt .q-visual .v-badge{font-size:12px;font-weight:600;border-radius:6px;padding:2px 9px;color:var(--mute);background:var(--soft)}
.dwt .q-visual .v-suspect,.dwt .q-visual .v-reason{color:var(--v-amber);background:var(--v-cream)}
.dwt .q-visual .v-done{color:var(--paper);background:var(--v-strong)}
.dwt .q-visual .v-proof,.dwt .q-visual .v-panel{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-content:start}
.dwt .q-visual :is(.q-thumb,.v-equation,.v-empty-proof){display:grid;place-items:center;min-height:158px;overflow:auto;border-radius:8px;padding:10px;background:white;border:1px solid var(--line)}
.dwt .q-visual :is(.q-thumb,.v-equation){grid-template-columns:minmax(0,1fr);gap:6px;color:#253337}
.dwt .q-visual .q-chat-group{font-size:14px;line-height:1.7;overflow-wrap:anywhere}
.dwt .q-visual .q-chat-group small{color:var(--mute)}
.dwt .q-visual .q-chat-group .q-reply small{color:var(--pine);font-weight:600}
.dwt .q-visual .q-chat-group p{margin:2px 0 0;white-space:pre-wrap}
.dwt .q-visual .v-empty-proof{background:var(--soft);border:1px dashed var(--edge);color:var(--mute);align-content:center}
.dwt .q-visual .v-mode{display:flex;gap:6px;flex-wrap:wrap}
.dwt .q-visual .v-mode button{flex:1 1 140px;border:1px solid var(--line);background:var(--paper);color:var(--ink)}
.dwt .q-visual button.v-accept{color:var(--v-strong);border-color:var(--pine);background:var(--paperwash)}
.dwt .q-visual button.v-redo{border-color:var(--v-orange-line);background:var(--v-change);color:var(--v-orange-text)}
.dwt .q-visual button.v-redo.primary,.dwt .q-visual .v-mode button[aria-pressed=true]{
  border-color:var(--v-orange);background:var(--v-orange);color:white;font-weight:600
}
.dwt .q-visual .is-selected .v-foot label.q-tick,.dwt .q-visual .v-instructions b,.dwt .q-visual .is-redo .v-warn{
  color:var(--v-orange-text)
}
.dwt .q-visual .is-selected .v-foot input{accent-color:var(--v-orange)}
.dwt .q-visual .v-global-notes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;flex:1 1 100%}
.dwt .q-visual .v-global-notes label{display:grid;gap:5px;font-size:13px;color:var(--v-strong);min-width:0}
.dwt .q-visual .v-global-notes label:only-child{grid-column:1/-1;width:min(100%,960px);justify-self:center;text-align:center}
.dwt .q-visual .v-global-notes textarea{text-align:start}
.dwt .q-visual .v-batch:has(.v-global-notes label:only-child){justify-content:center}
.dwt .q-visual .v-batch:has(.v-global-notes label:only-child) .v-actions{width:min(100%,960px)}
.dwt .q-visual .v-text-proof{overflow:auto}
.dwt .q-visual .v-text-content{white-space:pre-wrap;line-height:1.75;overflow-wrap:anywhere}
.dwt .q-visual .s-formula{background:white;border-radius:3px;object-fit:contain}
.dwt .q-visual .s-equation{display:block;font-size:1.2em;text-align:center;padding-block:8px}
.dwt .q-visual .v-proof details summary{cursor:pointer;font-size:13px;color:var(--mute)}
.dwt .q-visual .v-text-table{border-collapse:collapse;width:100%;line-height:1.6}
.dwt .q-visual .v-text-table :is(th,td){border:1px solid var(--line);padding:6px 8px;text-align:start;vertical-align:top;white-space:pre-wrap}
.dwt .q-visual .v-text-table th{background:var(--paperwash);color:var(--v-strong)}
.dwt .q-visual .v-text-caption{margin:0;line-height:1.65}
.dwt .q-visual .v-caption{display:flex;align-items:baseline;gap:12px;line-height:1.65}
.dwt .q-visual .v-caption b{color:var(--v-strong);font-size:13px;white-space:nowrap}
.dwt .q-visual .v-code{display:block;background:var(--soft);border-radius:6px;padding:8px 12px;white-space:pre-wrap;font:13px/1.6 Consolas,monospace}
.dwt .q-visual .v-reason{font-size:13px;border-radius:6px;padding:6px 10px}
.dwt .q-visual .v-detail{color:var(--mute);font-size:13px}
.dwt .q-visual .v-translation{display:grid;gap:6px;padding:12px;border:1px solid var(--line);border-radius:8px;background:var(--paper)}
.dwt .q-visual .v-translation p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.dwt .q-visual .v-translation :is(span,strong){color:var(--ink)}
.dwt .q-visual .v-translation .v-actions{justify-content:flex-start;margin-top:4px}
.dwt .q-visual .v-warn,.dwt .q-visual button.v-delete{color:var(--warn)}
.dwt .q-visual .v-foot{margin-top:auto;border-top:1px solid var(--line);padding-top:12px}
.dwt .q-visual .v-foot .v-actions{margin-inline-start:auto}
.dwt .q-visual .v-foot button{padding:5px 10px;font-size:13px;min-height:32px}
.dwt .q-visual .v-foot label.q-tick{font-size:13px;color:var(--v-strong)}
.dwt .q-visual summary{color:var(--v-strong);cursor:pointer;font-size:13px}
.dwt .q-visual textarea{display:block;margin:0;padding:10px;min-height:66px;line-height:1.65}
.dwt .q-visual .v-notice{background:var(--paperwash);border-radius:10px;padding:14px 16px}
.dwt .q-visual .v-notice small{display:block}
.dwt .q-visual .v-empty{display:grid;gap:10px;justify-items:center;max-width:580px;margin:36px auto;text-align:center}
.dwt .q-visual .v-empty p{color:var(--mute)}
.dwt .q-visual .v-panel .row select{width:auto}
.dwt .q-visual .v-editor-head{display:flex;align-items:center;min-height:42px}
.dwt .q-visual .v-editor .v-decision>small{flex:1 1 300px}
.dwt .q-visual .v-editor .v-panel textarea{font:16px/1.7 Consolas,monospace;margin-top:4px}
.dwt .q-visual .v-editor .v-actions,.dwt .q-visual .v-response .v-actions{justify-content:flex-end}
.dwt .q-visual .v-compare .v-panel{padding:12px;background:var(--paper);border-radius:9px}
.dwt .q-visual .v-compare .v-proposed{background:var(--paperwash)}
.dwt .q-visual .v-proposed h4{color:var(--v-strong)}
.dwt .q-visual .v-compare .v-equation{min-height:132px}
.dwt .q-visual .v-decision>div:first-child{flex:1 1 300px;font-size:13px}
.dwt .q-visual .v-decision p{white-space:pre-wrap}
.dwt .q-visual .v-top{justify-self:center;color:var(--pine)}
@container composer (min-width:760px){
  .dwt .q-compose:has(>.q-visual)>.q-resources h2{font-size:20px}
  .dwt .q-visual .v-grid>.v-item:only-child{grid-column:1/-1}
}
@container composer (max-width:820px){
  .dwt .q-visual .v-grid{grid-template-columns:minmax(0,1fr)}
}
@container composer (max-width:620px){
  .dwt .q-visual .v-sides{grid-template-columns:minmax(0,1fr)}
  .dwt .q-visual .v-filters{grid-template-columns:minmax(0,1fr) auto;gap:8px}
  .dwt .q-visual .v-global-notes{grid-template-columns:minmax(0,1fr)}
  .dwt .q-visual .v-filters input{grid-column:1/-1}
  .dwt .q-visual .v-batch .primary{flex:1 1 200px}
  .dwt .q-visual .v-card,.dwt .q-visual .v-editor .v-panel{padding:12px}
  .dwt .q-visual .v-switch button{padding-inline:6px;font-size:13px}
  .dwt .q-visual .v-position span+span{white-space:normal;border:0;padding:0}
  .dwt .q-visual .v-heading .v-position{flex:1}
}
@container composer (max-width:322px){
  .dwt .q-visual .v-filters{grid-template-columns:minmax(0,1fr)}
  .dwt .q-visual .v-actions{gap:4px}
}
`
