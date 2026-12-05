import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';

test('real sessions, atomic administration and HTTP media permissions fail closed',async t=>{
 const root=await mkdtemp(join(tmpdir(),'studio-access-'));t.after(()=>rm(root,{recursive:true,force:true}));process.env.STUDIO_ACCESS_DATA_DIR=root;
 const access=await import('../../../packages/access-center/lib/access-center-utils.mjs');
 const {mutateAdministration,administrationView}=await import('../../../packages/access-center/lib/access-administration.mjs');
 const {handleAccessAdministration}=await import('./access-administration-http.mjs');
 const {handleMediaWorkbenchPublic}=await import('./media-workbench-http.mjs');
 const workspace='anksen-agent-studio-local';
 const users={users:[{user_id:'owner',username:'admin',display_name:'管理员',status:'ACTIVE',role_ids:['platform_owner'],password_hash:access.passwordHash('fixture-pass', 'owner-salt')},{user_id:'viewer',username:'viewer',display_name:'同事',status:'ACTIVE',role_ids:['media_viewer'],password_hash:access.passwordHash('fixture-pass','viewer-salt')}]};
 const memberships={memberships:users.users.map(u=>({membership_id:'m-'+u.user_id,user_id:u.user_id,workspace_id:workspace,status:'ACTIVE',role_ids:u.role_ids,plan_id:'internal_preview',project_allowlist:u.user_id==='owner'?['*']:['studio'],capability_grants:[],capability_denies:[]}))};
 for(const [file,value] of Object.entries({'access-users.json':users,'access-memberships.json':memberships,'access-state.json':{workspace_id:workspace,session_store_path:join(root,'sessions.json')}}))await writeFile(join(root,file),JSON.stringify(value));
 const load=access.loadAccessCenter,profile=async id=>access.resolveUserProfile(await load(),id);
 let bundle=await load();const ownerSession=await access.createLocalSession(bundle,await profile('owner')),viewerSession=await access.createLocalSession(bundle,await profile('viewer'));
 let revision=0;const mutate=async input=>{const result=await mutateAdministration('owner',revision,input);revision=result.revision;return result;};
 await t.test('plans do not grant administration and suspended membership fails closed',async()=>{assert(!((await profile('viewer')).capabilities.includes('access.manage')));const cloned=structuredClone(await load());cloned.memberships.memberships[1].status='SUSPENDED';assert.equal(access.resolveUserProfile(cloned,'viewer').authenticated,false);});
 const initial=await readFile(join(root,'access-users.json'),'utf8');
 await t.test('create user and role with minimum eight character password, preserve all old hashes',async()=>{
  const role=await mutate({kind:'role.create',display_name:'仅配乐',enabled:true,capabilities:['console.access','video.read','media.music.generate']});
  const result=await mutate({kind:'user.create',username:'musicuser',display_name:'配乐同事',password:'abcdefgh',role_ids:[role.target_id],plan_id:'internal_preview',project_allowlist:['studio']});
  assert((await profile(result.target_id)).capabilities.includes('media.music.generate'));assert(!(await profile(result.target_id)).capabilities.includes('access.manage'));assert.equal((await load()).users.users[0].password_hash,JSON.parse(initial).users[0].password_hash);assert.equal(await readFile(join(root,'access-users.json'),'utf8'),initial);
 });
 await t.test('reject stale writes, owner changes, in-use role removal and ordinary user mutations',async()=>{
  await assert.rejects(mutateAdministration('owner',0,{kind:'role.create',display_name:'stale',capabilities:[]}),e=>e.status===409);
  await assert.rejects(mutate({kind:'user.update',user_id:'owner'}),e=>e.status===403);
  await assert.rejects(mutate({kind:'role.update',role_id:'platform_owner'}),e=>e.status===403);
  await assert.rejects(mutate({kind:'role.delete',role_id:'media_viewer'}),e=>e.status===409);
  await assert.rejects(mutateAdministration('viewer',revision,{kind:'role.create'}),e=>e.status===403);
 });
 let base;const sendJson=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));},readJsonBody=async req=>{let raw='';for await(const chunk of req)raw+=chunk;return JSON.parse(raw||'{}');};
 const invoked=[];const mediaWorkbench={actor: (auth,project)=>{if(!auth.project_allowlist.includes('*')&&!auth.project_allowlist.includes(project))throw Object.assign(new Error('scope'),{status:403});return{userId:auth.user.user_id};},dashboard:async()=>({items:[],device:{online:true}}),submit:async(actor,body)=>{invoked.push(body.operation);return{operation:body.operation};},initialize:async()=>({}),artifact:async()=>({}),selected:async()=>({})};
 const server=createServer(async(request,response)=>{try{const pathname=new URL(request.url,base).pathname,b=await load(),context=await access.resolveSessionContext(b,{session_token:request.headers.authorization});const args={request,response,pathname,accessBundle:b,accessContext:context,sendJson,readJsonBody,requireSameOrigin:r=>r.headers.origin===base};if(await handleAccessAdministration(args))return;if(!context.authenticated){sendJson(response,401,{});return;}await handleMediaWorkbenchPublic({...args,mediaWorkbench,evaluateConsoleRouteAccess:access.evaluateConsoleRouteAccess,sendCapabilityArtifact:(_req,res)=>sendJson(res,200,{})});}catch(e){sendJson(response,e.status??500,{reason:e.message});}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}`;t.after(()=>new Promise(r=>server.close(r)));
 const call=(path,body,token=viewerSession.token,origin=base)=>fetch(base+path,{method:body?'POST':'GET',headers:{authorization:token,origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
 await t.test('HTTP ordinary user cannot list/change users, roles, passwords or use CSRF',async()=>{
  assert.equal((await call('/api/access/admin')).status,403);
  for(const kind of ['user.create','user.update','user.password','role.create','role.update','role.delete'])assert.equal((await call('/api/access/admin',{kind,revision,user_id:'owner'})).status,403);
  assert.equal((await call('/api/access/admin',{kind:'role.create',revision},ownerSession.token,'https://foreign.example')).status,403);
  const view=await(await call('/api/access/admin',undefined,ownerSession.token)).json();assert(!JSON.stringify(view).includes('password_hash'));assert(!JSON.stringify(view.audit).includes('abcdefgh'));
 });
 await t.test('HTTP every media operation requires its own grant, not broad business permissions',async()=>{
  for(const operation of ['video','voice','profile','separate','transcribe','music','unknown'])assert.equal((await call('/api/media-workbench/projects/studio/runs',{operation})).status,403);
  assert.equal((await call('/api/media-workbench/projects/studio/uploads',{})).status,403);assert.equal((await call('/api/media-workbench/projects/other/state')).status,403);
  const m=(await load()).memberships.memberships.find(m=>m.user_id==='viewer');
  await mutate({kind:'user.update',user_id:'viewer',display_name:'同事',status:'ACTIVE',role_ids:['media_viewer'],project_allowlist:['studio'],capability_grants:['media.music.generate','business.manage'],capability_denies:['media.download']});
  assert.equal((await call('/api/media-workbench/projects/studio/runs',{operation:'music'})).status,201);
  for(const operation of ['video','voice','profile','separate','transcribe'])assert.equal((await call('/api/media-workbench/projects/studio/runs',{operation})).status,403);
  assert.equal((await call('/api/media-workbench/projects/studio/artifacts/blob')).status,403);
  assert.deepEqual(invoked,['music']);
  assert.deepEqual((await profile('viewer')).roles.map(r=>r.role_id),['media_viewer']);
 });
 await t.test('revocation is immediate for existing sessions; reset and disable invalidate sessions',async()=>{
  await mutate({kind:'user.update',user_id:'viewer',display_name:'同事',status:'ACTIVE',role_ids:['media_viewer'],project_allowlist:['studio'],capability_grants:[],capability_denies:[]});
  assert.equal((await call('/api/media-workbench/projects/studio/runs',{operation:'music'})).status,403);
  await mutate({kind:'user.password',user_id:'viewer',password:'abcdefgh'});assert.equal((await call('/api/media-workbench/projects/studio/state')).status,401);
  const auth=await access.authenticateLocalUser(await load(),'viewer','abcdefgh');assert.equal(auth.status,'ALLOW');assert.equal(auth.context.user.must_change_password,true);
  const newSession=await access.createLocalSession(await load(),auth.context);
  await mutate({kind:'user.update',user_id:'viewer',display_name:'同事',status:'DISABLED',role_ids:['media_viewer'],project_allowlist:['studio'],capability_grants:[],capability_denies:[]});
  assert.equal((await call('/api/media-workbench/projects/studio/state',undefined,newSession.token)).status,401);
 });
 await t.test('role disabling removes inherited permissions without stale global-role union',async()=>{const user=(await load()).users.users.find(u=>u.username==='musicuser'),role=user.role_ids[0];await mutate({kind:'role.update',role_id:role,display_name:'仅配乐',enabled:false,capabilities:['console.access','video.read','media.music.generate']});assert.deepEqual((await profile(user.user_id)).capabilities,[]);});
});
