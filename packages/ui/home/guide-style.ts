export const guideStyles=`
/* One modal in the top layer, sized to the window even when the workbench
   is in a narrow sidebar. The frame controls remain outside the illustration. */
.dwt dialog.tg-guide{
  --tour:color-mix(in srgb,var(--pine) 72%,var(--ink));
  container:tgTour / inline-size;width:min(692px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);
  background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:16px;
  margin:auto;padding:0;overflow:hidden;box-shadow:0 16px 64px #0c172b2b
}
.dwt dialog.tg-guide::backdrop{background:rgba(13,21,28,.42)}
.dwt .tg-guide-body{display:flex;flex-direction:column;max-height:calc(100dvh - 26px)}
.dwt .tg-guide .tg-top,.dwt .tg-guide .tg-bottom{flex:none;padding:12px 20px}
.dwt .tg-top{border-bottom:1px solid var(--line)}
.dwt .tg-top svg{color:var(--tour)}
.dwt .tg-top b{font-size:16px}
.dwt .tg-guide .tg-menu{display:none}
.dwt .tg-bottom{justify-content:flex-end;border-top:1px solid var(--line)}
.dwt .tg-bottom button.tg-link{margin-right:auto;color:var(--tour)}
.dwt .tg-guide button.primary{background:var(--tour)}
.dwt .tg-guide button.primary:hover{background:color-mix(in srgb,var(--tour) 80%,var(--ink))}
.dwt .tg-guide-main{overflow:auto;overscroll-behavior:contain;display:grid;grid-template-columns:204px minmax(0,1fr);scrollbar-width:thin}
.dwt .tg-chapters.steps{display:grid;align-content:start;gap:4px;margin:0;padding:20px 12px;background:var(--soft)}
.dwt .tg-chapters.steps button{
  min-height:42px;justify-content:flex-start;padding:8px 12px;gap:12px;color:var(--ink);text-align:left;font-size:14px
}
.dwt .tg-chapters.steps button::after{content:none}
.dwt .tg-chapters.steps button span{color:var(--mute);font-size:12px;font-variant-numeric:tabular-nums}
.dwt .tg-chapters.steps button:hover{background:var(--paper)}
.dwt .tg-chapters.steps button[aria-current]{background:var(--paperwash);box-shadow:inset 3px 0 var(--tour);font-weight:600}
.dwt .tg-chapters.steps button[aria-current],.dwt .tg-chapters.steps button[aria-current] span{color:var(--tour)}
.dwt .tg-lesson{display:grid;gap:16px;padding:24px;align-content:start}
.dwt .tg-lesson h2{font-size:20px}
.dwt .tg-chapter-no{color:var(--tour);font-variant-numeric:tabular-nums}
.dwt .tg-scene .tg-init{border-radius:4px;padding:1px 6px}
.dwt .tg-scene .tg-tree{display:grid;gap:3px;padding:10px 12px;background:var(--paper);border:1px solid var(--line);border-radius:8px}
.dwt .tg-scene .tg-tree .tg-folder{margin-left:6px}
.dwt .tg-scene .tg-folder{display:flex;align-items:center;gap:8px}
.dwt .tg-scene .tg-folder::before{content:'';display:block;width:16px;height:13px;background:var(--tour);clip-path:polygon(0 0,38% 0,52% 19%,100% 19%,100% 100%,0 100%);border-radius:2px}
.dwt .tg-init-result{padding:16px;background:var(--paperwash);border-radius:10px;align-content:start}
.dwt .tg-init-result>button{justify-self:start}
.dwt .tg-guide .tg-init-result .q-draft-actions{display:flex;flex-wrap:wrap;gap:8px}
.dwt .tg-guide .tg-init-result summary{cursor:pointer;color:var(--tour)}
.dwt .tg-lesson p{font-size:14px;line-height:1.65;margin:8px 0 0;min-height:4.95em;text-wrap:pretty}
.dwt .tg-demo{border:1px solid var(--line);border-radius:12px;overflow:hidden}
.dwt .tg-stage{
  position:relative;display:grid;place-items:center;min-height:216px;background-color:var(--paperwash);
  background-image:radial-gradient(color-mix(in srgb,var(--tour) 13%,transparent) 1px,transparent 1px);background-size:14px 14px;
  padding:16px
}
.dwt .tg-scene{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:min(100%,320px);gap:12px;font-size:13px}
.dwt .tg-scene>*{grid-column:1/-1}
.dwt .tg-scene :is(.tg-option,.tg-item,.tg-pair>span,.tg-message,.tg-layout,.tg-drop){
  background:var(--paper);border:1px solid var(--line);border-radius:8px;padding:8px 12px;box-shadow:0 2px 4px #0a283209
}
.dwt .tg-scene :is(.tg-item,.tg-layout,.tg-kicker){display:flex;gap:8px;align-items:center}
.dwt .tg-scene :is(.tg-item,.tg-layout){justify-content:space-between}
.dwt .tg-scene .tg-option{grid-column:auto;color:var(--tour);text-align:center;font:600 16px/1.5 "Songti SC","SimSun",serif}
.dwt .tg-scene .tg-print{color:color-mix(in srgb,#b0732a 60%,var(--ink))}
.dwt .tg-scene .tg-option svg{display:block;width:100%;height:68px;margin:4px auto 0}
.dwt .tg-scene .tg-kicker{justify-content:center;color:var(--tour);font-weight:600}
.dwt .tg-scene .tg-pair{display:flex;gap:8px}
.dwt .tg-scene .tg-pair span{flex:1;text-align:center;padding-inline:4px}
.dwt .tg-scene .tg-drop{display:grid;justify-items:center;gap:8px;padding:20px;border:1px dashed var(--edge)}
.dwt .tg-scene .tg-message{display:grid;gap:8px}
.dwt .tg-message>span{justify-self:end;padding:4px 12px;border-radius:6px}
.dwt .tg-message b,.dwt .tg-scene .tg-picked{color:var(--tour)}
.dwt .tg-scene .tg-picked{border-color:var(--tour);font-weight:600}
.dwt .tg-scene .tg-leaf{font-family:serif;border-left:2px solid var(--edge);padding:0 4px 0 10px}
.dwt .tg-leaf i{display:block;height:2px;margin-top:5px;background:var(--edge)}
.dwt .tg-leaf i:last-child{width:63%}
.dwt .tg-scene .tg-hot{
  position:relative;outline:2px solid var(--tour);outline-offset:1px;color:var(--tour);
  box-shadow:0 3px 10px var(--pine-ring);font-weight:600
}
.dwt .tg-hot::after{
  content:'';position:absolute;right:18%;bottom:-13px;width:17px;height:22px;transform-origin:0 0;
  background:var(--ink);clip-path:polygon(0 0,100% 54%,60% 59%,81% 92%,59% 100%,38% 66%,9% 91%)
}
@media(prefers-reduced-motion:no-preference){
  .dwt .tg-hot::after{animation:tgPoint .85s ease-out both}
  .dwt .tg-hot::before{
    content:'';position:absolute;right:calc(18% + 6px);bottom:-3px;width:21px;height:21px;border:2px solid var(--tour);
    border-radius:50%;animation:tgClick .55s .55s both
  }
  .dwt .tg-stage .tg-progress{position:absolute;inset:auto 0 0;height:2px;background:var(--tour);transform-origin:left;animation:tgProgress linear both}
  @keyframes tgProgress{from{transform:scaleX(0)}to{transform:scaleX(1)}}
  @keyframes tgClick{from{transform:scale(.35);opacity:0}30%{opacity:.7}to{transform:scale(1.65);opacity:0}}
  @keyframes tgPoint{0%{opacity:0;transform:translate(24px,14px)}60%{opacity:1;transform:translate(0)}80%{transform:scale(.78)}}
}
.dwt .tg-caption{padding:8px 16px 12px}
.dwt .tg-caption .row{gap:4px}
.dwt .tg-caption .tg-play,.dwt .tg-frames button{padding:4px;min-width:32px;min-height:32px;font-size:12px;color:var(--tour)}
.dwt .tg-caption .tg-play{background:var(--paperwash);margin-right:4px}
.dwt .tg-frames{display:flex;gap:4px}
.dwt .tg-frames button{color:var(--mute);border-color:transparent}
.dwt .tg-frames button[aria-pressed=true]{color:var(--tour);font-weight:600;border-color:var(--tour)}
.dwt .tg-caption p{margin:8px 0 0;min-height:1.65em;color:var(--ink);font-size:13px}
@container tgTour (max-width:610px){
  .dwt .tg-guide .tg-menu{display:inline-flex}
  .dwt .tg-guide-main{display:block}
  .dwt .tg-guide-body:not(.tg-index) .tg-chapters,.dwt .tg-index .tg-lesson{display:none}
  .dwt .tg-guide .tg-top,.dwt .tg-guide .tg-bottom{padding:10px 12px}
  .dwt .tg-lesson{gap:12px;padding:16px}
  .dwt .tg-lesson p{min-height:auto}
  .dwt .tg-caption p{min-height:3.3em}
  .dwt .tg-stage{padding:16px 12px}
}
@container tgTour (max-width:340px){
  .dwt .tg-guide .tg-top,.dwt .tg-guide .tg-bottom,.dwt .tg-top .row{gap:4px}
  .dwt .tg-guide .tg-bottom button,.dwt .tg-top button.quiet{padding-inline:6px}
  .dwt .tg-caption{padding-inline:12px}
  .dwt .tg-scene .tg-option{padding-inline:8px}
}
@media(max-height:620px){
  .dwt .tg-guide .tg-top,.dwt .tg-guide .tg-bottom{padding-block:6px}
  .dwt .tg-guide .tg-lesson{padding:10px 12px;gap:8px}
  .dwt .tg-lesson h2{font-size:16px}
  .dwt .tg-guide .tg-lesson p{font-size:13px;line-height:1.5;margin-top:4px;min-height:0}
  .dwt .tg-chapters.steps{padding-block:12px}
  .dwt .tg-chapters.steps button{min-height:36px}
  .dwt .tg-guide .tg-stage{min-height:166px;padding-block:12px}
  .dwt .tg-scene{gap:8px}
  .dwt .tg-scene :is(.tg-option,.tg-item,.tg-pair>span,.tg-layout,.tg-message){padding-block:5px}
  .dwt .tg-scene .tg-option svg{height:48px}
  .dwt .tg-scene .tg-message{gap:4px}
  .dwt .tg-scene .tg-tree{padding:5px 8px;line-height:1.4;gap:1px}
  .dwt .tg-caption{padding-block:4px 8px}
}
`
