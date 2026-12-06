import { mediaDesignedVoices, mediaVoicePresets } from './media-voice-presets.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, copyFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCapabilityUploadStore } from './capability-upload-store.mjs';

const fail = (code, status = 400) => { throw Object.assign(new Error(code), { code, status }); };
const id = value => { if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(String(value ?? ''))) fail('MEDIA_ID_INVALID'); return String(value); };
const digest = value => createHash('sha256').update(value).digest('hex');
const types = { '.m4a':'audio/mp4','.flac':'audio/flac','.ogg':'audio/ogg','.aac':'audio/aac','.aiff':'audio/aiff','.aif':'audio/aiff','.mkv':'video/x-matroska','.m4v':'video/mp4','.mp3':'audio/mpeg','.wav':'audio/wav','.mp4':'video/mp4','.mov':'video/quicktime','.webm':'video/webm','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp' };
const operations = new Set(['separate','profile','voice','dub','video','transcribe','music']);
const outputTypes = {...types, '.json':'application/json; charset=utf-8', '.srt':'application/x-subrip; charset=utf-8'};
const clone = value => structuredClone(value);

const ownedVoiceProject = 'jinhu-smart-park';
const sourceLinkError = () => fail('请粘贴有效的抖音作品链接。');

function douyinLink(value) {
  if (typeof value !== 'string' || value.length > 2000) sourceLinkError();
  const match = value.match(/https:\/\/[^\s<>"'，。！？、；）》】]+/i);
  const url = URL.parse(match?.[0] ?? '');
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) sourceLinkError();
  const video = /^\/video\/(\d{6,24})\/?$/.exec(url.pathname);
  if (['www.douyin.com','douyin.com'].includes(url.hostname) && video) {
    return { url: 'https://www.douyin.com/video/'+video[1], short: false };
  }
  if (url.hostname === 'v.douyin.com' && /^\/[A-Za-z0-9_-]{3,32}\/?$/.test(url.pathname)) {
    return { url: 'https://v.douyin.com/'+url.pathname.split('/')[1]+'/', short: true };
  }
  sourceLinkError();
}

async function linkAliases(link) {
  if (!link.short) return [link.url];
  try {
    const response = await fetch(link.url, {redirect:'manual', signal:AbortSignal.timeout(2500)});
    await response.body?.cancel();
    if (![301,302,303,307,308].includes(response.status)) return [link.url];
    const target = douyinLink(response.headers.get('location'));
    if (!target.short) return [target.url, link.url];
  } catch {
    // A blocked or expired short link can still match a previously registered original.
  }
  return [link.url];
}

// Business metadata only. Execution, leases, fencing and task status belong to ResidentWorkerBroker.
export class MediaWorkbench {
  constructor({ repoRoot, broker, enabled = false, workerId = 'mac-media-1', projectIds = [], clock = () => new Date() }) {
    this.root = resolve(repoRoot,'runtime/media-workbench'); this.repoRoot = repoRoot; this.broker = broker;
    this.enabled = enabled; this.workerId = workerId; this.projectIds = projectIds; this.clock = clock; this.serial = Promise.resolve();
    this.uploads = createCapabilityUploadStore({ repoRoot: this.root, allowedExtensions: Object.keys(outputTypes).map(x=>x.slice(1)), center: { stageAsset: async (_app,_project,path,name) => {
      const blobId = `blob-${randomUUID()}`, destination = resolve(this.root,'blobs',blobId + extname(name));
      await mkdir(resolve(this.root,'blobs'),{recursive:true,mode:0o700}); await copyFile(path,destination);
      return { blobId, extension:extname(name) };
    } } });
  }
  async load() { try { return JSON.parse(await readFile(resolve(this.root,'metadata.json'),'utf8')); } catch(e) { if(e.code !== 'ENOENT') throw e; return {uploads:{},blobs:{},runs:{},preferences:{},catalog:null}; } }
  async mutate(fn) { const next = this.serial.then(async()=>{ const s=await this.load(); const result=await fn(s); await mkdir(this.root,{recursive:true,mode:0o700}); const p=resolve(this.root,`metadata.${randomUUID()}.tmp`);await writeFile(p,JSON.stringify(s),{mode:0o600});await rename(p,resolve(this.root,'metadata.json'));return result; }); this.serial=next.catch(()=>{});return next; }
  actor(auth,projectId) {
    if(!this.enabled) fail('MEDIA_WORKBENCH_DISABLED',503);
    if(!auth.authenticated || !auth.user?.user_id) fail('AUTH_REQUIRED',401);
    id(projectId); const allowed=auth.project_allowlist??auth.membership?.project_allowlist??[];
    if(!this.projectIds.includes(projectId) || !(allowed.includes('*')||allowed.includes(projectId))) fail('MEDIA_PROJECT_FORBIDDEN',403);
    return {userId:auth.user.user_id,workspaceId:auth.workspace_id??'studio-workspace',organizationId:auth.organization_id??'studio-org',projectId};
  }
  key(actor) {return digest(JSON.stringify([actor.organizationId,actor.workspaceId,actor.projectId,actor.userId]));}
  own(row,actor) {if(!row || row.owner!==this.key(actor)) fail('MEDIA_OBJECT_NOT_FOUND',404);return row;}
  async initialize(actor,input) {
    const ext=extname(String(input.name??'')).toLowerCase();if(!types[ext]) fail('MEDIA_TYPE_UNSUPPORTED');
    const max=['.mp4','.mov','.webm','.mkv','.m4v'].includes(ext)?100*1024**2:20*1024**2;
    if(!Number.isSafeInteger(input.size)||input.size<1||input.size>max) fail('MEDIA_SIZE_INVALID');
    return this.mutate(async s=>{const u=await this.uploads.initialize({appId:'local-media',projectId:actor.projectId,name:`asset-${randomUUID()}${ext}`,size:input.size,sha256:input.sha256},{userId:actor.userId});s.uploads[u.upload_id]={owner:this.key(actor),name:String(input.name).replace(/[\x00-\x1f]/g,'').slice(0,180),upload:u};return u;});
  }
  async chunk(actor,uploadId,index,bytes) {return this.mutate(async s=>{this.own(s.uploads[id(uploadId)],actor);if(s.uploads[uploadId].blobId) fail('MEDIA_UPLOAD_COMPLETE',409);return this.uploads.putChunk(uploadId,index,bytes);});}
  async complete(actor,uploadId) {return this.mutate(async s=>{const row=this.own(s.uploads[id(uploadId)],actor);if(row.blobId)return clone(s.blobs[row.blobId]);const done=await this.uploads.complete(uploadId);const b={id:done.accepted.blobId,extension:done.accepted.extension,owner:row.owner,name:row.name,size:done.size,sha256:done.sha256};s.blobs[b.id]=b;row.blobId=b.id;return clone(b);});}
  blobPath(blob) { return resolve(this.root,'blobs',id(blob.id)+blob.extension); }
  async artifact(actor,blobId) {const s=await this.load(),b=this.own(s.blobs[id(blobId)],actor);return {path:this.blobPath(b),size:(await stat(this.blobPath(b))).size,contentType:outputTypes[b.extension]??'application/octet-stream'};}
  async device() { const d=await this.broker.dashboard(); const w=d.workers.find(x=>x.workerId===this.workerId && x.capabilities.includes('media.execute.v1'));return {online:Boolean(w&&w.heartbeatAgeMs<90000&&w.lifecycle?.status==='READY'),workerId:this.workerId,busy:Boolean(w?.activeTaskId)}; }
  async voiceSample(voiceId) {
    const preset=mediaVoicePresets.find(voice=>voice.id===voiceId);
    if(!preset&&!mediaDesignedVoices.some(voice=>voice.id===voiceId))fail('MEDIA_VOICE_SAMPLE_NOT_FOUND',404);
    const kokoro=preset?.source==='kokoro';
    const file=kokoro?voiceId+'.wav':'samples/'+voiceId+'.mp3';
    const path=fileURLToPath(new URL('../voice-references/'+file,import.meta.url));
    const info=await stat(path,{throwIfNoEntry:false});
    if(!info?.isFile())fail('MEDIA_VOICE_SAMPLE_NOT_FOUND',404);
    return {path,size:info.size,contentType:kokoro?'audio/wav':'audio/mpeg'};
  }
  async catalog(input) {
    if(!input || !Array.isArray(input.fields)||input.fields.length>100)fail('MEDIA_CATALOG_INVALID');
    // Do not project device paths, private local profiles or loading credentials onto the website.
    const fields=input.fields.map(({key,label,default:def,kind,group,minimum,maximum,step,options,hint,disabled,unavailable_reason})=>({key,label,default:def,kind,group,minimum,maximum,step,options,hint,disabled,unavailable_reason}));
    await this.mutate(s=>{const next={fields,presets:mediaVoicePresets.filter(p=>input.presets?.some(x=>x.id===p.id)),loras:Array.isArray(input.loras)?input.loras.filter(x=>typeof x==='string'&&!x.includes('..')&&!x.startsWith('/')):[],model:'VoxCPM2',operations:Array.isArray(input.operations)?[...new Set(input.operations.filter(x=>operations.has(x)))]:['separate','profile','voice','video'],localModel:Array.isArray(input.operations)&&input.operations.includes('chat')&&typeof input.localModel==='string'&&/^[\w.:-]{1,80}$/.test(input.localModel)?input.localModel:null};const previous=s.catalog?{fields:s.catalog.fields,presets:s.catalog.presets??[],loras:s.catalog.loras??[],model:s.catalog.model,operations:s.catalog.operations??['separate','profile','voice','video'],localModel:s.catalog.localModel??null}:null;if(JSON.stringify(next)!==JSON.stringify(previous))s.catalog={...next,updatedAt:this.clock().toISOString()};});
  }
  async dashboard(actor) {
    const s=await this.load(),d=await this.broker.dashboard(),runs=Object.values(s.runs).filter(x=>x.owner===this.key(actor));
    const items=runs.map(row=>{const task=d.tasks.find(t=>t.taskId===row.taskId),rawResult=task?.result?.evidence?.media??null,result=rawResult?.variants?{...rawResult,variants:rawResult.variants.filter(v=>v.status!=='FAILED'),failedVariants:rawResult.variants.filter(v=>v.status==='FAILED')}:rawResult;return {...row,status:task?.status??'QUEUED',stage:task?.status==='LEASED'?task.progressStage:null,result,error:task?.status==='FAILED'?task.result?.summary:null};});
    return {device:await this.device(),catalog:s.catalog,designedVoices:s.catalog?.operations?.includes('dub')?mediaDesignedVoices.map(({id,name})=>({id,name})):[],items,preference:s.preferences[this.key(actor)]??null};
  }
  ownedOriginal(state, actor, aliases) {
    if (actor.projectId !== ownedVoiceProject) return null;
    const originals = state.voiceOriginals?.[this.key(actor)];
    return aliases.map(link => state.blobs[originals?.[link]]).find(blob => blob?.owner === this.key(actor)) ?? null;
  }

  async voiceSource(actor, value) {
    const link = douyinLink(value);
    const state = await this.load();
    const original = this.ownedOriginal(state, actor, await linkAliases(link));
    return {link:link.url, original:original ? {name:original.name} : null};
  }

  async saveLinkedVoice(actor, profileId, previewId) {
    return this.mutate(async state => {
      const row = this.own(state.runs[id(profileId)], actor);
      if (row.operation !== 'profile' || !row.linkedSourceTaskId) fail('MEDIA_LINK_PROFILE_INVALID');
      if (!row.draft) return clone(row);
      const preview = this.own(state.runs[id(previewId)], actor);
      const tasks = (await this.broker.dashboard()).tasks;
      const sample = tasks.find(task => task.taskId === preview.taskId && task.status === 'SUCCEEDED')?.result?.evidence?.media;
      if (preview.operation !== 'dub' || !preview.preview || preview.voiceKind !== 'profile' ||
          preview.voiceId !== row.taskId || !sample?.blobId) fail('请先生成并试听克隆音色。', 409);
      this.own(state.blobs[sample.blobId], actor);
      row.draft = false;
      row.savedSampleBlobId = sample.blobId;
      return clone(row);
    });
  }

  async submit(actor,input) {
    if(!operations.has(input.operation))fail('MEDIA_OPERATION_INVALID');
    const requestId=id(input.requestId),owner=this.key(actor),taskId='media-'+digest(owner+':'+requestId).slice(0,40);
    const linked = input.operation === 'separate' && input.voiceSource !== undefined;
    const aliases = linked ? await linkAliases(douyinLink(input.voiceSource)) : [];
    return this.mutate(async s=>{
      if(s.runs[taskId])return clone(s.runs[taskId]);
      if(input.operation==='profile'&&input.presetId){
        const tasks=(await this.broker.dashboard()).tasks;
        const existing=Object.values(s.runs).find(r=>r.owner===owner&&r.operation==='profile'&&r.presetId===input.presetId&&tasks.some(t=>t.taskId===r.taskId&&['QUEUED','LEASED','SUCCEEDED'].includes(t.status)));
        if(existing)return clone(existing);
      }
      if(!(await this.device()).online)fail('MEDIA_DEVICE_OFFLINE',503);
      if((await this.broker.dashboard()).tasks.filter(t=>t.kind==='MEDIA'&&['QUEUED','LEASED'].includes(t.status)).length>=4)fail('MEDIA_ADMISSION_LIMIT',429);
      const p=clone(input.parameters??{});if(!p||Array.isArray(p)||typeof p!=='object')fail('MEDIA_PARAMETERS_INVALID');
      const assets=[];const getBlob=v=>{const b=this.own(s.blobs[id(v)],actor);assets.push({id:b.id,extension:b.extension,sha256:b.sha256,size:b.size});return b.id;};
      const profile=v=>{const row=this.own(s.runs[id(v)],actor);if(row.operation!=='profile'||row.draft)fail('MEDIA_PROFILE_INVALID');return row.taskId;};
      let spec={operation:input.operation,parameters:p};
      let linkedOriginal = null;
      if (linked) {
        if (input.voiceConsent !== true) fail('请先确认声音克隆授权。');
        linkedOriginal = input.blobId ? this.own(s.blobs[id(input.blobId)], actor) : this.ownedOriginal(s, actor, aliases);
        if (!linkedOriginal) fail('没有匹配的原片，请补传授权素材。', 409);
        if (!/^(audio|video)\//.test(types[linkedOriginal.extension] ?? '')) fail('请选择音频或视频。');
        if (input.rememberOriginal === true) {
          if (actor.projectId !== ownedVoiceProject || !input.blobId) fail('当前项目不能登记金湖自有作品。', 403);
          const existing = this.ownedOriginal(s, actor, aliases);
          if (existing && existing.sha256 !== linkedOriginal.sha256) fail('该作品已有登记原片，请直接使用。', 409);
        }
      }
      if(input.operation==='separate') spec.blobId=getBlob(linkedOriginal?.id ?? input.blobId);
      if (input.operation === 'profile' && input.linkedSourceTaskId) {
        if (input.presetId || input.voiceConsent !== true) fail('请先确认声音克隆授权。');
        const source = this.own(s.runs[id(input.linkedSourceTaskId)], actor);
        const task = (await this.broker.dashboard()).tasks.find(task => task.taskId === source.taskId);
        const result = task?.result?.evidence?.media;
        if (source.operation !== 'separate' || !source.voiceSource || task?.status !== 'SUCCEEDED' ||
            result?.blobId !== input.blobId) fail('请选择本次导入提取的人声。', 409);
        if (input.end > result.duration) fail('结束时间不能超过人声音频时长。');
      }
      if(input.operation==='profile' && input.presetId) {
        const preset=s.catalog?.presets?.find(x=>x.id===input.presetId);
        if(!preset)fail('MEDIA_PRESET_UNAVAILABLE');
        spec={...spec,presetId:preset.id,name:preset.name};
      } else if(input.operation==='profile') {
        if(!(String(input.name??'').trim().length>=1&&String(input.name).length<=40))fail('MEDIA_PROFILE_NAME_INVALID');
        if(!Number.isFinite(input.start)||!Number.isFinite(input.end)||input.start<0||input.end-input.start<3||input.end-input.start>30)fail('MEDIA_REFERENCE_RANGE_INVALID');
        const b=getBlob(input.blobId);if(s.blobs[b].extension!=='.wav')fail('MEDIA_PROFILE_REQUIRES_WAV');
        spec={...spec,blobId:b,name:input.name,start:input.start,end:input.end};
      }
      if(input.operation==='voice') {
        if(typeof input.text!=='string'||!input.text.trim()||input.text.length>2000)fail('MEDIA_TEXT_INVALID');
        delete p.prompt_profile_task;const profileTaskId=p.mode==='zero_shot'?null:profile(input.profileId);if(p.prompt_profile)p.prompt_profile_task=profile(p.prompt_profile);delete p.prompt_profile;
        spec={...spec,text:input.text,style:String(input.style??'').slice(0,200),profileTaskId,pair:input.pair===true};
      }
      if(input.operation==='dub') {
        if(!s.catalog?.operations?.includes('dub'))fail('MEDIA_CAPABILITY_UNAVAILABLE',503);
        const {voiceKind,voiceId,speed=1,voiceDb=0,musicDb=-18}=input;
        const preview=input.preview===true;
        const text=preview?'欢迎来到金湖园区。让创意落地，让每一份努力被听见。':String(input.text??'').trim();
        if(!text||text.length>2000)fail('MEDIA_TEXT_INVALID');
        if(!Number.isFinite(speed)||speed<.75||speed>1.25||!Number.isFinite(voiceDb)||voiceDb< -12||voiceDb>6||
          !Number.isFinite(musicDb)||musicDb< -36||musicDb> -6)fail('MEDIA_DUB_LEVEL_INVALID');
        const tasks=(await this.broker.dashboard()).tasks;
        const readyRun=(runId,operation)=>{
          const row=this.own(s.runs[id(runId)],actor),task=tasks.find(t=>t.taskId===row.taskId);
          if(row.operation!==operation||task?.status!=='SUCCEEDED')fail('MEDIA_DUB_SOURCE_NOT_READY',409);
          return task.result?.evidence?.media;
        };
        let direction='',profileTaskId=null,presetId=null,voiceName;
        const custom=voiceKind==='custom'&&voiceId==='custom';
        const description=typeof input.style==='string'?input.style.trim():'';
        if(custom){
          if(!description||description.length>100)fail('MEDIA_DUB_DESCRIPTION_INVALID');
          voiceName='自定义音色';
        }else if(voiceKind==='designed'){
          const voice=mediaDesignedVoices.find(v=>v.id===voiceId);
          if(!voice)fail('MEDIA_DUB_VOICE_INVALID');
          ({direction,name:voiceName}=voice);
        }else if(voiceKind==='preset'){
          const preset=s.catalog.presets?.find(v=>v.id===voiceId);
          if(!preset)fail('MEDIA_PRESET_UNAVAILABLE');
          ({id:presetId,name:voiceName}=preset);
        }else if(voiceKind==='profile'){
          if(!readyRun(voiceId,'profile')?.previewBlobId)fail('MEDIA_DUB_VOICE_INVALID');
          const row = s.runs[voiceId];
          if (row.draft && !preview) fail('请先保存音色再用于配音。', 409);
          profileTaskId=voiceId;voiceName=row.name;
        }else fail('MEDIA_DUB_VOICE_INVALID');
        let musicBlobId=null;
        if(!preview&&input.musicTaskId){
          musicBlobId=getBlob(readyRun(input.musicTaskId,'music')?.blobId);
          if(s.blobs[musicBlobId].extension!=='.wav')fail('MEDIA_DUB_MUSIC_INVALID');
        }
        const style=custom?description:[direction,preview?'':description.slice(0,100)].filter(Boolean).join('。');
        spec={operation:'dub',text,style,voiceId,voiceKind,profileTaskId,presetId,preview,speed:preview?1:speed,
          voiceDb:preview?0:voiceDb,musicDb,musicBlobId,name:(preview?'音色试听 · ':'配音 · ')+voiceName};
      }
      if(['transcribe','music'].includes(input.operation)&&!s.catalog?.operations?.includes(input.operation))fail('MEDIA_CAPABILITY_UNAVAILABLE',503);
      if(input.operation==='transcribe') {
        const b=getBlob(input.blobId);if(!types[s.blobs[b].extension]?.startsWith('audio/'))fail('MEDIA_TRANSCRIPTION_REQUIRES_AUDIO');
        spec={...spec,blobId:b};
      }
      if(input.operation==='music') {
        if(typeof input.caption!=='string'||!input.caption.trim()||input.caption.length>2000)fail('MEDIA_MUSIC_PROMPT_INVALID');
        if(!Number.isInteger(input.seconds)||input.seconds<10||input.seconds>240)fail('MEDIA_MUSIC_DURATION_INVALID');
        spec={...spec,caption:input.caption.trim(),seconds:input.seconds};
      }
      if(input.operation==='video') {
        if(typeof input.prompt!=='string'||input.prompt.length<3||input.prompt.length>12000)fail('MEDIA_PROMPT_INVALID');
        if(!['text','image'].includes(input.mode)||!['1024x576','608x352','576x1024'].includes(input.size)||![56,124,243].includes(input.frames))fail('MEDIA_VIDEO_PARAMETERS_INVALID');
        spec={...spec,prompt:input.prompt,sound:String(input.sound??'').slice(0,2000),mode:input.mode,size:input.size,frames:input.frames,seed:input.seed??-1};if(input.mode==='image')spec.blobId=getBlob(input.blobId);
      }
      const row={taskId,owner,...(spec.presetId?{presetId:spec.presetId}:{}),...(input.operation==='dub'?{voiceId:spec.voiceId,voiceKind:spec.voiceKind,preview:spec.preview}:{}),operation:input.operation,name:String(spec.name??input.name??input.title??'').slice(0,80),createdAt:this.clock().toISOString(),assets};
      // Store a deterministic task reference before enqueue; retry resumes the same broker task.
      await this.broker.enqueue({taskId,projectId:actor.projectId,goal:`影音工作台：${input.operation}`,kind:'MEDIA',mode:'GOVERNED_WRITE',approved:true,media:{...spec,owner,assets},requiredWorkerId:this.workerId},{userId:actor.userId});
      if (linked) {
        row.name = linkedOriginal.name.slice(0,80);
        row.voiceSource = aliases[0];
        row.originalName = linkedOriginal.name;
        if (input.rememberOriginal === true) {
          const originals = (s.voiceOriginals ??= {})[owner] ??= {};
          for (const link of aliases) originals[link] = linkedOriginal.id;
        }
      }
      if (input.operation === 'profile' && input.linkedSourceTaskId) {
        row.linkedSourceTaskId = input.linkedSourceTaskId;
        row.draft = true;
      }
      s.runs[taskId]=row;return clone(row);
    });
  }
  async selected(actor,taskId,variant) {
    return this.mutate(async s=>{const row=this.own(s.runs[id(taskId)],actor),d=await this.broker.dashboard(),t=d.tasks.find(x=>x.taskId===taskId);if(row.operation!=='voice'||t?.status!=='SUCCEEDED')fail('MEDIA_SELECTION_NOT_READY',409);const result=t.result.evidence.media,choice=result.variants?.find(x=>x.variant===variant);if(choice?.status==='FAILED'||!choice?.blobId||!choice.parameters)fail('MEDIA_VARIANT_INVALID');this.own(s.blobs[choice.blobId],actor);const saved={taskId,variant,profileId:result.profileId,style:result.style,parameters:choice.parameters,selectedAt:this.clock().toISOString()};s.preferences[this.key(actor)]=saved;return clone(saved);});
  }
  async validateResult(workerId,taskId,input) {
    const t=await this.workerTask(workerId,taskId,input);if(input.status!=="SUCCEEDED")return;
    const s=await this.load(),r=input.evidence?.media;if(!r||typeof r!=="object")fail('MEDIA_RESULT_REQUIRED');
    const artifact=v=>{const b=s.blobs[id(v)];if(!b||b.taskId!==taskId||b.owner!==t.media.owner)fail('MEDIA_RESULT_ARTIFACT_INVALID');};
    if(t.media.operation==='profile'){artifact(r.previewBlobId);if(t.media.presetId?(!Number.isFinite(r.referenceSeconds)||r.referenceSeconds<=0||r.referenceSeconds>30.1):r.referenceSeconds!==t.media.end-t.media.start)fail('MEDIA_REFERENCE_RESULT_INVALID');}
    else if(t.media.operation==='voice'){
      if(r.profileId!==t.media.profileTaskId||r.style!==t.media.style||!Array.isArray(r.variants)||r.variants.length!==(t.media.pair?2:1))fail('MEDIA_VARIANTS_INVALID');
      let success=0;for(const [i,v]of r.variants.entries()){if(v.variant!==(i?'B':'A'))fail('MEDIA_VARIANT_INVALID');if(v.status==='FAILED'){if(typeof v.error!=='string'||v.blobId)fail('MEDIA_VARIANT_INVALID');continue;}if(v.status&&v.status!=='SUCCEEDED'||!Number.isInteger(v.parameters?.seed)||!Number.isFinite(v.duration)||v.duration<=0)fail('MEDIA_VARIANT_INVALID');artifact(v.blobId);success++;}if(!success||Boolean(r.partial)!==r.variants.some(v=>v.status==='FAILED'))fail('MEDIA_VARIANTS_INVALID');
    }else if(t.media.operation==='dub') {
      artifact(r.blobId);
      if(r.mixedBlobId)artifact(r.mixedBlobId);
      if((Boolean(t.media.musicBlobId)!==Boolean(r.mixedBlobId))||r.blobId===r.mixedBlobId||
        s.blobs[r.blobId].extension!=='.wav'||(r.mixedBlobId&&s.blobs[r.mixedBlobId].extension!=='.wav')||
        !Number.isFinite(r.duration)||r.duration<=0)fail('MEDIA_DUB_RESULT_INVALID');
    }else if(t.media.operation==='chat') {
      if(typeof r.text!=='string'||!r.text.trim()||r.text.length>200000||typeof r.model!=='string')fail('LOCAL_MODEL_RESULT_INVALID');
    }else if(t.media.operation==='transcribe') {
      artifact(r.jsonBlobId);artifact(r.srtBlobId);
      if(s.blobs[r.jsonBlobId].extension!=='.json'||s.blobs[r.srtBlobId].extension!=='.srt'||typeof r.text!=='string'||r.text.length>200000||!Number.isInteger(r.wordCount)||r.wordCount<1)fail('MEDIA_TRANSCRIPTION_RESULT_INVALID');
    }else{artifact(r.blobId);if(t.media.operation==='music'&&s.blobs[r.blobId].extension!=='.wav')fail('MEDIA_MUSIC_RESULT_INVALID');if(!Number.isFinite(r.duration)||r.duration<=0)fail('MEDIA_DURATION_INVALID');if(t.media.operation==='video'&&(!r.hasAudio||`${r.width}x${r.height}`!==t.media.size||!Number.isFinite(r.fps)||Math.abs(r.fps-24)>.01))fail('MEDIA_VIDEO_RESULT_INVALID');}
  }
  // Local model requests reuse the Mac media device's outbound lease channel; the model server itself stays loopback-only on that Mac.
  async localModel() {
    const s=await this.load(),device=await this.device(),model=s.catalog?.localModel??null;
    return {available:Boolean(this.enabled&&device.online&&model),model,busy:device.busy,workerId:this.workerId};
  }
  async submitChat({messages,projectId,userId,goal,ttlMs=180000}) {
    if(!this.enabled)fail('MEDIA_WORKBENCH_DISABLED',503);
    const status=await this.localModel();if(!status.available)fail('LOCAL_MODEL_UNAVAILABLE',503);
    const clean=Array.isArray(messages)?messages.filter(x=>['system','user'].includes(x?.role)&&typeof x.content==='string'&&x.content.trim()).map(x=>({role:x.role,content:x.content.slice(0,60000)})):[];
    if(!clean.some(x=>x.role==='user')||clean.length>8)fail('LOCAL_MODEL_PROMPT_INVALID');
    const d=await this.broker.dashboard(),projects=(d.workers.find(x=>x.workerId===this.workerId)?.projects??[]).map(x=>x.projectId);
    const queueProject=projects.includes(projectId)?projectId:projects[0];if(!queueProject)fail('LOCAL_MODEL_UNAVAILABLE',503);
    if(d.tasks.filter(t=>t.kind==='MEDIA'&&t.media?.operation==='chat'&&['QUEUED','LEASED'].includes(t.status)).length>=4)fail('LOCAL_MODEL_ADMISSION_LIMIT',429);
    const taskId=`local-model-${randomUUID()}`,now=this.clock();
    await this.broker.enqueue({taskId,projectId:queueProject,goal:`本机模型：${String(goal??'').slice(0,120)}`,kind:'MEDIA',mode:'READ_ONLY',media:{operation:'chat',owner:`local-model:${String(userId??'studio').slice(0,80)}`,assets:[],messages:clean,model:status.model,requestedProjectId:String(projectId??''),expiresAt:new Date(now.getTime()+ttlMs).toISOString()},requiredWorkerId:this.workerId},{userId});
    return {taskId,model:status.model};
  }
  async chatTask(taskId) {
    const t=(await this.broker.dashboard()).tasks.find(x=>x.taskId===id(taskId));
    if(t?.kind!=='MEDIA'||t.media?.operation!=='chat')fail('LOCAL_MODEL_TASK_NOT_FOUND',404);
    return {status:t.status,stage:t.status==='LEASED'?t.progressStage??null:null,result:t.status==='SUCCEEDED'?t.result?.evidence?.media??null:null,error:t.status==='FAILED'?t.result?.summary??'LOCAL_MODEL_FAILED':null};
  }
  async workerTask(workerId,taskId,input) {
    if(workerId!==this.workerId)fail('MEDIA_WORKER_FORBIDDEN',403);
    const d=await this.broker.dashboard(),t=d.tasks.find(x=>x.taskId===id(taskId));
    if(t?.kind!=='MEDIA'||t.requiredWorkerId!==workerId)fail('MEDIA_TASK_NOT_FOUND',404);
    await this.broker.renew(workerId,taskId,input);return t;
  }
  async workerAsset(workerId,taskId,input,blobId) {const t=await this.workerTask(workerId,taskId,input);if(!t.media.assets.some(x=>x.id===blobId))fail('MEDIA_ASSET_FORBIDDEN',403);const s=await this.load(),b=s.blobs[id(blobId)];if(b?.owner!==t.media.owner)fail('MEDIA_ASSET_FORBIDDEN',403);return {path:this.blobPath(b),size:b.size,contentType:types[b.extension]};}
  async workerOutput(workerId,taskId,input) {
    const t=await this.workerTask(workerId,taskId,input),auth={owner:t.media.owner};
    return this.mutate(async s=>{const ext=extname(String(input.name??'')).toLowerCase();if(!['.wav','.mp4','.json','.srt'].includes(ext))fail('MEDIA_OUTPUT_TYPE_INVALID');const u=await this.uploads.initialize({appId:'media-output',projectId:t.projectId,name:`output-${randomUUID()}${ext}`,size:input.size,sha256:input.sha256});s.uploads[u.upload_id]={...auth,taskId,name:input.name,upload:u};return u;});
  }
  async workerChunk(workerId,taskId,input,uploadId,index,bytes) {await this.workerTask(workerId,taskId,input);return this.mutate(async s=>{if(s.uploads[id(uploadId)]?.taskId!==taskId)fail('MEDIA_OUTPUT_FORBIDDEN',403);return this.uploads.putChunk(uploadId,index,bytes);});}
  async workerCompleteUpload(workerId,taskId,input,uploadId) {await this.workerTask(workerId,taskId,input);return this.mutate(async s=>{const row=s.uploads[id(uploadId)];if(row?.taskId!==taskId)fail('MEDIA_OUTPUT_FORBIDDEN',403);if(row.blobId)return s.blobs[row.blobId];const done=await this.uploads.complete(uploadId),b={id:done.accepted.blobId,extension:done.accepted.extension,owner:row.owner,taskId,size:done.size,sha256:done.sha256,name:row.name};s.blobs[b.id]=b;row.blobId=b.id;return b;});}
}
