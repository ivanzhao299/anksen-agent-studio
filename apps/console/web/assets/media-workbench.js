const $=id=>document.getElementById('mw-'+id), base='/api/media-workbench';
let snapshot=null,profiles=[],reference=null,pending=false,loadedPreset='',catalogStamp='';
const linkedProject=new URL(location.href).searchParams.get('project');if([...$('project').options].some(o=>o.value===linkedProject))$('project').value=linkedProject;
const message=(text,error=false)=>{ $('message').textContent=text;$('message').classList.toggle('error',error); };
const api=async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(base+path,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw new Error(d.reason??d.status??'请求失败');return d;};
const project=()=>encodeURIComponent($('project').value),endpoint=path=>'/projects/'+project()+path;
const statusText=s=>({QUEUED:'排队中',LEASED:'生成中',SUCCEEDED:'已完成',FAILED:'失败'}[s]??s);
const operationText=s=>({separate:'人声提取',profile:'参考音色',voice:'配音生成',dub:'自动配音',video:'视频生成',transcribe:'转写与字幕',music:'配乐生成'}[s]??s);
const timeText=s=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const media=id=>base+endpoint('/artifacts/'+encodeURIComponent(id));
function guard(fn){return async event=>{if(pending)return;pending=true;const trigger=event?.currentTarget;trigger?.setAttribute('aria-busy','true');$('project').disabled=true;try{await fn();}catch(e){message(e.message,true);}finally{pending=false;trigger?.removeAttribute('aria-busy');$('project').disabled=false;}};}
async function upload(file){if(!file)throw new Error('请先选择文件');const bytes=await file.arrayBuffer(),sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');let u=await api(endpoint('/uploads'),{name:file.name,size:file.size,sha256});for(let n=0;n<u.chunk_count;n++){message(`正在上传 ${file.name}：${n+1}/${u.chunk_count}`);const r=await fetch(base+endpoint(`/uploads/${u.upload_id}/chunks/${n}`),{method:'PUT',body:file.slice(n*u.chunk_size,(n+1)*u.chunk_size)});if(!r.ok)throw new Error('分片上传失败，请重新上传');}return api(endpoint(`/uploads/${u.upload_id}/complete`),{});}
async function submit(input){const key=crypto.randomUUID();const item=await api(endpoint('/runs'),{...input,requestId:key});message('任务已受理，生成状态将自动刷新。');await refresh();return item;}
function parameterFields(){const old=readParams();const fields=snapshot.catalog?.fields??[];$('parameters').replaceChildren();for(const f of fields){let label=document.createElement('label');label.textContent=f.label;let input;if(['select','profile','lora'].includes(f.kind)){input=document.createElement('select');let opts=f.kind==='profile'?[['','不使用'],...profiles.map(p=>[p.taskId,p.name])]:f.kind==='lora'?[['','不使用LoRA'],...(snapshot.catalog?.loras??[]).map(x=>[x,x])]:(f.options??[]);for(const [value,text] of opts){let o=document.createElement('option');o.value=value;o.textContent=text;input.append(o);}}else{input=document.createElement(f.kind==='textarea'?'textarea':'input');if(input.tagName==='INPUT')input.type=f.kind==='boolean'?'checkbox':f.kind==='text'?'text':'number';if(f.minimum!==undefined)input.min=f.minimum;if(f.maximum!==undefined)input.max=f.maximum;if(f.step!==undefined)input.step=f.step;}input.dataset.parameter=f.key;input.dataset.kind=f.kind;input.disabled=Boolean(f.disabled);if(input.type==='checkbox')input.checked=old[f.key]??f.default;else input.value=old[f.key]??f.default??'';label.append(input);if(f.hint||f.unavailable_reason){let s=document.createElement('small');s.textContent=f.unavailable_reason??f.hint;label.append(s);}$('parameters').append(label);}}
function readParams(){return Object.fromEntries([...document.querySelectorAll('[data-parameter]')].map(e=>[e.dataset.parameter,e.type==='checkbox'?e.checked:e.type==='number'?Number(e.value):e.value]));}
function applyParams(p){for(const e of document.querySelectorAll('[data-parameter]')){if(!(e.dataset.parameter in p))continue;if(e.type==='checkbox')e.checked=p[e.dataset.parameter];else e.value=p[e.dataset.parameter];}}
function applyPreset(){const p=snapshot.preference;if(!p||loadedPreset===p.selectedAt)return;loadedPreset=p.selectedAt;applyParams(p.parameters);$('profile').value=p.profileId;$('style').value=p.style??'';$('preference').hidden=false;$('preference').textContent=`已沿用 ${p.variant} 版参数与实际种子；可继续调整。`;}
function previewProfile(){const p=profiles.find(x=>x.taskId===$('profile').value);if(!p?.result?.previewBlobId)throw new Error('请先保存参考音色');$('profile-audio').src=media(p.result.previewBlobId);$('profile-audio').hidden=false;$('profile-meta').textContent=`${p.name} · 参考片段 ${p.result.referenceSeconds??'—'} 秒`;$('profile-audio').play().catch(()=>{});}
function resultHtml(item){
 const r=item.result;let body=`<div class="mw-row"><b>${esc(item.name||operationText(item.operation))}</b><small>${esc(item.stage||statusText(item.status))}${r?.partial?' · 部分候选失败':''} · ${esc(timeText(item.createdAt))}</small></div>`;
 if(item.error)body+=`<p class="error">${esc(item.error)}</p>`;
 if(r?.variants)body+=`<div class="mw-pair">${[...r.variants,...(r.failedVariants??[])].sort((a,b)=>a.variant.localeCompare(b.variant)).map(v=>v.status==='FAILED'?`<div class="ui-result mw-result"><b>${esc(v.variant)} 版本 · 失败</b><p class="error">${esc(v.error)}</p><small>成功版本仍可试听和选用。</small></div>`:`<div class="ui-result mw-result ${snapshot.preference?.taskId===item.taskId&&snapshot.preference.variant===v.variant?'selected':''}"><b>${esc(v.variant)} 版本</b><audio controls preload="none" src="${media(v.blobId)}"></audio><p><small>种子 ${esc(v.parameters.seed)} · 音频 ${esc(v.duration)} 秒 · 耗时 ${esc(v.elapsed)} 秒</small></p><button type="button" data-select="${esc(item.taskId)}" data-variant="${esc(v.variant)}">选用 ${esc(v.variant)}</button> <a href="${media(v.blobId)}" download>下载</a></div>`).join('')}</div>`;
 if(item.operation==='separate'&&r?.blobId){const original=item.assets?.[0],tag=['.mp4','.mov','.webm','.mkv','.m4v'].includes(original?.extension)?'video':'audio';body+=`<div class="mw-pair">${original?`<div><small>原始素材</small><${tag} controls preload="none" style="max-height:260px" src="${media(original.id)}"></${tag}><a href="${media(original.id)}" download>下载原始素材</a></div>`:''}<div><small>提取人声</small><audio controls preload="none" src="${media(r.blobId)}"></audio><a href="${media(r.blobId)}" download>下载人声</a></div></div><button data-reference="${esc(item.taskId)}" type="button">使用这份人声保存音色</button>`;}
 if(item.operation==='video'&&r?.blobId)body+=`<video controls preload="none" src="${media(r.blobId)}"></video><p>${esc(r.width)} × ${esc(r.height)} · ${esc(r.duration)}秒 · 音轨 ${r.hasAudio?'有':'无'} · 耗时 ${esc(r.elapsed)}秒</p><a href="${media(r.blobId)}" download>下载原片</a>`;
 if(item.operation==='transcribe'&&r?.jsonBlobId)body+=`<p class="mw-transcript">${esc(r.text)}</p><p><small>${esc(r.wordCount)} 个带时间戳的词</small></p><div class="mw-downloads"><a href="${media(r.srtBlobId)}" download="subtitles.srt">下载 SRT 字幕</a><a href="${media(r.jsonBlobId)}" download="transcript.json">下载词级时间戳 JSON</a></div>`;
 if(item.operation==='dub'&&r?.blobId){
   const audio=(label,id,name)=>`<div><b>${label}</b><audio aria-label="${label}" controls preload="none" src="${media(id)}"></audio><a href="${media(id)}" download="${name}">下载${label} WAV</a></div>`;
   body+=`<p>${r.duration.toFixed(1)} 秒</p><div class="mw-pair">${audio('纯人声',r.blobId,'narration.wav')}${r.mixedBlobId?audio('配乐版',r.mixedBlobId,'narration-with-music.wav'):''}</div>`;
 }
 if(item.operation==='music'&&r?.blobId)body+=`<audio controls preload="none" src="${media(r.blobId)}"></audio><p>${esc(r.duration)} 秒 · ${esc(r.caption)}</p><a href="${media(r.blobId)}" download="music.wav">下载配乐 WAV</a>`;
 return `<div class="ui-result mw-result">${body}</div>`;
}
function renderResults(){const items=snapshot.items.slice().reverse();$('dub-results').innerHTML=items.filter(x=>x.operation==='dub'&&!x.preview).map(resultHtml).join('')||'<p>生成后，可在这里试听和下载。</p>';$('preparation-results').innerHTML=items.filter(x=>['separate','profile'].includes(x.operation)).map(resultHtml).join('');$('voice-results').innerHTML=items.filter(x=>x.operation==='voice').map(resultHtml).join('')||'<p>还没有生成结果。生成后可在这里试听与选用。</p>';$('video-results').innerHTML=items.filter(x=>x.operation==='video').map(resultHtml).join('');$('transcribe-results').innerHTML=items.filter(x=>x.operation==='transcribe').map(resultHtml).join('')||'<p>转写完成后，文字和字幕下载会显示在这里。</p>';$('music-results').innerHTML=items.filter(x=>x.operation==='music').map(resultHtml).join('')||'<p>配乐完成后，可在这里试听和下载。</p>';$('history').innerHTML=items.filter(x=>!x.preview).map(resultHtml).join('')||'<p>当前项目还没有生成记录。</p>';$('library').innerHTML=profiles.map(p=>`<div class="ui-result mw-result"><b>${esc(p.name)}</b><p>参考人声 · ${esc(p.result.referenceSeconds)}秒</p><audio controls preload="none" src="${media(p.result.previewBlobId)}"></audio></div>`).join('')||'<p>可从本机预设保存音色，也可上传素材创建多个音色。</p>';document.querySelectorAll('[data-select]').forEach(b=>b.onclick=guard(async()=>{await api(endpoint('/runs/'+b.dataset.select+'/select'),{variant:b.dataset.variant});loadedPreset='';await refresh(true);message('已保存该版实际参数；后续生成可直接沿用。');}));document.querySelectorAll('[data-reference]').forEach(b=>b.onclick=()=>{const row=snapshot.items.find(x=>x.taskId===b.dataset.reference);reference=row.result.blobId;$('reference').hidden=false;$('reference-audio').src=media(reference);$('end').value=Math.min(10,row.result.duration??10);document.querySelector('[data-mw-tab="voice"]').click();$('reference').scrollIntoView({behavior:'smooth'});});}
$('import-preset').onclick=guard(async()=>{const presetId=$('preset').value;if(!presetId)throw new Error('请选择要保存的本机音色');await submit({operation:'profile',presetId});});
let signature='';async function refresh(force=false){if(!$('project').value){message('当前账号没有已开放的项目。',true);return;}const requestedProject=$('project').value;const d=await api(endpoint('/state'));if(requestedProject!==$('project').value)return;snapshot=d;const presets=d.catalog?.presets??[];$('presets').hidden=!presets.length;const chosen=$('preset').value;$('preset').replaceChildren(...presets.map(p=>new Option(p.name,p.id)));if(presets.some(p=>p.id===chosen))$('preset').value=chosen;const device=d.device;$('device').textContent=device.online?(device.busy?'执行设备忙碌':'执行设备在线'):'执行设备离线';for(const x of ['import-preset','separate','save-profile','voice','video'])$(x).disabled=!device.online||!d.catalog;for(const x of ['transcribe','music']){$(x).disabled=!device.online||!d.catalog?.operations?.includes(x);$(x).title=$(x).disabled?'执行设备离线或尚未接入此能力':'';}const nextProfiles=d.items.filter(x=>x.operation==='profile'&&x.status==='SUCCEEDED'&&x.result?.previewBlobId);const changed=JSON.stringify(nextProfiles)!==JSON.stringify(profiles);profiles=nextProfiles;if(changed||force){const current=$('profile').value;$('profile').replaceChildren(...[new Option('请选择参考音色',''),...profiles.map(x=>new Option(x.name,x.taskId))]);$('profile').value=current;if(!$('profile').value&&profiles.length)$('profile').value=profiles[0].taskId;}if(d.catalog?.updatedAt!==catalogStamp||changed||force){catalogStamp=d.catalog?.updatedAt??'';parameterFields();}applyPreset();const key=JSON.stringify([d.items,d.preference,d.permissions]);if(key!==signature||force){signature=key;renderResults();}updateDub(d);applyPermissions();}
$('separate').onclick=guard(async()=>{const b=await upload($('source').files[0]);await submit({operation:'separate',blobId:b.id,name:$('source').files[0].name});});$('save-profile').onclick=guard(async()=>{if(!reference)throw new Error('请先完成并选择提取人声');await submit({operation:'profile',blobId:reference,name:$('profile-name').value,start:Number($('start').value),end:Number($('end').value)});});$('preview').onclick=guard(previewProfile);$('voice').onclick=guard(async()=>{if(!snapshot.catalog)throw new Error('执行设备尚未同步模型参数');await submit({operation:'voice',text:$('text').value,style:$('style').value,profileId:$('profile').value,pair:$('pair').value==='pair',parameters:readParams(),title:'配音试听'});});$('video').onclick=guard(async()=>{const mode=$('video-mode').value,blob=mode==='image'?await upload($('image').files[0]):null;await submit({operation:'video',mode,prompt:$('prompt').value,sound:$('sound').value,size:$('size').value,frames:Number($('frames').value),seed:Number($('seed').value),blobId:blob?.id,title:'视频镜头'});});$('reset').onclick=()=>{applyParams(Object.fromEntries((snapshot.catalog?.fields??[]).map(f=>[f.key,f.default])));message('已恢复设备提供的默认参数。');};$('project').onchange=guard(async()=>{const url=new URL(location.href);url.searchParams.set('project',$('project').value);history.replaceState(null,'',url);snapshot=null;profiles=[];reference=null;resetDub();loadedPreset='';signature='';catalogStamp='';$('parameters').replaceChildren();$('style').value='';$('reference').hidden=true;$('profile-audio').hidden=true;$('preference').hidden=true;await refresh(true);});document.querySelectorAll('[data-mw-tab]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-mw-tab]').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('[data-mw-page]').forEach(x=>x.hidden=x.dataset.mwPage!==b.dataset.mwTab);});refresh().catch(e=>message(e.message,true));setInterval(()=>{if(!pending)refresh().catch(e=>message(e.message,true));},5000);

$('transcript-source').onchange=()=>{$('transcript-file').textContent=$('transcript-source').files[0]?.name??'尚未选择音频 · 最大 20MB';};
$('transcribe').onclick=guard(async()=>{const file=$('transcript-source').files[0];if(!file)throw new Error('请先选择待转写的音频');if(file.size>20*1024**2)throw new Error('音频最大支持 20MB');const blob=await upload(file);await submit({operation:'transcribe',blobId:blob.id,title:file.name});});
$('music').onclick=guard(async()=>{const caption=$('music-caption').value.trim(),seconds=Number($('music-seconds').value);if(!caption)throw new Error('请先描述配乐风格与情绪');if(!Number.isInteger(seconds)||seconds<10||seconds>240)throw new Error('请填写 10–240 之间的整数秒数');await submit({operation:'music',caption,seconds,title:'配乐'});});
const tabs=[...document.querySelectorAll('[data-mw-tab]')];document.querySelector('.mw-tabs').setAttribute('role','tablist');document.querySelector('.mw-tabs').setAttribute('aria-label','影音创作功能');
for(const button of tabs){const name=button.dataset.mwTab,panel=document.querySelector('[data-mw-page="'+name+'"]');button.id='mw-tab-'+name;button.setAttribute('role','tab');button.setAttribute('aria-controls','mw-panel-'+name);panel.id='mw-panel-'+name;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',button.id);const click=button.onclick;button.onclick=()=>{click();for(const tab of tabs){const active=tab===button;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}};button.onkeydown=event=>{const visibleTabs=tabs.filter(t=>!t.hidden),i=visibleTabs.indexOf(button),next=event.key==='ArrowRight'?(i+1)%visibleTabs.length:event.key==='ArrowLeft'?(i+visibleTabs.length-1)%visibleTabs.length:event.key==='Home'?0:event.key==='End'?visibleTabs.length-1:null;if(next!==null){event.preventDefault();visibleTabs[next].click();visibleTabs[next].focus();}};}tabs[0].click();

function updateVideoMode(){const image=$('video-mode').value==='image';$('image-field').hidden=!image;$('image').disabled=!image;$('image').required=image;}
$('video-mode').addEventListener('change',updateVideoMode);updateVideoMode();
for(const [input,label,empty] of [['source','source-name','未选择文件'],['image','image-name','未选择图片']])$(input).addEventListener('change',()=>{$(label).textContent=$(input).files[0]?.name??empty;});

function applyPermissions(){
 const permissions=new Set(snapshot?.permissions??[]),allowed=id=>permissions.has(id);
 const operations={'import-preset':'media.voice.generate',separate:'media.voice.generate','save-profile':'media.voice.generate',voice:'media.voice.generate',video:'media.video.generate',transcribe:'media.transcribe.generate',music:'media.music.generate'};
 for(const [id,cap] of Object.entries(operations)){const button=$(id);button.hidden=!allowed(cap);if(['separate','transcribe'].includes(id)&&!allowed('media.upload'))button.disabled=true;}
 for(const id of ['source','image','transcript-source'])$(id).disabled=!allowed('media.upload');
 document.querySelectorAll('[data-select],[data-reference]').forEach(b=>b.hidden=!allowed('media.voice.generate'));
 document.querySelectorAll('.mw a[download],.mw audio,.mw video').forEach(e=>{if(!['mw-dub-sample','mw-dub-music-audio'].includes(e.id))e.hidden=!allowed('media.download');if(!allowed('media.download')&&e.hasAttribute('src'))e.removeAttribute('src');});
 const caps={dub:'media.voice.generate',voice:'media.voice.generate',video:'media.video.generate',transcribe:'media.transcribe.generate',music:'media.music.generate'};
 for(const b of document.querySelectorAll('[data-mw-tab]'))b.hidden=b.dataset.mwTab!=='library'&&!allowed(caps[b.dataset.mwTab]);
 const active=document.querySelector('[data-mw-tab].active');if(active?.hidden)document.querySelector('[data-mw-tab]:not([hidden])')?.click();
}

let dubOptions='',dubPreviewTask=null;
function setDubAudio(id,blobId){
  const audio=$(id),src=blobId?media(blobId):'';
  if(src!==(audio.getAttribute('src')??'')){
    audio.pause();
    if(src)audio.setAttribute('src',src);
    else audio.removeAttribute('src');
    audio.load();
  }
  audio.hidden=!src;
}
function resetDub(){
  dubOptions='';dubPreviewTask=null;
  $('dub-voice').replaceChildren();$('dub-music').value='';
  setDubAudio('dub-sample');setDubAudio('dub-music-audio');
  $('dub-sample-status').hidden=true;
}
function dubVoice(){const [voiceKind,voiceId]=$('dub-voice').value.split(':');return {voiceKind,voiceId};}
function updateDubDescription(){
  const custom=dubVoice().voiceKind==='custom',field=$('dub-style');
  $('dub-style-label').textContent=custom?'音色描述':'语气提示';
  field.required=custom;
  field.placeholder=custom?'例如：中年女声，中低音，明亮清晰的普通话':'例如：温暖、沉稳、节奏明快';
}
function dubPreviewStatus(){
  const current=dubVoice(),permissions=snapshot.permissions??[];
  const direct=current.voiceKind==='profile'?profiles.find(x=>x.taskId===current.voiceId)?.result?.previewBlobId:null;
  const rows=snapshot.items.filter(x=>x.operation==='dub'&&x.preview&&x.voiceId===current.voiceId&&x.voiceKind===current.voiceKind);
  const custom=current.voiceKind==='custom';
  const item=rows.find(x=>x.taskId===dubPreviewTask)??(custom?null:rows.findLast(x=>x.status==='SUCCEEDED'));
  const canListen=permissions.includes('media.download');
  const blobId=canListen?(direct??item?.result?.blobId):null;
  const status=$('dub-sample-status');
  status.hidden=!canListen||!item||item.status==='SUCCEEDED';
  status.textContent=item?.status==='FAILED'?'试听生成失败，可再次尝试。':item?'正在准备试听…':'';
  $('dub-preview').disabled=!canListen||!current.voiceId||(custom&&!$('dub-style').value.trim())||Boolean(item&&['QUEUED','LEASED'].includes(item.status))||(!blobId&&(!snapshot.device.online||!snapshot.catalog?.operations?.includes('dub')));
  setDubAudio('dub-sample',blobId);
}
function updateDubMusic(){
  const item=snapshot.items.find(x=>x.taskId===$('dub-music').value&&x.operation==='music'&&x.status==='SUCCEEDED');
  $('dub-music-level-field').hidden=!item;
  setDubAudio('dub-music-audio',snapshot.permissions?.includes('media.download')?item?.result?.blobId:null);
}
function updateDub(state){
  const groups=[
    ['合成音色','designed',state.designedVoices??[]],
    ['园区预设','preset',(state.catalog?.presets??[]).filter(p=>!p.source)],
    ['Kokoro 普通话','preset',(state.catalog?.presets??[]).filter(p=>p.source==='kokoro')],
    ['我的音色','profile',profiles.map(p=>({id:p.taskId,name:p.name}))],
    ['音色设计','custom',[{id:'custom',name:'自定义音色描述'}]]
  ];
  const tracks=state.items.filter(x=>x.operation==='music'&&x.status==='SUCCEEDED'&&x.result?.blobId).reverse();
  const key=JSON.stringify([groups,tracks]);
  if(key!==dubOptions){
    dubOptions=key;
    const previousVoice=$('dub-voice').value,previousTrack=$('dub-music').value;
    $('dub-voice').replaceChildren(...groups.filter(([, ,voices])=>voices.length).map(([label,kind,voices])=>{
      const group=document.createElement('optgroup');group.label=label;
      group.append(...voices.map(x=>new Option(x.name,kind+':'+x.id)));
      return group;
    }));
    if([...$('dub-voice').options].some(x=>x.value===previousVoice))$('dub-voice').value=previousVoice;
    $('dub-music').replaceChildren(new Option('无背景音乐',''),...tracks.map(x=>new Option(x.result.caption||x.name||'配乐作品',x.taskId)));
    if(tracks.some(x=>x.taskId===previousTrack))$('dub-music').value=previousTrack;
  }
  const available=state.device.online&&state.catalog?.operations?.includes('dub');
  $('dub-generate').disabled=!available||!$('dub-voice').value;
  $('dub-generate').hidden=!state.permissions?.includes('media.voice.generate');
  $('dub-availability').hidden=Boolean(available);
  $('dub-availability').textContent=state.device.online?'执行设备尚未提供自动配音。':'执行设备离线，暂时无法生成。';
  updateDubDescription();
  dubPreviewStatus();
  updateDubMusic();
}
$('dub-voice').onchange=()=>{dubPreviewTask=null;updateDubDescription();dubPreviewStatus();};
$('dub-style').oninput=()=>{
  if(dubVoice().voiceKind==='custom'){dubPreviewTask=null;dubPreviewStatus();}
};
$('dub-music').onchange=updateDubMusic;
$('dub-preview').onclick=guard(async()=>{
  if($('dub-sample').hasAttribute('src')){await $('dub-sample').play();return;}
  const voice=dubVoice(),style=$('dub-style').value.trim();
  const row=await submit({operation:'dub',...voice,style,preview:true});
  if(voice.voiceKind==='custom'&&style!==$('dub-style').value.trim())return;
  if(dubVoice().voiceKind===voice.voiceKind&&dubVoice().voiceId===voice.voiceId){
    dubPreviewTask=row.taskId;dubPreviewStatus();
  }
});
$('dub-form').onsubmit=event=>{
  event.preventDefault();
  const text=$('dub-text').value.trim();
  if(dubVoice().voiceKind==='custom'&&!$('dub-style').value.trim()){message('请输入音色描述。',true);$('dub-style').focus();return;}
  if(!text){message('请输入配音文案。',true);$('dub-text').focus();return;}
  void guard(async()=>submit({
    operation:'dub',...dubVoice(),text,style:$('dub-style').value,
    speed:Number($('dub-speed').value),voiceDb:Number($('dub-level').value),
    musicTaskId:$('dub-music').value,musicDb:Number($('dub-music-level').value)
  }))(event);
};
