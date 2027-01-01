// Same DOM and theme in a narrow DSH sidebar or a full-width tab.
export const projectStyles=`
.dwt .ed-file h1.q-file-name{font-size:17px;overflow-wrap:anywhere}
.dwt .q-compose{container:composer / inline-size;width:100%;max-width:760px;margin-inline:auto}
.dwt .q-compose,.dwt .q-compose :is(button,select,input,fieldset,div,article){min-width:0}
.dwt .q-compose :is(select,input):focus-visible{outline:2px solid var(--pine);outline-offset:2px}
.dwt .q-compose .row>svg,.dwt .q-compose button svg{flex:none;display:block}
.dwt .q-resources,.dwt .q-resources>.row{gap:4px}
.dwt .q-resources:has(.q-shortcuts),.dwt .q-resources .q-shortcuts{flex-wrap:wrap}
@container composer (max-width:410px){
  .dwt .q-resources:has(.q-shortcuts)>b{display:none}
  .dwt .q-resources .q-shortcuts{width:100%;justify-content:space-between;gap:0}
  .dwt .q-compose .q-resources .q-shortcuts button.quiet{padding-inline:2px;font-size:12px;gap:3px}
}
.dwt .q-resources b{font-size:14px;white-space:nowrap}
.dwt .q-compose .q-resources button.quiet{min-height:34px;gap:6px;padding:4px 8px;font-size:13px;color:var(--pine)}
.dwt .q-resources h2{font-size:16px}
.dwt .q-compose button.quiet:hover:not(:disabled){background:var(--soft)}
.dwt .q-compose .q-tabs{grid-template-columns:1fr 1fr 1.3fr 1fr;gap:2px}
.dwt .q-compose .q-tabs.q-layout-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}
.dwt .q-compose .q-tabs button{white-space:nowrap;min-width:0;padding-inline:0}
.dwt .q-library+.q-local-tools{display:none}
.dwt .q-ocr-tools{border-block:1px solid var(--line);padding:8px 0}
.dwt .q-ocr-tools>summary{cursor:pointer;color:var(--pine);font-size:13px;font-weight:600}
.dwt .q-ocr-tools[open]>summary{margin-bottom:8px}
.dwt .flow-recents>.flow-recent{display:grid;min-width:0;grid-template-columns:minmax(0,1fr) auto;align-items:center}
.dwt .q-projects h2 small{font-size:13px;font-weight:400;margin-left:4px}
.dwt .q-projects .q-archive-view,.dwt .flow-recent button.q-project-archive{color:var(--pine);font-size:13px;padding:6px 8px;min-height:34px;border:none}
.dwt .flow-recent button.q-project-archive{margin-right:4px}
.dwt .flow-recents .q-project-mode{color:var(--spot);font-weight:600}
.dwt .flow-recent>button:first-child>span:first-child{gap:2px}
@container dwt (max-width:400px){
  .dwt .flow-recent>button:first-child{gap:5px;padding:10px 6px}
  .dwt .flow-recent>button:first-child>small{max-width:42%;overflow-wrap:anywhere}
  .dwt .q-projects h2{font-size:16px}
}
.dwt .flow-recents>.flow-recent>.q-share-initial{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;margin:0 12px 12px;padding:8px;border:1px solid var(--line);border-radius:8px;color:var(--mute);font-size:13px;text-decoration:none}
.dwt .flow-recents>.flow-recent>.q-share-initial:hover{color:var(--pine);border-color:var(--pine)}
.dwt .q-share-site{display:inline-flex;align-items:center;gap:4px;color:var(--pine);font-weight:600}
.dwt .flow-recents>.flow-recent+.flow-recent,.dwt .flow-recents>.flow-recent+button,.dwt .flow-recents>button+.flow-recent{border-top:1px solid var(--line)}
.dwt .q-compose label.q-tick{display:flex;gap:8px;align-items:center;min-height:32px;cursor:pointer;color:var(--ink)}
.dwt .q-compose .q-tick input{margin:0;width:16px;height:16px;accent-color:var(--pine);flex:none;min-height:0;cursor:pointer}
.dwt .q-delegate small{display:block;padding:0 0 4px 24px}
.dwt .q-compose :is(.q-preview,.q-gallery,.q-review-panel,.q-check-options,.q-versions,.q-lexicon){gap:12px}
.dwt .q-compose :is(.q-chip,.q-empty,.q-file-body){background:var(--soft);border-radius:var(--round)}
.dwt .q-compose .q-chip{font-size:13px;gap:4px;padding:4px 6px 4px 12px;color:var(--pine);background:var(--paperwash)}
.dwt .q-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwt .q-chip button.quiet{min-height:26px;flex:none;font-size:12px}
.dwt .q-compose .q-basis-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 8px;padding:8px 10px;border-radius:var(--round);background:var(--soft);border:1px solid var(--line);font-size:13px}
.dwt .q-compose .q-basis-bar.q-basis-locked{background:var(--paperwash);border-color:color-mix(in srgb,var(--pine) 25%,var(--line));color:var(--pine)}
.dwt .q-compose .q-basis-bar>span,.dwt .q-compose .q-basis-bar>div:first-child{min-width:0;flex:1 1 150px;display:grid;gap:2px}
.dwt .q-compose .q-basis-bar small{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwt .q-compose .q-basis-bar button.quiet{min-height:26px;padding:2px 6px;font-size:12px;color:var(--pine)}
.dwt .q-compose .q-stale-ref{display:grid;gap:8px;padding:10px 12px}
.dwt .q-draft-actions button{min-height:32px;font-size:13px;padding:5px 10px}
.dwt .q-draft-actions button.q-draft-replace{color:var(--pine);border-color:var(--pine);background:var(--paperwash);font-weight:600}
.dwt .q-compose .q-fold{border-block:1px solid var(--line);font-size:14px}
.dwt .q-compose .q-fold+.q-fold{border-top:0;margin-top:-15px}
.dwt .q-compose .q-fold>summary,.dwt .q-compose .q-rule summary{list-style:none;display:flex;gap:8px;align-items:center;color:var(--ink);padding-block:12px;font-weight:500}
.dwt .q-compose .q-fold>summary{justify-content:space-between}
.dwt .q-compose .q-fold>summary::-webkit-details-marker,.dwt .q-rule summary::-webkit-details-marker{display:none}
.dwt .q-compose .q-fold>summary>small,.dwt .q-compose .q-rule summary small{margin-left:auto;font-size:12px;font-weight:400;white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis;max-width:62%}
.dwt .q-compose .q-fold>summary:after{content:'';width:7px;height:7px;border:solid var(--mute);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:-4px 6px 0 2px}
.dwt .q-compose .q-fold[open]>summary:after{transform:rotate(225deg);margin-top:4px}
.dwt .q-compose .q-fold[open]>summary{color:var(--pine);font-weight:600}
.dwt .q-title-fields,.dwt .q-title-rows{display:grid;gap:8px}
.dwt .q-title-group{display:grid;grid-template-columns:2.4em minmax(0,1fr) 34px;gap:8px;align-items:start}
.dwt .q-title-group>span{line-height:40px}
.dwt .q-title-fields:has(.q-title-remove) [role=group]+.q-title-group{padding-top:8px;border-top:1px solid var(--line)}
.dwt .q-title-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:10px;align-items:center}
.dwt .q-title-name{display:flex;align-items:center;gap:4px}
.dwt .q-compose .q-title-row :is(input,select){width:100%;margin:0;min-height:40px;font-size:14px}
.dwt .q-compose .q-title-group button.quiet{flex:none;width:32px;min-height:34px;padding:0;margin-block:3px;line-height:1;font-size:20px;color:var(--mute)}
.dwt .q-compose .q-title-group button.q-title-add{color:var(--pine);background:var(--paperwash)}
.dwt .q-compose .q-title-group button.q-title-remove:hover:not(:disabled){color:var(--warn)}
@container composer (max-width:420px){
  .dwt .q-title-head{display:none}
  .dwt .q-title-group:not(.q-title-head){grid-template-columns:1fr auto;gap:2px;align-items:center}
  .dwt .q-title-group>span{font-size:14px;line-height:1.5;font-weight:600}
  .dwt .q-title-rows{grid-column:1/-1;grid-row:2}
  .dwt .q-title-row{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
  .dwt .q-compose .q-title-row :is(input,select){font-size:13px;padding-inline-start:6px}
  .dwt .q-compose .q-title-row select{padding-inline-end:22px;background-position:right 5px center}
  .dwt .q-compose .q-title-group button.q-title-add{margin:0;font-size:16px;background:none;width:auto;padding-inline:5px;gap:2px}
  .dwt .q-title-add:after{content:'添加';font-size:13px}
}
.dwt .q-translation-specs>summary{cursor:pointer;justify-content:space-between}
.dwt .q-writing-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px}
.dwt .q-compose .q-writing-fields label{display:grid;gap:4px;min-width:0}
.dwt .q-compose .q-writing-fields select{width:100%;margin:0}
.dwt .q-writing-sample{display:grid;gap:4px;padding:10px 12px;background:var(--soft);border-radius:var(--round);line-height:1.6;text-wrap:balance}
.dwt .q-writing-sample span{font-size:16px;color:var(--ink)}
.dwt .q-writing-sample bdi{display:inline-block;white-space:pre-wrap;max-width:100%}
.dwt .q-compose .q-translation-specs button.quiet{min-height:28px;padding:3px 6px;font-size:12px;color:var(--pine)}
@container composer (min-width:650px){
  .dwt .q-writing-fields{grid-template-columns:repeat(4,minmax(0,1fr))}
}
@container composer (max-width:375px){
  .dwt .q-writing-fields{grid-template-columns:minmax(0,1fr)}
  .dwt .q-compose .q-writing-fields label{grid-template-columns:6em minmax(0,1fr);gap:8px;align-items:center;font-size:13px}
  .dwt .q-writing-fields select{font-size:13px;padding-inline:5px}
}
.dwt .q-rules,.dwt .q-editions,.dwt .q-term-list,.dwt .q-archive{border-top:1px solid var(--line)}
.dwt .q-archive{padding-top:12px}
.dwt .q-archive>summary{cursor:pointer;font-size:13px;color:var(--mute);padding-block:4px}
.dwt .q-archive[open]>summary{margin-bottom:12px}
.dwt .q-compose .q-rule{display:grid;grid-template-columns:32px minmax(0,1fr);border-bottom:1px solid var(--line)}
.dwt .q-compose .q-rule>.q-tick{height:46px;padding-left:2px}
.dwt .q-rule details[open] summary svg{transform:rotate(180deg)}
.dwt .q-compose .q-rule summary{font-size:14px;line-height:22px;cursor:pointer}
.dwt .q-compose .q-rule summary:hover{color:var(--pine)}
.dwt .q-rule-inner{display:grid;gap:8px;padding:0 0 16px}
.dwt .q-rule-chunk{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(135px,100%),1fr));align-items:center;gap:4px}
.dwt .q-check-title{display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;min-width:0}
.dwt .q-compose .q-check-title button.q-check-help{display:inline-flex;align-items:center;gap:2px;min-height:32px;font-size:12px;color:var(--pine);padding:3px 5px;white-space:nowrap}
.dwt .q-check-info{grid-column:1/-1;min-width:0;padding:4px 0 8px}
.dwt .q-check-explanation{background:var(--soft);border-left:2px solid var(--pine);border-radius:0 6px 6px 0;padding:10px 12px;text-align:left;font-size:13px;line-height:1.7;overflow-wrap:anywhere}
.dwt .q-check-explanation p{margin:0;color:var(--ink);font-size:inherit}
.dwt .q-check-explanation p+p{margin-top:6px}
.dwt .q-check-explanation ul{padding-inline-start:1.35em;margin:6px 0;color:var(--ink)}
.dwt .q-check-explanation li+li{margin-top:4px}
.dwt .q-rule .q-check-explanation .q-check-more>summary{display:block;cursor:pointer;color:var(--pine);min-height:32px;padding:6px 0 0}
.dwt .q-check-more>summary::before{content:'＋ ';font-weight:600}
.dwt .q-check-more[open]>summary::before{content:'− '}
.dwt .q-check-explanation code{font-size:inherit;white-space:pre-wrap;overflow-wrap:anywhere}
.dwt .q-epub-rule{grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr))}
.dwt .q-compose .q-rule-chunk select{font-size:13px;width:100%}
.dwt .q-compose .q-spec-line{overflow-wrap:anywhere;line-height:1.6}
.dwt .q-note-sample{padding:9px 12px;border-left:2px solid var(--pine);font-size:14px}
.dwt .q-note-sample sup,.dwt .q-leaf sup{vertical-align:super;font-size:.72em;line-height:0}
.dwt .q-math-brand{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.dwt .q-math-brand img{width:118px;max-width:100%;background:white;padding:6px 8px;border-radius:6px;box-sizing:border-box}
.dwt .q-math-brand small{flex:1 1 124px;min-width:0;line-height:1.55}
.dwt .q-compose label.q-inline{display:flex;align-items:center;gap:12px}
.dwt .q-compose .q-inline select{margin:0;flex:1}
.dwt .q-compose .q-writing-fields .q-marker-raise{display:flex;align-self:end;gap:8px;min-height:38px;flex-wrap:wrap}
.dwt .q-compose .q-marker-raise .q-note-sample{padding:3px 0 3px 10px;border-left:1px solid var(--line);color:var(--mute)}
.dwt .q-preset-controls{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;padding-bottom:12px}
.dwt .q-preset-controls label:not(.q-tick){display:flex;align-items:center;gap:10px;max-width:100%;white-space:nowrap}
.dwt .q-compose .q-preset-controls select{margin:0;width:auto;min-width:0}
.dwt .q-reference{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;padding-bottom:14px}
.dwt .q-reference>.row{justify-content:center}
.dwt .q-reference .quiet[aria-pressed=true]{background:var(--paperwash);color:var(--pine);font-weight:600}
.dwt .q-reference-scroll{overflow:auto;max-height:min(69vh,720px);padding:12px;background:var(--soft);border-radius:var(--round);scrollbar-width:thin}
.dwt .q-compose .q-reference-open{display:block;margin:auto;width:min(100%,460px);height:auto;padding:0;border:0;border-radius:0;cursor:zoom-in;box-shadow:0 1px 6px #15152721}
.dwt .q-compose .q-reference-open img{width:100%;height:auto;display:block}
.dwt .q-reference-scroll.enlarged .q-reference-open{width:850px;max-width:none;cursor:zoom-out}
.dwt .q-quote-family{grid-column:1/-1}
.dwt .q-compose .q-controls input[type=color]{appearance:auto;padding:4px;cursor:pointer;width:100%;height:40px}
.dwt .q-preview-grid{display:grid;gap:16px;align-items:start;padding-bottom:16px}
.dwt .q-proof-box{display:grid;gap:8px;justify-items:center}
.dwt .q-proof{width:100%;background:var(--soft);display:flex;justify-content:center;padding:16px;border-radius:var(--round)}
.dwt .q-leaf{max-width:320px;max-height:408px;display:flex;flex-direction:column;gap:10px;
  padding:14px min(var(--inset),26px);border:1px solid #0001;box-shadow:0 2px 8px #0001,0 1px 3px #0001}
.dwt .q-leaf .q-running{color:var(--spot);flex:none;min-height:1em;display:flex;gap:4px;justify-content:space-between;line-height:1.3}
.dwt .q-leaf .q-running:not(.q-number){border-bottom:1px solid;padding-bottom:5px}
.dwt .q-leaf .q-leaf-body{overflow:auto;scrollbar-width:thin;flex:1;overscroll-behavior:contain;color:inherit}
.dwt .q-leaf .q-section-name{color:var(--spot);font-size:.85em;letter-spacing:.2em;margin:.8em 0}
.dwt .q-leaf .q-leaf-title{line-height:1.3;font-weight:600;margin-bottom:.7em;color:var(--spot)}
.dwt .q-leaf p{line-height:inherit;text-indent:var(--indent);font:inherit;color:inherit}
.dwt .q-leaf blockquote{color:var(--quote);font-family:KaiTi,STKaiti,serif;font-size:.95em;line-height:inherit;margin:1em .4em;padding:.5em .8em;border:0}
.dwt .q-leaf .q-quote-rule{border-left:2px solid}
.dwt .q-leaf .q-quote-frame{border:1px solid;background:var(--tint)}
.dwt .q-leaf .q-quote-tint{background:var(--tint)}
.dwt .q-footnote{font-size:.85em;border-top:1px solid;margin-top:1em;padding-top:.4em}
.dwt .q-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.dwt .q-preview-grid.q-using-local{grid-template-columns:minmax(0,1fr)}
.dwt .q-controls .q-local-font{grid-column:1/-1;background:var(--soft);border-radius:var(--round);padding:12px;gap:8px;min-width:0;font-size:14px;overflow-wrap:anywhere}
.dwt .q-controls .q-local-font .quiet{align-self:center;color:var(--pine);min-height:32px;padding:3px 6px}
.dwt .q-controls .q-local-font small{line-height:1.55}
.dwt .q-controls .q-local-font :is(input,select){width:100%;min-width:0;font-size:14px}
.dwt .q-controls .q-font-picker{align-items:center}
.dwt .q-controls .q-font-picker :is(input,select){margin:0}
.dwt .q-font-targets,.dwt .q-font-picker{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:6px}
.dwt .q-controls .q-font-targets button{display:grid;grid-template-columns:minmax(0,1fr);gap:3px;text-align:left;padding:9px 10px}
.dwt .q-font-targets button small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dwt .q-font-presets{display:flex;flex-wrap:wrap;gap:6px}
.dwt .q-font-order{list-style:none;padding:0;margin:0;display:grid;gap:4px}
.dwt .q-font-order li{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;gap:4px;align-items:center}
.dwt .q-font-order span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dwt .q-controls .q-font-order button{padding:4px 7px;min-width:30px;min-height:30px;font-size:13px}
.dwt .q-controls .q-font-order button:disabled{opacity:.45}
.dwt .q-controls .q-local-font>.quiet{align-self:flex-start;justify-self:start}
.dwt .q-controls .q-font-presets button{font-size:13px;padding:4px 10px;min-height:32px;flex:auto}
.dwt .q-controls .q-local-font button[aria-pressed=true]{color:var(--pine);border-color:var(--pine);background:color-mix(in srgb,var(--pine) 8%,var(--paper))}
.dwt .q-font-sample{display:flex;align-items:baseline;justify-content:center;gap:.2em .7em;flex-wrap:wrap;padding:12px;background:var(--paper);border-radius:6px;font-size:19px}
@container composer (max-width:400px){
  .dwt .q-font-picker{grid-auto-flow:row}
  .dwt .q-controls .q-font-targets button{padding:7px 5px;font-size:13px}
  .dwt .q-font-latin{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .dwt .q-controls .q-font-latin button{padding-inline:4px;white-space:normal}
}
.dwt .q-controls .q-tick,.dwt .q-controls .quiet{align-self:end;padding:4px 0;min-height:38px}
.dwt .q-controls .quiet{font-size:13px}
.dwt .q-scale>span{display:flex;justify-content:space-between;flex-wrap:wrap}
.dwt .q-scale output{color:var(--ink);font-variant-numeric:tabular-nums}
.dwt .q-compose .q-controls .q-scale input[type=range]{display:block;min-height:24px;appearance:auto;width:100%;background:none;accent-color:var(--pine);padding:0;border:0;margin:4px 0 0;cursor:pointer;border-radius:6px}
.dwt .q-compose .q-controls .q-scale input[type=range]:focus-visible{outline:none;box-shadow:0 0 0 3px var(--pine-ring)}
.dwt .q-compose .q-controls .q-scale:focus-within{outline:none}
.dwt .q-compose .q-gallery{padding-bottom:16px}
.dwt .q-add-file{display:grid;gap:6px;padding:16px;border:1px dashed var(--edge);border-radius:var(--round);justify-items:center}
.dwt .q-add-file.dragging{background:var(--paperwash);border-color:var(--pine)}
.dwt .q-compose .q-add-file button{color:var(--pine);font-size:13px;background:var(--paperwash);border:none}
.dwt .q-compose .q-covers{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(118px,100%),1fr));gap:10px}
.dwt .q-compose .q-covers button{display:grid;align-content:start;gap:4px;padding:8px;grid-template-columns:minmax(0,1fr);font-size:13px}
.dwt .q-compose .q-covers button small{font-size:12px;font-weight:400}
.dwt .q-thumb{display:grid;place-items:center;background:var(--soft);border-radius:4px;overflow:hidden}
.dwt .q-zoom{display:block;width:100%;padding:0;border:0;background:white;overflow:auto;max-height:55vh}
.dwt .q-zoom-tools{display:flex;align-items:center;justify-content:center;gap:4px;flex-wrap:wrap}
.dwt .q-zoom-tools button{padding:3px 7px;min-width:36px;min-height:36px;font-size:13px}
.dwt .q-zoom-tools svg{width:19px;height:19px}
.dwt .q-zoom img{max-width:100%;max-height:202px;display:block;object-fit:contain;margin:auto}
.dwt .q-zoom.is-zoomed img{max-width:none;max-height:none}
.dwt .q-review-detail .q-thumb,.dwt .v-equation{
  display:grid;grid-template-columns:minmax(0,1fr);max-width:100%;min-width:0;gap:6px;align-items:center;
  padding:6px;margin-block:4px;overflow:hidden;border:1px solid var(--line);border-radius:8px;background:white;color:#253337
}
.dwt :is(.q-review-detail,.v-equation,.flow-proof) .q-zoom-tools button{color:#505960}
.dwt .q-thumb img{max-width:100%;max-height:240px;object-fit:contain;display:block}
.dwt .q-covers .q-thumb{aspect-ratio:5/7;max-height:196px}
.dwt .q-covers img{width:100%;height:100%;min-height:0}
.dwt .q-empty{text-align:center;display:grid;justify-items:center;gap:8px;padding:24px 16px}
.dwt .q-tools-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(96px,32%);gap:8px}
.dwt .q-compose .q-tools-row :is(input,select),.dwt .q-compose .q-review-panel select{width:100%;min-height:38px;margin-block:0;font-size:14px}
.dwt .q-compose .q-review-panel label :is(input:not([type=checkbox],[type=radio]),select){margin-top:6px;width:100%}
.dwt .q-editions>div,.dwt .q-term-list>div{border-bottom:1px solid var(--line)}
.dwt .q-compose button.q-row-toggle{display:grid;grid-template-columns:44px minmax(0,1fr) 18px;gap:12px;align-items:center;
  width:100%;padding:12px 4px;border:none;text-align:left;color:var(--ink);font-size:14px}
.dwt .q-editions .q-row-toggle>span:nth-child(2){display:grid;gap:2px;overflow-wrap:anywhere}
.dwt .q-row-toggle span,.dwt .q-row-toggle b{min-width:0;overflow-wrap:anywhere}
.dwt .q-row-toggle :is(small,svg){color:var(--mute)}
.dwt .q-row-toggle[aria-expanded=true] svg{transform:rotate(90deg)}
.dwt .q-ext{color:var(--pine);background:var(--paperwash);border-radius:6px;display:grid;place-items:center;font-size:11px;font-weight:600;min-height:44px}
.dwt .q-file-body{padding:14px;display:grid;gap:8px;margin-bottom:12px;overflow-wrap:anywhere}
.dwt .q-file-body pre{font:inherit;font-size:13px;line-height:1.7;white-space:pre-wrap;overflow:auto;max-height:32vh;overflow-wrap:anywhere}
.dwt .q-file-body .q-select-file{color:var(--pine);background:var(--paper);padding-inline:8px}
.dwt .q-file-actions button{font-size:13px}
.dwt .q-compose .q-term-list .q-row-toggle,.dwt .q-term-heading{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 18px;gap:12px;padding:10px 4px}
.dwt .q-compose .q-term-list .q-row-toggle :is(span,b){overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.dwt .q-term-list{max-height:52vh;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
.dwt .q-term-heading{position:sticky;top:0;background:var(--paper)}
.dwt .q-term-heading small{font-weight:600}
.dwt .q-lexicon .q-file-body{white-space:pre-wrap}
.dwt .q-compose .q-lexicon .q-views{grid-template-columns:1fr 1fr;margin:0}
.dwt .q-lexicon .q-wide{grid-template-columns:1fr}
.dwt .q-lexicon .q-file-body blockquote{border-left:2px solid var(--pine);margin:0;padding:3px 10px;color:var(--mute);font-size:13px}
.dwt .q-compose .q-term-list .q-issue{grid-template-columns:minmax(0,1fr) auto 18px}
.dwt .q-issue small{max-width:5em;overflow-wrap:anywhere}
.dwt .q-difference,.dwt .q-difference .q-pair,.dwt .q-difference .q-pair div{display:grid;gap:8px}
.dwt .q-difference .q-pair{grid-template-columns:1fr 1fr;align-items:start}
.dwt .q-difference .q-pair div{background:var(--paper);border-radius:8px;padding:10px;gap:2px}
.dwt .q-difference .q-pair b{color:var(--pine)}
.dwt .q-compose .q-page-picker{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;flex-shrink:0;font-variant-numeric:tabular-nums}
.dwt .q-compose .q-page-picker select{font-size:14px;min-height:36px;width:auto;margin:0;padding:4px 25px 4px 9px;background-position:right 6px center}
.dwt .q-compose .q-pager{gap:4px;flex-wrap:wrap}
.dwt .q-pager small{font-variant-numeric:tabular-nums}
.dwt .q-compose .q-pager button{padding-inline:4px;font-size:13px}
.dwt .q-compose .q-open-review{width:100%;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:9px;background:var(--soft);border:1px solid transparent;text-align:left;color:var(--pine);padding:12px}
.dwt .q-compose .q-open-review.has-reviews{background:var(--paperwash);border-color:color-mix(in srgb,var(--pine) 24%,var(--line))}
.dwt .q-compose .q-open-review.is-empty{color:var(--mute);background:var(--soft)}
.dwt .q-compose .q-open-review.is-empty span{display:grid;gap:2px;font-size:13px}
.dwt .q-compose .q-inline-lexicon,.dwt .q-compose .q-stage-guide{padding:10px 12px;border-radius:var(--round);background:var(--soft);gap:8px}
.dwt .q-compose .q-inline-lexicon button.quiet,.dwt .q-compose .q-stage-guide button.quiet{color:var(--pine);font-size:12px;min-height:26px;padding:2px 6px}
.dwt .q-compose .q-expectation{display:grid;gap:6px;padding:10px 12px;border-radius:var(--round);background:var(--soft);border:1px solid var(--line);font-size:13px}
.dwt .q-compose .q-expectation.q-expectation-found{background:var(--paperwash);border-color:var(--pine)}
.dwt .q-compose .q-expectation.q-expectation-found b{color:var(--pine)}
.dwt .q-compose .q-expectation button{justify-self:start;color:var(--pine);border-color:var(--pine);background:var(--paper);min-height:30px;font-size:13px;padding:4px 10px}
.dwt .q-round,.dwt .q-compose fieldset.q-round-tools,.dwt .q-compose fieldset.q-decide{display:grid;gap:8px;min-width:0}
.dwt .q-round{overflow-wrap:anywhere}
.dwt .q-round-status,.dwt .q-move,.dwt .q-round-bottom{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.dwt .q-round-status b{font-size:14px;color:var(--pine);font-variant-numeric:tabular-nums}
.dwt .q-round-status small{flex:1 1 100px}
.dwt .q-compose .q-round-status select{width:auto;max-width:100%;font-size:13px;padding:4px 28px 4px 8px;margin:0;min-height:33px}
.dwt .q-round .q-round-tools:empty,.dwt .q-round-bottom:empty{display:none}
.dwt .q-compose .q-round-bottom button{min-height:34px;font-size:13px;padding:6px 12px}
.dwt .q-round-bottom button.primary{flex:1 1 auto}
.dwt .q-compose .q-round-bottom button.q-pill-secondary{
  border-radius:999px;padding:4px 12px;min-height:31px;font-size:12px;
  color:var(--pine);background:var(--paper);border:1px solid color-mix(in srgb,var(--pine) 35%,var(--line))
}
.dwt .q-compose .q-round-bottom button.q-pill-secondary:hover:not(:disabled){background:var(--paperwash);border-color:var(--pine)}
.dwt .q-bulk,.dwt .q-choice-note{border:1px solid var(--line);padding:10px;border-radius:10px;display:grid;gap:6px}
.dwt .q-bulk .flow-actions{margin:0}
.dwt .q-term-list.q-inspect{max-height:none;overflow:visible}
.dwt .q-compose .q-term-list i{display:inline-block;font-weight:500;line-height:1.6;font-style:normal;font-size:11px;margin-right:6px;padding:1px 5px;border-radius:5px;color:var(--pine);background:var(--paperwash)}
.dwt .q-compose :is(.q-review-detail,.q-focus){display:grid;grid-template-columns:minmax(0,1fr);gap:12px;overflow-wrap:anywhere;font-size:14px}
.dwt .q-focus{background:var(--soft);padding:14px;border-radius:var(--round);border:1px solid var(--line)}
.dwt .q-review-progress{display:grid;gap:5px;width:min(58%,210px);font-size:12px;color:var(--mute);font-variant-numeric:tabular-nums}
.dwt .q-review-progress>div{display:flex;gap:6px;justify-content:space-between;flex-wrap:wrap}
.dwt .q-review-progress b{font-size:16px;color:var(--ink);line-height:1.2}
.dwt .q-review-progress>div>span:first-child,.dwt .q-review-progress>div>span:first-child b{color:var(--pine)}
.dwt .q-review-progress [role=progressbar]{height:5px;border-radius:4px;overflow:hidden;background:color-mix(in srgb,var(--ink) 13%,var(--paper))}
.dwt .q-review-progress [role=progressbar] span{background:var(--pine);border-radius:4px}
.dwt .q-edit-list{display:grid;gap:8px;grid-template-columns:minmax(0,1fr)}
.dwt .q-edit-list>div{display:grid;gap:6px;padding:10px;border-radius:8px;background:color-mix(in srgb,#f97316 9%,var(--paper));grid-template-columns:minmax(0,1fr)}
.dwt .q-edit-list b{color:color-mix(in srgb,#f97316 48%,var(--ink));font-size:13px}
.dwt .q-edit-list select{min-width:0;flex:1;margin:0}
.dwt button.q-inline-math{display:inline-block;background:white;padding:0 2px;border:0;min-height:0;line-height:1;cursor:zoom-in;max-width:100%;vertical-align:baseline}
.dwt button.q-inline-math[aria-expanded=true]{cursor:zoom-out}
.dwt button.q-inline-math:hover{outline:1px solid var(--pine)}
.dwt .q-rows .q-item.is-decided,.dwt .q-compose .q-note.is-decided,.dwt .q-reviews .q-review-detail.is-decided{background:color-mix(in srgb,var(--pine) 9%,var(--paper));border-color:color-mix(in srgb,var(--pine) 55%,var(--line))}
.dwt .q-rows .q-item.is-declined,.dwt .q-compose .q-note.is-declined,.dwt .q-reviews .q-review-detail.is-declined{background:color-mix(in srgb,#dc2626 10%,var(--paper));border-color:#dc4747}
.dwt .q-rows .q-item.is-selected,.dwt .q-compose .q-note.is-selected,.dwt .q-reviews .q-review-detail.is-selected{background:color-mix(in srgb,#f97316 12%,var(--paper));border-color:#e77715}
.dwt .q-compose .q-note.is-selected>small,.dwt .q-reviews .is-selected .q-choice-note>b{color:color-mix(in srgb,#f97316 48%,var(--ink))}
.dwt .q-compose .q-note.is-declined>small{color:var(--warn)}
.dwt .q-compose .q-note.is-decided>small{color:var(--pine)}
.dwt .q-reviews .q-options:has(.q-opt-structure)>button:last-child{grid-column:1/-1}
@container composer (min-width:520px){
  .dwt .q-reviews .q-options:has(.q-opt-structure){grid-template-columns:repeat(5,minmax(0,1fr))}
  .dwt .q-reviews .q-options:has(.q-opt-structure)>button:last-child{grid-column:auto}
}
.dwt .q-reviews .q-review-detail.is-selected .q-options button[aria-pressed=true]{border-color:#e77715;color:color-mix(in srgb,#f97316 48%,var(--ink));background:color-mix(in srgb,#f97316 12%,var(--paper))}
.dwt .q-reviews .q-review-detail.is-declined .q-options button[aria-pressed=true]{border-color:#dc4747;color:var(--warn);background:color-mix(in srgb,#dc2626 10%,var(--paper))}
.dwt .q-review-detail :is(p,blockquote){white-space:pre-wrap;overflow-wrap:anywhere;margin:0;line-height:1.7}
.dwt .q-review-detail blockquote{border-left:2px solid color-mix(in srgb,var(--pine) 45%,var(--line));padding:2px 10px;color:var(--mute)}
.dwt .q-review-detail small,.dwt .q-review-detail summary{font-size:12px;line-height:1.55}
.dwt .q-review-detail :is(.q-evidence,.q-speech,.q-context){display:grid;gap:3px}
.dwt .q-context blockquote+blockquote{margin-top:5px}
.dwt .q-source-passage{display:grid;gap:8px;min-width:0}
.dwt .q-source-passage>div{display:grid;gap:3px;min-width:0}
.dwt .q-source-passage blockquote{font-size:14px}
.dwt .q-ref-group{
  display:grid;gap:8px;padding:8px 10px;border-radius:8px;
  background:color-mix(in srgb,var(--ink) 2.5%,var(--paper));
  border-left:2px solid color-mix(in srgb,var(--ink) 22%,var(--line));
  color:color-mix(in srgb,var(--ink) 86%,var(--mute));font-size:13px
}
.dwt .q-ref-group blockquote{border-left:0;padding:0;color:inherit;font-family:"Songti SC","Noto Serif CJK SC",Georgia,serif;line-height:1.65}
.dwt .q-chat-group{
  display:grid;gap:8px;padding-left:10px;
  border-left:2px solid color-mix(in srgb,var(--pine) 34%,var(--line))
}
.dwt .q-chat-group .q-speech{min-width:0;overflow-wrap:anywhere;padding:6px 9px;border-radius:8px;background:var(--paper);border:1px solid var(--line)}
.dwt .q-chat-group .q-speech.q-reply{background:var(--paperwash);border-color:color-mix(in srgb,var(--pine) 24%,var(--line))}
.dwt .q-chat-group .q-reply small,.dwt .q-choice-note b{color:var(--pine);font-weight:600}
.dwt .q-compare{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-items:stretch}
.dwt .q-compare>div{background:var(--paper);border:1px solid var(--line);border-radius:9px;padding:10px 12px;display:flex;flex-direction:column;gap:5px;min-width:0}
.dwt .q-compare>div+div{border-color:color-mix(in srgb,var(--pine) 26%,var(--line))}
.dwt .q-compare>div+div small{color:var(--pine);font-weight:600}
.dwt .q-compare :is(del,ins){padding:1px 2px;border-radius:3px}
.dwt .q-compare del{
  text-decoration-line:line-through;text-decoration-thickness:1px;
  text-decoration-color:color-mix(in srgb,var(--warn) 45%,transparent)
}
.dwt .q-compare ins{
  text-decoration-line:underline;text-decoration-thickness:1.5px;
  text-decoration-color:color-mix(in srgb,var(--pine) 68%,transparent);text-underline-offset:3px
}
.dwt .q-compose fieldset.q-decide{border-top:1px solid var(--line);padding-top:12px}
.dwt .q-decide textarea{width:100%;padding:9px;min-height:64px;resize:vertical;line-height:1.6;margin:4px 0 0;background:var(--paper)}
.dwt .q-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
@container composer (min-width:280px){
  .dwt .q-options:has(>button:nth-child(3):last-child){grid-template-columns:repeat(3,minmax(0,1fr))}
}
@container composer (min-width:430px){
  .dwt .q-options:has(>button:nth-child(4)){grid-template-columns:repeat(4,minmax(0,1fr))}
}
.dwt .q-compose .q-term-list .q-row-toggle[aria-expanded=true] :is(b,span){white-space:normal}
.dwt .q-compose .q-term-list .q-compare{grid-template-columns:repeat(2,minmax(0,1fr))}
.dwt .q-compose .q-round-status small{line-height:1.55}
@container composer (max-width:470px){
  .dwt .q-lexicon:has(.q-review-detail)>:is(label,.q-views,.q-tools-row,.wrapRow,input[type=search]){display:none}
  .dwt .q-compose .q-review-detail{gap:10px}
  .dwt .q-lexicon:has(.q-review-detail) .q-round-status select{min-height:31px}
}
.dwt .q-compose .q-term-list .q-review-detail>small:first-child{font-size:12px;line-height:1.5}
.dwt .q-compose .q-options button{display:flex;align-items:center;justify-content:center;text-align:center;padding:7px 4px;font-size:13px;background:var(--paper);min-height:38px;border:1px solid var(--line);border-radius:8px;color:var(--ink);line-height:1.4;transition:border-color .15s,background .15s}
.dwt .q-compose .q-options button.q-opt-accept:not(:disabled){border-color:color-mix(in srgb,var(--pine) 40%,var(--line));color:var(--pine);font-weight:500}
.dwt .q-compose .q-options button.q-opt-drawer:not([aria-pressed=true]){background:color-mix(in srgb,var(--ink) 2%,var(--paper));border-style:dashed}
.dwt .q-compose .q-options button:hover:not(:disabled){border-color:var(--pine);color:var(--pine);border-style:solid}
.dwt .q-compose .q-options button[aria-pressed=true]{border-color:var(--pine);border-style:solid;color:var(--pine);background:var(--paperwash);font-weight:600}
.dwt .q-lexicon-footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-top:12px;border-top:1px solid var(--line)}
.dwt .q-lexicon-footer .q-file-actions{gap:6px}
@container composer (max-width:400px){
  .dwt .q-focus{background:transparent;padding:10px;gap:10px}
  .dwt .q-lexicon .q-file-body.q-review-detail{padding:10px 8px;background:transparent;border:1px solid var(--line)}
  .dwt .q-compare>div{padding:8px 10px}
  .dwt .q-ref-group{padding:7px 9px}
  .dwt .q-chat-group{padding-left:8px}
}
.dwt .q-choice-note{background:var(--paper)}
.dwt .q-compose .q-choice-note button.quiet,.dwt .q-compose .q-move button{min-height:30px;padding:2px 4px;font-size:13px}
.dwt .q-move{gap:3px;padding-bottom:8px}
.dwt .q-detail-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 0;border-bottom:1px solid var(--line);min-width:0}
.dwt .q-detail-head .q-back-list{color:var(--pine);font-size:13px;min-height:28px;padding:2px 4px;flex:none}
.dwt .q-detail-head .q-detail-source{font-size:12px;color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1;text-align:right}
.dwt .q-detail-head button.quiet:last-child{font-size:12px;min-height:28px;padding:2px 4px;flex:none}
.dwt .q-compose label.q-auto-next{min-height:24px;gap:6px}
.dwt .q-edit-actions{gap:6px}
.dwt .q-edit-actions button{min-height:33px;font-size:13px;padding:5px 10px}
.dwt .q-dirty-guard{display:grid;gap:6px;padding:8px 10px;border-radius:8px;border:1px solid var(--warn);background:var(--paper)}
.dwt .q-audit-panel{padding:10px 12px;border-radius:var(--round);border:1px solid var(--line);background:var(--soft);gap:8px}
.dwt .q-audit-report{padding:10px;border-radius:8px;background:var(--paper);border:1px solid var(--line);gap:6px}
.dwt .q-audit-report.is-ok{border-color:color-mix(in srgb,var(--pine) 35%,var(--line))}
.dwt .q-audit-report.is-warn{border-color:color-mix(in srgb,var(--warn) 45%,var(--line))}
.dwt .q-audit-list{gap:4px}
.dwt .q-audit-item{padding:6px 8px;border-radius:6px;background:var(--soft);display:grid;gap:2px}
.dwt .q-skipped-bar .q-repair-link{justify-self:start;color:var(--pine);padding-inline:0;min-height:26px;font-size:12px}
.dwt .q-compose .q-notes button.q-note{grid-template-columns:minmax(0,1fr) auto 16px;gap:8px}
.dwt .q-compose .q-note>span:first-child{display:grid;gap:4px}
.dwt .q-compose .q-note>span :is(b,small,span){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwt .q-note span>span{color:var(--mute);font-size:13px}
.dwt .q-compose .q-note .s-equation{display:inline}
.dwt .q-compose .q-note .s-formula{max-height:2.6em;object-fit:contain;vertical-align:middle;background:white;border-radius:3px}
.dwt .q-compare :is(del,ins):has(.v-equation){display:block;padding:3px;border-radius:9px;text-decoration:none}
.dwt .q-compose .q-link-term{color:var(--pine);white-space:normal;overflow-wrap:anywhere;text-align:left}
@container composer (min-width:470px){
  .dwt .q-compare{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
}
@container composer (max-width:340px){
  .dwt .q-focus{padding:12px}
  .dwt .q-round-status{gap:4px}
  .dwt .q-round-status small{font-size:12px}
  .dwt .q-compose .q-move button{font-size:12px;gap:0;padding-inline:0}
}
@container composer (min-width:580px){
  .dwt .q-preview-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
  .dwt .q-proof-box{position:sticky;top:12px}
}
@container composer (max-width:340px){
  .dwt .q-resources b,.dwt .q-resources .quiet,.dwt .q-compose .q-tabs button{font-size:13px}
  .dwt .q-compose .q-resources button.quiet{padding-inline:4px;gap:4px}
  .dwt .q-resources h2{font-size:14px}
  .dwt .q-compose .q-choices{gap:6px}
  .dwt .q-compose .q-choices select{padding-inline:4px;font-size:13px}
  .dwt .q-compose .q-fold summary{font-size:13px}
  .dwt .q-compose .q-rule summary{gap:4px}
}
@container composer (max-width:260px){
  .dwt .q-resources b,.dwt .q-compose .q-rule summary small,.dwt .q-fold>summary>small{display:none}
  .dwt .q-compose .q-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dwt .q-compose .q-choices,.dwt .q-controls,.dwt .q-tools-row{grid-template-columns:minmax(0,1fr)}
}
`
