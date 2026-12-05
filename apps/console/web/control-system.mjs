// Shared, opt-in controls for operational workspaces. Domain layout stays in each page.
export const controlStyles = `
html[data-theme] .ui-workspace{--ui-control-size:44px;--ui-field-gap:8px;--ui-section-gap:24px;color:var(--theme-text);font-size:16px;font-weight:400;line-height:1.5}
html[data-theme] .ui-workspace .ui-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:16px;margin-bottom:24px}
html[data-theme] .ui-workspace .ui-project-field{width:320px;max-width:100%;margin:0 auto 0 0}
html[data-theme] .ui-workspace .ui-section{padding:24px;margin-bottom:24px;border-radius:16px;background:var(--theme-surface);border:1px solid var(--theme-border)}
html[data-theme] .ui-workspace h2{font-size:20px;line-height:1.4;letter-spacing:-.02em;margin:0 0 20px;font-weight:650}
html[data-theme] .ui-workspace h3{font-size:16px;line-height:1.5;margin:0 0 16px}
html[data-theme] .ui-workspace :is(label,.ui-field){display:block;font-size:14px;font-weight:550;line-height:1.5;margin:0 0 20px}
html[data-theme] .ui-workspace .ui-field>label{margin:0 0 8px}
html[data-theme] main .ui-workspace :is(input:not([type=checkbox]):not([type=radio]):not([type=file]),select,textarea){box-sizing:border-box;width:100%;min-width:0;min-height:var(--ui-input-height,var(--ui-control-size));margin-top:var(--ui-input-gap,var(--ui-field-gap));padding:10px 12px;border:1px solid var(--theme-border-strong);border-radius:10px;background:var(--theme-surface);color:var(--theme-text);font:inherit;font-size:16px;font-weight:400;line-height:1.5}
html[data-theme] .ui-workspace textarea{--ui-input-height:128px;min-height:128px;resize:vertical}
html[data-theme] .ui-workspace textarea.ui-text-grow{
  --ui-input-height:var(--ui-text-min,6rem);
  display:block;
  min-block-size:var(--ui-input-height);
  max-block-size:var(--ui-text-max, min(45svh,22rem));
  overflow-y:auto;
  overflow-wrap:anywhere;
}
@supports(field-sizing:content){
  html[data-theme] .ui-workspace textarea.ui-text-grow{field-sizing:content;resize:none}
}
html[data-theme] .ui-workspace .ui-field>label:has(+ :is(input,select,textarea,.ui-field-row)){margin-block-end:0}
html[data-theme] .ui-workspace .ui-field-row{display:flex;margin-block-start:var(--ui-field-gap);flex-wrap:wrap;align-items:flex-start;gap:var(--ui-field-gap)}
html[data-theme] .ui-workspace .ui-field-row>:is(select,textarea){--ui-input-gap:0;flex:1 1 12rem}
@media(max-width:600px){
  html[data-theme] .ui-workspace .ui-field-row>:is(select,textarea){flex-basis:100%}
  html[data-theme] .ui-workspace .ui-field-row>button{flex:1}
}
html[data-theme] .ui-workspace :is(input,textarea)::placeholder{color:var(--theme-text-soft);opacity:1}
html[data-theme] .ui-workspace .ui-tabs.ui-tabs-compact{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
html[data-theme] .ui-workspace .ui-back{margin-bottom:16px}
html[data-theme] .ui-workspace label.ui-choice{display:flex;align-items:center;gap:12px;min-height:44px;margin:0;font-size:14px;font-weight:500}
html[data-theme] .ui-workspace label.ui-choice input{flex-shrink:0;margin:0}
html[data-theme] .ui-workspace fieldset.ui-options{min-width:0;border:1px solid var(--theme-border);border-radius:12px;padding:16px;margin:0 0 20px}
html[data-theme] .ui-workspace fieldset.ui-options legend{padding:0 8px}
html[data-theme] .ui-workspace .ui-record-list button[aria-pressed=true]{border-color:var(--theme-accent);background:var(--theme-accent-soft)}
html[data-theme] .ui-workspace .ui-toolbar h2{margin:0}
html[data-theme] .ui-workspace input[type=checkbox]{width:20px;min-height:20px;accent-color:var(--theme-accent)}
html[data-theme] .ui-workspace button{min-height:var(--ui-control-size);padding:10px 16px;border:1px solid var(--theme-border-strong);border-radius:10px;background:var(--theme-surface);color:var(--theme-text);font:inherit;font-size:14px;font-weight:600;line-height:1.5;cursor:pointer;transition:background-color .15s,border-color .15s}
html[data-theme] .ui-workspace button:hover{background:var(--theme-surface-soft);border-color:var(--theme-text-soft)}
html[data-theme] .ui-workspace button:active{background:var(--theme-accent-soft);border-color:var(--theme-accent)}
html[data-theme] .ui-workspace button.primary-action{background:var(--theme-accent);color:var(--theme-accent-contrast);border-color:var(--theme-accent)}
html[data-theme] .ui-workspace button.primary-action:hover{background:var(--theme-accent-strong);border-color:var(--theme-accent-strong)}
html[data-theme] .ui-workspace button.primary-action:active{filter:brightness(.92)}
html[data-theme] .ui-workspace :is(button,input,select,textarea):disabled{opacity:.55;cursor:not-allowed}
html[data-theme] .ui-workspace :is(button,input,select,textarea,summary,a):focus-visible{outline:2px solid var(--theme-accent);outline-offset:3px;box-shadow:none}
html[data-theme] .ui-workspace button[aria-busy=true]{cursor:progress}
html[data-theme] .ui-workspace button[aria-busy=true]::after{content:' · 处理中';font-weight:400}
html[data-theme] .ui-workspace .ui-tabs{display:flex;flex-wrap:wrap;gap:8px;padding:6px;margin:0 0 24px;border:1px solid var(--theme-border);border-radius:14px;background:var(--theme-surface-soft)}
html[data-theme] .ui-workspace .ui-tabs button{flex:1 1 auto;white-space:normal;border:1px solid transparent;background:transparent;color:var(--theme-text-soft);padding:10px 14px}
html[data-theme] .ui-workspace .ui-tabs button.active{background:var(--theme-surface);color:var(--theme-accent);border-color:var(--theme-border-strong);box-shadow:0 1px 2px var(--theme-shadow);font-weight:700;text-decoration:underline;text-underline-offset:5px}
html[data-theme] .ui-workspace .ui-tabs button:hover{color:var(--theme-text);background:var(--theme-surface)}
html[data-theme] .ui-workspace .ui-file{position:relative;display:inline-flex;align-items:center;justify-content:center;min-height:44px;box-sizing:border-box;padding:10px 16px;margin:8px 0;border:1px solid var(--theme-border-strong);border-radius:10px;color:var(--theme-text);background:var(--theme-surface);cursor:pointer;overflow:hidden}
html[data-theme] .ui-workspace .ui-file input[type=file]{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:pointer}
html[data-theme] .ui-workspace .ui-file:focus-within{outline:2px solid var(--theme-accent);outline-offset:3px}
html[data-theme] .ui-workspace .ui-file:hover{background:var(--theme-surface-soft)}
html[data-theme] .ui-workspace .ui-upload{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;padding:24px;border:1px dashed var(--theme-border-strong);border-radius:12px;background:var(--theme-surface-soft)}
html[data-theme] .ui-workspace .ui-upload p{margin:0;color:var(--theme-text-soft);font-size:14px}
html[data-theme] .ui-workspace .ui-file-name{display:block;flex-basis:100%;overflow-wrap:anywhere;color:var(--theme-text-soft);font-size:14px;font-weight:400}
html[data-theme] .ui-workspace :is(small,.ui-note){font-size:14px;line-height:1.5;color:var(--theme-text-soft);font-weight:400}
html[data-theme] .ui-workspace .ui-note{padding:0;background:none;border:0;margin:12px 0 20px}
html[data-theme] .ui-workspace .ui-status{display:inline-flex;align-items:center;gap:8px;padding:6px 10px;border:1px solid var(--theme-border);border-radius:8px;font-size:13px;color:var(--theme-text-soft);background:var(--theme-surface)}
html[data-theme] .ui-workspace .ui-status::before{content:'';width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}
html[data-theme] .ui-workspace .ui-action-bar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-top:20px}
html[data-theme] .ui-workspace details{margin:20px 0;border-top:1px solid var(--theme-border);border-bottom:1px solid var(--theme-border)}
html[data-theme] .ui-workspace summary{min-height:44px;box-sizing:border-box;padding:12px 0;cursor:pointer;font-size:14px;font-weight:600}
html[data-theme] .ui-workspace details[open]>summary{margin-bottom:12px}
html[data-theme] .ui-workspace .ui-result{padding:20px;border:1px solid var(--theme-border);border-radius:12px;background:var(--theme-surface)}
html[data-theme] .ui-workspace a{color:var(--theme-accent);text-underline-offset:3px}
@media(max-width:600px){html[data-theme] .ui-workspace .ui-toolbar{gap:12px}html[data-theme] .ui-workspace .ui-project-field{width:100%}html[data-theme] .ui-workspace .ui-section{padding:16px;border-radius:12px}html[data-theme] .ui-workspace .ui-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}html[data-theme] .ui-workspace .ui-tabs button:last-child{grid-column:auto}html[data-theme] .ui-workspace .ui-action-bar>button{flex:1 1 100%}html[data-theme] .ui-workspace .ui-upload{padding:20px 16px}html[data-theme] .ui-workspace button.primary-action{width:100%}}
@media(prefers-reduced-motion:reduce){html[data-theme] .ui-workspace button{transition:none}}
@media(forced-colors:active){html[data-theme] .ui-workspace .ui-tabs button.active{border:2px solid Highlight}html[data-theme] .ui-workspace :focus-visible{outline-color:Highlight}}
`;
