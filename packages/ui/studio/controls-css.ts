export const studioControls=`
/* Contained within the workbench panel. Use its actual available width, not
   the host's viewport, when choosing between split and single-column modes. */
.dwt .s-invite,.dwt .s-invite:hover:not(:disabled){
  padding:16px 22px;display:flex;width:100%;border:1px solid color-mix(in srgb,#176158 20%,var(--paper));
  text-align:left;justify-content:flex-start;gap:12px;
  background:linear-gradient(115deg,color-mix(in srgb,#2c8577 7%,var(--paper)),color-mix(in srgb,#2c8577 14%,var(--paper)));
}
.dwt .s-invite:hover:not(:disabled){border-color:#52887e}
.dwt .s-invite-text{display:grid;gap:4px;flex:1;color:var(--mute);min-width:0}
.dwt .s-invite-text strong{color:var(--ink);font-size:22px;line-height:1.6}
.dwt .s-invite svg{width:32%;max-width:148px;flex:none}
.dwt .s-dir{font-size:20px;color:var(--ink)}
.dwt .s-editionbar{display:flex;gap:8px;margin:12px 0 18px;flex-wrap:wrap}
.dwt .studio,.dwt .s-plan{
  --sage:color-mix(in srgb,#13776c 80%,var(--ink));
  --sagewash:color-mix(in srgb,#318879 9%,var(--paper));
  --sageedge:color-mix(in srgb,#318879 49%,var(--paper));
  --pad:clamp(14px,4cqi,24px);
  --s-gold:color-mix(in srgb,#ad6122 74%,var(--ink));
}
.dwt .studio{display:flex;flex:1;min-height:0;flex-direction:column;background:var(--paper);font-size:14px;isolation:isolate}
.dwt .studio :is(button,input,textarea,select),.dwt .s-plan :is(button,input,textarea,select){border-radius:7px}
.dwt .studio button.primary,.dwt .studio button.primary:hover:not(:disabled){background:#176459;color:white}
.dwt .studio button.primary:hover:not(:disabled){background:#0E4B44}
.dwt .studio button:disabled{opacity:.6}
.dwt :is(.studio,.s-plan) select{
  width:100%;height:38px;min-width:0;color:var(--ink);border:1px solid var(--edge);
  padding:0 8px;background:var(--paper);font:inherit;font-size:13px;cursor:pointer;line-height:1.4;text-overflow:ellipsis
}
.dwt :is(.studio,.s-plan) select:focus-visible{outline:2px solid var(--sageedge);outline-offset:1px}
.dwt .studio input[type=file][hidden]{display:none}
.dwt .s-head,.dwt .s-between,.dwt .s-bar,.dwt .s-actions,.dwt .s-line,.dwt .s-presetline,.dwt .s-title,.dwt .s-tools,.dwt .s-pagebar{
  display:flex;align-items:center;justify-content:space-between;gap:10px
}
.dwt .s-head{min-height:58px;border-bottom:1px solid var(--line);padding:8px 14px;flex:none}
.dwt .s-title,.dwt .s-tools{gap:5px;min-width:0}
.dwt .s-head h1{font-size:17px;font-weight:650;white-space:nowrap}
.dwt .s-history[aria-pressed=true]{color:var(--sage);background:var(--sagewash)}
.dwt .s-head .s-toggle{display:none}
.dwt .s-bar{padding:7px 16px;background:var(--sagewash);font-size:13px;color:var(--sage)}
.dwt .s-bar[role=alert]{color:var(--warn);background:color-mix(in srgb,var(--warn) 5%,var(--paper))}
.dwt .s-work{display:grid;grid-template-columns:clamp(362px,34cqi,434px) minmax(0,1fr);flex:1;min-height:0}
.dwt .s-toolsheet,.dwt .s-board{min-width:0;min-height:0;display:flex;flex-direction:column}
.dwt .s-toolsheet{border-right:1px solid var(--line)}
.dwt .s-controls,.dwt .s-proofbody{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.dwt .s-controls{padding:20px var(--pad) 32px}
.dwt .s-actions{padding:14px var(--pad);border-top:1px solid var(--line);flex-wrap:wrap;font-size:13px;color:var(--mute)}
.dwt .s-export{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto;gap:12px;width:100%}
.dwt .s-export .primary{height:40px;padding:0 22px;font-size:14px}
.dwt .s-edit{border:0;margin:0;padding:0;min-width:0;width:100%}
.dwt .s-presets{margin:0 0 16px}
.dwt .s-presetline{align-items:end}
.dwt .s-presetline label{min-width:0;flex:1}
.dwt .s-scope{color:var(--mute);margin-bottom:6px;font-size:12px}
.dwt .s-scope [role=group]{display:flex;gap:2px}
.dwt .s-scope button{background:transparent;border-color:transparent;min-height:28px;padding:3px 8px;font-size:12px;color:inherit}
.dwt .s-scope button[aria-pressed=true]{color:var(--sage);background:var(--sagewash);font-weight:600}
.dwt .s-which{margin-top:7px;color:var(--sage)}
.dwt .s-leave{background:var(--paper);color:var(--ink);width:min(380px,calc(100% - 28px));
  margin:auto;padding:24px;border:1px solid var(--line);border-radius:14px;box-shadow:0 15px 54px #1429432e}
.dwt .s-leave::backdrop{background:#0a1e2d57}
.dwt .s-leave p{font-size:14px;color:var(--mute);margin:12px 0 18px}
.dwt .s-leave .s-between{justify-content:flex-end}
.dwt .s-presetline button{height:38px;color:var(--sage)}
.dwt .s-save,.dwt .s-notice{display:grid;gap:10px;padding:12px;background:var(--sagewash);border-radius:8px;margin-top:10px}
.dwt .s-link,.dwt .s-link:hover:not(:disabled){background:none;border:0;min-height:26px;color:var(--sage);font-size:13px;padding:1px 0;justify-self:start}
.dwt .s-link:hover:not(:disabled){text-decoration:underline}
.dwt .s-tabs,.dwt .s-segments{display:flex;gap:3px}
.dwt .s-tabs{border-bottom:1px solid var(--line);margin:0 0 20px;position:sticky;top:-20px;z-index:2;background:var(--paper)}
.dwt .s-tabs button,.dwt .s-tabs button:hover:not(:disabled){flex:1;min-width:0;border:0;border-radius:0;background:transparent;
  font-size:14px;color:var(--mute);padding:8px 2px 11px}
.dwt .s-tabs button[aria-pressed=true],.dwt .s-tabs button:hover:not(:disabled){
  color:var(--sage);font-weight:650;box-shadow:inset 0 -2px var(--sage)
}
.dwt .s-form,.dwt .s-recents,.dwt .s-results,.dwt .s-summary{display:grid;gap:16px;grid-template-columns:minmax(0,1fr);font-size:13px}
.dwt .s-form h3{font:inherit;font-weight:650;font-size:14px;margin:0 0 10px;color:var(--ink)}
.dwt :is(.studio,.s-plan) small{display:block;font-weight:400}
.dwt .s-form small{margin-top:6px}
.dwt .s-form button[aria-pressed=true],.dwt .s-form button[aria-pressed=true]:hover:not(:disabled){
  border-color:var(--sage);color:var(--sage);background:var(--sagewash);font-weight:600}
.dwt .s-cut{border-top:1px solid var(--line);padding-top:15px}
.dwt .s-pair,.dwt .s-fonts,.dwt .s-palette,.dwt .s-covers{
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:start}
.dwt .s-form .s-pair label select,.dwt .s-plan>label select{margin-top:6px}
.dwt .s-form input:not([type=checkbox],[type=range]),.dwt .s-save input:not([type=file]){
  height:38px;padding:8px 10px;font-size:14px;line-height:1.5}
.dwt .s-form textarea{font-size:14px;font-weight:400;padding:10px;line-height:1.75}
.dwt .s-form .s-line{gap:14px;white-space:nowrap}
.dwt .s-form .s-line select{flex:1;max-width:74%}
.dwt .s-check{display:flex;align-items:center;gap:8px;cursor:pointer}
.dwt .s-check input[type=checkbox]{flex:none;accent-color:var(--sage)}
.dwt .s-segments{background:var(--soft);border-radius:8px;padding:3px}
.dwt .s-segments button{flex:1;padding:3px 6px;min-height:32px;background:none;border-color:transparent;font-size:13px}
.dwt .s-segments button[aria-pressed=true]{background:var(--paper);box-shadow:0 1px 3px #0001;border-color:var(--line)}
.dwt .s-table{border-top:1px solid var(--line);padding-top:12px}
.dwt .s-table>.s-between{margin-bottom:6px}
.dwt .s-name{border-top:1px solid var(--line)}
.dwt .s-name>summary{display:flex;gap:10px;align-items:center;padding:11px 0;color:var(--ink);list-style:none}
.dwt .s-name>summary strong{color:var(--sage);flex:1}
.dwt .s-name>summary span:first-child{max-width:38%}
.dwt .s-name>summary:after{content:"＋";color:var(--mute)}
.dwt .s-name[open]>summary:after{content:"−"}
.dwt .s-arrow{color:var(--mute)}
.dwt .s-name>.s-link{margin:7px 0;color:var(--warn)}
.dwt .s-low,.dwt .s-flag,.dwt small.s-low{color:var(--s-gold);font-size:12px}
.dwt .s-fonts{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.dwt .s-fonts button{padding:8px 2px 7px;flex-direction:column;gap:2px;font-size:12px}
.dwt .s-fonts button span{font-size:30px;line-height:1.25;font-weight:400}
.dwt .s-tuners{display:grid;gap:10px}
.dwt .s-form input[type=range]{appearance:auto;accent-color:var(--sage);margin:0;background:none;cursor:pointer;
  min-width:0;flex:1;padding:0;height:26px;border:none}
.dwt .s-form output{min-width:56px;font-variant-numeric:tabular-nums;text-align:end}
.dwt .s-palette,.dwt .s-covers{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.dwt .s-palette button{padding:6px 4px}
.dwt .s-palette i{width:16px;height:16px;border-radius:50%;border:2px solid}
.dwt .s-covers button{display:flex;flex-direction:column;padding:9px 4px 6px;font-size:12px;gap:10px}
.dwt .s-mini{width:68%;box-shadow:0 3px 5px #0002;aspect-ratio:148/210}
.dwt .s-pickstyle{margin-top:9px}
.dwt .s-photo{text-align:center;border:1px dashed var(--edge);border-radius:9px;padding:16px;background:var(--soft)}
.dwt .s-photo.s-over{border-color:var(--sage)}
.dwt .s-cropper{display:block;max-width:100%;max-height:310px;margin:0 auto 15px;touch-action:none;cursor:grab;box-shadow:0 1px 9px #0002}
.dwt .s-cropper:active{cursor:grabbing}
.dwt .s-wait,.dwt .s-nopicture{min-height:140px;display:grid;place-items:center;background:var(--paper);color:var(--mute)}
.dwt .s-row{display:flex;justify-content:space-between;text-align:left;padding:12px;width:100%}
.dwt .s-row>small{flex:none}
.dwt .s-summary{gap:8px;padding-top:16px;border-top:1px solid var(--line)}
.dwt .s-controls .s-change{margin-top:12px}
.dwt .s-plan>details{margin:9px 0 0}
.dwt .s-plan .s-rules{margin:10px 0}
`
