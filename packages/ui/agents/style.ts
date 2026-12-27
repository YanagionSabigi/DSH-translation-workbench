export const roleStyles=`
.dwt .agent-invite,.dwt .agent-invite:hover:not(:disabled){
  background:color-mix(in srgb,#c99545 13%,var(--paper));border:1px solid transparent;
  display:flex;justify-content:space-between;text-align:left;padding:14px clamp(16px,4cqi,30px);white-space:normal;
  border-radius:14px;gap:12px;line-height:1.6
}
.dwt .agent-invite:hover:not(:disabled){border-color:var(--edge)}
.dwt .agent-invite>span{display:grid;gap:4px;min-width:0}
.dwt .agent-invite strong{font:700 clamp(20px,5.1cqi,26px)/1.4 "Songti SC","SimSun",serif}
.dwt .agent-invite b{color:var(--ok);margin-top:6px}
.dwt .agent-invite svg{width:clamp(72px,27%,158px);flex:none}
.dwt .agent-editor input[hidden],.dwt .read-packet input[hidden]{display:none}
.dwt .agent-editor h2{font-size:21px;margin-top:4px}
.dwt .agent-switch{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.dwt .agent-switch button{justify-content:start;min-height:42px;padding:7px 10px;gap:8px}
.dwt .agent-switch button[aria-pressed=true]{background:var(--wash);border-color:var(--accent);color:var(--accent);font-weight:600}
.dwt .agent-switch button small{font-size:11px;color:var(--mute)}
.dwt .agent-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}
.dwt .agent-editor textarea{line-height:1.85;font-size:15px;margin-bottom:5px}
.dwt .agent-examples select{min-width:135px}
@container dwt (max-width:385px){
  .dwt .agent-examples select{min-width:92px}
  .dwt .agent-examples button{padding-inline:7px}
}
.dwt .agent-files{margin-top:10px}
.dwt .agent-editor details{margin-top:10px}
.dwt .agent-editor label{font-weight:600;font-size:14px}
.dwt .agent-help{padding:16px;border-radius:10px;background:var(--soft);align-self:start}
.dwt .agent-help p{color:var(--mute);margin:4px 0 16px;font-size:13px}
.dwt .agent-help small{display:block;margin-top:8px}
.dwt .agent-editor select,.dwt .review-tools select{
  appearance:auto;max-width:100%;background:var(--paper);color:var(--ink);border:1px solid var(--edge);
  min-height:35px;border-radius:8px;font:inherit;font-size:13px;padding:5px 9px
}
.dwt .review-actions{margin-bottom:14px}
.dwt .choose-feedback label{display:flex;gap:10px;align-items:baseline;padding:10px;background:var(--paper);border-radius:8px;margin:6px 0}
.dwt .choose-feedback input{align-self:start;margin-top:3px;flex:none}
.dwt .choose-feedback label>span{display:grid;gap:3px;white-space:pre-wrap;min-width:0}
.dwt .choose-feedback label>span small{max-height:120px;overflow:auto}
.dwt .agent-once{border-block:1px solid var(--line);padding-block:4px}
.dwt .plan .agent-once>textarea{font-size:14px}
@container dwt (min-width:600px){
  .dwt .agent-switch{grid-template-columns:repeat(4,1fr)}
  .dwt .agent-switch button{justify-content:center}
}
@container dwt (min-width:840px){
  .dwt .agent-grid{grid-template-columns:minmax(0,1fr) minmax(240px,30%)}
}
@container dwt (max-width:440px){
  .dwt .projectHead nav{justify-content:space-between;gap:0;overflow:auto}
  .dwt .projectHead nav button{font-size:13px;padding-inline:3px;gap:3px}
  .dwt .projectHead nav span{padding:0 4px}
  .dwt .agent-editor .agent-switch button{padding-inline:8px}
}
@container dwt (max-width:330px){
  .dwt .agent-invite svg{display:none}
  .dwt .projectHead nav span{display:none}
  .dwt .projectHead nav button{font-size:12px}
}
.dwt .review-card[hidden]{display:none}
.dwt .review-pages:focus{outline:none}
.dwt .review-pager{position:sticky;top:0;z-index:1;background:var(--paper);padding-block:8px}
.dwt .review-pager span{margin-left:6px}
@container dwt (max-width:520px){.dwt .review-pager span{display:none}}
.dwt .review-tools{gap:9px;margin-bottom:19px}
.dwt .review-filters{display:grid;grid-template-columns:minmax(0,1fr) repeat(3,auto);gap:8px}
.dwt .review-tools .review-filters input[type=search]{margin:0;min-width:0;font-size:13px;padding:7px 10px}
.dwt .review-tools select{min-width:0;width:100%}
.dwt .review-card h2{font-size:19px;margin-top:4px}
.dwt .review-source{border-left:3px solid var(--gold);padding:0 14px;margin:4px 0 14px}
.dwt .review-source b,.dwt .review-notes b{font-size:13px}
.dwt .review-source .copy{font:17px/1.7 Georgia,"Times New Roman",serif}
.dwt .review-notes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;padding:16px;background:color-mix(in srgb,var(--gold) 8%,var(--paper));border-radius:10px}
.dwt .review-notes p{white-space:pre-wrap;margin-top:4px;font-size:14px}
.dwt .review-notes span{font-size:12px;color:var(--mute);margin-left:10px}
.dwt .review-card .diff{gap:14px}
.dwt .review-card .diff small{color:var(--ink);font-weight:600}
.dwt .review-card .diff>div:first-child{border-top:2px solid color-mix(in srgb,var(--warn) 45%,var(--line))}
.dwt .review-card .diff>div:nth-child(2){border-top:2px solid color-mix(in srgb,var(--ok) 64%,var(--line))}
.dwt .current-draft{padding:10px 0 0}
.dwt .kept{background:var(--soft);padding:14px;border-radius:8px}
.dwt .review-card .reason{color:var(--ink);font-size:14px}
.dwt .review-card .reason strong{color:var(--ok)}
.dwt .review-card .prompt-receipt{margin-top:-6px}
@container dwt (max-width:720px){
  .dwt .review-notes{grid-template-columns:minmax(0,1fr);gap:12px}
  .dwt .review-filters{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
}
@container dwt (max-width:330px){
  .dwt .review-filters{grid-template-columns:minmax(0,1fr)}
}
.dwt .read-packet{margin-bottom:16px;padding:7px 13px;background:var(--soft);border-radius:9px}
.dwt .read-packet>summary{font-weight:600}
.dwt .read-packet>.stack{padding:10px 0}
.dwt .read-packet p{color:var(--mute);margin:4px 0 9px;white-space:pre-wrap}
.dwt .read-packet [role=alert],.dwt .read-packet .warn{color:var(--warn)}
.dwt .read-packet .scope{margin-bottom:6px}
.dwt .packet-files,.dwt .packet-batch{padding-top:10px;margin-top:10px;border-top:1px solid var(--edge)}
.dwt .packet-batch{margin-top:0}
.dwt .packet-preview{background:var(--paper);border-radius:7px;padding:12px}
.dwt .packet-preview>div:not(.row){max-height:220px;overflow:auto}
`
