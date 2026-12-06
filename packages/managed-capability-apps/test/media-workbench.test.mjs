import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { MediaWorkbench } from '../lib/media-workbench.mjs';
import { ResidentWorkerBroker } from '../../orchestrator-core/lib/resident-worker-broker.mjs';
const setup=async t=>{const root=await mkdtemp(join(tmpdir(),'studio-media-'));t.after(()=>rm(root,{recursive:true,force:true}));let now=new Date();const broker=new ResidentWorkerBroker({storePath:join(root,'broker.json'),clock:()=>now}),m=new MediaWorkbench({repoRoot:root,broker,enabled:true,projectIds:['studio'],clock:()=>now});await broker.register({workerId:'mac-media-1',projects:[{projectId:'studio',pathRef:'local://media'}],capabilities:['media.execute.v1'],lifecycle:{status:'READY'}});const auth={authenticated:true,user:{user_id:'alice'},project_allowlist:['studio']},a=m.actor(auth,'studio'),b=m.actor({...auth,user:{user_id:'bob'}},'studio');return {root,broker,m,a,b,advance:ms=>{now=new Date(now.getTime()+ms);}};};
const bytes=Buffer.from('fixture-media');const hash=createHash('sha256').update(bytes).digest('hex');
async function uploaded(m,a,name='中文配音.wav'){const u=await m.initialize(a,{name,size:bytes.length,sha256:hash});await m.chunk(a,u.upload_id,0,bytes);return {u,b:await m.complete(a,u.upload_id)};}
test('feature flag and explicit project scope fail closed',async t=>{const {m,a}=await setup(t);assert.throws(()=>m.actor({authenticated:false},'studio'),/AUTH_REQUIRED/);assert.throws(()=>m.actor({authenticated:true,user:{user_id:'x'},project_allowlist:['other']},'studio'),/MEDIA_PROJECT_FORBIDDEN/);m.enabled=false;assert.throws(()=>m.actor({authenticated:true,user:{user_id:a.userId}},'studio'),/DISABLED/);});
test('Chinese names use safe object names, digest verification, idempotent completion',async t=>{const {m,a}=await setup(t),{u,b}=await uploaded(m,a);assert.match(u.name,/^asset-[a-f0-9-]+.wav$/);assert.equal(b.name,'中文配音.wav');assert.equal(b.sha256,hash);assert.deepEqual(await m.complete(a,u.upload_id),b);assert.equal((await m.artifact(a,b.id)).size,bytes.length);});
test('uploads, chunks, completion and playback enforce owner',async t=>{const {m,a,b}=await setup(t),u=await m.initialize(a,{name:'x.wav',size:bytes.length,sha256:hash});await assert.rejects(m.chunk(b,u.upload_id,0,bytes),/NOT_FOUND/);await m.chunk(a,u.upload_id,0,bytes);await assert.rejects(m.complete(b,u.upload_id),/NOT_FOUND/);const blob=await m.complete(a,u.upload_id);await assert.rejects(m.artifact(b,blob.id),/NOT_FOUND/);await assert.rejects(m.artifact(a,'../../x'),/ID_INVALID/);});
test('bad size, extension and content hash are rejected',async t=>{const {m,a}=await setup(t);await assert.rejects(m.initialize(a,{name:'x.exe',size:2,sha256:hash}),/TYPE_UNSUPPORTED/);await assert.rejects(m.initialize(a,{name:'x.wav',size:30*1024**2,sha256:hash}),/SIZE_INVALID/);const u=await m.initialize(a,{name:'x.wav',size:bytes.length,sha256:'0'.repeat(64)});await m.chunk(a,u.upload_id,0,bytes);await assert.rejects(m.complete(a,u.upload_id),/verification/);});
test('only the designated media worker can claim; Codex tasks remain separate',async t=>{const {m,a,broker}=await setup(t),{b}=await uploaded(m,a);const row=await m.submit(a,{operation:'separate',requestId:'request-1',blobId:b.id});await broker.register({workerId:'codex',projects:[{projectId:'studio',pathRef:'local://x'}],capabilities:['codex.exec.governed-write']});assert.equal(await broker.claim('codex'),null);const task=await broker.claim('mac-media-1');assert.equal(task.taskId,row.taskId);assert.equal(task.kind,'MEDIA');await broker.enqueue({taskId:'codex-task',projectId:'studio',goal:'Inspect only'});assert.equal(await broker.claim('mac-media-1'),null);assert.equal((await broker.claim('codex')).taskId,'codex-task');});
test('duplicate request resolves to one task and another user cannot reuse assets',async t=>{const {m,a,b,broker}=await setup(t),up=await uploaded(m,a),input={operation:'separate',requestId:'same',blobId:up.b.id};const [x,y]=await Promise.all([m.submit(a,input),m.submit(a,input)]);assert.equal(x.taskId,y.taskId);assert.equal((await broker.dashboard()).tasks.length,1);await assert.rejects(m.submit(b,input),/NOT_FOUND/);assert.equal((await m.dashboard(b)).items.length,0);});
test('offline device refuses new inference',async t=>{const {m,a,advance}=await setup(t),{b}=await uploaded(m,a);advance(100000);await assert.rejects(m.submit(a,{operation:'separate',requestId:'off',blobId:b.id}),/DEVICE_OFFLINE/);});
test('lease fences artifact access and upload; late results cannot complete',async t=>{const {m,a,broker,advance}=await setup(t),up=await uploaded(m,a),row=await m.submit(a,{operation:'separate',requestId:'lease',blobId:up.b.id}),task=await broker.claim('mac-media-1'),input={leaseToken:task.lease.token,fencingToken:task.lease.fencingToken};assert.equal((await m.workerAsset('mac-media-1',row.taskId,input,up.b.id)).size,bytes.length);await assert.rejects(m.workerAsset('other',row.taskId,input,up.b.id),/FORBIDDEN/);await assert.rejects(m.workerAsset('mac-media-1',row.taskId,{...input,fencingToken:0},up.b.id),/LEASE_LOST/);advance(50000);await assert.rejects(broker.complete('mac-media-1',row.taskId,{...input,status:'SUCCEEDED'}),/LEASE_LOST/);});
test('catalog strips device paths and private profile information',async t=>{const {m,a}=await setup(t);await m.catalog({fields:[{key:'seed',label:'seed',kind:'number',default:1}],model_path:'/private/model',privateProfiles:['x']});const d=await m.dashboard(a);assert.equal(d.catalog.fields[0].key,'seed');assert.equal(d.catalog.model_path,undefined);assert.equal(d.catalog.privateProfiles,undefined);});
test('selection requires successful owned audio and saves actual complete parameters',async t=>{const {m,a,b,broker}=await setup(t),up=await uploaded(m,a);const profile=await m.submit(a,{operation:'profile',requestId:'profile',blobId:up.b.id,start:0,end:5,name:'voice'});let task=await broker.claim('mac-media-1');await broker.complete('mac-media-1',task.taskId,{leaseToken:task.lease.token,fencingToken:task.lease.fencingToken,status:'SUCCEEDED',evidence:{media:{previewBlobId:up.b.id}}});const row=await m.submit(a,{operation:'voice',requestId:'v1',profileId:profile.taskId,text:'声音测试',pair:true,parameters:{seed:3}});await assert.rejects(m.selected(a,row.taskId,'B'),/NOT_READY/);task=await broker.claim('mac-media-1');const li={leaseToken:task.lease.token,fencingToken:task.lease.fencingToken};const u=await m.workerOutput('mac-media-1',task.taskId,{...li,name:'B.wav',size:bytes.length,sha256:hash});await m.workerChunk('mac-media-1',task.taskId,li,u.upload_id,0,bytes);const blob=await m.workerCompleteUpload('mac-media-1',task.taskId,li,u.upload_id);const params={seed:4,cfg_value:2.3,inference_timesteps:24};await broker.complete('mac-media-1',task.taskId,{...li,status:'SUCCEEDED',evidence:{media:{profileId:profile.taskId,style:'自然',variants:[{variant:'B',blobId:blob.id,parameters:params}]}}});const saved=await m.selected(a,row.taskId,'B');assert.deepEqual(saved.parameters,params);await assert.rejects(m.selected(b,row.taskId,'B'),/NOT_FOUND/);assert.equal((await m.dashboard(b)).preference,null);assert.deepEqual((await m.dashboard(a)).preference.parameters,params);});

test('client cannot inject an internal cross-user prompt reference; zero-shot needs no private reference',async t=>{const {m,a,broker}=await setup(t);const row=await m.submit(a,{operation:'voice',requestId:'zero-shot',text:'原生音色',parameters:{mode:'zero_shot',prompt_profile_task:'foreign-task'}});const task=await broker.claim('mac-media-1');assert.equal(task.taskId,row.taskId);assert.equal(task.media.profileTaskId,null);assert.equal(task.media.parameters.prompt_profile_task,undefined);});
test('successful callback cannot attach unrelated assets or omit audio evidence',async t=>{const {m,a,broker}=await setup(t),up=await uploaded(m,a);const row=await m.submit(a,{operation:'separate',requestId:'invalid-result',blobId:up.b.id}),task=await broker.claim('mac-media-1'),li={leaseToken:task.lease.token,fencingToken:task.lease.fencingToken};await assert.rejects(m.validateResult('mac-media-1',row.taskId,{...li,status:'SUCCEEDED',evidence:{media:{blobId:up.b.id,duration:1}}}),/ARTIFACT_INVALID/);});

test('media uploader supports M4A without broadening the existing capability uploader default',async t=>{const {m,a}=await setup(t);const u=await m.initialize(a,{name:'手机录音.m4a',size:bytes.length,sha256:hash});assert.match(u.name,/\.m4a$/);});

test('generic task submission cannot read an existing media task through an id collision',async t=>{const {m,a,broker}=await setup(t),up=await uploaded(m,a);const row=await m.submit(a,{operation:'separate',requestId:'collision',blobId:up.b.id});await assert.rejects(broker.enqueue({taskId:row.taskId,projectId:'studio',goal:'inspect existing task'}),/TASK_KIND_COLLISION/);});

test('partial A/B exposes only valid audio to old clients and permits selection of the successful version',async t=>{
 const {m,a,broker}=await setup(t),row=await m.submit(a,{operation:'voice',requestId:'partial',text:'测试',pair:true,parameters:{mode:'zero_shot'}}),task=await broker.claim('mac-media-1'),li={leaseToken:task.lease.token,fencingToken:task.lease.fencingToken};const u=await m.workerOutput('mac-media-1',row.taskId,{...li,name:'A.wav',size:bytes.length,sha256:hash});await m.workerChunk('mac-media-1',row.taskId,li,u.upload_id,0,bytes);const blob=await m.workerCompleteUpload('mac-media-1',row.taskId,li,u.upload_id);const body={...li,status:'SUCCEEDED',evidence:{media:{partial:true,profileId:null,style:'',variants:[{variant:'A',status:'SUCCEEDED',blobId:blob.id,parameters:{seed:5},duration:1,elapsed:.1},{variant:'B',status:'FAILED',error:'fixture failure'}]}}};await m.validateResult('mac-media-1',row.taskId,body);await broker.complete('mac-media-1',row.taskId,body);assert.equal((await m.selected(a,row.taskId,'A')).parameters.seed,5);await assert.rejects(m.selected(a,row.taskId,'B'),/VARIANT_INVALID/);const result=(await m.dashboard(a)).items[0].result;assert.equal(result.variants.length,1);assert.equal(result.failedVariants[0].variant,'B');
});


test('new capabilities require current worker support and retain project ownership and duration bounds',async t=>{
 const {m,a,b,broker}=await setup(t),up=await uploaded(m,a);
 await assert.rejects(m.submit(a,{operation:'music',requestId:'unsupported',caption:'Piano',seconds:10}),/CAPABILITY_UNAVAILABLE/);
 await m.catalog({fields:[],operations:['transcribe','music','arbitrary-shell']});
 assert.deepEqual((await m.dashboard(a)).catalog.operations,['transcribe','music']);
 await assert.rejects(m.submit(b,{operation:'transcribe',requestId:'foreign',blobId:up.b.id}),/NOT_FOUND/);
 await assert.rejects(m.submit(a,{operation:'music',requestId:'bad-duration',caption:'Piano',seconds:9}),/DURATION_INVALID/);
 await assert.rejects(m.submit(a,{operation:'music',requestId:'blank',caption:' ',seconds:10}),/PROMPT_INVALID/);
 const row=await m.submit(a,{operation:'transcribe',requestId:'asr-owned',blobId:up.b.id}),task=await broker.claim('mac-media-1'),li={leaseToken:task.lease.token,fencingToken:task.lease.fencingToken};
 const ids={};for(const name of ['transcript.json','subtitles.srt']){const u=await m.workerOutput('mac-media-1',row.taskId,{...li,name,size:bytes.length,sha256:hash});await m.workerChunk('mac-media-1',row.taskId,li,u.upload_id,0,bytes);ids[name]=(await m.workerCompleteUpload('mac-media-1',row.taskId,li,u.upload_id)).id;}
 const body={...li,status:'SUCCEEDED',evidence:{media:{text:'测试字幕',wordCount:2,jsonBlobId:ids['transcript.json'],srtBlobId:ids['subtitles.srt']}}};
 await m.validateResult('mac-media-1',row.taskId,body);await broker.complete('mac-media-1',row.taskId,body);
 assert.equal((await m.artifact(a,ids['subtitles.srt'])).contentType,'application/x-subrip; charset=utf-8');
 await assert.rejects(m.artifact(b,ids['transcript.json']),/NOT_FOUND/);
 assert.equal((await m.dashboard(a)).items[0].result.wordCount,2);
});


test('curated presets are persistent, owner scoped, idempotent and never expose private device profiles',async t=>{
 const {m,a,b,broker}=await setup(t);
 await m.catalog({fields:[],presets:[{id:'jinhu-male',name:'untrusted rename',path:'/private/ref.wav'},{id:'uploaded-private',name:'Private voice'}]});
 assert.deepEqual((await m.dashboard(a)).catalog.presets,[{id:'jinhu-male',name:'金湖男'}]);
 await assert.rejects(m.submit(a,{operation:'profile',requestId:'private',presetId:'uploaded-private'}),/PRESET_UNAVAILABLE/);
 const first=await m.submit(a,{operation:'profile',requestId:'first',presetId:'jinhu-male'}),again=await m.submit(a,{operation:'profile',requestId:'again',presetId:'jinhu-male'});
 assert.equal(first.taskId,again.taskId);assert.equal(first.name,'金湖男');
 const task=await broker.claim('mac-media-1'),li={leaseToken:task.lease.token,fencingToken:task.lease.fencingToken};
 const u=await m.workerOutput('mac-media-1',task.taskId,{...li,name:'reference.wav',size:bytes.length,sha256:hash});await m.workerChunk('mac-media-1',task.taskId,li,u.upload_id,0,bytes);const blob=await m.workerCompleteUpload('mac-media-1',task.taskId,li,u.upload_id);
 const body={...li,status:'SUCCEEDED',evidence:{media:{previewBlobId:blob.id,referenceSeconds:9.5}}};await m.validateResult('mac-media-1',task.taskId,body);await broker.complete('mac-media-1',task.taskId,body);
 const reload=new MediaWorkbench({repoRoot:m.repoRoot,broker,enabled:true,projectIds:['studio']});assert.equal((await reload.dashboard(a)).items[0].result.referenceSeconds,9.5);
 assert.equal((await reload.dashboard(b)).items.length,0);await assert.rejects(reload.artifact(b,blob.id),/NOT_FOUND/);
 const voice=await reload.submit(a,{operation:'voice',requestId:'from-preset',profileId:first.taskId,text:'预设配音'});assert.ok(voice.taskId);
 await assert.rejects(reload.submit(b,{operation:'voice',requestId:'foreign',profileId:first.taskId,text:'禁止读取'}),/NOT_FOUND/);
});

test('dubbing validates its curated voice and numeric controls and fences backing music by owner',async t=>{
  const {m,a,b,broker}=await setup(t);
  const dub={operation:'dub',requestId:'dub',text:'欢迎来到金湖园区。',voiceKind:'designed',voiceId:'documentary-male'};
  await assert.rejects(m.submit(a,dub),/CAPABILITY_UNAVAILABLE/);
  await m.catalog({fields:[],operations:['dub','music'],presets:[{id:'jinhu-male'}]});
  await assert.rejects(m.submit(a,{...dub,voiceId:'private-voice'}),/VOICE_INVALID/);
  await assert.rejects(m.submit(a,{...dub,speed:'1'}),/LEVEL_INVALID/);
  const music=await m.submit(b,{operation:'music',requestId:'bob-music',caption:'Piano',seconds:10});
  await assert.rejects(m.submit(a,{...dub,musicTaskId:music.taskId}),/NOT_FOUND/);
  await assert.rejects(m.submit(b,{...dub,musicTaskId:music.taskId}),/NOT_READY/);
  const row=await m.submit(a,dub);
  const first=await broker.claim('mac-media-1');
  await broker.complete('mac-media-1',first.taskId,{leaseToken:first.lease.token,fencingToken:first.lease.fencingToken,status:'FAILED'});
  const task=await broker.claim('mac-media-1');
  assert.equal(task.taskId,row.taskId);
  assert.match(task.media.style,/纪录片/);
  assert.equal(task.media.musicBlobId,null);
  assert.equal((await m.dashboard(a)).designedVoices.length,8);
  assert.equal((await m.dashboard(a)).designedVoices[0].direction,undefined);
  await broker.complete('mac-media-1',task.taskId,{leaseToken:task.lease.token,fencingToken:task.lease.fencingToken,status:'FAILED'});
  const custom={...dub,requestId:'custom-preview',voiceKind:'custom',voiceId:'custom',preview:true};
  await assert.rejects(m.submit(a,{...custom,style:'  '}),/DESCRIPTION_INVALID/);
  await assert.rejects(m.submit(a,{...custom,style:'低'.repeat(101)}),/DESCRIPTION_INVALID/);
  await m.submit(a,{...custom,style:' 中低音女声，清晰普通话 '});
  const preview=await broker.claim('mac-media-1');
  assert.equal(preview.media.style,'中低音女声，清晰普通话');
  assert.equal(preview.media.profileTaskId,null);
  assert.equal(preview.media.preview,true);
});

test('linked clone requires consent and a successful preview before the owner can publish', async t => {
  const {m,a,broker}=await setup(t);
  const owner={...a,projectId:'jinhu-smart-park'};
  const other={...owner,userId:'other'};
  await broker.register({workerId:'mac-media-1',projects:[{projectId:owner.projectId,pathRef:'local://media'}],
    capabilities:['media.execute.v1'],lifecycle:{status:'READY'}});
  await m.catalog({fields:[],operations:['separate','profile','dub']});
  const {b:original}=await uploaded(m,owner,'自有录音.wav');
  const link='https://www.douyin.com/video/10000000001';
  const request={operation:'separate',requestId:'link',voiceSource:link,blobId:original.id,rememberOriginal:true};
  const complete=async (row,artifact)=> {
    const task=await broker.claim('mac-media-1');
    assert.equal(task.taskId,row.taskId);
    const lease={leaseToken:task.lease.token,fencingToken:task.lease.fencingToken};
    const upload=await m.workerOutput('mac-media-1',task.taskId,{...lease,name:'media.wav',size:bytes.length,sha256:hash});
    await m.workerChunk('mac-media-1',task.taskId,lease,upload.upload_id,0,bytes);
    const blob=await m.workerCompleteUpload('mac-media-1',task.taskId,lease,upload.upload_id);
    const result={...lease,status:'SUCCEEDED',evidence:{media:artifact(blob.id)}};
    await m.validateResult('mac-media-1',task.taskId,result);
    await broker.complete('mac-media-1',task.taskId,result);
    return blob.id;
  };

  await assert.rejects(m.submit(owner,request),/授权/);
  await assert.rejects(m.voiceSource(owner,'https://douyin.example/video/10000000001'),/有效/);
  const separation=await m.submit(owner,{...request,voiceConsent:true});
  const vocals=await complete(separation,id=>({blobId:id,duration:8}));
  assert.deepEqual((await m.voiceSource(owner,'分享作品 '+link+'?share_token=private')).original,{name:original.name});
  assert.equal((await m.voiceSource(other,link)).original,null);
  assert.equal((await m.voiceSource(a,link)).original,null);
  await assert.rejects(m.submit(other,{...request,voiceConsent:true}),/NOT_FOUND/);
  const replay=await m.submit(owner,{operation:'separate',requestId:'reuse',voiceSource:link,voiceConsent:true});
  assert.equal(replay.assets[0].id,original.id);
  await complete(replay,id=>({blobId:id,duration:8}));

  const clone={operation:'profile',requestId:'draft',linkedSourceTaskId:separation.taskId,blobId:vocals,
    voiceConsent:true,start:1,end:5,name:'链接音色'};
  await assert.rejects(m.submit(owner,{...clone,blobId:original.id}),/本次导入/);
  await assert.rejects(m.submit(owner,{...clone,end:9}),/音频时长/);
  const draft=await m.submit(owner,clone);
  assert.equal(draft.draft,true);
  await complete(draft,id=>({previewBlobId:id,referenceSeconds:4}));
  const dub={operation:'dub',requestId:'dub',voiceKind:'profile',voiceId:draft.taskId,text:'欢迎来到金湖。'};
  await assert.rejects(m.submit(owner,dub),/先保存/);
  const preview=await m.submit(owner,{...dub,requestId:'preview',preview:true});
  await assert.rejects(m.saveLinkedVoice(owner,draft.taskId,preview.taskId),/先生成/);
  await assert.rejects(m.saveLinkedVoice(other,draft.taskId,preview.taskId),/NOT_FOUND/);
  const sample=await complete(preview,id=>({blobId:id,duration:4}));
  const published=await m.saveLinkedVoice(owner,draft.taskId,preview.taskId);
  assert.equal(published.draft,false);
  assert.equal(published.savedSampleBlobId,sample);
  assert.deepEqual(await m.saveLinkedVoice(owner,draft.taskId,preview.taskId),published);
  await assert.rejects(m.artifact(other,sample),/NOT_FOUND/);
  assert.ok((await m.submit(owner,dub)).taskId);
});

test('a designed dubbing audition can be kept as an owner-scoped profile and used for dubbing', async t => {
  const {m,a,broker}=await setup(t);
  const other={...a,userId:'other'};
  await broker.register({workerId:'mac-media-1',projects:[{projectId:a.projectId,pathRef:'local://media'}],
    capabilities:['media.execute.v1'],lifecycle:{status:'READY'}});
  await m.catalog({fields:[],operations:['separate','profile','dub']});
  const complete=async (row,artifact)=> {
    const task=await broker.claim('mac-media-1');
    assert.equal(task.taskId,row.taskId);
    const lease={leaseToken:task.lease.token,fencingToken:task.lease.fencingToken};
    const upload=await m.workerOutput('mac-media-1',task.taskId,{...lease,name:'media.wav',size:bytes.length,sha256:hash});
    await m.workerChunk('mac-media-1',task.taskId,lease,upload.upload_id,0,bytes);
    const blob=await m.workerCompleteUpload('mac-media-1',task.taskId,lease,upload.upload_id);
    const result={...lease,status:'SUCCEEDED',evidence:{media:artifact(blob.id)}};
    await m.validateResult('mac-media-1',task.taskId,result);
    await broker.complete('mac-media-1',task.taskId,result);
    return blob.id;
  };
  const preview=await m.submit(a,{operation:'dub',requestId:'design',voiceKind:'custom',voiceId:'custom',style:'清晰沉稳的中年女声',preview:true});
  const sample=await complete(preview,id=>({blobId:id,duration:6.4}));
  const keep={operation:'profile',requestId:'keep',blobId:sample,name:'沉稳女声',start:0,end:6.4};
  await assert.rejects(m.submit(other,{...keep,requestId:'steal'}),/NOT_FOUND/);
  const profile=await m.submit(a,keep);
  assert.equal(profile.assets[0].id,sample);
  assert.equal(profile.draft,undefined);
  await complete(profile,id=>({previewBlobId:id,referenceSeconds:6.4}));
  const listed=(await m.dashboard(a)).items.find(x=>x.taskId===profile.taskId);
  assert.equal(listed.status,'SUCCEEDED');
  assert.ok((await m.submit(a,{operation:'dub',requestId:'use',voiceKind:'profile',voiceId:profile.taskId,text:'欢迎来到金湖。'})).taskId);
});
