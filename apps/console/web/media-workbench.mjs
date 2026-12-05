export function renderMediaWorkbench(projects = []) {
  const escape = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  return `<section class="mw ui-workspace"><style>
.mw{max-width:1180px;margin:0 auto}.mw-grid{display:grid;grid-template-columns:minmax(0,1fr) 240px;gap:24px;align-items:start}.mw-grid:has(>.mw-help:not([open])){grid-template-columns:minmax(0,1fr)}.mw-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.mw-row{display:flex;flex-wrap:wrap;gap:12px;align-items:end}.mw-row>select{flex:1}.mw .mw-drop{text-align:center}.mw .mw-drop>b,.mw .mw-drop>p{flex-basis:100%}.mw #mw-parameters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.mw #mw-parameters label{margin:0}.mw .mw-transcript{white-space:pre-wrap}.mw .mw-downloads{display:flex;flex-wrap:wrap;gap:12px}.mw audio,.mw video{width:100%;margin:12px 0}.mw video{max-height:460px}.mw .mw-result{margin:16px 0;overflow-wrap:anywhere}.mw .mw-result.selected{outline:2px solid var(--theme-accent);outline-offset:2px}.mw [hidden]{display:none!important}.mw .error{color:var(--red)}.mw #mw-message:empty{display:none}.mw .mw-head>div:empty{display:none}.mw .mw-help{position:sticky;top:104px}.mw #mw-image-name{display:block}.mw .mw-config{margin-block:16px}.mw .mw-status{white-space:normal}
@media(max-width:1000px){.mw-grid{grid-template-columns:minmax(0,1fr)}.mw .mw-help{position:static}}
[data-mw-page="dub"] .ui-section{min-width:0}[data-mw-page="dub"] input,[data-mw-page="dub"] select,[data-mw-page="dub"] textarea,[data-mw-page="dub"] button{font-size:1rem;min-height:44px}[data-mw-page="dub"] label{min-width:0}[data-mw-page="dub"] .mw-pair{align-items:start;margin-block:12px}[data-mw-page="dub"] audio{display:block;max-width:100%}
@media(max-width:600px){.mw-pair,.mw #mw-parameters{grid-template-columns:minmax(0,1fr)}.mw-row{align-items:stretch}.mw-row>select{flex-basis:100%}}
.mw-dub-layout{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:24px;align-items:start}
.mw-dub-script textarea{min-height:20rem;resize:vertical}
.mw-dub-counter{display:block;text-align:right}
.mw-dub-settings>*+*{margin-block-start:16px}
.mw-dub-speed{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-block-start:4px}
[data-mw-page="dub"] details:not([open])>:not(summary){display:none!important}
.mw-dub-settings summary,.mw-dub-history summary{cursor:pointer;min-height:44px;align-content:center}
.mw-dub-voice-list{list-style:none;padding:0;margin:0;max-height:21rem;overflow:auto}
.mw-dub-voice-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-block:8px}
.mw-dub-voice-row span{overflow-wrap:anywhere}.mw-dub-voice-row small{display:block}
.mw-dub-voice-actions{display:flex;gap:8px;flex-wrap:wrap}
.mw-dub-bottom{margin-block-start:16px}.mw-dub-bottom .ui-action-bar{margin-block-end:8px}
.mw-dub-result{margin-block-start:16px}.mw-dub-result h2{margin-block-end:8px}
@media(max-width:860px){.mw-dub-layout{grid-template-columns:minmax(0,1fr);gap:12px}.mw-dub-script textarea{min-height:12rem}}
@media(max-width:600px){.mw-dub-bottom .primary-action{max-width:100%;width:100%}}
</style><div class="mw-head ui-toolbar"><div><h1>影音工作台</h1></div>${projects.length===1
    ? `<div class="ui-project-field"><span>所属项目</span> <strong>${escape(projects[0]==='jinhu-smart-park'?'金湖智慧园区':projects[0])}</strong><input type="hidden" id="mw-project" value="${escape(projects[0])}"></div>`
    : `<label class="ui-project-field">所属项目<select id="mw-project">${projects.map(p=>`<option value="${escape(p)}">${escape(p==='jinhu-smart-park'?'金湖智慧园区':p)}</option>`).join('')}</select></label>`}<span class="mw-status ui-status" id="mw-device">正在连接设备…</span></div><div id="mw-message" class="ui-note" role="status" aria-live="polite"></div><div class="mw-tabs ui-tabs"><button type="button" class="active" data-mw-tab="dub">自动配音</button><button type="button" data-mw-tab="voice">声音克隆</button><button type="button" data-mw-tab="video">视频生成</button><button type="button" data-mw-tab="transcribe">转写与字幕</button><button type="button" data-mw-tab="music">配乐生成</button><button type="button" data-mw-tab="library">音色与作品</button></div>
<div data-mw-page="dub">
  <form id="mw-dub-form">
    <div class="mw-dub-layout">
      <section class="ui-section mw-dub-script" aria-label="配音文案">
        <label for="mw-dub-text">配音文案</label>
        <textarea id="mw-dub-text" rows="9" maxlength="2000" required aria-describedby="mw-dub-count" placeholder="输入或粘贴要朗读的文案"></textarea>
        <small id="mw-dub-count" class="ui-note mw-dub-counter">0 / 2000 字</small>
      </section>
      <section class="ui-section mw-dub-settings" aria-label="配音设置">
        <div class="ui-field">
          <span>音色</span>
          <input type="hidden" id="mw-dub-voice">
          <details id="mw-dub-voice-picker">
            <summary id="mw-dub-voices">选择音色</summary>
            <label for="mw-dub-filter">筛选音色</label>
            <select id="mw-dub-filter">
              <option value="recommended">常用</option><option value="mine">我的音色</option>
              <option value="corporate">企业宣传</option><option value="documentary">纪录片</option>
              <option value="training">课程讲解</option><option value="event">活动播报</option>
              <option value="park">园区预设</option><option value="mandarin">普通话</option>
              <option value="all">全部音色</option>
            </select>
            <p id="mw-dub-sample-name" class="ui-note" role="status" hidden></p>
            <audio id="mw-dub-sample" aria-label="音色样片" controls preload="none" hidden></audio>
            <ul id="mw-dub-voice-list" class="mw-dub-voice-list ui-record-list" aria-label="音色列表"></ul>
            <button id="mw-dub-design" type="button">用文字设计音色</button>
          </details>
          <div id="mw-dub-description" hidden>
            <label for="mw-dub-description-input">音色描述</label>
            <input id="mw-dub-description-input" maxlength="100" placeholder="例如：清晰沉稳的中年女声，普通话">
            <button id="mw-dub-preview" type="button" disabled>生成试听</button>
            <p id="mw-dub-sample-status" role="status" hidden></p>
            <audio id="mw-dub-design-audio" aria-label="设计音色试听" controls preload="none" hidden></audio>
          </div>
        </div>
        <div>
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
        <details>
          <summary>更多设置</summary>
          <label id="mw-dub-style-field">语气提示<input id="mw-dub-style" maxlength="100" placeholder="例如：温暖、沉稳、节奏明快"></label>
          <label>精确语速<select id="mw-dub-speed"><option value=".75">0.75 倍</option><option value=".9">0.9 倍</option><option value="1" selected>1 倍</option><option value="1.1">1.1 倍</option><option value="1.25">1.25 倍</option></select></label>
          <label>人声音量<select id="mw-dub-level"><option value="-12">降低 12 dB</option><option value="-6">降低 6 dB</option><option value="-3">降低 3 dB</option><option value="0" selected>默认</option><option value="3">提高 3 dB</option><option value="6">提高 6 dB</option></select></label>
          <label id="mw-dub-music-level-field" hidden>背景音乐音量<select id="mw-dub-music-level"><option value="-30">轻 · −30 dB</option><option value="-24">较轻 · −24 dB</option><option value="-18" selected>适中 · −18 dB</option><option value="-12">较响 · −12 dB</option><option value="-6">响 · −6 dB</option></select></label>
        </details>
      </section>
    </div>
    <div class="mw-dub-bottom">
      <div class="ui-action-bar"><button id="mw-dub-generate" class="primary-action" type="submit" disabled>生成配音</button><p id="mw-dub-availability" role="status" hidden></p></div>
      <section id="mw-dub-current" class="ui-section mw-dub-result" aria-labelledby="mw-dub-current-label" hidden>
        <h2 id="mw-dub-current-label">本次配音</h2>
        <p id="mw-dub-current-status" role="status"></p>
        <div id="mw-dub-current-output"></div>
      </section>
    </div>
  </form>
  <details id="mw-dub-history" class="mw-dub-history" hidden>
    <summary>最近作品</summary>
    <div id="mw-dub-results"></div>
  </details>
</div>
<div data-mw-page="voice" hidden><div class="mw-grid"><div><div class="mw-box ui-section"><h2>1　准备参考音色</h2><div class="ui-field" id="mw-presets" hidden><label for="mw-preset">本机预设音色</label><div class="mw-row"><select id="mw-preset"><option value="">请选择音色</option></select><button id="mw-import-preset" type="button">保存到我的音色</button></div></div><div class="mw-drop ui-upload"><b>上传带配乐的录音，或直接上传视频</b><p>MP3、WAV、M4A、FLAC、MP4、MOV 等 · 音频最大 20MB，视频最大 100MB</p><label class="mw-file ui-file"><span>选择音频或视频</span><input id="mw-source" type="file" aria-describedby="mw-source-name" aria-label="选择参考音频或视频" accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,.aiff,.aif,.mp4,.mov,.webm,.mkv,.m4v"></label><span id="mw-source-name" class="ui-file-name">未选择文件</span><button id="mw-separate" type="button">上传并提取人声</button></div><div id="mw-preparation-results"></div><div id="mw-reference" hidden><p>试听人声，选择 3–30 秒连续片段后保存。</p><audio id="mw-reference-audio" controls preload="none"></audio><div class="mw-pair"><label>开始（秒）<input id="mw-start" type="number" value="0" min="0" step="0.1"></label><label>结束（秒）<input id="mw-end" type="number" value="10" min="3" step="0.1"></label></div><label>音色名称<input id="mw-profile-name" maxlength="40" placeholder="为这份声音起个名字"></label><button id="mw-save-profile" type="button">保存为参考音色</button></div><div class="ui-field"><label for="mw-profile">参考音色</label><div class="mw-row"><select id="mw-profile"><option value="">请先上传并保存音色</option></select><button id="mw-preview" type="button">试听音色</button></div></div><audio id="mw-profile-audio" controls preload="none" hidden></audio><p id="mw-profile-meta"></p><h2 style="margin-top:25px">2　输入配音文案</h2><label>配音正文<textarea id="mw-text" maxlength="2000" placeholder="输入希望朗读的文字，长稿可按段生成。"></textarea></label><label>语气提示<input id="mw-style" maxlength="200" placeholder="例如：稳重、清晰、自然"></label><label>生成版本<select id="mw-pair"><option value="pair">一次生成 A、B 两版，试听对比</option><option value="single">生成一版</option></select></label><p id="mw-preference" class="mw-tip ui-note" hidden></p><details><summary>高级参数</summary><p>参数来自执行设备上的实际模型接口。设备未同步时无法提交。</p><div id="mw-parameters"></div><button type="button" id="mw-reset">恢复默认参数</button></details><div class="mw-actions ui-action-bar"><small>两版设置相同、种子不同；按资源情况顺序执行。</small><button id="mw-voice" type="button" class="primary-action">生成试听</button></div></div><h2>试听对比</h2><div id="mw-voice-results"></div></div><details class="mw-help"><summary>使用帮助</summary><div class="mw-box ui-section"><h2>一次完成声音准备</h2><p>01　上传音频或视频<br>02　提取并试听干净人声<br>03　选段、命名、保存音色<br>04　生成 A / B，选用后沿用参数</p><div class="mw-tip ui-note">素材与参数归属当前用户和项目。切换项目后分别管理。</div></div><div class="mw-box ui-section"><h2>本机模型执行</h2><p>设备离线时不可提交；进行中的任务由受管执行器处理。生成进度和耗时将在结果中显示。</p><p>声音：VoxCPM2<br>人声提取：Demucs<br>视频：H3 / ComfyUI<br>转写：MLX Whisper<br>配乐：ACE-Step</p></div></details></div></div>
<div data-mw-page="video" hidden><div class="mw-box ui-section"><h2>创建视频</h2><div class="mw-pair"><label>生成方式<select id="mw-video-mode"><option value="text">文生视频</option><option value="image">图生视频</option></select></label><div id="mw-image-field" hidden><label for="mw-image">参考图片</label><label class="mw-file ui-file"><span>选择参考图片</span><input id="mw-image" type="file" aria-describedby="mw-image-name" aria-label="选择参考图片" accept=".jpg,.jpeg,.png,.webp"></label><small id="mw-image-name">未选择图片</small></div></div><label>镜头描述<textarea id="mw-prompt" maxlength="12000" placeholder="填写主体、动作与运镜需求"></textarea></label><label>声音描述<input id="mw-sound" maxlength="2000" placeholder="例如：环境声、对白、音乐要求"></label><div class="mw-pair"><label>分辨率<select id="mw-size"><option value="1024x576">横屏 · 1024 × 576</option><option value="608x352">横屏 · 608 × 352</option><option value="576x1024">竖屏 · 576 × 1024</option></select></label><label>时长<select id="mw-frames"><option value="56">约 2.3 秒 · 56 帧</option><option value="124" selected>约 5.2 秒 · 124 帧</option><option value="243">约 10.1 秒 · 243 帧</option></select></label><label>随机种子（-1 表示随机）<input id="mw-seed" type="number" min="-1" max="4294967295" value="-1"></label></div><p class="mw-config ui-note">H3 · 24 fps · 保留生成音轨</p><button id="mw-video" type="button" class="primary-action">生成视频</button></div><div id="mw-video-results"></div></div>
<div data-mw-page="transcribe" hidden><div class="mw-box ui-section"><h2>把录音变成文字与字幕</h2><p>上传清晰的人声录音，生成中文文字、词级时间戳与 SRT 字幕。原始录音独立保存。</p><label class="mw-file ui-file"><span>选择音频文件</span><input id="mw-transcript-source" type="file" aria-label="选择待转写音频" accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,.aiff,.aif"></label><p id="mw-transcript-file">尚未选择音频 · 最大 20MB</p><button id="mw-transcribe" type="button" class="primary-action">开始转写</button></div><div id="mw-transcribe-results" aria-live="polite"></div></div>
<div data-mw-page="music" hidden><div class="mw-box ui-section"><h2>为作品创作配乐</h2><p>描述风格、乐器、情绪与节奏，使用本机模型生成独立的纯音乐。</p><label>配乐描述<textarea id="mw-music-caption" maxlength="2000" placeholder="例如：温暖舒缓的钢琴与弦乐，节奏平稳，无人声"></textarea></label><label>时长（秒）<input id="mw-music-seconds" type="number" min="10" max="240" step="1" value="30"></label><p class="ui-note">10–240 秒，生成后可试听和下载。</p><button id="mw-music" type="button" class="primary-action">生成配乐</button></div><div id="mw-music-results" aria-live="polite"></div></div>
<div data-mw-page="library" hidden><div class="mw-box ui-section"><h2>我的参考音色</h2><div id="mw-library"></div></div><div class="mw-box ui-section"><h2>当前项目生成记录</h2><div id="mw-history"></div></div></div></section><script type="module" src="/assets/media-workbench.js"></script>`;
}
