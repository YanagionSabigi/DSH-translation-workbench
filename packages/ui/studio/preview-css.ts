export const studioPreview=`
.dwt .s-board{background:color-mix(in srgb,#818d85 13%,var(--paper));container:board / size}
.dwt .s-proofnav,.dwt .s-pagebar{display:flex;align-items:center;justify-content:center;gap:5px}
.dwt .s-proofnav{align-self:center;margin:18px 0 0;padding:3px;background:var(--paper);border:1px solid var(--line);border-radius:9px}
.dwt .s-proofnav button{min-height:30px;padding:3px 16px;border:none;background:none;color:var(--mute)}
.dwt .s-proofnav button[aria-pressed=true]{background:var(--sagewash);color:var(--sage);font-weight:650}
.dwt .s-proofbody{padding:19px clamp(12px,4cqi,44px) 36px;display:flex;align-items:center;flex-direction:column;gap:12px}
.dwt .s-proofbody>*{flex:none}
.dwt .s-stage{width:min(100%,max(360px, (100cqh - 185px)*var(--sheet-ratio)));aspect-ratio:var(--sheet-ratio);
  container-type:inline-size;box-shadow:0 12px 28px #12261f1a,0 2px 6px #12261f0e}
.dwt .s-sheet{width:100%;height:100%;position:relative;overflow:hidden;line-break:strict}
.dwt .s-jacket{display:block;width:100%;height:100%;overflow:hidden}
.dwt .s-runhead,.dwt .s-runfoot{position:absolute;left:13%;right:11%;font-size:2cqw;color:var(--s-spot)}
.dwt .s-runhead{top:6%;display:flex;gap:4px;justify-content:space-between;align-items:center;height:3%}
.dwt .s-runhead span{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.dwt .s-runhead.s-rule{border-bottom:1px solid color-mix(in srgb,var(--s-spot) 48%,transparent)}
.dwt .s-runfoot{bottom:4.5%}
.dwt .s-contents{position:absolute;top:10.5%;bottom:10%;left:13%;right:11%;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
.dwt .s-contents:focus-visible{outline:1px dashed var(--s-spot)}
.dwt .s-contents .s-formula{display:inline-block;object-fit:contain;margin:0 .07em;background:transparent}
.dwt .s-equation{display:block;margin:.75em 0;text-align:center;text-indent:0;line-height:1.1}
.dwt .s-readerbar{display:flex;align-items:center;justify-content:center;gap:6px 14px;width:100%;flex-wrap:wrap}
.dwt .s-readerbar select{max-width:100%;width:auto;font-size:12px;padding:4px 24px 4px 8px;margin:0}
.dwt .s-readerbar button.s-link{font-size:12px;min-height:26px}
.dwt .s-contents p{margin:.46em 0;text-align:justify;color:inherit}
.dwt .s-chapter{color:var(--s-spot);font:600 2.15cqw/1.7 Georgia,serif}
.dwt .s-chapter:after{content:'';display:inline-block;width:2em;vertical-align:middle;border-top:1px solid;margin-left:1.2em}
.dwt .s-contents strong{display:block;font-size:1.82em;line-height:1.4;margin:.28em 0 .72em;color:inherit;letter-spacing:.02em}
.dwt .s-contents b{display:block;font-size:1.14em;color:var(--s-spot);margin:1.1em 0 .55em}
.dwt .s-contents blockquote{padding:.6em 1em;font-size:.94em;margin:.85em 0;color:inherit}
.dwt .s-contents .q-rule,.dwt .s-contents .q-tint{border-left:2px solid var(--s-spot)}
.dwt .s-contents .q-tint{background:var(--s-wash)}
.dwt .s-contents .q-frame{border:1px solid var(--s-spot);border-radius:2px}
.dwt .s-literal{white-space:pre-wrap;font-family:monospace;font-size:.93em}
.dwt .s-caption{text-align:center;color:var(--mute);font-size:13px;margin-top:7px}
.dwt .s-caption small{margin-top:4px}
.dwt .s-proofbody>.s-link{margin-top:-5px}
.dwt .s-pagebar{gap:16px;font-size:12px}
.dwt .s-pagebar button{min-height:30px;font-size:12px}
.dwt .s-printed{width:auto;max-width:100%;max-height:max(440px,100cqh - 158px);box-shadow:0 12px 34px #12261f21}
.dwt .s-diff{width:min(100%,680px);padding:clamp(14px,4cqi,34px);display:grid;gap:12px;background:var(--paper);
  border:1px solid var(--line);border-radius:7px}
.dwt .s-change{border-top:1px solid var(--line);padding-top:11px}
.dwt .s-change p{display:flex;gap:12px;line-height:1.85;font-size:14px}
.dwt .s-change p+p{margin-top:9px}
.dwt .s-change i{flex:none;font-size:11px;font-style:normal;color:var(--mute);line-height:2.3}
.dwt .s-change span{white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.dwt .s-change mark{box-shadow:none;color:inherit;background:color-mix(in srgb,#de8b57 22%,transparent);
  text-decoration:underline;text-underline-offset:3px;text-decoration-color:color-mix(in srgb,currentColor 50%,transparent)}
.dwt .s-change mark.s-space{background-image:radial-gradient(circle at center,currentColor 1px,transparent 1.3px)!important}
.dwt .s-change p:last-child mark{background:var(--sagewash);color:var(--sage)}
.dwt .s-change p:last-child i{color:var(--sage)}
@container dwt (max-width:819px){
  .dwt .s-head .s-toggle{display:inline-flex;color:var(--sage);padding-inline:10px}
  .dwt .s-work{grid-template-columns:minmax(0,1fr)}
  .dwt .s-toolsheet{border-right:none}
  .dwt .s-controls{padding-inline:max(var(--pad), (100cqi - 550px) / 2)}
  .dwt .s-actions{padding-inline:max(var(--pad), (100cqi - 550px) / 2)}
  .dwt .studio:not(.s-show-preview) .s-board,.dwt .s-show-preview .s-toolsheet{display:none}
  .dwt .s-head{padding-inline:8px;gap:5px}
}
@container dwt (max-width:510px){
  .dwt .s-tools button span{display:none}
  .dwt .s-proofnav button{padding-inline:11px}
  .dwt .s-title h1{font-size:15px}
  .dwt .s-tools{gap:1px}
  .dwt .s-invite{padding:14px;gap:7px}
  .dwt .s-invite-text strong{font-size:19px}
  .dwt .s-invite-text>span{font-size:12px}
}
@container dwt (max-width:350px){
  .dwt .s-tools .quiet,.dwt .s-title .quiet{padding-inline:4px}
  .dwt .s-export .primary{padding-inline:11px}
  .dwt .s-export{gap:6px}
  .dwt .s-covers button{font-size:11px}
  .dwt .s-invite svg{width:26%}
}
`
