export function renderMediaWorkbench(projects = []) {
  const escape = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  return `<section class="mw ui-workspace"><style>
  .mw{max-width:1180px;margin-inline:auto}
  .mw-work-area{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:24px;align-items:start}
  .mw-work-area>*{min-width:0}
  html[data-theme] .mw .mw-work-area>.ui-section{margin:0}
  html[data-theme] .mw .mw-head{margin-bottom:16px}
  .mw-head>div:empty,.mw #mw-message:empty,.mw .mw-progress:empty{display:none}
  .mw [hidden]{display:none!important}
  .mw details:not([open])>:not(summary){display:none!important}
  .mw-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
  .mw-results-meta,.mw-downloads{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
  .mw #mw-parameters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
  html[data-theme] .mw #mw-parameters label{margin:0}
  .mw .mw-drop :is(b,p){flex-basis:100%}
  .mw .mw-result-copy{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65}
  .mw audio,.mw video{display:block;width:100%;max-width:100%;margin-block:8px 12px}
  .mw video{max-height:460px}
  .mw .mw-result{margin-block:12px;overflow-wrap:anywhere}
  .mw .mw-result.selected{border-color:var(--theme-accent)}
  .mw .error{color:var(--red)}
  .mw .mw-status{white-space:normal}
  .mw-results{scroll-margin-block-start:96px}
  .mw-results h2{margin-block-end:12px}
  .mw-results p:last-child{margin-block-end:0}
  .mw-downloads a{display:inline-flex;align-items:center;min-height:44px}
  html[data-theme] .mw .mw-stack{display:grid;gap:16px}
  html[data-theme] .mw .mw-stack> :is(label,.ui-field,details,.ui-note,.ui-action-bar,p,h2,h3){margin:0}
  html[data-theme] .mw .mw-stack>.mw-pair>label{margin:0}
  .mw .mw-panel-footer{padding-block-start:16px;border-block-start:1px solid var(--theme-border)}
  .mw .mw-panel-footer .primary-action{width:100%}
  .mw .mw-panel-footer p{margin:8px 0 0}
  html[data-theme] .mw #mw-dub-generate{display:inline-flex;align-items:center;justify-content:center;gap:8px}
  html[data-theme] .mw #mw-dub-generate:has(.mw-dub-spinner:not([hidden])){opacity:1;cursor:progress}
  .mw .mw-dub-spinner{
    inline-size:1em;block-size:1em;border:2px solid currentColor;border-inline-end-color:transparent;
    border-radius:50%;animation:mw-dub-spin .8s linear infinite;
  }
  @keyframes mw-dub-spin{to{transform:rotate(1turn)}}
  @media(prefers-reduced-motion:reduce){.mw .mw-dub-spinner{animation:none}}
  .mw .mw-dub-script{--ui-text-min:12rem;--ui-text-max:min(56svh,30rem)}
  .mw .mw-field-compact{--ui-text-min:calc(3em + 22px);--ui-text-max:min(34svh,14rem)}
  .mw .mw-text-main{--ui-text-min:8rem}
  .mw #mw-parameters>.mw-parameter-text{grid-column:1/-1}
  .mw .mw-stack>p:empty,.mw #mw-preparation-results:empty{display:none}
  html[data-theme] .mw .mw-dub-script h2 label{font:inherit;margin:0}
  html[data-theme] .mw #mw-dub-text{margin-block-start:0}
  .mw .mw-dub-counter{display:block;margin-block-start:8px;text-align:right;font-variant-numeric:tabular-nums}
  .mw-dub-speed,.mw-dub-voice-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  html[data-theme] .mw .mw-dub-settings #mw-dub-voice-picker{margin:4px 0 0}
  .mw-dub-voice-list{list-style:none;padding:0;margin:0 0 12px;max-height:17rem;overflow:auto}
  .mw-dub-voice-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-block:8px}
  .mw-dub-voice-row span{overflow-wrap:anywhere}
  .mw-dub-voice-row small{display:block}
  .mw .mw-dub-desktop{display:none}
  html[data-theme] .mw :is(.mw-dub-voice-panel,.mw-dub-param-panel,.mw-dub-parameter-fields){display:contents}
  @media(min-width:1024px){
    .mw .mw-dub-desktop{display:revert}
    html[data-theme] .mw .mw-dub-mobile,
    html[data-theme] .mw :is(#mw-dub-voice-picker,#mw-dub-parameters)>summary{display:none}
    .mw .mw-dub-area{grid-template-columns:minmax(0,1fr) minmax(0,1fr);row-gap:16px}
    html[data-theme] .mw .mw-dub-settings{display:contents}
    html[data-theme] .mw .mw-dub-param-panel{display:grid;margin:0}
    html[data-theme] .mw .mw-dub-voice-panel{
      display:flex;flex-direction:column;grid-area:1/2/span 2/3;align-self:stretch;margin:0;
    }
    html[data-theme] .mw .mw-dub-voice-panel>.ui-field{
      flex:1;display:flex;flex-direction:column;margin:0;
    }
    .mw .mw-dub-param-panel{grid-area:2/1/3/2}
    html[data-theme] .mw .mw-dub-settings #mw-dub-voice-picker{
      flex:1;display:flex;flex-direction:column;padding:0;border:0;background:transparent;margin:0;box-shadow:none;
    }
    .mw #mw-dub-voice-picker[open]::details-content{display:contents}
    .mw #mw-dub-design{align-self:flex-start}
    .mw .mw-dub-catalog-heading{display:flex;align-items:baseline;justify-content:space-between;gap:8px 16px;flex-wrap:wrap;margin-block-end:12px}
    html[data-theme] .mw .mw-dub-catalog-heading h2{margin:0}
    html[data-theme] .mw .mw-dub-chosen{color:var(--theme-accent);overflow-wrap:anywhere}
    .mw #mw-dub-categories{display:flex;flex-wrap:wrap;gap:6px;margin-block-end:12px}
    html[data-theme] .mw #mw-dub-categories button{min-height:36px;padding:5px 10px;font-size:13px}
    .mw #mw-dub-categories [aria-pressed="true"]{font-weight:700}
    .mw .mw-dub-size{margin-inline-start:5px;font-variant-numeric:tabular-nums}
    .mw .mw-dub-voice-list{
      /* The two panels on the left size the grid. Extra voices scroll within the space they leave. */
      flex:1;contain:size;min-block-size:8rem;max-height:none;overscroll-behavior:contain;scrollbar-gutter:stable;
    }
    .mw .mw-dub-voice-row{border-block-end:1px solid var(--theme-border);padding-inline:10px;min-height:58px}
    .mw .mw-dub-voice-row:has([data-dub-use][aria-pressed="true"]){border-inline-start:3px solid var(--theme-accent);padding-inline-start:7px}
    .mw .mw-dub-voice-row>span{flex:1 1 9rem;min-width:0}
    .mw .mw-dub-voice-row strong{color:var(--theme-text);font-size:15px}
    .mw .mw-dub-voice-row small{margin-block-start:3px}
    html[data-theme] .mw .mw-dub-voice-actions button{min-height:34px;padding:4px 10px;font-size:13px}
    .mw .mw-dub-voice-actions [data-dub-use][aria-pressed="true"]{font-weight:700}
    html[data-theme] .mw #mw-dub-parameters{padding:0;border:0;background:transparent;box-shadow:none}
    html[data-theme] .mw .mw-dub-parameter-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    html[data-theme] .mw #mw-dub-parameters label{margin:0}
    .mw #mw-dub-style-field{grid-column:1/-1}
  }
  .mw .mw-dub-result{margin-block-start:24px}
  .mw-library-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,256px),1fr));gap:12px}
  html[data-theme] .mw .mw-library-grid>.mw-result{margin:0}
  html[data-theme] .mw :is(#mw-link-import,#mw-voice-manual){margin-block:0}
  .mw #mw-link-original-video{max-height:260px}
  @media(max-width:900px){
    main:has(.mw) #mobile-sidebar-toggle{width:44px}
    html[data-theme] main:has(.mw) .app-toolbar-actions :is(#theme-switch,#language-switch){font-size:16px}
    body:has(.mw) header :is(.top-nav>a,#auth-logout){min-height:44px}
    body:has(.mw) header :is(.nav-group-label,.top-status-pill,.auth-identity>span,.brand-copy>.subhead){font-size:12px}
    .mw-dub-voice-list{max-height:none;overflow:visible}
  }
  @media(max-width:720px){.mw-work-area{grid-template-columns:minmax(0,1fr);gap:16px}}
  @media(max-width:600px){
    html[data-theme] .mw .mw-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
    html[data-theme] .mw .mw-tabs button{padding-inline:4px}
    main:has(.mw) .app-toolbar-actions>.status-label{display:none}
    .mw .mw-dub-script{--ui-text-min:8rem;--ui-text-max:min(45svh,22rem)}
    .mw [data-mw-page="dub"] :is(input,select,textarea,button){scroll-margin-block-end:88px}
    .mw [data-mw-page="dub"]{padding-block-end:88px}
    .mw .mw-dub-settings .mw-panel-footer{
      position:fixed;z-index:3;inset-inline:0;bottom:0;padding:10px 16px max(10px,env(safe-area-inset-bottom));
      background:var(--theme-surface);
    }
    .mw-pair,.mw #mw-parameters{grid-template-columns:minmax(0,1fr)}
    .mw-results{scroll-margin-block-start:72px}
  }
</style><div class="mw-head ui-toolbar"><div><h1>影音工作台</h1></div>${projects.length===1
    ? `<div class="ui-project-field"><span>所属项目</span> <strong>${escape(projects[0]==='jinhu-smart-park'?'金湖智慧园区':projects[0])}</strong><input type="hidden" id="mw-project" value="${escape(projects[0])}"></div>`
    : `<label class="ui-project-field">所属项目<select id="mw-project">${projects.map(p=>`<option value="${escape(p)}">${escape(p==='jinhu-smart-park'?'金湖智慧园区':p)}</option>`).join('')}</select></label>`}<span class="mw-status ui-status" id="mw-device">正在连接设备…</span></div><div id="mw-message" class="ui-note" role="status" aria-live="polite"></div><div class="mw-tabs ui-tabs"><button type="button" class="active" data-mw-tab="dub">自动配音</button><button type="button" data-mw-tab="voice">声音克隆</button><button type="button" data-mw-tab="video">视频生成</button><button type="button" data-mw-tab="transcribe">转写与字幕</button><button type="button" data-mw-tab="music">配乐生成</button><button type="button" data-mw-tab="library">音色与作品</button></div>
<div data-mw-page="dub">
  <form id="mw-dub-form">
    <div class="mw-work-area mw-dub-area">
      <section class="ui-section mw-stack mw-dub-script" aria-label="配音文案">
        <h2><label for="mw-dub-text">配音文案</label></h2>
        <div class="ui-field">
          <textarea class="ui-text-grow" id="mw-dub-text" rows="4" maxlength="2000" required aria-describedby="mw-dub-count" placeholder="输入或粘贴要朗读的文案"></textarea>
          <small id="mw-dub-count" class="mw-dub-counter">0 / 2000 字</small>
        </div>
      </section>
      <section class="ui-section mw-stack mw-dub-settings" aria-label="配音设置">
        <h2 class="mw-dub-mobile">配音设置</h2>
        <div class="ui-section mw-stack mw-dub-voice-panel">
          <div class="ui-field">
            <span class="mw-dub-mobile">音色</span>
            <div class="mw-dub-desktop">
              <div class="mw-dub-catalog-heading">
                <h2>选择音色</h2>
                <small id="mw-dub-chosen" class="mw-dub-chosen" role="status"></small>
              </div>
            </div>
            <input type="hidden" id="mw-dub-voice">
            <details id="mw-dub-voice-picker">
              <summary id="mw-dub-voices">选择音色</summary>
              <div class="mw-dub-desktop"><div id="mw-dub-categories" class="ui-record-list" role="group" aria-label="音色分类"></div></div>
              <label class="mw-dub-mobile">筛选音色
              <select id="mw-dub-filter">
                <option value="recommended">常用</option><option value="mine">我的音色</option>
                <option value="corporate">企业宣传</option><option value="documentary">纪录片</option>
                <option value="training">课程讲解</option><option value="event">活动播报</option>
                <option value="park">园区预设</option><option value="mandarin">普通话</option>
                <option value="all">全部音色</option>
              </select></label>
              <p id="mw-dub-sample-name" class="ui-note" role="status" hidden></p>
              <audio id="mw-dub-sample" aria-label="音色样片" controls preload="none" hidden></audio>
              <ul id="mw-dub-voice-list" class="mw-dub-voice-list ui-record-list" aria-label="音色列表"></ul>
              <button id="mw-dub-design" type="button">用文字设计音色</button>
            </details>
            <div id="mw-dub-description" class="mw-stack" hidden>
              <label for="mw-dub-description-input">音色描述</label>
              <textarea class="ui-text-grow mw-field-compact" rows="2" id="mw-dub-description-input" maxlength="100" placeholder="例如：清晰沉稳的中年女声，普通话"></textarea>
              <button id="mw-dub-preview" type="button" disabled>生成试听</button>
              <p id="mw-dub-sample-status" role="status" hidden></p>
              <audio id="mw-dub-design-audio" aria-label="设计音色试听" controls preload="none" hidden></audio>
              <div id="mw-dub-design-save" class="ui-field" hidden><label for="mw-dub-design-name">音色名称</label><div class="ui-field-row"><input id="mw-dub-design-name" maxlength="40"><button id="mw-dub-design-keep" type="button">保存到我的音色</button></div></div>
              <p id="mw-dub-design-saved" class="mw-progress" role="status" hidden></p>
              <button id="mw-dub-design-use" type="button" hidden>使用这个音色</button>
            </div>
          </div>
        </div>
        <div class="ui-section mw-stack mw-dub-param-panel">
          <h2 class="mw-dub-desktop">配音参数</h2>
          <div class="mw-dub-mobile">
            <span id="mw-dub-speed-label">语速</span>
            <div class="mw-dub-speed ui-record-list" role="group" aria-labelledby="mw-dub-speed-label">
              <button type="button" data-dub-speed=".9" aria-pressed="false">偏慢</button>
              <button type="button" data-dub-speed="1" aria-pressed="true">正常</button>
              <button type="button" data-dub-speed="1.1" aria-pressed="false">偏快</button>
            </div>
          </div>
          <div class="ui-field">
            <label for="mw-dub-music">背景音乐</label>
            <select id="mw-dub-music"><option value="">无背景音乐</option></select>
            <audio id="mw-dub-music-audio" aria-label="背景音乐试听" controls preload="none" hidden></audio>
          </div>
          <details id="mw-dub-parameters">
            <summary>更多设置</summary>
            <div class="mw-dub-parameter-fields">
              <label id="mw-dub-style-field">语气提示<textarea class="ui-text-grow mw-field-compact" rows="2" id="mw-dub-style" maxlength="100" placeholder="例如：温暖、沉稳、节奏明快"></textarea></label>
              <label>精确语速<select id="mw-dub-speed"><option value=".75">0.75 倍</option><option value=".9">0.9 倍</option><option value="1" selected>1 倍</option><option value="1.1">1.1 倍</option><option value="1.25">1.25 倍</option></select></label>
              <label>人声音量<select id="mw-dub-level"><option value="-12">降低 12 dB</option><option value="-6">降低 6 dB</option><option value="-3">降低 3 dB</option><option value="0" selected>默认</option><option value="3">提高 3 dB</option><option value="6">提高 6 dB</option></select></label>
              <label id="mw-dub-music-level-field" hidden>背景音乐音量<select id="mw-dub-music-level"><option value="-30">轻 · −30 dB</option><option value="-24">较轻 · −24 dB</option><option value="-18" selected>适中 · −18 dB</option><option value="-12">较响 · −12 dB</option><option value="-6">响 · −6 dB</option></select></label>
            </div>
          </details>
          <div id="mw-dub-footer" class="mw-panel-footer">
            <button id="mw-dub-generate" class="primary-action" type="submit" disabled>
              <span id="mw-dub-generate-label">生成配音</span><span id="mw-dub-spinner" class="mw-dub-spinner" aria-hidden="true" hidden></span>
            </button>
            <p id="mw-dub-availability" class="ui-note" role="status" hidden></p>
          </div>
        </div>
      </section>
    </div>
    <section id="mw-dub-current" class="ui-section mw-results mw-dub-result" aria-labelledby="mw-dub-current-label" tabindex="-1" hidden>
      <h2 id="mw-dub-current-label">本次配音</h2>
      <p id="mw-dub-current-status" role="status"></p>
      <div id="mw-dub-current-output"></div>
    </section>
  </form>
  <details id="mw-dub-history" class="mw-dub-history" hidden>
    <summary>最近作品</summary>
    <div id="mw-dub-results"></div>
  </details>
</div>
<div data-mw-page="voice" hidden>
  <div class="mw-work-area">
    <section class="ui-section mw-stack">
      <h2>制作参考音色</h2>
<details id="mw-link-import">
<summary>从链接导入</summary>
<div class="ui-field">
<label for="mw-link-input">抖音作品链接</label>
<div class="ui-field-row"><textarea class="ui-text-grow mw-field-compact" id="mw-link-input" rows="2" maxlength="2000" spellcheck="false" placeholder="粘贴链接或整段分享文字"></textarea><button id="mw-link-lookup" type="button">查找原片</button></div>
</div>
<p id="mw-link-match" class="mw-progress" role="status" aria-live="polite"></p>
<div id="mw-link-source" class="mw-stack" hidden>
<div id="mw-link-upload" class="mw-drop ui-upload" hidden>
<label class="mw-file ui-file"><span>选择授权素材</span><input id="mw-link-file" type="file" aria-label="选择授权素材" aria-describedby="mw-link-filename" accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,.aiff,.aif,.mp4,.mov,.webm,.mkv,.m4v"></label>
<span id="mw-link-filename" class="ui-file-name">未选择文件</span>
<p>音频最大 20MB，视频最大 100MB。</p>
<label id="mw-link-remember-field" class="ui-choice"><input id="mw-link-remember" type="checkbox"> 登记为金湖自有作品，下次直接使用原片</label>
</div>
<label class="ui-choice"><input id="mw-link-consent" type="checkbox"> 我已取得说话人授权，可用这段声音制作并使用克隆音色</label>
<button id="mw-link-extract" class="primary-action" type="button">提取人声</button>
</div>
<p id="mw-link-progress" class="mw-progress" role="status" aria-live="polite"></p>
<div id="mw-link-edit" class="mw-stack" hidden>
<div class="mw-pair">
<div><b>原始素材</b><audio id="mw-link-original-audio" controls preload="none" hidden></audio><video id="mw-link-original-video" controls preload="none" hidden></video></div>
<div><b>提取的人声</b><audio id="mw-link-vocals" controls preload="metadata"></audio></div>
</div>
<p id="mw-link-duration"></p>
<div class="mw-pair">
<label>开始（秒）<input id="mw-link-start" type="number" value="0" min="0" step="0.01"></label>
<label>结束（秒）<input id="mw-link-end" type="number" min="3" step="0.01"></label>
</div>
<button id="mw-link-listen" type="button">试听所选片段</button>
<label>音色名称<input id="mw-link-name" maxlength="40" placeholder="为这份声音起个名字"></label>
<div class="mw-panel-footer"><button id="mw-link-clone" type="button" class="primary-action">生成克隆试听</button></div>
</div>
<div id="mw-link-review" class="ui-result mw-result" hidden>
<label for="mw-link-sample">克隆音色试听</label>
<audio id="mw-link-sample" controls preload="none"></audio>
<div class="mw-actions ui-action-bar"><button id="mw-link-save" class="primary-action" type="button">保存到我的音色</button><button id="mw-link-use" class="primary-action" type="button" hidden>去自动配音</button></div>
</div>
      </details>
      <details id="mw-voice-manual">
        <summary>直接上传音频或视频</summary>
        <div class="mw-drop ui-upload"><p>音频最大 20MB，视频最大 100MB</p><label class="mw-file ui-file"><span>选择音频或视频</span><input id="mw-source" type="file" aria-describedby="mw-source-name" aria-label="选择参考音频或视频" accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,.aiff,.aif,.mp4,.mov,.webm,.mkv,.m4v"></label><span id="mw-source-name" class="ui-file-name">未选择文件</span><button id="mw-separate" type="button">上传并提取人声</button></div>
      </details>
      <div id="mw-preparation-results"></div><div id="mw-reference" hidden><p>试听人声，选择 3–30 秒连续片段后保存。</p><audio id="mw-reference-audio" controls preload="none"></audio><div class="mw-pair"><label>开始（秒）<input id="mw-start" type="number" value="0" min="0" step="0.1"></label><label>结束（秒）<input id="mw-end" type="number" value="10" min="3" step="0.1"></label></div><label>音色名称<input id="mw-profile-name" maxlength="40" placeholder="为这份声音起个名字"></label><button id="mw-save-profile" type="button">保存为参考音色</button></div>
            <div class="ui-field" id="mw-presets" hidden>
        <label for="mw-preset">本机预设音色</label>
        <div class="ui-field-row">
          <select id="mw-preset"><option value="">请选择音色</option></select>
          <button id="mw-import-preset" type="button">保存到我的音色</button>
        </div>
      </div>
    </section>
    <section class="ui-section mw-stack">
      <h2>用参考音色生成试听</h2>
      <div class="ui-field"><label for="mw-profile">参考音色</label><div class="ui-field-row"><select id="mw-profile"><option value="">请先上传并保存音色</option></select><button id="mw-preview" type="button">试听音色</button></div></div><audio id="mw-profile-audio" controls preload="none" hidden></audio><p id="mw-profile-meta"></p>
      <label>配音正文<textarea class="ui-text-grow mw-text-main" rows="4" id="mw-text" maxlength="2000" placeholder="输入希望朗读的文字，长稿可按段生成。"></textarea></label><label>语气提示<textarea class="ui-text-grow mw-field-compact" rows="2" id="mw-style" maxlength="200" placeholder="例如：稳重、清晰、自然"></textarea></label><label>生成版本<select id="mw-pair"><option value="pair">生成两版，比较试听</option><option value="single">生成一版</option></select></label><p id="mw-preference" class="mw-tip ui-note" hidden></p><details><summary>高级参数</summary><div id="mw-parameters"></div><button type="button" id="mw-reset">恢复默认参数</button></details>
      <div class="mw-panel-footer"><button id="mw-voice" type="button" class="primary-action">生成试听</button></div>
    </section>
  </div>
  <section class="ui-section mw-results mw-dub-result"><h2>试听对比</h2><div id="mw-keep" class="ui-result mw-result mw-stack" hidden><b id="mw-keep-title"></b><audio id="mw-keep-audio" aria-label="待保存的试听" controls preload="none"></audio><label>音色名称<input id="mw-keep-name" maxlength="40"></label><button id="mw-keep-save" class="primary-action" type="button">保存为配音音色</button><p id="mw-keep-status" class="mw-progress" role="status"></p><button id="mw-keep-use" type="button" hidden>去自动配音</button></div><div id="mw-voice-results"></div></section>
</div>
<div data-mw-page="video" hidden>
  <div class="mw-work-area">
    <section class="ui-section mw-stack">
      <h2>创建视频</h2>
      <div class="mw-pair"><label>生成方式<select id="mw-video-mode"><option value="text">文生视频</option><option value="image">图生视频</option></select></label><div id="mw-image-field" hidden><label for="mw-image">参考图片</label><label class="mw-file ui-file"><span>选择参考图片</span><input id="mw-image" type="file" aria-describedby="mw-image-name" aria-label="选择参考图片" accept=".jpg,.jpeg,.png,.webp"></label><small id="mw-image-name">未选择图片</small></div></div><label>镜头描述<textarea class="ui-text-grow mw-text-main" rows="4" id="mw-prompt" maxlength="12000" placeholder="填写主体、动作与运镜需求"></textarea></label><label>声音描述<textarea class="ui-text-grow mw-field-compact" rows="2" id="mw-sound" maxlength="2000" placeholder="例如：环境声、对白、音乐要求"></textarea></label><div class="mw-pair"><label>分辨率<select id="mw-size"><option value="1024x576">横屏 · 1024 × 576</option><option value="608x352">横屏 · 608 × 352</option><option value="576x1024">竖屏 · 576 × 1024</option></select></label><label>时长<select id="mw-frames"><option value="56">约 2.3 秒 · 56 帧</option><option value="124" selected>约 5.2 秒 · 124 帧</option><option value="243">约 10.1 秒 · 243 帧</option></select></label></div><details><summary>高级设置</summary><label>随机种子（-1 表示随机）<input id="mw-seed" type="number" min="-1" max="4294967295" value="-1"></label></details>
      <div class="mw-panel-footer"><button id="mw-video" type="button" class="primary-action">生成视频</button></div>
    </section>
    <section class="ui-section mw-results"><h2>视频作品</h2><div id="mw-video-results"></div></section>
  </div>
</div>
<div data-mw-page="transcribe" hidden>
  <div class="mw-work-area">
    <section class="ui-section mw-stack">
      <h2>上传待转写音频</h2>
      <div class="mw-drop ui-upload"><label class="mw-file ui-file"><span>选择音频文件</span><input id="mw-transcript-source" type="file" aria-label="选择待转写音频" accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,.aiff,.aif"></label><span class="ui-file-name" id="mw-transcript-file">尚未选择音频 · 最大 20MB</span></div>
      <div class="mw-panel-footer"><button id="mw-transcribe" type="button" class="primary-action">开始转写</button></div>
    </section>
    <section class="ui-section mw-results"><h2>转写结果</h2><div id="mw-transcribe-results" aria-live="polite"></div></section>
  </div>
</div>
<div data-mw-page="music" hidden>
  <div class="mw-work-area">
    <section class="ui-section mw-stack">
      <h2>创作配乐</h2>
      <label>配乐描述<textarea class="ui-text-grow mw-text-main" rows="4" id="mw-music-caption" maxlength="2000" placeholder="例如：温暖舒缓的钢琴与弦乐，节奏平稳，无人声"></textarea></label><label>时长（10–240 秒）<input id="mw-music-seconds" type="number" min="10" max="240" step="1" value="30"></label>
      <div class="mw-panel-footer"><button id="mw-music" type="button" class="primary-action">生成配乐</button></div>
    </section>
    <section class="ui-section mw-results"><h2>配乐作品</h2><div id="mw-music-results" aria-live="polite"></div></section>
  </div>
</div>
<div data-mw-page="library" hidden>
  <section class="ui-section mw-results"><h2>我的音色</h2><div id="mw-library" class="mw-library-grid"></div></section>
  <section class="ui-section mw-results"><h2>项目作品</h2><div id="mw-history"></div></section>
</div></section><script type="module" src="/assets/media-workbench.js"></script>`;
}
