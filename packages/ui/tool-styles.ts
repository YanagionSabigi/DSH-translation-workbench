export const toolStyles=`
.dwt .tool-shelf{display:grid;gap:10px;min-width:0;padding:12px 16px 16px;background:var(--soft);border-radius:12px}
.dwt .tool-shelf h2{font-size:15px}
.dwt .tool-shelf button.quiet{font-size:12px;color:var(--accent);padding-right:0;min-height:26px}
.dwt .tool-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,137px),1fr));gap:6px 16px}
.dwt .tool-list>div{display:flex;align-items:center;gap:6px;font-size:13px}
.dwt .tool-list i{width:6px;height:6px;background:var(--edge);border-radius:50%;flex:none}
.dwt .tool-list .tool-available i{background:var(--ok)}
.dwt .tool-list .tool-configured i{background:var(--accent)}
.dwt .tool-list .tool-invalid i{background:var(--warn)}
.dwt .tool-list small{font-size:11px;margin-left:auto;white-space:nowrap}
.dwt .tool-shelf summary{cursor:pointer;font-size:13px;color:var(--accent);padding-top:8px;border-top:1px solid var(--line)}
.dwt .tool-settings{display:grid;gap:10px;margin-top:10px;font-size:13px}
.dwt .tool-settings p{color:var(--mute);font-size:12px}
.dwt .tg-save{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.dwt .tg-save button{flex:1 1 auto;min-height:34px;padding:6px 10px;font-size:13px}
.dwt .tg-install{display:grid;gap:10px;grid-template-columns:minmax(0,1fr)}
.dwt .tg-install label{display:grid;gap:6px;grid-template-columns:minmax(0,1fr);font-size:13px}
.dwt .tg-install select{max-width:100%;min-width:0;font-size:14px;text-overflow:ellipsis}
.dwt .tg-install dl{margin:0;padding:10px;border-radius:7px;background:var(--paper);font-size:12px}
.dwt .tg-install dt{font-weight:600;color:var(--tool-ink)}
.dwt .tg-install dd{margin:2px 0 0;overflow-wrap:anywhere;user-select:text}
.dwt .tg-install dd+dt{margin-top:8px}
.dwt .tg-install code,.dwt .tg-path{overflow-wrap:anywhere;word-break:normal;white-space:normal;font-size:12px;user-select:text}
.dwt .tool-settings button.tg-suggest{justify-self:start;min-height:28px;text-align:left}
.dwt .tg-tools .tg-save button.primary:not(:disabled){background:var(--tool-ink)}
/* Home only. The smaller OCR controls in the import flow retain their own layout. */
.dwt .tool-shelf.tg-tools{
  --tool-ink:color-mix(in srgb,var(--pine) 72%,var(--ink));container:tgTools / inline-size;
  grid-template-columns:minmax(0,1fr);padding:0;background:none;gap:12px
}
.dwt .tg-tools h2{font-size:19px;font-weight:700}
.dwt .tg-tools button.quiet{color:var(--tool-ink);font-size:13px;min-height:32px}
.dwt .tg-tools button.quiet:disabled{color:var(--mute)}
.dwt .tool-shelf.tg-tools summary{
  padding-block:8px;font-size:13px;color:var(--tool-ink);border:none;cursor:pointer;font-weight:500
}
.dwt .tg-group{min-width:0;margin-top:12px}
.dwt .tg-group h3{
  display:flex;align-items:center;gap:10px;margin:0 0 6px;font-size:17px;line-height:1.4;font-weight:700;color:var(--tool-ink)
}
.dwt .tg-group h3 svg{box-sizing:content-box;background:var(--tool-ink);color:var(--paper);border-radius:8px;padding:5px;flex:none}
.dwt .tg-group h3::after{content:'';height:2px;flex:1;margin-left:4px;background:color-mix(in srgb,var(--tool-ink) 32%,var(--paper))}
.dwt .tg-group>:is(.tg-tool,details)+:is(.tg-tool,details){border-top:1px solid var(--line)}
.dwt .tg-group .tg-tool,.dwt .tg-group summary.tg-tool{
  display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:42px;padding:8px 4px;
  list-style:none;color:var(--ink);font-size:14px
}
.dwt .tg-tool b{font-weight:500}
.dwt .tg-group summary.tg-tool b{display:inline-flex;align-items:center;gap:10px;color:var(--tool-ink);font-weight:600}
.dwt .tg-group summary.tg-tool:hover b{text-decoration:underline;text-underline-offset:4px}
.dwt .tg-state,.dwt .tg-state-pair{display:inline-flex;align-items:center;gap:7px;white-space:nowrap;color:var(--mute);font-size:13px;font-weight:400}
.dwt .tg-state[data-state=available],.dwt .tg-state[data-state=configured]{color:var(--tool-ink)}
.dwt .tg-state[data-state=invalid]{color:var(--warn)}
.dwt .tg-state:not([data-state=reserved])::before{content:'';width:7px;height:7px;border-radius:50%;border:1px solid currentColor}
.dwt .tg-state:is([data-state=available],[data-state=configured],[data-state=invalid])::before{background:currentColor}
.dwt .tg-mineru>small{display:block;margin:0 4px 12px}
.dwt .tg-group .tool-settings,.dwt .tg-reader-settings{
  display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:0 0 12px;padding:12px;
  border-radius:8px;background:var(--soft);font-size:13px
}
.dwt .tg-reader-settings>button{justify-self:start}
.dwt .tg-reader-settings code{
  display:inline;white-space:nowrap;word-break:normal;padding:1px 4px;margin:0;background:var(--paper);border-radius:4px
}
.dwt .tg-reader-settings .tg-install{display:block;white-space:normal;overflow-wrap:anywhere;user-select:all;padding:7px 9px}
.dwt .tg-setup{background:var(--paperwash);border-radius:12px;padding:0 14px}
.dwt .tg-setup>details+details{border-top:1px solid color-mix(in srgb,var(--tool-ink) 20%,transparent)}
.dwt .tg-tools .tg-setup>details>summary{
  list-style:none;display:flex;align-items:center;gap:8px;font-size:14px;padding:12px 2px
}
.dwt .tg-tools .tg-setup>details>summary svg{flex:none}
.dwt .tg-tools .tg-creator>summary span{color:var(--ink);font-size:13px}
.dwt .tg-tools .tg-creator>summary b{color:var(--tool-ink)}
.dwt .tg-tools .tg-setup>details>summary:hover b{text-decoration:underline;text-underline-offset:4px}
.dwt .tg-setup>details>summary::-webkit-details-marker,.dwt summary.tg-tool::-webkit-details-marker{display:none}
.dwt .tg-prompts>summary small{margin-left:auto;color:var(--tool-ink)}
.dwt .tg-setup>details>summary::after,.dwt summary.tg-tool b::after{
  content:'';width:8px;height:8px;flex:none;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)
}
.dwt .tg-creator>summary::after{margin-left:auto}
.dwt summary.tg-tool b::after{width:6px;height:6px}
.dwt .tg-setup>details[open]>summary::after,.dwt details[open]>summary.tg-tool b::after{transform:translateY(1px) rotate(225deg)}
.dwt .tg-builder{display:grid;gap:8px;padding:4px 2px 16px;grid-template-columns:minmax(0,1fr);font-size:13px}
.dwt .tg-builder small{color:color-mix(in srgb,var(--mute) 86%,var(--ink))}
.dwt .tg-presets{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:4px}
.dwt .tg-presets button{padding:6px 10px;font-size:13px}
.dwt .tg-presets button[aria-pressed=true]{color:var(--tool-ink);border-color:var(--tool-ink);font-weight:600}
.dwt .tg-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,176px),1fr));gap:4px 12px}
.dwt .tg-options label{display:flex;gap:8px;align-items:center;min-height:32px;cursor:pointer}
.dwt .tg-options input{flex:none;accent-color:var(--tool-ink)}
.dwt .tg-builder .primary:not(:disabled){background:var(--tool-ink)}
.dwt .tg-builder .primary:hover:not(:disabled){background:color-mix(in srgb,var(--tool-ink) 80%,var(--ink))}
.dwt .tg-builder .q-draft-result{gap:8px}
.dwt .tg-builder .q-draft-actions{display:flex;gap:8px;flex-wrap:wrap}
.dwt .tg-builder textarea{font-size:13px;min-width:0}
@container tgTools (max-width:470px){
  .dwt .tg-state,.dwt .tg-state-pair{font-size:12px}
  .dwt .tg-builder .primary{width:100%}
  .dwt .tg-setup{padding-inline:12px}
}
@container tgTools (max-width:300px){
  .dwt .tg-prompts>summary small{display:none}
  .dwt .tg-prompts>summary::after{margin-left:auto}
}
.dwt button.back-home{white-space:nowrap;font-weight:550;padding-inline:6px;color:var(--accent);font-size:13px}
@container dwt (max-width:460px){.dwt .projectHead .mode{display:none}}
@container dwt (max-width:360px){.dwt .s-head{flex-wrap:wrap}.dwt .tool-list{gap:4px 8px}}
`
