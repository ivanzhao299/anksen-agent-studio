import {readFile} from "node:fs/promises";
import test from 'node:test';
import assert from 'node:assert/strict';
import {renderConsolePage} from './render.mjs';
const owner={authenticated:true,user:{user_id:'fixture-owner',display_name:'验收账号'},roles:[{role_id:'platform_owner'}],capabilities:['*'],project_allowlist:['*']};
test('media workbench replaces the factory surface as a first-class application', async () => {
 const before=process.env.STUDIO_MEDIA_WORKBENCH_ENABLED;
 try {
  process.env.STUDIO_MEDIA_WORKBENCH_ENABLED='true';
  const html=await renderConsolePage('/media',owner,{mediaProjectIds:['fixture-project'],activeProjectId:'fixture-project'});
  for (const text of ['id="mw-text"','id="mw-profile"','id="mw-parameters"','id="mw-video"','id="mw-transcribe"','id="mw-music"','/assets/media-workbench.js']) assert.ok(html.includes(text),text);
  assert.match(html,/href="\/media\?project=[^"]+" title="影音工作台"/);
  assert.doesNotMatch(html,/>视频工厂<|打开影音工作台 →|href="\/video|__TOKEN__/);
  assert.doesNotMatch(html,/class="business-application/);
  delete process.env.STUDIO_MEDIA_WORKBENCH_ENABLED;
  const disabled=await renderConsolePage('/media',owner);
  assert.match(disabled,/影音服务尚未启用/);
  assert.doesNotMatch(disabled,/id="mw-text"|>视频工厂</);
 } finally {if(before===undefined)delete process.env.STUDIO_MEDIA_WORKBENCH_ENABLED;else process.env.STUDIO_MEDIA_WORKBENCH_ENABLED=before;}
});

test('dubbing retains project scope, puts audition and selection in one picker, and shows the current result by the form',async()=>{
 const {renderMediaWorkbench}=await import('./media-workbench.mjs');
 const one=renderMediaWorkbench(['jinhu-smart-park']);
 assert.match(one,/金湖智慧园区<\/strong><input type="hidden" id="mw-project" value="jinhu-smart-park">/);
 assert.doesNotMatch(one,/<select id="mw-project">/);
 const multiple=renderMediaWorkbench(['jinhu-smart-park','studio']);
 assert.match(multiple,/<select id="mw-project">/);
 assert.match(multiple,/<option value="studio">studio<\/option>/);
 assert.match(one,/<details id="mw-dub-voice-picker">[\s\S]*id="mw-dub-voice-list"[\s\S]*用文字设计音色/);
 assert.match(one,/id="mw-dub-generate"[\s\S]*id="mw-dub-current"[\s\S]*<\/form>[\s\S]*id="mw-dub-history"/);
});

test('legacy bookmarks preserve project context and permissions stay compatible', async () => {
 const {consoleWebRoutes,mediaWorkbenchRedirect}=await import('./routes.mjs');
 const {evaluateConsoleRouteAccess}=await import('../../../packages/access-center/lib/access-center-utils.mjs');
 const {getEnterpriseApplication}=await import('../../../packages/domain-center/lib/enterprise-applications.mjs');
 assert.deepEqual(consoleWebRoutes.filter(r=>r.id==='video').map(r=>[r.label,r.path,r.navPath]),[['影音工作台','/media','/media']]);
 for (const path of ['/video','/video/workbench']) assert.equal(mediaWorkbenchRedirect(path,'?project=fixture%20project'),'/media?project=fixture%20project');
 assert.equal(mediaWorkbenchRedirect('/media','?project=x'),null);
 assert.equal(mediaWorkbenchRedirect('/video/unknown'),null);
 assert.equal(getEnterpriseApplication('video-factory').path,'/media');
 assert.equal(getEnterpriseApplication('video-factory').name,'影音工作台');
 assert.equal(evaluateConsoleRouteAccess('video',{authenticated:true,capabilities:['console.access','video.read']}).allowed,true);
 assert.equal(evaluateConsoleRouteAccess('video',{authenticated:true,capabilities:['console.access']}).allowed,false);
});

test('narrow release can disable existing startup schema writes without switching the business backend',async()=>{const source=await readFile(new URL('./server.mjs',import.meta.url),'utf8');assert.match(source,/createBusinessApplicationRuntime\(\{ repoRoot, initializeSchema: process.env.STUDIO_BUSINESS_SCHEMA_INIT !== "false" \}\)/);});

test('designed and cloned auditions save into the shared voice library used by dubbing',async()=>{
 const {renderMediaWorkbench}=await import('./media-workbench.mjs');
 const html=renderMediaWorkbench(['jinhu-smart-park']);
 assert.match(html,/id="mw-dub-design-audio"[\s\S]*id="mw-dub-design-name"[\s\S]*id="mw-dub-design-keep"[\s\S]*id="mw-dub-design-use"/);
 assert.match(html,/<h2>试听对比<\/h2><div id="mw-keep"[^>]*hidden>[\s\S]*id="mw-keep-save"[\s\S]*id="mw-keep-use"[\s\S]*<\/div><div id="mw-voice-results">/);
 const script=await readFile(new URL('./assets/media-workbench.js',import.meta.url),'utf8');
 assert.match(script,/function saveAudition\(blobId,duration,name\)[\s\S]*operation:'profile',blobId,name,start:0,end:Math\.min\(30,/);
 assert.equal(script.match(/await saveAudition\(/g)?.length,2);
 assert.match(script,/data-keep="\$\{esc\(item\.taskId\)\}"/);
 assert.match(script,/data-dub-clone/);
});
