export const editionStyles = `
.dwt .ed-view .wrap{max-width:640px}
.dwt .ed-view .ed-head p,.dwt .ed-help p,.dwt .ed-drop p,.dwt .ed-count p:not([role=alert]){color:var(--mute);font-size:13px;margin-top:4px}
.dwt .ed-view .primary{min-height:40px;font-size:14px}
.dwt .ed-view header button{margin-inline-start:-8px}
.dwt .ed-drop,.dwt .ed-success{padding:28px 16px;text-align:center;border-radius:var(--round);background:var(--paperwash)}
.dwt .ed-drop{border:1px dashed var(--edge)}
.dwt .ed-drop.dragging{border-color:var(--pine);outline:2px solid var(--pine)}
.dwt :is(.flow-mode,.flow-import).dragging{outline:2px solid var(--pine);outline-offset:3px;border-radius:var(--round)}
.dwt .flow-import .q-drop-tip{text-align:center;color:var(--mute);grid-column:1/-1}
.dwt .ed-drop [hidden]{display:none}
.dwt :is(.ed-drop,.ed-success)>svg{color:var(--pine);display:block;margin:0 auto 16px}
.dwt .ed-drop button{margin-top:24px}
.dwt .ed-view button.primary{background:#176459;color:#fff}
.dwt .ed-view button.primary:hover:not(:disabled){background:#0c5047}
.dwt .ed-view select{display:block;font-weight:400;width:100%;max-width:100%;min-width:0}
.dwt .ed-view select:focus-visible{outline:2px solid var(--pine);outline-offset:2px}
.dwt .ed-view label{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;min-width:0}
.dwt .ed-discover .quiet,.dwt .ed-preserved,.dwt .ed-recent button>small{color:var(--pine)}
.dwt .ed-scan,.dwt .q-rescan{padding:10px 12px;border-radius:var(--round);border:1px solid var(--line);background:var(--soft)}
.dwt .ed-scan .ed-discover{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
.dwt .ed-scan .ed-discover select{margin:0}
.dwt .ed-scan .ed-discover .quiet{font-size:12px;min-height:24px}
.dwt .ed-scan>small,.dwt .ed-rescan small,.dwt .q-rescan small{display:block;color:var(--mute);line-height:1.55;margin-top:5px;overflow-wrap:anywhere}
.dwt .ed-scan .q-local-tools[open]{margin-bottom:10px}
.dwt .ed-scan .q-local-tools[open]>summary{margin-bottom:8px}
.dwt .ed-scan .q-local-tools .quick-summary{padding:0}
.dwt .ed-scan .q-local-tools button.primary{width:100%;min-height:48px;font-size:16px}
.dwt .ed-scan .q-local-tools summary{color:var(--pine);font-weight:600}
.dwt .q-rescan{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.dwt .q-rescan>div{flex:1 1 170px;min-width:0}
.dwt .q-rescan button{color:var(--pine);font-weight:600}
.dwt .ed-rescan>.ed-file>div{min-width:0}
.dwt .ed-rescan p{font-size:13px;line-height:1.65}
.dwt .ed-discover .quiet{padding:4px 0}
.dwt .ed-discover select{margin-top:4px}
.dwt .ed-choices{display:grid;gap:8px}
.dwt .ed-view .ed-choices label{display:flex;align-items:baseline;gap:8px;font-weight:400}
.dwt .ed-view .ed-choices input{width:15px;height:15px;min-height:0;accent-color:var(--pine);margin:0;flex:none;align-self:flex-start;margin-top:3px}
.dwt .ed-preserved{overflow-wrap:anywhere}
.dwt .ed-view button{white-space:normal;min-width:0}
.dwt .ed-view progress{width:100%;accent-color:var(--pine);height:12px}
.dwt .ed-fields{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
.dwt .ed-file,.dwt .ed-recent button{display:flex;justify-content:space-between;align-items:center;gap:12px}
.dwt .ed-file{padding:12px 16px;background:var(--soft);border-radius:var(--round)}
.dwt .ed-file.ed-file-compact{padding:6px 10px;gap:8px}
.dwt .ed-file.ed-file-compact .q-file-name-compact{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
.dwt .ed-file.ed-file-compact small{white-space:nowrap;flex:none}
.dwt .q-leave-guard{padding:12px;border:1px solid var(--line);border-radius:var(--round);background:var(--soft);gap:8px}
.dwt .ed-file small,.dwt .ed-recent small{display:block}
.dwt .ed-file>div,.dwt .ed-recent span{min-width:0;overflow-wrap:anywhere}
.dwt .ed-count{padding:12px 0;border-block:1px solid var(--line)}
.dwt .ed-recent button{width:100%;text-align:left;background:transparent;padding:12px 4px;border:0;border-bottom:1px solid var(--line);border-radius:0}
.dwt .ed-recent button>small{white-space:nowrap}
.dwt .ed-success p{color:var(--mute);font-size:13px}
.dwt .ed-success p[role=status]{color:var(--ok);font-weight:600}
.dwt .ed-success h2{font-size:20px;margin:8px 0}
.dwt .ed-success button{margin:16px 4px 0}
.dwt .ed-summary{border-top:1px solid var(--line);padding-top:12px}
.dwt .ed-summary p,.dwt .ed-summary ul{font-size:14px;line-height:1.8;margin-top:8px;white-space:pre-line}
.dwt .ed-summary ul{padding-inline-start:20px}
.dwt .ed-summary summary{cursor:pointer;font-weight:600}
@container dwt (min-width:510px){.dwt .ed-fields{grid-template-columns:3fr 2fr}}
`
