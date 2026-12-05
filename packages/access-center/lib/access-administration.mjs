import { randomUUID } from 'node:crypto';
import { accessDataRoot, loadAccessCenter, resolveUserProfile, passwordHash, evaluateStudioPassword } from './access-center-utils.mjs';
import { administrationTransaction, atomicJson, adminFile } from './access-admin-store.mjs';
import { mediaPermissions, permits } from './media-permissions.mjs';
const fail = (message,status=400) => {throw Object.assign(new Error(message),{status});};
const safeUser = ({password_hash,...user}) => user;
const strings = (value,label) => { if(!Array.isArray(value)||value.length>150||value.some(v=>typeof v!=='string'||v.length>120)) fail(`${label}格式不正确。`); return [...new Set(value)]; };
const name = value => {const v=String(value??'').trim(); if(!v||v.length>80) fail('名称应为 1–80 个字。');return v;};
const locked = role => role.role_id === 'platform_owner' || role.capabilities?.includes('*');
export function administrationView(bundle,actor,knownProjects=[]) {
  if(!permits(actor,'access.manage')) fail('需要用户与权限管理权限。',403);
  const workspace=actor.workspace_id;
  const members=bundle.memberships.memberships.filter(m=>m.workspace_id===workspace);
  const users=bundle.users.users.filter(u=>members.some(m=>m.user_id===u.user_id)).map(u=>({...safeUser(u),membership:members.find(m=>m.user_id===u.user_id),effective_capabilities:resolveUserProfile(bundle,u.user_id).capabilities}));
  const labels = new Map(mediaPermissions.map(p=>[p.id,p]));
  const roleLabels={ 'context.read':'查看工作上下文','console.attachments':'上传附件','governance.read':'查看治理记录','autopilot.plan':'制定执行计划','autopilot.execute.local':'执行本地任务','proposal.review':'审阅提案','proposal.create':'创建提案','proposal.approve':'批准提案','proposal.reject':'拒绝提案','production.request':'申请生产操作','agent.runtime.readonly':'调用只读智能体','agent.runtime.status':'查看智能体状态','agent.manage':'管理智能体','multi_project.visible':'跨项目查看','work.read':'查看我的工作','media.read':'查看媒体应用','console.access':'登录工作台','access.manage':'管理用户与权限','project.read':'查看项目','credential.read':'查看凭据','runtime.read':'查看运行状态','worker.read':'查看执行设备','business.manage':'业务管理','business.operate':'业务操作','business.work.control':'控制业务任务','hr.read':'人力资源','finance.read':'财务管理','sales.read':'增长销售','strategy.read':'战略执行','manufacturing.read':'制造管理','smart_park.workspace':'智慧园区','design.read':'平面设计','cad.read':'工程 CAD','software_development.use':'软件开发'};
  return {revision:bundle.administration?.revision??0,users,roles:bundle.policy.roles.map(r=>({...r,locked:locked(r),user_count:members.filter(m=>m.role_ids?.includes(r.role_id)).length})),permissions:bundle.policy.capability_catalog.map(id=>labels.get(id)??{id,label:roleLabels[id]??id,group:'平台与业务'}),plans:bundle.plans.plans.map(p=>({plan_id:p.plan_id,display_name:p.display_name})),audit:(bundle.administration?.audit??[]).slice(-100).reverse(),actor_id:actor.user.user_id,projects:[...new Set([...(actor.project_allowlist??[]),...knownProjects.filter(id=>actor.project_allowlist.includes("*")||actor.project_allowlist.includes(id))])]};
}
export async function mutateAdministration(actorId,expectedRevision,input,{root=accessDataRoot,load=loadAccessCenter}={}) {
 return administrationTransaction(root,async previous=>{
  const bundle=await load(),actor=resolveUserProfile(bundle,actorId);
  if(!permits(actor,'access.manage')) fail('需要用户与权限管理权限。',403);
  if(expectedRevision!==(previous?.revision??0)) fail('权限已被其他管理员更新，请刷新后重试。',409);
  const draft=structuredClone(previous??{revision:0,users:bundle.users,memberships:bundle.memberships,roles:bundle.policy.roles,audit:[]});
  const workspace=actor.workspace_id;
  const caps=value=>{const ids=strings(value,'权限'); if(ids.some(id=>!bundle.policy.capability_catalog.includes(id)))fail('包含未知权限。'); if(ids.some(id=>!permits(actor,id)))fail('不能授予超出自身权限的能力。',403);return ids;};
  const scope=value=>{const ids=strings(value,'项目');if(!actor.project_allowlist.includes('*')&&ids.some(id=>!actor.project_allowlist.includes(id)))fail('不能授予超出自身范围的项目。',403);return ids;};
  const roleSelection=value=>{const ids=strings(value,'角色');if(!ids.length)fail('至少选择一个角色。');for(const id of ids){const role=draft.roles.find(r=>r.role_id===id);if(!role||role.enabled===false||locked(role))fail('不能分配此角色。',403);caps(role.capabilities);}return ids;};
  let targetId=input.user_id??input.role_id, before=null, after=null;
  if(input.kind==='user.create') {
    const username=String(input.username??'').trim().toLowerCase();if(!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(username))fail('用户名使用 3–40 位字母、数字、点、横线或下划线。');
    if(draft.users.users.some(u=>u.username.toLowerCase()===username))fail('用户名已存在。',409);
    const password=String(input.password??'');if(!evaluateStudioPassword(password,username).valid)fail('密码至少 8 位，不含空格、用户名或常见弱密码。');
    const roles=roleSelection(input.role_ids),projects=scope(input.project_allowlist),plan=bundle.plans.plans.find(p=>p.plan_id===input.plan_id);if(!plan)fail('请选择有效套餐。');
    const occupied=draft.memberships.memberships.filter(m=>m.workspace_id===workspace&&m.plan_id===plan.plan_id&&m.status==='ACTIVE').length;
    if(plan.seat_limit&&occupied>=plan.seat_limit)fail('套餐可用席位不足。',409);
    if(Number(plan.project_scope_limit)>0&&(projects.includes('*')||projects.length>plan.project_scope_limit))fail('超出套餐项目数量。');
    targetId=`studio-${randomUUID()}`;
    after={user_id:targetId,username,display_name:name(input.display_name),status:'ACTIVE',primary_role_id:roles[0],role_ids:roles,default_plan_id:plan.plan_id,password_hash:passwordHash(password,randomUUID()),must_change_password:true,auth_version:0};
    draft.users.users.push(after);draft.memberships.memberships.push({membership_id:`membership-${randomUUID()}`,user_id:targetId,workspace_id:workspace,status:'ACTIVE',role_ids:roles,plan_id:plan.plan_id,project_allowlist:projects,capability_grants:[],capability_denies:[]});
  } else if(input.kind?.startsWith('user.')) {
    const user=draft.users.users.find(u=>u.user_id===input.user_id),member=draft.memberships.memberships.find(m=>m.user_id===input.user_id&&m.workspace_id===workspace);
    if(!user||!member)fail('用户不存在。',404);
    if((member.role_ids??user.role_ids??[]).some(id=>locked(draft.roles.find(r=>r.role_id===id)??{})))fail('平台所有者账号受保护。',403);
    // An administrator cannot edit an account with powers or scope they do not possess.
    const targetProfile=resolveUserProfile(bundle,user.user_id);if(targetProfile.capabilities.some(id=>!permits(actor,id)))fail('目标用户权限超出你的管理范围。',403);
    scope(member.project_allowlist??[]);before={user:safeUser(user),membership:structuredClone(member)};
    if(input.kind==='user.update') {
      const roles=roleSelection(input.role_ids),projects=scope(input.project_allowlist),grants=caps(input.capability_grants??[]),denies=caps(input.capability_denies??[]);
      if(!['ACTIVE','DISABLED'].includes(input.status))fail('账号状态不正确。');
      if(user.user_id===actorId&&(input.status!=='ACTIVE'||!roles.some(id=>draft.roles.find(r=>r.role_id===id)?.capabilities.includes('access.manage'))||denies.includes('access.manage')||denies.includes('console.access')))fail('不能禁用自己或移除自身管理权限。',403);
      const plan=bundle.plans.plans.find(p=>p.plan_id===member.plan_id);
      if(Number(plan?.project_scope_limit)>0&&(projects.includes('*')||projects.length>plan.project_scope_limit))fail('超出套餐项目数量。');
      user.display_name=name(input.display_name);user.status=input.status;user.role_ids=roles;user.primary_role_id=roles[0];
      member.status=input.status==='ACTIVE'?'ACTIVE':'SUSPENDED';Object.assign(member,{role_ids:roles,project_allowlist:projects,capability_grants:grants,capability_denies:denies});
      if(input.status==='DISABLED')user.auth_version=(user.auth_version??0)+1;
    } else if(input.kind==='user.password') {
      const password=String(input.password??'');if(!evaluateStudioPassword(password,user.username).valid)fail('密码至少 8 位，不含空格、用户名或常见弱密码。');
      user.password_hash=passwordHash(password,randomUUID());user.auth_version=(user.auth_version??0)+1;user.must_change_password=true;
    } else fail('不支持此用户操作。');
    after={user:safeUser(user),membership:member};
  } else if(input.kind?.startsWith('role.')) {
    let role=draft.roles.find(r=>r.role_id===input.role_id);
    if(role&&locked(role))fail('平台所有者角色受保护。',403);
    if(role) {caps(role.capabilities);before=structuredClone(role);}
    const affected=draft.memberships.memberships.filter(m=>m.role_ids?.includes(input.role_id));
    for(const member of affected){if(member.workspace_id!==workspace)fail('角色还用于其他工作区，不能在这里修改。',403);scope(member.project_allowlist??[]);}
    if(input.kind==='role.delete') {if(!role)fail('角色不存在。',404);if(affected.length)fail('角色仍被用户使用，请先更换角色。',409);draft.roles=draft.roles.filter(r=>r!==role);}
    else if(['role.create','role.update','role.copy'].includes(input.kind)) {
      if(input.kind==='role.update'&&!role)fail('角色不存在。',404);
      const next={role_id:input.kind==='role.update'?role.role_id:`custom-${randomUUID()}`,display_name:name(input.display_name),capabilities:caps(input.capabilities??[]),enabled:input.enabled===true,direct_execute_max_risk:'LOW'};
      if(input.kind==='role.update') {if(affected.some(m=>m.user_id===actorId)&&(!next.enabled||!next.capabilities.includes('access.manage')||!next.capabilities.includes('console.access')))fail('不能移除自身管理权限。',403);Object.assign(role,next);}
      else {draft.roles.push(next);role=next;}after=role;targetId=role.role_id;
    } else fail('不支持此角色操作。');
  } else fail('不支持此操作。');
  // Audit is in the same commit as account changes. Never retain passwords or hashes.
  draft.audit.push({event_id:randomUUID(),occurred_at:new Date().toISOString(),actor_user_id:actorId,kind:input.kind,target_id:targetId,before,after:input.kind==='user.create'?safeUser(after):after});
  draft.revision++;draft.users.access_revision=draft.revision;draft.memberships.access_revision=draft.revision;
  await atomicJson(adminFile(root),draft);
  return {status:'PASS',revision:draft.revision,target_id:targetId};
 });
}
