const $=id=>document.getElementById('mw-'+id), base='/api/media-workbench';
let snapshot=null,profiles=[],reference=null,pending=false,loadedPreset='',catalogStamp='';
const linkedProject=new URL(location.href).searchParams.get('project');if([...($('project').options??[])].some(o=>o.value===linkedProject))$('project').value=linkedProject;
const message=(text,error=false)=>{ $('message').textContent=text;$('message').classList.toggle('error',error); };
const api=async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(base+path,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw new Error(d.reason??d.status??'请求失败');return d;};
const project=()=>encodeURIComponent($('project').value),endpoint=path=>'/projects/'+project()+path;
const statusText=s=>({QUEUED:'排队中',LEASED:'生成中',SUCCEEDED:'已完成',FAILED:'失败'}[s]??s);
const operationText=s=>({separate:'人声提取',profile:'参考音色',voice:'配音生成',dub:'自动配音',video:'视频生成',transcribe:'转写与字幕',music:'配乐生成'}[s]??s);
const timeText=s=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const media=id=>base+endpoint('/artifacts/'+encodeURIComponent(id));
// Auditions become ordinary reference profiles, so cloning and dubbing share one voice library.
const savedProfileFor=blobId=>blobId?snapshot?.items.findLast(x=>x.operation==='profile'&&x.assets?.[0]?.id===blobId&&x.status!=='FAILED')??null:null;
const dubReady=()=>Boolean(snapshot?.permissions.includes('media.voice.generate')&&snapshot.catalog?.operations?.includes('dub'));
function saveAudition(blobId,duration,name){
  if(!name)throw new Error('请为音色填写名称。');
  if(!(duration>=3))throw new Error('试听不足 3 秒，无法保存为音色。');
  return submit({operation:'profile',blobId,name,start:0,end:Math.min(30,Math.floor(duration*100)/100)});
}
function guard(fn){return async event=>{if(pending)return;pending=true;const trigger=event?.currentTarget;trigger?.setAttribute('aria-busy','true');$('project').disabled=true;try{await fn();}catch(e){message(e.message,true);}finally{pending=false;trigger?.removeAttribute('aria-busy');$('project').disabled=false;}};}
async function upload(file){if(!file)throw new Error('请先选择文件');const bytes=await file.arrayBuffer(),sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');let u=await api(endpoint('/uploads'),{name:file.name,size:file.size,sha256});for(let n=0;n<u.chunk_count;n++){message(`正在上传 ${file.name}：${n+1}/${u.chunk_count}`);const r=await fetch(base+endpoint(`/uploads/${u.upload_id}/chunks/${n}`),{method:'PUT',body:file.slice(n*u.chunk_size,(n+1)*u.chunk_size)});if(!r.ok)throw new Error('分片上传失败，请重新上传');}return api(endpoint(`/uploads/${u.upload_id}/complete`),{});}
async function submit(input){const key=crypto.randomUUID();const item=await api(endpoint('/runs'),{...input,requestId:key});message('任务已受理，生成状态将自动刷新。');await refresh();return item;}
function parameterFields(){const old=readParams();const fields=snapshot.catalog?.fields??[];$('parameters').replaceChildren();for(const f of fields){let label=document.createElement('label');label.textContent=f.label;let input;if(['select','profile','lora'].includes(f.kind)){input=document.createElement('select');let opts=f.kind==='profile'?[['','不使用'],...profiles.map(p=>[p.taskId,p.name])]:f.kind==='lora'?[['','不使用LoRA'],...(snapshot.catalog?.loras??[]).map(x=>[x,x])]:(f.options??[]);for(const [value,text] of opts){let o=document.createElement('option');o.value=value;o.textContent=text;input.append(o);}}else{input=document.createElement(f.kind==='textarea'?'textarea':'input');if(input.tagName==='INPUT')input.type=f.kind==='boolean'?'checkbox':f.kind==='text'?'text':'number';if(f.minimum!==undefined)input.min=f.minimum;if(f.maximum!==undefined)input.max=f.maximum;if(f.step!==undefined)input.step=f.step;}input.dataset.parameter=f.key;input.dataset.kind=f.kind;input.disabled=Boolean(f.disabled);if(input.tagName==='TEXTAREA'){input.classList.add('ui-text-grow');input.rows=3;label.classList.add('mw-parameter-text');}if(input.type==='checkbox')input.checked=old[f.key]??f.default;else input.value=old[f.key]??f.default??'';label.append(input);if(f.hint||f.unavailable_reason){let s=document.createElement('small');s.textContent=f.unavailable_reason??f.hint;label.append(s);}$('parameters').append(label);}}
function readParams(){return Object.fromEntries([...document.querySelectorAll('[data-parameter]')].map(e=>[e.dataset.parameter,e.type==='checkbox'?e.checked:e.type==='number'?Number(e.value):e.value]));}
function applyParams(p){for(const e of document.querySelectorAll('[data-parameter]')){if(!(e.dataset.parameter in p))continue;if(e.type==='checkbox')e.checked=p[e.dataset.parameter];else e.value=p[e.dataset.parameter];}}
function applyPreset(){const p=snapshot.preference;if(!p||loadedPreset===p.selectedAt)return;loadedPreset=p.selectedAt;applyParams(p.parameters);$('profile').value=p.profileId;$('style').value=p.style??'';$('preference').hidden=false;$('preference').textContent=`已沿用 ${p.variant} 版参数与实际种子；可继续调整。`;}
function previewProfile(){const p=profiles.find(x=>x.taskId===$('profile').value);if(!p?.result?.previewBlobId)throw new Error('请先保存参考音色');$('profile-audio').src=media(p.result.previewBlobId);$('profile-audio').hidden=false;$('profile-meta').textContent=`${p.name} · 参考片段 ${p.result.referenceSeconds??'—'} 秒`;$('profile-audio').play().catch(()=>{});}
function dubAudioHtml(result){
 const audio=(label,id,name)=>`<div><b>${label}</b><audio aria-label="${label}" controls preload="none" src="${media(id)}"></audio><a href="${media(id)}" download="${name}">下载${label} WAV</a></div>`;
 return `<p>${result.duration.toFixed(1)} 秒</p><div class="mw-pair">${audio('纯人声',result.blobId,'narration.wav')}${result.mixedBlobId?audio('配乐版',result.mixedBlobId,'narration-with-music.wav'):''}</div>`;
}
function resultHtml(item){
 const r=item.result;let body=`<div class="mw-results-meta"><b>${esc(item.name||operationText(item.operation))}</b><small>${esc(item.stage||statusText(item.status))}${r?.partial?' · 部分候选失败':''} · ${esc(timeText(item.createdAt))}</small></div>`;
 if(item.error)body+=`<p class="error">${esc(item.error)}</p>`;
 if(r?.variants)body+=`<div class="mw-pair">${[...r.variants,...(r.failedVariants??[])].sort((a,b)=>a.variant.localeCompare(b.variant)).map(v=>v.status==='FAILED'?`<div class="ui-result mw-result"><b>${esc(v.variant)} 版本 · 失败</b><p class="error">${esc(v.error)}</p><small>成功版本仍可试听和选用。</small></div>`:`<div class="ui-result mw-result ${snapshot.preference?.taskId===item.taskId&&snapshot.preference.variant===v.variant?'selected':''}"><b>${esc(v.variant)} 版本</b><audio controls preload="none" src="${media(v.blobId)}"></audio><p><small>种子 ${esc(v.parameters.seed)} · 音频 ${esc(v.duration)} 秒 · 耗时 ${esc(v.elapsed)} 秒</small></p><button type="button" data-select="${esc(item.taskId)}" data-variant="${esc(v.variant)}">选用 ${esc(v.variant)}</button> ${savedProfileFor(v.blobId)?'<small>已保存为音色</small>':`<button type="button" data-keep="${esc(item.taskId)}" data-variant="${esc(v.variant)}">保存为配音音色</button>`} <a href="${media(v.blobId)}" download>下载</a></div>`).join('')}</div>`;
 if(item.operation==='separate'&&r?.blobId){const original=item.assets?.[0],tag=['.mp4','.mov','.webm','.mkv','.m4v'].includes(original?.extension)?'video':'audio';body+=`<div class="mw-pair">${original?`<div><small>原始素材</small><${tag} controls preload="none" style="max-height:260px" src="${media(original.id)}"></${tag}><a href="${media(original.id)}" download>下载原始素材</a></div>`:''}<div><small>提取人声</small><audio controls preload="none" src="${media(r.blobId)}"></audio><a href="${media(r.blobId)}" download>下载人声</a></div></div><button data-reference="${esc(item.taskId)}" type="button">使用这份人声保存音色</button>`;}
 if(item.operation==='profile'&&item.status==='SUCCEEDED'&&r?.previewBlobId&&dubReady())body+=`<button type="button" data-use-voice="${esc(item.taskId)}">用于自动配音</button>`;
 if(item.operation==='video'&&r?.blobId)body+=`<video controls preload="none" src="${media(r.blobId)}"></video><p>${esc(r.width)} × ${esc(r.height)} · ${esc(r.duration)}秒 · 音轨 ${r.hasAudio?'有':'无'} · 耗时 ${esc(r.elapsed)}秒</p><a href="${media(r.blobId)}" download>下载原片</a>`;
 if(item.operation==='transcribe'&&r?.jsonBlobId)body+=`<p><small>${esc(r.wordCount)} 个带时间戳的词</small></p><div class="mw-downloads"><a href="${media(r.srtBlobId)}" download="subtitles.srt">下载 SRT 字幕</a><a href="${media(r.jsonBlobId)}" download="transcript.json">下载词级时间戳 JSON</a></div><p class="mw-result-copy">${esc(r.text)}</p>`;
 if(item.operation==='dub'&&r?.blobId)body+=dubAudioHtml(r);
 if(item.operation==='music'&&r?.blobId)body+=`<audio controls preload="none" src="${media(r.blobId)}"></audio><div class="mw-downloads"><small>${esc(r.duration)} 秒</small><a href="${media(r.blobId)}" download="music.wav">下载配乐 WAV</a></div><p class="mw-result-copy">${esc(r.caption)}</p>`;
 return `<div class="ui-result mw-result">${body}</div>`;
}
function renderResults(){
 const items=snapshot.items.slice().reverse();
 $('preparation-results').innerHTML=items.filter(item=>!item.voiceSource&&!item.draft&&['separate','profile'].includes(item.operation)).map(resultHtml).join('');
 $('voice-results').innerHTML=items.filter(item=>item.operation==='voice').map(resultHtml).join('')||'<p class="ui-note">生成试听后，可在这里播放并比较。</p>';
 $('video-results').innerHTML=items.filter(item=>item.operation==='video').map(resultHtml).join('')||'<p class="ui-note">生成的视频会显示在这里，可播放和下载。</p>';
 $('transcribe-results').innerHTML=items.filter(item=>item.operation==='transcribe').map(resultHtml).join('')||'<p class="ui-note">完成转写后，可在这里查看文字、下载字幕。</p>';
 $('music-results').innerHTML=items.filter(item=>item.operation==='music').map(resultHtml).join('')||'<p class="ui-note">生成配乐后，可在这里试听和下载。</p>';
 $('history').innerHTML=items.filter(item=>!item.preview&&!item.draft&&!item.voiceSource&&['voice','dub','video','transcribe','music'].includes(item.operation)).map(resultHtml).join('')||'<p class="ui-note">当前项目还没有作品。</p>';
 $('library').innerHTML=profiles.map(profile=>{
   const button=snapshot.permissions.includes('media.voice.generate')&&snapshot.catalog?.operations?.includes('dub')
     ?`<button type="button" data-use-voice="${esc(profile.taskId)}">用于自动配音</button>`:'';
   return `<div class="ui-result mw-result"><b>${esc(profile.name)}</b><p class="ui-note">参考片段 · ${esc(Number(profile.result.referenceSeconds).toFixed(2))} 秒</p><audio controls preload="none" src="${media(profile.savedSampleBlobId??profile.result.previewBlobId)}"></audio>${button}</div>`;
 }).join('')||'<p class="ui-note">在声音克隆中制作音色，或保存本机预设。</p>';
 document.querySelectorAll('[data-select]').forEach(button=>button.onclick=guard(async()=>{
   await api(endpoint('/runs/'+button.dataset.select+'/select'),{variant:button.dataset.variant});
   loadedPreset='';
   await refresh(true);
   message('已保存这版参数，下次生成将自动沿用。');
 }));
 document.querySelectorAll('[data-keep]').forEach(button=>button.onclick=()=>{
   const row=snapshot.items.find(item=>item.taskId===button.dataset.keep);
   const v=row?.result?.variants?.find(x=>x.variant===button.dataset.variant);
   if(!v)return;
   const source=profiles.find(p=>p.taskId===row.result.profileId);
   keepTarget={blobId:v.blobId,duration:v.duration};
   $('keep-title').textContent=`${row.name||'配音试听'} · ${v.variant} 版本`;
   $('keep-audio').src=media(v.blobId);
   $('keep-name').value=`${source?.name??'克隆音色'} · ${v.variant}版`.slice(0,40);
   updateKeep();
   $('keep').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'});
   $('keep-name').focus({preventScroll:true});
 });
 document.querySelectorAll('[data-reference]').forEach(button=>button.onclick=()=>{
   const row=snapshot.items.find(item=>item.taskId===button.dataset.reference);
   reference=row.result.blobId;
   $('reference').hidden=false;
   $('reference-audio').src=media(reference);
   $('end').value=Math.min(10,row.result.duration??10);
   document.querySelector('[data-mw-tab="voice"]').click();
   $('reference').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 });
}

$('library').onclick=$('preparation-results').onclick=event=>{
 const button=event.target.closest('[data-use-voice]');
 if(button)useVoiceInDub(button.dataset.useVoice);
};
let keepTarget=null;
function updateKeep(){
  const panel=$('keep');
  panel.hidden=!keepTarget||!snapshot?.permissions.includes('media.voice.generate');
  if(panel.hidden)return;
  const saved=savedProfileFor(keepTarget.blobId);
  const done=saved?.status==='SUCCEEDED';
  $('keep-status').textContent=!saved?'':done?'已保存到我的音色，可以在自动配音中选用。':'正在保存音色…';
  $('keep-name').disabled=Boolean(saved);
  $('keep-save').hidden=Boolean(saved);
  $('keep-save').disabled=!snapshot.device.online;
  $('keep-use').hidden=!done||!dubReady();
}
$('keep-save').onclick=guard(async()=>{
  await saveAudition(keepTarget.blobId,keepTarget.duration,$('keep-name').value.trim());
  updateKeep();
});
$('keep-use').onclick=()=>{const saved=savedProfileFor(keepTarget?.blobId);if(saved)useVoiceInDub(saved.taskId);};
function useVoiceInDub(taskId){
 document.querySelector('[data-mw-tab="dub"]').click();
 selectDubVoice('profile:'+taskId);
 $('dub-text').focus();
}
$('import-preset').onclick=guard(async()=>{const presetId=$('preset').value;if(!presetId)throw new Error('请选择要保存的本机音色');await submit({operation:'profile',presetId});});
let signature='';async function refresh(force=false){if(!$('project').value){message('当前账号没有已开放的项目。',true);return;}const requestedProject=$('project').value;const d=await api(endpoint('/state'));if(requestedProject!==$('project').value)return;snapshot=d;const presets=d.catalog?.presets??[];$('presets').hidden=!presets.length;const chosen=$('preset').value;$('preset').replaceChildren(...presets.map(p=>new Option(p.name,p.id)));if(presets.some(p=>p.id===chosen))$('preset').value=chosen;const device=d.device;$('device').textContent=device.online?(device.busy?'执行设备忙碌':'执行设备在线'):'执行设备离线';for(const x of ['import-preset','separate','save-profile','voice','video'])$(x).disabled=!device.online||!d.catalog;for(const x of ['transcribe','music']){$(x).disabled=!device.online||!d.catalog?.operations?.includes(x);$(x).title=$(x).disabled?'执行设备离线或尚未接入此能力':'';}const nextProfiles=d.items.filter(x=>x.operation==='profile'&&!x.draft&&x.status==='SUCCEEDED'&&x.result?.previewBlobId);const changed=JSON.stringify(nextProfiles)!==JSON.stringify(profiles);profiles=nextProfiles;if(changed||force){const current=$('profile').value;$('profile').replaceChildren(...[new Option('请选择参考音色',''),...profiles.map(x=>new Option(x.name,x.taskId))]);$('profile').value=current;if(!$('profile').value&&profiles.length)$('profile').value=profiles[0].taskId;}if(d.catalog?.updatedAt!==catalogStamp||changed||force){catalogStamp=d.catalog?.updatedAt??'';parameterFields();}applyPreset();const key=JSON.stringify([d.items,d.preference,d.permissions]);if(key!==signature||force){signature=key;renderResults();}updateDub(d);applyPermissions();updateLinkImport(d);updateKeep();}
$('separate').onclick=guard(async()=>{const b=await upload($('source').files[0]);await submit({operation:'separate',blobId:b.id,name:$('source').files[0].name});});$('save-profile').onclick=guard(async()=>{if(!reference)throw new Error('请先完成并选择提取人声');await submit({operation:'profile',blobId:reference,name:$('profile-name').value,start:Number($('start').value),end:Number($('end').value)});message('音色正在保存，完成后会出现在「我的音色」，可直接用于自动配音。');});$('preview').onclick=guard(previewProfile);$('voice').onclick=guard(async()=>{if(!snapshot.catalog)throw new Error('执行设备尚未同步模型参数');await submit({operation:'voice',text:$('text').value,style:$('style').value,profileId:$('profile').value,pair:$('pair').value==='pair',parameters:readParams(),title:'配音试听'});});$('video').onclick=guard(async()=>{const mode=$('video-mode').value,blob=mode==='image'?await upload($('image').files[0]):null;await submit({operation:'video',mode,prompt:$('prompt').value,sound:$('sound').value,size:$('size').value,frames:Number($('frames').value),seed:Number($('seed').value),blobId:blob?.id,title:'视频镜头'});});$('reset').onclick=()=>{applyParams(Object.fromEntries((snapshot.catalog?.fields??[]).map(f=>[f.key,f.default])));message('已恢复设备提供的默认参数。');};$('project').onchange=guard(async()=>{const url=new URL(location.href);url.searchParams.set('project',$('project').value);history.replaceState(null,'',url);snapshot=null;profiles=[];reference=null;keepTarget=null;$('keep').hidden=true;resetDub();resetLinkImport();loadedPreset='';signature='';catalogStamp='';$('parameters').replaceChildren();$('style').value='';$('reference').hidden=true;$('profile-audio').hidden=true;$('preference').hidden=true;await refresh(true);});document.querySelectorAll('[data-mw-tab]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-mw-tab]').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('[data-mw-page]').forEach(x=>x.hidden=x.dataset.mwPage!==b.dataset.mwTab);});refresh().catch(e=>message(e.message,true));setInterval(()=>{if(!pending)refresh().catch(e=>message(e.message,true));},5000);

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
 document.querySelectorAll('[data-select],[data-reference],[data-keep],[data-use-voice]').forEach(b=>b.hidden=!allowed('media.voice.generate'));
 document.querySelectorAll('.mw a[download],.mw audio,.mw video').forEach(e=>{if(!e.id.startsWith('mw-link-')&&!['mw-dub-sample','mw-dub-design-audio','mw-dub-music-audio'].includes(e.id))e.hidden=!allowed('media.download');if(!allowed('media.download')&&e.hasAttribute('src'))e.removeAttribute('src');});
 const caps={dub:'media.voice.generate',voice:'media.voice.generate',video:'media.video.generate',transcribe:'media.transcribe.generate',music:'media.music.generate'};
 for(const b of document.querySelectorAll('[data-mw-tab]'))b.hidden=b.dataset.mwTab!=='library'&&!allowed(caps[b.dataset.mwTab]);
 const active=document.querySelector('[data-mw-tab].active');if(active?.hidden)document.querySelector('[data-mw-tab]:not([hidden])')?.click();
}

const dubUseCases={
  'corporate-female':['corporate','企业宣传','企业介绍、园区导览'],
  'promo-male':['corporate','企业宣传','产品演示、短视频'],
  'documentary-male':['documentary','纪录片旁白','自然与人文解说'],
  'story-female':['documentary','故事旁白','人物故事、温情叙事'],
  'training-male':['training','课程讲解','培训、操作步骤讲解'],
  'event-female':['event','活动开场','开场介绍、现场串词'],
  'announcement-male':['event','通知播报','公告、日程提醒'],
  'customer-female':['other','客服引导','服务指引、常见问题']
};
const dubDesktop=matchMedia('(min-width: 1024px)');
const dubFooter=$('dub-footer'),dubScriptPanel=document.querySelector('.mw-dub-script'),dubParamsPanel=dubFooter.parentElement;
const dubDesktopCategories=[
  ['recommended','常用'],['corporate','企业宣传'],['documentary','纪录片与故事'],
  ['training','课程讲解'],['event','活动与播报'],['other','客服引导'],
  ['park','园区预设'],['mandarin','普通话'],['mine','我的音色'],['all','全部音色']
];
const customDubVoice={key:'custom:custom',name:'用文字设计音色'};
let dubVoices=[],dubVoiceSignature='',dubTrackSignature='',dubResultSignature='',dubHistorySignature='';
let dubDesktopFilter='recommended',dubCategorySignature='',mobilePickerOpen=false,mobileParamsOpen=false;
let dubPreviewTask=null,dubCurrentTask=null,dubCurrentSettings='',dubSubmitting=false;

function setDubAudio(id,src=''){
  const audio=$(id);
  if(src!==(audio.getAttribute('src')??'')){
    audio.pause();
    if(src)audio.setAttribute('src',src);
    else audio.removeAttribute('src');
    audio.load();
  }
  audio.hidden=!src;
}
function resetDub(){
  dubVoices=[];dubVoiceSignature='';dubTrackSignature='';dubResultSignature='';dubHistorySignature='';
  dubPreviewTask=null;dubCurrentTask=null;dubCurrentSettings='';
  $('dub-voice').value='';$('dub-voices').textContent='选择音色';
  mobilePickerOpen=false;$('dub-voice-picker').open=dubDesktop.matches;$('dub-voice-list').replaceChildren();
  dubDesktopFilter='recommended';
  $('dub-filter').value='recommended';$('dub-music').replaceChildren(new Option('无背景音乐',''));
  $('dub-current').hidden=true;$('dub-current-output').replaceChildren();
  $('dub-history').open=false;$('dub-history').hidden=true;$('dub-results').replaceChildren();
  $('dub-sample-name').hidden=true;$('dub-description').hidden=true;
  for(const id of ['dub-sample','dub-design-audio','dub-music-audio'])setDubAudio(id);
}
function dubVoice(){
  const [voiceKind,voiceId]=$('dub-voice').value.split(':');
  return {voiceKind,voiceId};
}
function updateDubSelection(){
  const key=$('dub-voice').value;
  const custom=key===customDubVoice.key;
  const voice=custom?customDubVoice:dubVoices.find(item=>item.key===key);
  $('dub-voices').textContent=voice?.name??'选择音色';
  const chosen=$('dub-chosen');
  const status=voice?'当前音色 · '+voice.name:'';
  if(chosen.textContent!==status)chosen.textContent=status;
  $('dub-description').hidden=!custom;
  $('dub-description-input').required=custom;
  $('dub-style-field').hidden=custom;
}
function matchesDubFilter(voice,filter){
  return filter==='all'||voice.category===filter||(filter==='recommended'&&voice.recommended);
}
function updateDubCategories(){
  const categories=dubDesktopCategories.map(([key,label])=>[key,label,dubVoices.filter(voice=>matchesDubFilter(voice,key)).length]);
  const region=$('dub-categories');
  const signature=JSON.stringify(categories);
  if(signature!==dubCategorySignature){
    const focused=document.activeElement?.dataset.dubCategory;
    dubCategorySignature=signature;
    region.innerHTML=categories.map(([key,label,count])=>
      `<button type="button" data-dub-category="${key}" aria-controls="mw-dub-voice-list">${label}<span class="mw-dub-size">${count}</span></button>`).join('');
    if(focused)region.querySelector(`[data-dub-category="${focused}"]`)?.focus({preventScroll:true});
  }
  for(const button of region.children)button.setAttribute('aria-pressed',String(button.dataset.dubCategory===dubDesktopFilter));
}
function updateDubVoiceList(){
  const desktop=dubDesktop.matches;
  const selected=$('dub-voice').value,filter=desktop?dubDesktopFilter:$('dub-filter').value;
  const permissions=snapshot?.permissions??[];
  const signature=JSON.stringify([dubVoices,selected,filter,permissions,desktop]);
  if(signature===dubVoiceSignature)return;
  dubVoiceSignature=signature;
  if(desktop)updateDubCategories();
  const voices=dubVoices.filter(voice=>matchesDubFilter(voice,filter));
  const focused=document.activeElement;
  const focusKey=desktop&&$('dub-voice-list').contains(focused)?(focused.dataset.dubUse??focused.dataset.dubListen):null;
  const focusSelector=focused?.dataset.dubUse?'data-dub-use':'data-dub-listen';
  const list=$('dub-voice-list'),scrollTop=list.scrollTop;
  list.innerHTML=voices.map(voice=>{
    const name=esc(voice.name),key=esc(voice.key),chosen=selected===voice.key;
    return `<li class="mw-dub-voice-row"><span><strong>${name}</strong><small>${esc(desktop?(voice.desktopHint??voice.hint):voice.hint)}</small></span>
      <div class="mw-dub-voice-actions">
        <button type="button" data-dub-listen="${key}" aria-label="${desktop?'试听':'听样片'}：${name}" ${permissions.includes('media.download')?'':'disabled'}>${desktop?'试听':'听样片'}</button>
        <button type="button" data-dub-use="${key}" aria-label="${desktop?(chosen?'已选用':'选用'):'使用'}：${name}" aria-pressed="${chosen}">${desktop?(chosen?'已选用':'选用'):(chosen?'已选':'使用')}</button>
      </div></li>`;
  }).join('')||(filter==='mine'&&permissions.includes('media.voice.generate')
    ?'<li class="ui-note">还没有我的音色。<button type="button" data-dub-clone>去声音克隆制作</button></li>'
    :'<li class="ui-note">这里还没有音色。</li>');
  if(desktop)list.scrollTop=scrollTop;
  if(focusKey)[...list.querySelectorAll(`[${focusSelector}]`)]
    .find(button=>button.getAttribute(focusSelector)===focusKey)?.focus({preventScroll:true});
}
function selectDubVoice(key){
  $('dub-voice').value=key;
  dubPreviewTask=null;
  updateDubSelection();updateDubVoiceList();updateDubDesignPreview();
  if(!dubDesktop.matches)$('dub-voice-picker').open=false;
  $('dub-sample-name').hidden=true;
  setDubAudio('dub-sample');
  if(key===customDubVoice.key)$('dub-description-input').focus();
  else if(!dubDesktop.matches)$('dub-voices').focus();
}
function updateDubDesignPreview(){
  const custom=dubVoice().voiceKind==='custom';
  const item=custom?snapshot?.items.find(x=>x.preview&&x.taskId===dubPreviewTask):null;
  const permissions=snapshot?.permissions??[];
  const busy=['QUEUED','LEASED'].includes(item?.status);
  const blobId=permissions.includes('media.download')?item?.result?.blobId:null;
  const status=$('dub-sample-status');
  status.hidden=!item||item.status==='SUCCEEDED';
  status.textContent=item?.status==='FAILED'?'生成试听失败，可重试。':item?'正在生成试听…':'';
  $('dub-preview').textContent=blobId?'播放试听':'生成试听';
  const canGenerate=custom&&permissions.includes('media.download')&&permissions.includes('media.voice.generate')
    &&$('dub-description-input').value.trim()&&snapshot?.device.online&&snapshot.catalog?.operations?.includes('dub')&&!busy;
  $('dub-preview').disabled=!blobId&&!canGenerate;
  setDubAudio('dub-design-audio',blobId?media(blobId):'');
  const saved=savedProfileFor(blobId),done=saved?.status==='SUCCEEDED';
  const canSave=Boolean(blobId)&&permissions.includes('media.voice.generate');
  $('dub-design-save').hidden=!canSave||Boolean(saved);
  $('dub-design-keep').disabled=!snapshot?.device.online;
  if(canSave&&!saved&&!$('dub-design-name').value)$('dub-design-name').value=$('dub-description-input').value.trim().slice(0,20);
  const savedText=!saved?'':done?'已保存到我的音色。':'正在保存音色…';
  const note=$('dub-design-saved');
  note.hidden=!savedText;
  if(note.textContent!==savedText)note.textContent=savedText;
  $('dub-design-use').hidden=!done;
}
function updateDubMusic(){
  const item=snapshot?.items.find(x=>x.taskId===$('dub-music').value&&x.operation==='music'&&x.status==='SUCCEEDED');
  $('dub-music-level-field').hidden=!item;
  const blobId=item?.result?.blobId;
  setDubAudio('dub-music-audio',snapshot?.permissions.includes('media.download')&&blobId?media(blobId):'');
}
function updateDubResults(state,available){
  const items=state.items.filter(x=>x.operation==='dub'&&!x.preview).reverse();
  const current=dubCurrentTask?items.find(x=>x.taskId===dubCurrentTask):items[0];
  const waitingForTask=dubCurrentTask&&!current;
  const progress=dubSubmitting?'正在提交…':waitingForTask?'正在获取进度…':
    current?.status==='QUEUED'?'排队中…':current?.status==='LEASED'?'正在生成配音…':'';
  const generate=$('dub-generate'),label=$('dub-generate-label');
  generate.disabled=Boolean(progress)||!available||!$('dub-voice').value;
  if(label.textContent!==(progress||'生成配音'))label.textContent=progress||'生成配音';
  $('dub-spinner').hidden=!progress;
  const history=items.filter(x=>x!==current);
  const canListen=state.permissions.includes('media.download');
  const key=JSON.stringify([current,canListen,dubCurrentSettings,dubSubmitting]);
  if(key!==dubResultSignature){
    dubResultSignature=key;
    $('dub-current').hidden=!current&&!dubSubmitting&&!dubCurrentTask;
    $('dub-current-label').textContent=dubCurrentTask||dubSubmitting?'本次配音':'最近生成';
    $('dub-current-status').textContent=progress||(current?statusText(current.status):'');
    const summary=dubCurrentSettings&&current?.taskId===dubCurrentTask?`<p class="ui-note">${esc(dubCurrentSettings)}</p>`:'';
    const audio=canListen&&current?.result?.blobId?dubAudioHtml(current.result):'';
    const error=current?.error?`<p class="error">${esc(current.error)}。请检查设置后重新生成。</p>`:'';
    $('dub-current-output').innerHTML=summary+audio+error;
  }
  const historyKey=JSON.stringify([history,canListen]);
  if(historyKey!==dubHistorySignature){
    dubHistorySignature=historyKey;
    $('dub-history').hidden=!history.length;
    $('dub-results').innerHTML=history.map(item=>resultHtml(canListen?item:{...item,result:null})).join('');
  }
}
function updateDub(state){
  dubVoices=[
    ...(state.designedVoices??[]).map(({id,name})=>{
      const [category,hint,desktopHint]=dubUseCases[id]??['other','合成音色'];
      return {key:'designed:'+id,name,category,hint,desktopHint,recommended:['corporate-female','documentary-male','training-male','event-female'].includes(id)};
    }),
    ...(state.catalog?.presets??[]).map(({id,name,source})=>({key:'preset:'+id,name,category:source?'mandarin':'park',hint:source?'普通话':'园区预设',recommended:id.startsWith('jinhu-')})),
    ...profiles.map(p=>({key:'profile:'+p.taskId,name:p.name,category:'mine',hint:'已保存',blobId:p.savedSampleBlobId??p.result.previewBlobId}))
  ];
  if(![...dubVoices,customDubVoice].some(voice=>voice.key===$('dub-voice').value))$('dub-voice').value=dubVoices[0]?.key??'';
  const tracks=state.items.filter(x=>x.operation==='music'&&x.status==='SUCCEEDED'&&x.result?.blobId).reverse();
  const key=JSON.stringify(tracks);
  if(key!==dubTrackSignature){
    dubTrackSignature=key;
    const previous=$('dub-music').value;
    $('dub-music').replaceChildren(new Option('无背景音乐',''),...tracks.map(x=>new Option(x.result.caption||x.name||'配乐作品',x.taskId)));
    if(tracks.some(x=>x.taskId===previous))$('dub-music').value=previous;
  }
  const available=state.device.online&&state.catalog?.operations?.includes('dub');
  $('dub-generate').hidden=!state.permissions.includes('media.voice.generate');
  $('dub-availability').hidden=Boolean(available);
  $('dub-availability').textContent=state.device.online?'执行设备尚未提供自动配音。':'设备离线，仍可试听已生成的音频。';
  if(!state.permissions.includes('media.download')){$('dub-sample-name').hidden=true;setDubAudio('dub-sample');}
  updateDubSelection();updateDubVoiceList();updateDubDesignPreview();updateDubMusic();updateDubResults(state,available);
}
async function playDubAudio(audio){
  try{await audio.play();}
  catch(error){if(error.name!=='AbortError')message('无法播放试听，请重试。',true);}
}
function applyDubViewport(){
  const picker=$('dub-voice-picker'),params=$('dub-parameters');
  if(dubDesktop.matches){
    mobilePickerOpen=picker.open;mobileParamsOpen=params.open;
    picker.open=true;params.open=true;dubScriptPanel.append(dubFooter);
  }else{
    picker.open=mobilePickerOpen;params.open=mobileParamsOpen;dubParamsPanel.append(dubFooter);
  }
  updateDubVoiceList();
}
dubDesktop.addEventListener('change',applyDubViewport);
applyDubViewport();
$('dub-filter').onchange=updateDubVoiceList;
$('dub-categories').onclick=event=>{
  const category=event.target.closest('[data-dub-category]')?.dataset.dubCategory;
  if(!category||category===dubDesktopFilter)return;
  dubDesktopFilter=category;
  updateDubVoiceList();
  $('dub-voice-list').scrollTop=0;
};
$('dub-voice-list').onclick=event=>{
  const button=event.target.closest('button');
  if(!button)return;
  if(button.dataset.dubUse){selectDubVoice(button.dataset.dubUse);return;}
  if(button.hasAttribute('data-dub-clone')){document.querySelector('[data-mw-tab="voice"]').click();return;}
  const voice=dubVoices.find(item=>item.key===button.dataset.dubListen);
  if(!voice||!snapshot?.permissions.includes('media.download'))return;
  const id=voice.key.slice(voice.key.indexOf(':')+1);
  $('dub-sample-name').textContent='样片 · '+voice.name;
  $('dub-sample-name').hidden=false;
  setDubAudio('dub-sample',voice.blobId?media(voice.blobId):base+endpoint('/voice-samples/'+encodeURIComponent(id)));
  void playDubAudio($('dub-sample'));
};
$('dub-design').onclick=()=>selectDubVoice(customDubVoice.key);
$('dub-description-input').oninput=()=>{dubPreviewTask=null;$('dub-design-name').value='';updateDubDesignPreview();};
$('dub-design-keep').onclick=guard(async()=>{
  const item=snapshot?.items.find(x=>x.preview&&x.taskId===dubPreviewTask);
  await saveAudition(item?.result?.blobId,item?.result?.duration,$('dub-design-name').value.trim());
  updateDubDesignPreview();
});
$('dub-design-use').onclick=()=>{
  const item=snapshot?.items.find(x=>x.preview&&x.taskId===dubPreviewTask);
  const saved=savedProfileFor(item?.result?.blobId);
  if(saved?.status==='SUCCEEDED')selectDubVoice('profile:'+saved.taskId);
};
$('dub-music').onchange=updateDubMusic;
$('dub-text').oninput=()=>{$('dub-count').textContent=$('dub-text').value.length+' / 2000 字';};
const speedButtons=document.querySelectorAll('[data-dub-speed]');
$('dub-speed').onchange=()=>{for(const button of speedButtons)button.setAttribute('aria-pressed',String(button.dataset.dubSpeed===$('dub-speed').value));};
for(const button of speedButtons)button.onclick=()=>{$('dub-speed').value=button.dataset.dubSpeed;$('dub-speed').onchange();};
$('panel-dub').addEventListener('play',event=>{
  if(event.target.tagName!=='AUDIO')return;
  for(const player of $('panel-dub').querySelectorAll('audio'))if(player!==event.target)player.pause();
},true);
const generateDubPreview=guard(async()=>{
  const voice=dubVoice(),style=$('dub-description-input').value.trim();
  if(voice.voiceKind!=='custom'||!style)return;
  const row=await submit({operation:'dub',...voice,style,preview:true});
  if(style===$('dub-description-input').value.trim()&&dubVoice().voiceKind===voice.voiceKind){
    dubPreviewTask=row.taskId;updateDubDesignPreview();
  }
});
$('dub-preview').onclick=async event=>{
  const audio=$('dub-design-audio');
  if(audio.hasAttribute('src'))await playDubAudio(audio);
  else await generateDubPreview(event);
};
$('dub-form').onsubmit=event=>{
  event.preventDefault();
  if($('dub-generate').disabled)return;
  const voice=dubVoice(),text=$('dub-text').value.trim();
  const styleField=$(voice.voiceKind==='custom'?'dub-description-input':'dub-style');
  if(voice.voiceKind==='custom'&&!styleField.value.trim()){message('请输入音色描述。',true);styleField.focus();return;}
  if(!text){message('请输入配音文案。',true);$('dub-text').focus();return;}
  if(!voice.voiceId){$('dub-voice-picker').open=true;(dubDesktop.matches?$('dub-categories').firstElementChild:$('dub-voices'))?.focus();return;}
  const speed=$('dub-speed'),music=$('dub-music');
  const settings=[$('dub-voices').textContent,speed.selectedOptions[0].textContent,music.selectedOptions[0].textContent].join(' · ');
  const input={operation:'dub',...voice,text,style:styleField.value,speed:Number(speed.value),
    voiceDb:Number($('dub-level').value),musicTaskId:music.value,musicDb:Number($('dub-music-level').value)};
  void guard(async()=>{
    dubSubmitting=true;
    updateDub(snapshot);
    const project=$('project').value;
    try{
      const row=await api(endpoint('/runs'),{...input,requestId:crypto.randomUUID()});
      if(project===$('project').value){dubCurrentTask=row.taskId;dubCurrentSettings=settings;}
    }catch(error){
      if(project!==$('project').value||!snapshot)return;
      dubSubmitting=false;
      updateDub(snapshot);
      $('dub-current').hidden=false;
      $('dub-current-label').textContent='本次配音';
      $('dub-current-status').textContent='提交失败，文案和设置已保留，可重新生成。';
      $('dub-current-output').replaceChildren();
      throw error;
    }finally{
      dubSubmitting=false;
      if(snapshot)updateDub(snapshot);
    }
    await refresh().catch(()=>{});
  })(event);
};

// The same actor-scoped task history drives progress and resumes a draft after reload.
const linkImport={match:null,sourceId:null,loadedSourceId:null,previewAttempt:null,segmentEnd:null};
const linkPlayers=['link-original-audio','link-original-video','link-vocals','link-sample'];
const activeMediaTask=task=>['QUEUED','LEASED'].includes(task?.status);
const latestTask=(items,predicate)=>items.findLast(predicate);

function resetLinkImport(){
  Object.assign(linkImport,{match:null,sourceId:null,loadedSourceId:null,previewAttempt:null,segmentEnd:null});
  for(const id of linkPlayers){const audio=$(id);audio.pause();audio.removeAttribute('src');}
  for(const id of ['link-input','link-name','link-file'])$(id).value='';
  for(const id of ['link-remember','link-consent'])$(id).checked=false;
  $('link-filename').textContent='未选择文件';
  $('link-match').textContent='';
  $('link-progress').textContent='';
  for(const id of ['link-source','link-edit','link-review'])$(id).hidden=true;
}

function linkTasks(items=snapshot?.items??[]){
  const source=items.find(item=>item.taskId===linkImport.sourceId);
  const draft=source&&latestTask(items,item=>item.linkedSourceTaskId===source.taskId);
  const preview=draft&&latestTask(items,item=>item.preview&&item.voiceKind==='profile'&&item.voiceId===draft.taskId);
  return {source,draft,preview};
}

function updateLinkImport(state){
  const permissions=new Set(state.permissions);
  const panel=$('link-import');
  panel.hidden=!permissions.has('media.voice.generate')||!permissions.has('media.download');
  if(panel.hidden)return;
  const canUpload=permissions.has('media.upload');
  const ready=state.device.online&&['separate','profile','dub'].every(op=>state.catalog?.operations?.includes(op));
  $('link-remember-field').hidden=$('project').value!=='jinhu-smart-park';
  if(linkImport.sourceId===null)linkImport.sourceId=latestTask(state.items,item=>item.voiceSource)?.taskId;
  const {source,draft,preview}=linkTasks(state.items);
  const {match}=linkImport;
  $('link-source').hidden=!match;
  $('link-upload').hidden=!match||Boolean(match.original)||!canUpload;
  $('link-extract').textContent=match&&!match.original?'上传并提取人声':'提取人声';
  $('link-extract').disabled=!ready||activeMediaTask(source)||(!match?.original&&!canUpload);
  const separated=source?.status==='SUCCEEDED'&&source.result?.blobId;
  $('link-edit').hidden=!separated;
  const length=source?.result?.duration??0;
  if(separated&&linkImport.loadedSourceId!==source.taskId){
    const original=source.assets[0],video=['.mp4','.mov','.webm','.mkv','.m4v'].includes(original.extension);
    const player=$(video?'link-original-video':'link-original-audio');
    const unused=$(video?'link-original-audio':'link-original-video');
    unused.pause();
    unused.removeAttribute('src');
    unused.hidden=true;
    player.src=media(original.id);
    player.hidden=false;
    $('link-vocals').src=media(source.result.blobId);
    $('link-duration').textContent=length>=3?'人声 '+length.toFixed(2)+' 秒。选择一段 3–30 秒的连续人声。':'人声不足 3 秒，请换一份素材。';
    $('link-start').value='0';
    $('link-start').max=Math.max(0,Math.floor((length-3)*100)/100);
    $('link-end').max=Math.floor(length*100)/100;
    $('link-end').value=Math.min(10,Number($('link-end').max));
    $('link-name').value=draft?.name??'';
    linkImport.loadedSourceId=source.taskId;
    linkImport.segmentEnd=null;
  }
  const status=source?.status==='FAILED'?'人声提取失败，请重新提取或更换素材。'
    :activeMediaTask(source)?'正在提取人声，可稍后回来继续。'
    :activeMediaTask(draft)||activeMediaTask(preview)?'正在生成克隆试听。'
    :draft?.status==='FAILED'?'音色克隆失败，请更换片段后重试。'
    :preview?.status==='FAILED'?'克隆试听生成失败，可以重新生成。'
    :draft?.status==='SUCCEEDED'&&!draft.draft?'音色已保存，可以在自动配音中选用。'
    :source&&separated?source.originalName:'';
  $('link-progress').textContent=status;
  const saved=Boolean(draft&&!draft.draft&&draft.savedSampleBlobId);
  const sample=saved?draft.savedSampleBlobId:preview?.status==='SUCCEEDED'?preview.result?.blobId:null;
  const retryPreview=draft?.status==='SUCCEEDED'&&draft.draft&&!sample&&!activeMediaTask(preview);
  $('link-clone').textContent=retryPreview?'生成克隆试听':draft&&sample?'按新片段重新克隆':'生成克隆试听';
  $('link-clone').disabled=!ready||length<3||activeMediaTask(draft)||activeMediaTask(preview);
  $('link-listen').disabled=length<3;
  $('link-review').hidden=!sample;
  if(sample&&$('link-sample').getAttribute('src')!==media(sample))$('link-sample').src=media(sample);
  $('link-save').hidden=saved;
  $('link-use').hidden=!saved;

  // Only one automatic attempt. If the device is busy or a request fails, the button can resume it.
  if(ready&&retryPreview&&!preview&&!pending&&linkImport.previewAttempt!==draft.taskId){
    linkImport.previewAttempt=draft.taskId;
    queueMicrotask(guard(()=>submitLinkPreview(draft)));
  }
}

function submitLinkPreview(draft){
  return submit({operation:'dub',voiceKind:'profile',voiceId:draft.taskId,preview:true});
}

function linkRange(source){
  const start=$('link-start').valueAsNumber,end=$('link-end').valueAsNumber;
  const duration=Math.round((end-start)*100)/100;
  if(!Number.isFinite(duration)||start<0||end>source?.result?.duration||duration<3||duration>30){
    throw new Error('请选择 3–30 秒的连续片段，结束时间不能超过人声时长。');
  }
  return {start,end};
}

$('link-input').oninput=()=>{
  linkImport.match=null;
  $('link-match').textContent='';
  $('link-source').hidden=true;
};
$('link-file').onchange=()=>{$('link-filename').textContent=$('link-file').files[0]?.name??'未选择文件';};
$('link-lookup').onclick=guard(async()=>{
  const value=$('link-input').value.trim();
  if(!value)throw new Error('请先粘贴抖音作品链接。');
  $('link-input').readOnly=true;
  try{
    const match=await api(endpoint('/voice-source'),{link:value});
    linkImport.match=match;
    $('link-match').textContent=match.original?'找到项目原片 · '+match.original.name
      :snapshot.permissions.includes('media.upload')?'没有匹配原片，请补传有克隆授权的音频或视频。':'没有匹配原片，当前账号没有上传权限。';
    updateLinkImport(snapshot);
  }finally{$('link-input').readOnly=false;}
});
$('link-extract').onclick=guard(async()=>{
  const {match}=linkImport;
  if(!match||!$('link-consent').checked)throw new Error('请先确认声音克隆授权。');
  const blob=match.original?null:await upload($('link-file').files[0]);
  const row=await submit({operation:'separate',voiceSource:match.link,voiceConsent:true,blobId:blob?.id,
    rememberOriginal:Boolean(blob&&$('project').value==='jinhu-smart-park'&&$('link-remember').checked)});
  linkImport.sourceId=row.taskId;
  linkImport.previewAttempt=null;
  // Release the selection and authorization so a different work never inherits them.
  linkImport.match=null;
  $('link-match').textContent='';
  $('link-file').value='';
  $('link-filename').textContent='未选择文件';
  $('link-consent').checked=false;
  $('link-remember').checked=false;
  updateLinkImport(snapshot);
});
$('link-listen').onclick=guard(async()=>{
  const {start,end}=linkRange(linkTasks().source),audio=$('link-vocals');
  audio.currentTime=start;
  linkImport.segmentEnd=end;
  await audio.play();
});
$('link-vocals').ontimeupdate=()=>{
  const audio=$('link-vocals');
  if(linkImport.segmentEnd!==null&&audio.currentTime>=linkImport.segmentEnd){
    linkImport.segmentEnd=null;
    audio.pause();
  }
};
$('link-vocals').onpause=()=>{linkImport.segmentEnd=null;};
$('link-clone').onclick=guard(async()=>{
  const {source,draft,preview}=linkTasks();
  if(draft?.status==='SUCCEEDED'&&draft.draft&&preview?.status!=='SUCCEEDED')return submitLinkPreview(draft);
  const name=$('link-name').value.trim();
  if(!name)throw new Error('请为音色填写名称。');
  await submit({operation:'profile',linkedSourceTaskId:source.taskId,voiceConsent:true,blobId:source.result.blobId,name,...linkRange(source)});
});
$('link-save').onclick=guard(async()=>{
  const {draft,preview}=linkTasks();
  await api(endpoint('/voice-profiles/'+encodeURIComponent(draft.taskId)+'/save'),{previewTaskId:preview.taskId});
  await refresh(true);
  message('音色已保存到我的音色。');
});
$('link-use').onclick=()=>{
  const {draft}=linkTasks();
  if(draft)useVoiceInDub(draft.taskId);
};
