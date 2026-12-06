import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {sessionLanding,canReadAgentRecord,permittedProjects} from './session-navigation.mjs';

const media={authenticated:true,user:{user_id:'xu'},capabilities:['console.access','video.read'],project_allowlist:['jinhu-smart-park']};
test('landing respects projects, media permissions and the first password change',()=>{
 assert.equal(sessionLanding(media,['anksen-agent-studio','jinhu-smart-park']),'/media?project=jinhu-smart-park');
 assert.equal(sessionLanding({...media,user:{...media.user,must_change_password:true}},['jinhu-smart-park']),'/account');
 assert.equal(sessionLanding({...media,user:{...media.user,must_change_password:true}},['jinhu-smart-park'],{passwordChanged:true}),'/media?project=jinhu-smart-park');
 assert.equal(sessionLanding({...media,project_allowlist:[]},['jinhu-smart-park']),'/account');
 assert.deepEqual(permittedProjects(media,[{project_id:'secret'},{project_id:'jinhu-smart-park'}]),[{project_id:'jinhu-smart-park'}]);
});
test('Agent records require execution permission, authorized project and matching author',()=>{
 const record={plan:{target_project:'jinhu-smart-park',requested_by:{user_id:'xu'}}};
 const operator={...media,capabilities:[...media.capabilities,'autopilot.plan']};
 assert.equal(canReadAgentRecord(media,record),false);
 assert.equal(canReadAgentRecord(operator,record),true);
 assert.equal(canReadAgentRecord({...operator,project_allowlist:['other']},record),false);
 assert.equal(canReadAgentRecord({...operator,user:{user_id:'other'}},record),false);
 assert.equal(canReadAgentRecord(operator,{result:{stdout_summary:'legacy private text'}}),false);
 assert.equal(canReadAgentRecord({...operator,capabilities:['*'],project_allowlist:['*']},{}),true);
});

test('actual Console HTTP login, password rotation, page scope and Agent history isolation',async t=>{
 const root=await mkdtemp(join(tmpdir(),'studio-navigation-'));
 process.env.STUDIO_ACCESS_DATA_DIR=root;
 const access=await import('../../../packages/access-center/lib/access-center-utils.mjs');
 const users=[{user_id:'xu',username:'xuwanxi',display_name:'许万玺',status:'ACTIVE',role_ids:['media_creator'],must_change_password:true,password_hash:access.passwordHash('jinhu888','navigation-salt')},{user_id:'owner',username:'fixtureadmin',display_name:'验证管理员',status:'ACTIVE',role_ids:['platform_owner'],password_hash:access.passwordHash('fixture-owner-pass','navigation-owner-salt')}];
 for(const [file,value] of Object.entries({'access-users.json':{users},'access-state.json':{workspace_id:'anksen-agent-studio-local',session_store_path:join(root,'sessions.json')},'access-memberships.json':{memberships:users.map(user=>({membership_id:'m-'+user.user_id,user_id:user.user_id,workspace_id:'anksen-agent-studio-local',status:'ACTIVE',role_ids:user.role_ids,plan_id:'starter',project_allowlist:user.user_id==='xu'?['jinhu-smart-park']:['*'],capability_grants:[],capability_denies:[]}))}})) await writeFile(join(root,file),JSON.stringify(value),{mode:0o600});
 const port=String(process.env.STUDIO_ISOLATION_TEST_PORT ?? 20000+process.pid%20000);
 const child=spawn(process.execPath,['apps/console/web/server.mjs'],{cwd:new URL('../../../',import.meta.url),env:{...process.env,PORT:port,STUDIO_BIND_HOST:'127.0.0.1',STUDIO_MCP_CONFIG_PATH:join(root,'no-identity.json'),STUDIO_MEDIA_WORKBENCH_ENABLED:'true',STUDIO_MEDIA_PROJECT_IDS:'anksen-agent-studio,jinhu-smart-park',STUDIO_RESIDENT_WORKER_STORE:join(root,'workers.json'),STUDIO_BUSINESS_SCHEMA_INIT:'false'},stdio:['ignore','pipe','pipe']});
 let logs='';child.stdout.on('data',chunk=>logs+=chunk);child.stderr.on('data',chunk=>logs+=chunk);
 t.after(async()=>{if(child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}await rm(root,{recursive:true,force:true});});
 const base=`http://127.0.0.1:${port}`;
 for(let i=0;i<100;i++){try{const health=await fetch(base+'/health/version');if(health.ok && (await health.json()).pid===child.pid)break;}catch{}if(child.exitCode!==null)throw new Error(logs);await new Promise(resolve=>setTimeout(resolve,100));}
 let cookie='';
 const call=async(path,body)=>{const response=await fetch(base+path,{method:body?'POST':'GET',redirect:'manual',headers:{cookie,origin:base,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});const set=response.headers.get('set-cookie');if(set)cookie=set.split(';')[0];return response;};
 let response=await call('/api/access/login',{username:'xuwanxi',password:'jinhu888'});assert.equal(response.status,200);assert.equal((await response.json()).next,'/account');
 assert.equal((await call('/')).headers.get('location'),'/account');
 response=await call('/api/access/security',{currentPassword:'jinhu888',newPassword:'localmedia888'});assert.equal(response.status,200);assert.equal((await response.json()).next,'/media?project=jinhu-smart-park');
 assert.equal((await call('/')).headers.get('location'),'/media?project=jinhu-smart-park');
 assert.equal((await call('/login')).headers.get('location'),'/media?project=jinhu-smart-park');
 for(const path of ['/media?project=anksen-agent-studio','/?project=anksen-agent-studio','/projects?project=anksen-agent-studio','/actions?project=jinhu-smart-park','/cockpit?project=jinhu-smart-park','/api/actions/latest','/api/actions/foreign-run','/api/action-log/latest','/api/governed-runs','/api/runtime/identity-usage']) assert.equal((await call(path)).status,403,path);
 assert.equal((await call('/api/actions/foreign-run/cancel',{})).status,403);
 response=await call('/media?project=jinhu-smart-park');assert.equal(response.status,200);const html=await response.text();assert.match(html,/影音工作台/);assert.doesNotMatch(html,/href="\/capability-apps(?:[?"])/);assert.doesNotMatch(html,/id="action-(?:project|log|run)/);
 const releaseResponse=await fetch(base+'/health/version');
 assert.equal(releaseResponse.headers.get('cache-control'),'no-store');
 const {sha}=await releaseResponse.json();
 assert.equal(html.match(/id="release-notice"[^>]*data-release-sha="([^"]+)" hidden/)?.[1],sha);
 assert.match(html,/src="\/assets\/release-notice\.js"/);
 const refreshed=await call('/media?project=jinhu-smart-park');
 assert.equal(refreshed.status,200);
 assert.equal(refreshed.headers.has('set-cookie'),false);
 assert.match(await refreshed.text(),/id="release-notice"/);
 const signedOut=await fetch(base+'/media?project=jinhu-smart-park');
 assert.doesNotMatch(await signedOut.text(),/id="release-notice"/);
 assert.equal((await call('/api/media-workbench/projects/jinhu-smart-park/state')).status,200);
 assert.equal((await call('/api/media-workbench/projects/anksen-agent-studio/state')).status,403);
 response=await call('/api/access/login',{username:'xuwanxi',password:'localmedia888'});assert.equal((await response.json()).next,'/media?project=jinhu-smart-park');
 const ordinaryCookie=cookie;
 response=await call('/api/access/login',{username:'fixtureadmin',password:'fixture-owner-pass'});assert.equal((await response.json()).next,'/');response=await call('/');assert.equal(response.status,200);assert.match(await response.text(),/href="\/capability-apps(?:[?"])/);
 // Revocation is resolved from current membership data on each request.
 const memberships=JSON.parse(await readFile(join(root,'access-memberships.json'),'utf8'));memberships.memberships[0].project_allowlist=[];await writeFile(join(root,'access-memberships.json'),JSON.stringify(memberships));cookie=ordinaryCookie;assert.equal((await call('/media?project=jinhu-smart-park')).status,403);
 memberships.memberships[0].project_allowlist=['jinhu-smart-park'];await writeFile(join(root,'access-memberships.json'),JSON.stringify(memberships));
 if(process.env.STUDIO_ISOLATION_BROWSER==='1'){
  console.log('BROWSER_READY '+base+' local fixture xuwanxi');
  await once(process,'SIGTERM');
 }
});
