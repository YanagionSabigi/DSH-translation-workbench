// The word pair leads. The excerpt and the discussion have separate reading
// columns. All controls and shared round components stay inside this page's scope.
export const lexiconStyles=`
.dwt .wrap:has(.q-glossary),.dwt:has(.q-glossary) .projectHead>:is(.row,nav){
  max-width:clamp(1120px,84cqi,1360px)
}
.dwt :is(.q-compose,.q-chat-book):has(.q-glossary){max-width:none}
.dwt .q-compose:has(>.q-glossary)>.q-resources{display:grid;grid-template-columns:1fr auto 1fr}
.dwt .q-compose:has(>.q-glossary)>.q-resources button:first-child{justify-self:start}
.dwt .q-compose:has(>.q-glossary)>.q-resources button:last-child{justify-self:end}
.dwt .q-glossary{
  --term-ink:color-mix(in srgb,var(--pine) 76%,var(--ink));
  --term-paper:color-mix(in srgb,var(--gold) 6%,var(--paper));
  --term-quote:color-mix(in srgb,var(--gold) 36%,var(--ink));
}
.dwt .q-glossary .q-term-count small{font-variant-numeric:tabular-nums}
.dwt .q-glossary .q-term-count button{min-height:28px;font-size:13px;color:var(--term-ink)}
.dwt .q-glossary .q-detail-head{border:0;padding:0}
.dwt .q-glossary .q-detail-head .q-term-reference{flex:none}
.dwt .q-glossary .q-round-status b{color:var(--term-ink)}
.dwt .q-glossary .q-round-bottom button.q-pill-secondary{border-radius:var(--round);color:var(--term-ink)}
.dwt .q-glossary .q-lexicon-footer{border-top:0;padding-top:0}

/* The workspace remains the outer scroll boundary. Let the table hand off
   wheel and touch scrolling when the first or last row is reached. */
.dwt .q-glossary .q-term-list{overscroll-behavior-y:auto}
.dwt .q-glossary .q-term-list .q-issue{padding:13px 10px;gap:8px}
.dwt .q-glossary .q-term-list .q-issue>span{white-space:normal;line-height:1.55}
.dwt .q-glossary .q-issue[aria-expanded=true]{color:var(--term-ink);background:var(--paperwash);font-weight:600}
.dwt .q-glossary .q-issue small{display:flex;flex-wrap:wrap;justify-content:end;gap:4px;max-width:11em}
.dwt .q-glossary .q-dispute-body{background:transparent;padding:14px 10px 6px;gap:16px}
.dwt .q-glossary .q-difference{gap:12px;font-size:14px;line-height:1.65}
.dwt .q-glossary .q-difference p{margin:2px 0;white-space:pre-wrap}
.dwt .q-glossary .q-difference .q-pair>div{background:var(--soft);padding:10px 12px}
.dwt .q-glossary .q-difference .q-pair>div:only-child{grid-column:1/-1}
.dwt .q-glossary .q-difference .q-pair>div:has(b){background:var(--paperwash)}
.dwt .q-glossary .q-advice{border-left:2px solid var(--pine);padding:0 10px}
.dwt .q-glossary .q-linked-terms{border:1px solid var(--line);border-radius:9px}
.dwt .q-glossary :is(.q-link-term,.q-link-head){
  width:100%;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 60px 16px;
  gap:8px;align-items:center;padding:10px 12px;text-align:left;line-height:1.5
}
.dwt .q-glossary .q-link-head{background:var(--soft);border-radius:8px 8px 0 0;padding-block:7px}
.dwt .q-glossary button.q-link-term{border-top:1px solid var(--line);border-radius:0;font-size:14px;color:var(--ink)}
.dwt .q-glossary .q-link-term:focus-visible{outline-offset:-3px}
.dwt .q-glossary .q-link-term:hover{background:var(--paperwash)}
.dwt .q-glossary .q-link-term span{display:grid;gap:2px;min-width:0}
.dwt .q-glossary .q-link-term b,.dwt .q-glossary .q-issue-return{color:var(--term-ink)}
.dwt .q-glossary .q-link-term del{color:var(--mute);font-size:12px;justify-self:start;background:none}
.dwt .q-glossary .q-link-term i{justify-self:start;margin-right:0}
@container composer (max-width:440px){
  .dwt .q-glossary .q-dispute-body{padding-inline:0}
  .dwt .q-glossary .q-difference .q-pair{grid-template-columns:minmax(0,1fr)}
  .dwt .q-glossary :is(.q-link-term,.q-link-head){grid-template-columns:minmax(0,1fr) minmax(0,1fr) 48px 14px;gap:4px;padding:9px 5px}
  .dwt .q-glossary .q-issue small{max-width:6em}
}

/* Checkboxes sit beside row buttons. Neither changes the two column axes. */
.dwt .q-glossary .q-term-selectable{position:relative;isolation:isolate}
.dwt .q-glossary .q-term-check{
  display:flex;align-items:center;justify-content:center;position:absolute;inset:0 auto 0 0;width:44px;
  z-index:1;cursor:pointer;gap:8px;color:var(--ink)
}
.dwt .q-glossary .q-term-check input{width:17px;height:17px;cursor:inherit;accent-color:var(--pine)}
.dwt .q-glossary .q-term-check:has(:disabled){cursor:default;color:var(--mute)}
.dwt .q-glossary .q-check-all{width:auto;padding-inline:14px}
.dwt .q-glossary .q-term-selectable .q-term-number{left:48px}
.dwt .q-glossary .q-term-selectable:has(:checked) .q-row-toggle{
  background:var(--paperwash);box-shadow:inset 3px 0 var(--pine)
}
.dwt .q-glossary .q-term-count:has(.q-term-batch){justify-content:flex-start}
.dwt .q-glossary .q-term-batch{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-left:auto}
.dwt .q-glossary .q-term-batch [role=status]{color:var(--term-ink);font-size:13px;font-variant-numeric:tabular-nums}
.dwt .q-glossary .q-term-batch [role=status]:empty{display:none}
.dwt .q-glossary .q-term-batch button{min-height:36px}
.dwt .q-glossary .q-term-batch>button:disabled{color:var(--mute);background:var(--soft);border-color:var(--line);opacity:1}
.dwt .q-glossary .q-term-batch button.primary:enabled{background:var(--term-ink);color:var(--paper)}
.dwt .q-glossary .q-term-batch button.primary:enabled:hover{background:var(--ink)}
.dwt .q-glossary .q-confirm-terms{
  width:min(464px,calc(100vw - 24px));max-height:85vh;margin:auto;padding:22px;
  color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:14px;
  box-shadow:0 16px 64px #0002;overflow:auto
}
.dwt .q-glossary .q-confirm-terms::backdrop{background:rgb(12 23 26 / .38)}
.dwt .q-glossary .q-confirm-terms h2{font-size:19px}
.dwt .q-glossary .q-confirm-terms p{margin:10px 0;color:var(--mute);font-size:14px}
.dwt .q-glossary .q-confirm-terms ul{list-style:none;padding:0 12px;margin:14px 0;max-height:34vh;overflow:auto;
  background:var(--paperwash);border-radius:var(--round);scrollbar-width:thin}
.dwt .q-glossary .q-confirm-terms li{
  display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:10px;
  text-align:center;align-items:center;padding:9px 0;overflow-wrap:anywhere
}
.dwt .q-glossary .q-confirm-terms li+li{border-top:1px solid var(--line)}
.dwt .q-glossary .q-confirm-terms li :is(b,span+span){color:var(--term-ink)}
.dwt .q-glossary .q-confirm-terms .row.end{margin-top:18px}
@container composer (max-width:760px){
  .dwt .q-glossary .q-term-batch{width:100%;margin:0}
  .dwt .q-glossary .q-term-batch [role=status]{margin-right:auto}
  .dwt .q-glossary .q-term-batch>button:not(.quiet){flex:1 0 auto;padding-inline:8px}
  .dwt .q-glossary .q-term-selectable .q-term-number{display:none}
  .dwt .q-glossary .q-term-count:has(.q-term-batch){justify-content:space-between}
}
@container composer (max-width:540px){
  .dwt .q-glossary .q-term-check{width:32px;padding:0}
  .dwt .q-glossary .q-check-all span{display:none}
}

/* Every name sits on its column axis. Indexes, arrows and votes use the gutters. */
.dwt .q-glossary .q-pairs{max-height:62vh}
.dwt .q-glossary .q-pairs:not(.q-inspect){scroll-padding-top:48px}
.dwt .q-glossary .q-pairs .q-row-toggle,.dwt .q-glossary .q-term-heading{
  position:relative;grid-template-columns:repeat(2,minmax(0,1fr));text-align:center;gap:0;padding:0
}
.dwt .q-glossary .q-term-heading{
  position:sticky;z-index:2;background:var(--soft);padding-block:10px;border-radius:var(--round) var(--round) 0 0
}
.dwt .q-glossary .q-term-heading small{color:var(--ink);font-size:14px}
.dwt .q-glossary .q-term-heading small+small{color:var(--term-ink)}
.dwt .q-glossary .q-pairs .q-row-toggle{min-height:52px;padding-block:10px;border-radius:0;font-size:16px;line-height:1.5}
.dwt .q-glossary .q-pairs .q-row-toggle:hover:not(:disabled){background:var(--paperwash)}
.dwt .q-glossary .q-pairs .q-row-toggle:focus-visible{outline-offset:-3px}
.dwt .q-glossary .q-pairs .q-row-toggle :is(.q-term-source,.q-term-target){
  margin-inline:72px;white-space:normal
}
.dwt .q-glossary .q-pairs:not(.q-inspect) .q-row-toggle :is(.q-term-source,.q-term-target){
  display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2
}
.dwt .q-glossary .q-term-target{color:var(--term-ink)}
.dwt .q-glossary .q-term-number{position:absolute;left:16px;font-variant-numeric:tabular-nums}
.dwt .q-glossary .q-row-toggle svg.q-term-arrow{
  position:absolute;left:50%;transform:translateX(-50%);color:var(--pine);width:20px
}
.dwt .q-glossary .q-row-toggle .q-term-state{position:absolute;right:12px;display:flex;align-items:center}
.dwt .q-glossary .q-term-state i{font-size:12px;color:var(--term-ink)}
.dwt .q-glossary .q-pairs.q-inspect{max-height:none;border-top:0}
.dwt .q-glossary .q-inspect .q-term-heading{position:static;border:0;background:var(--paperwash);padding:12px 0 0}
.dwt .q-glossary .q-inspect .q-row-toggle{
  background:var(--paperwash);padding-bottom:18px;border-radius:0 0 var(--round) var(--round);
  font-size:24px;font-weight:600;line-height:1.35
}
.dwt .q-glossary .q-inspect .q-row-toggle svg.q-term-arrow{width:32px;height:24px}
.dwt .q-glossary .q-pairs>.q-file-body{
  padding:0;margin:0;gap:0;grid-template-columns:minmax(0,1fr);background:transparent;white-space:normal
}
.dwt .q-glossary .q-pairs .q-term-detail{gap:16px}
.dwt .q-glossary .q-term-meta{text-align:center;padding-top:8px;font-size:13px}
.dwt .q-glossary .q-term-labels{white-space:pre-line;overflow-wrap:anywhere}
.dwt .q-glossary .q-term-detail>.q-compare{gap:0;border-bottom:1px solid var(--line);padding-bottom:16px}
.dwt .q-glossary .q-term-detail>.q-compare>div{align-items:center;text-align:center;background:transparent;padding:0 12px;border:0;font-size:16px}
.dwt .q-glossary .q-term-detail>.q-compare>div+div{border-left:1px solid var(--line);border-radius:0}
.dwt .q-glossary .q-term-detail>.q-compare small{font-size:13px;color:var(--mute)}
.dwt .q-glossary .q-term-notes{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
.dwt .q-glossary .q-term-notes>div{display:grid;align-content:start;gap:12px}
.dwt .q-glossary .q-term-notes b{display:block;font-size:14px;margin-bottom:4px}
.dwt .q-glossary .q-term-notes p{color:var(--ink);font-size:16px;line-height:1.65;max-width:36em}
.dwt .q-glossary .q-term-detail .q-excerpts blockquote{
  margin:0;padding:16px 20px;border:0;border-inline-start:3px solid var(--gold);
  border-radius:0 var(--round) var(--round) 0;background:var(--term-paper);color:var(--term-quote)
}
.dwt .q-glossary .q-excerpts blockquote p{font:18px/1.6 Georgia,"Songti SC",SimSun,serif;white-space:pre-wrap}
.dwt .q-glossary .q-excerpts mark{color:inherit;font-weight:600}
.dwt .q-glossary .q-term-discussion>div{padding-inline:16px}
.dwt .q-glossary .q-term-discussion>div:only-child{padding:16px;background:var(--soft);border-radius:var(--round)}
.dwt .q-glossary .q-term-discussion .q-reply{background:var(--paperwash);color:var(--term-ink);border-radius:var(--round);padding:16px}
.dwt .q-glossary :is(.q-reply,.q-excerpts) b{font-size:15px}
.dwt .q-glossary .q-reply b span{font-size:18px;vertical-align:middle;line-height:1}
.dwt .q-glossary .q-term-detail .q-options{gap:12px}
.dwt .q-glossary .q-term-detail .q-options button{font-size:14px;min-height:40px;border-style:solid}
.dwt .q-glossary .q-term-detail .q-options button.q-opt-accept:not(:disabled){
  color:var(--term-ink);border-color:var(--pine);background:var(--paperwash)
}
.dwt .q-glossary .q-term-detail .q-options button[aria-pressed=true]:not(:disabled){background:var(--term-ink);color:var(--paper)}
.dwt .q-glossary .q-move{margin-top:12px}
@container composer (min-width:700px){
  .dwt .q-compose:has(>.q-glossary)>.q-resources h2{font-size:20px}
  .dwt .q-compose .q-glossary{grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);column-gap:16px}
  .dwt .q-glossary>*{grid-column:1/-1}
  .dwt .q-glossary>.q-term-file:has(+:is(.q-tools-row,.q-views)){grid-column:1}
  .dwt .q-glossary>.q-term-file+:is(.q-tools-row,.q-views){grid-column:2}
  .dwt .q-glossary>.q-tools-row{gap:12px}
  .dwt .q-compose .q-glossary .q-term-file{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:12px}
  .dwt .q-compose .q-glossary .q-term-file select{margin:0}
  .dwt .q-glossary .q-round{grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px 24px}
  .dwt .q-glossary .q-round-status{gap:16px}
  .dwt .q-glossary .q-round>:is(p,fieldset){grid-column:1/-1}
  .dwt .q-glossary .q-round:has(.q-round-tools>.q-round-bottom:only-child:not(:empty)){
    grid-template-columns:minmax(0,1fr) auto auto
  }
  .dwt .q-glossary .q-round>.q-round-tools:has(>.q-round-bottom:only-child:not(:empty)){grid-column:auto}
  .dwt .q-glossary .q-round>.q-round-tools:not(:has(>.q-round-bottom:only-child)){
    display:flex;align-items:center;flex-wrap:wrap;gap:12px
  }
  .dwt .q-glossary .q-round-tools :is(.q-waiting,.q-bulk){flex:1 1 300px}
  .dwt .q-glossary .q-round-tools .q-round-bottom{margin-left:auto}
  .dwt .q-glossary .q-round-status select{min-width:112px}
  .dwt .q-glossary .q-term-notes:has(>:nth-child(2)){grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}
  .dwt .q-glossary .q-inspect .q-row-toggle{font-size:28px}
}
@container composer (min-width:761px){
  .dwt .q-glossary .q-pairs .q-term-selectable .q-row-toggle :is(.q-term-source,.q-term-target){margin-inline:90px}
}
@container composer (max-width:540px){
  .dwt .q-glossary .q-term-number,.dwt .q-glossary .q-term-state svg{display:none}
  .dwt .q-glossary .q-pairs .q-row-toggle :is(.q-term-source,.q-term-target){margin-inline:32px}
  .dwt .q-glossary .q-row-toggle .q-term-state{right:0}
  .dwt .q-glossary .q-term-state i{margin:0;padding-inline:2px;font-size:11px}
  .dwt .q-glossary .q-pairs .q-row-toggle{font-size:14px;min-height:44px}
  .dwt .q-glossary .q-inspect .q-row-toggle{font-size:20px}
  .dwt .q-glossary .q-inspect .q-row-toggle:not(:has(.q-term-state i)) :is(.q-term-source,.q-term-target){margin-inline:16px}
  .dwt .q-glossary .q-inspect .q-row-toggle svg.q-term-arrow{width:20px}
  .dwt .q-glossary .q-term-detail .q-options{gap:6px}
  .dwt .q-glossary .q-term-detail .q-options button{font-size:13px}
}
@container composer (max-width:470px){
  .dwt .q-glossary .q-detail-head :is(.q-term-reference,small){display:none}
}
`
