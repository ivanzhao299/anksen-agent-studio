import { controlStyles } from "./control-system.mjs";
// Shared refinement layer: retain Studio theme tokens and all page actions.
export function compactPageHeading(content, label) {
  let title = label;
  // Only the first page-level hero is promoted; dialog/section headings stay intact.
  const match = content.match(/<(?:section|div) class="(?:product-hero|hero|mw-head|agent-admin-hero|projects-hero|project-connect-hero|project-launcher-hero)(?: [^"\n]*)?"[^>]*>[\s\S]*?<h[12]>([^<]+)<\/h[12]>/);
  if (match) {
    title = match[1];
    content = content.replace(match[0], match[0].replace(/<h[12]>[^<]+<\/h[12]>/, ''));
  }
  return { content, title };
}

export const surfaceStyles = `
/* Studio shared surfaces: task-first refinement, existing identity retained. */
html[data-theme] { --ui-space:24px; --ui-field-gap:16px; }
html[data-theme] body { font-size:14px; line-height:1.55; }
html[data-theme] main { min-width:0; }
html[data-theme] main > section { margin-bottom:var(--ui-space); }
html[data-theme] :is(h1,h2,h3,strong,td,small,.status-label) { overflow-wrap:anywhere; }
html[data-theme] .brand-name { display:block; font-size:16px; font-weight:750; line-height:1.3; }
html[data-theme] .app-toolbar { height:auto; min-height:76px; gap:16px; padding-top:16px; padding-bottom:16px; }
html[data-theme] .app-toolbar h1 { font-size:24px; font-weight:700; line-height:1.25; letter-spacing:-.02em; margin:0; }
html[data-theme] .app-toolbar-actions { gap:8px; flex-wrap:wrap; min-width:0; }
html[data-theme] main :is(.hero,.product-hero) { padding:0 0 16px; margin-bottom:24px; border:0; border-radius:0; box-shadow:none; background:none; min-height:0; gap:16px; }
html[data-theme] :is(.hero,.product-hero) > div:empty { display:none; }
html[data-theme] :is(.hero,.product-hero) h2 { font-size:24px; line-height:1.3; }
html[data-theme] :is(.hero,.product-hero) p { max-width:72ch; margin:0; font-size:14px; }
html[data-theme] :is(.section-head,.section-head.small) { gap:12px; flex-wrap:wrap; margin-bottom:16px; }
html[data-theme] :is(.section-head h2,.section-head h3) { margin:0; font-size:18px; line-height:1.4; }
html[data-theme] :is(.panel,.operation-card,.summary-card,.domain-card,.application-suite) { box-shadow:none; }
html[data-theme] .panel { padding:20px; border-radius:12px; }
html[data-theme] main :is(.panel,.summary-grid):empty { display:none; }
html[data-theme] .panel .panel { padding:16px 0; border:0; border-radius:0; background:transparent; box-shadow:none; }
html[data-theme] .application-suite { padding:0; background:transparent; border:0; }
html[data-theme] .domain-card { min-height:0; }
html[data-theme] .summary-grid { gap:12px; }
html[data-theme] .summary-card { padding:16px; }
html[data-theme] .summary-card strong { font-size:24px; font-variant-numeric:tabular-nums; }
html[data-theme] :is(.button-row,.compact-row) { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
html[data-theme] .form-grid { gap:var(--ui-field-gap); }
html[data-theme] .form-grid > div { min-width:0; }
html[data-theme] main label { font-size:14px; line-height:1.5; }
html[data-theme] main :is(input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]),select,textarea) { max-width:100%; min-width:0; font-size:14px; }
html[data-theme] main :is(button,.primary-link,.primary-action,.link-button),html[data-theme] main :is(input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]),select) { min-height:44px; }
html[data-theme] main button { white-space:normal; }
html[data-theme] main :is(.help,small) { font-size:12px; line-height:1.6; }
html[data-theme] :is(pre,.stage-rail,.table-scroll) { max-width:100%; overflow:auto; min-width:0; overscroll-behavior-x:contain; }
html[data-theme] table { width:100%; font-size:14px; }
html[data-theme] :is(th,td) { padding:12px; vertical-align:top; font-variant-numeric:tabular-nums; }
html[data-theme] td small { display:block; }
html[data-theme] dialog { padding:24px; border-radius:12px; max-width:calc(100vw - 32px); color:var(--theme-text); background:var(--theme-surface); border:1px solid var(--theme-border); }
html[data-theme] dialog::backdrop { background:rgb(0 0 0 / .5); }
html[data-theme] dialog .section-head { align-items:flex-start; }
html[data-theme] :is(button,a,input,select,textarea,summary):focus-visible { outline:2px solid var(--theme-accent); outline-offset:3px; }
html[data-theme] :is(input,textarea) { caret-color:var(--theme-accent); }
html[data-theme] ::selection { color:var(--theme-text); background:var(--theme-surface-soft); }
html[data-theme] :is(pre,.table-scroll,dialog) { scrollbar-color:var(--theme-border) var(--theme-surface); scrollbar-width:thin; }
html[data-theme] .simple-row { gap:12px; min-width:0; }
html[data-theme] .simple-row > * { min-width:0; }
html[data-theme] .mw .mw-head { margin-bottom:16px; flex-wrap:wrap; }
html[data-theme] .mw .mw-head > div:empty { display:none; }
html[data-theme] .mw .mw-box { padding:20px; background:var(--theme-surface); border-color:var(--theme-border); }
html[data-theme] .mw .mw-tabs { gap:8px 24px; margin:20px 0; }
html[data-theme] .mw .mw-tip { border:0; border-radius:8px; padding:12px; background:var(--theme-surface-soft); }
html[data-theme] .mw .mw-help { margin:0; }
html[data-theme] .mw-help > summary { min-height:44px; padding:10px 0; cursor:pointer; font-weight:600; }
@media(max-width:1100px) {
  html[data-theme] :is(.product-grid,.goal-layout,.grid,.form-grid) { grid-template-columns:repeat(2,minmax(0,1fr)); }
}
@media(max-width:760px) {
  html[data-theme] { --ui-space:24px; }
  html[data-theme] body:not(.login-gated) main { padding-inline:16px; padding-bottom:max(32px,env(safe-area-inset-bottom)); }
  html[data-theme] .app-toolbar { align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:24px; }
  html[data-theme] .app-toolbar h1 { font-size:24px; }
  html[data-theme] .app-toolbar-actions { width:100%; }
  html[data-theme] .app-toolbar-actions .status-label { max-width:100%; white-space:normal; }
  html[data-theme] :is(.grid,.product-grid,.goal-layout,.form-grid,.account-security-grid,.domain-grid,.domain-summary,.summary-grid,.portfolio-grid,.diagnostic-snapshot,.system-strip,.operation-card-grid) { grid-template-columns:minmax(0,1fr); }
  html[data-theme] .panel { padding:16px; }
  html[data-theme] .simple-row { flex-wrap:wrap; align-items:flex-start; }
  html[data-theme] :is(.hero,.product-hero,.section-head) { align-items:flex-start; }
  html[data-theme] main :is(input,select,textarea) { font-size:16px; }
  html[data-theme] dialog { width:calc(100vw - 32px)!important; margin:auto; max-height:calc(100dvh - 32px)!important; padding:16px; }
  html[data-theme] dialog > div[id$="content"] { max-height:65dvh!important; }
  html[data-theme] table.responsive-records { display:block; border:0; min-width:0!important; }
  html[data-theme] table.responsive-records thead { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
  html[data-theme] table.responsive-records tbody { display:grid; gap:16px; }
  html[data-theme] table.responsive-records tr { display:block; padding:12px; border:1px solid var(--theme-border); border-radius:12px; background:var(--theme-surface); }
  html[data-theme] table.responsive-records td { display:grid; grid-template-columns:minmax(64px,28%) minmax(0,1fr); gap:12px; border:0; padding:8px 0; width:auto; }
  html[data-theme] table.responsive-records td::before { content:attr(data-label); color:var(--theme-text-soft); font-size:12px; }
  html[data-theme] table.responsive-records td > * { min-width:0; }
  html[data-theme] .mw .mw-help { display:block; }
  html[data-theme] .workspace-shell { grid-template-columns:minmax(0,1fr); }
  html[data-theme] .workspace-shell > * { min-width:0; max-width:100%; }
  html[data-theme] body.page-dashboard .app-toolbar { margin-inline:-16px; }
  html[data-theme] .agent-admin-toolbar,html[data-theme] .agent-form-grid { grid-template-columns:minmax(0,1fr); }
  html[data-theme] .agent-admin-summary { grid-template-columns:repeat(2,minmax(0,1fr)); }
  html[data-theme] table.responsive-records td[colspan] { display:block; }
  html[data-theme] table.responsive-records td[colspan]::before { content:none; }
  html[data-theme] .mw .mw-box { padding:16px; }
  html[data-theme] .mw .mw-tabs { gap:8px 20px; }
}
@media(prefers-reduced-motion:reduce) { html[data-theme] *,html[data-theme] *::before,html[data-theme] *::after { scroll-behavior:auto!important; animation:none!important; transition:none!important; } }
${controlStyles}
`;

export function surfaceEnhancements() {
  return `<script>(()=>{
  const labelTables=root=>{
    const tables=[...(root.matches?.('table')?[root]:[]),...root.querySelectorAll('table')];
    for(const table of tables){
      const heads=[...table.querySelectorAll('thead th')];
      if(!heads.length||table.querySelector('[rowspan]'))continue;
      table.classList.add('responsive-records');
      table.querySelectorAll('tbody tr').forEach(row=>[...row.cells].forEach((cell,i)=>{if(cell.colSpan===1)cell.dataset.label=heads[i]?.textContent.trim()||'';}));
    }
  };
  const main=document.querySelector('main');if(!main)return;
  labelTables(main);
  new MutationObserver(changes=>{for(const change of changes)for(const node of change.addedNodes)if(node.nodeType===1){labelTables(node);}}).observe(main,{childList:true,subtree:true});
})();</script>`;
}
