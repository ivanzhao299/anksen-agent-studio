import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
export const adminFile = root => join(root, 'access-administration.json');
export async function readAdministration(root) {
  try { return JSON.parse(await readFile(adminFile(root), 'utf8')); }
  catch (e) { if(e.code === 'ENOENT') return null; throw e; }
}
export async function atomicJson(path, value) {
  await mkdir(dirname(path), {recursive:true});
  const temporary = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temporary, JSON.stringify(value,null,2)+'\n', {mode:0o600}); await rename(temporary,path); }
  finally { await rm(temporary,{force:true}); }
}
// A single atomic snapshot commits users, memberships, roles and audit together.
// Cross-process contention fails closed; no stale lock is silently stolen.
export async function administrationTransaction(root, operation) {
  await mkdir(root,{recursive:true}); const lock = join(root,'.access-administration.lock');
  try { await mkdir(lock); } catch(e) { if(e.code==='EEXIST') throw Object.assign(new Error('权限正在更新，请稍后重试。'),{status:409}); throw e; }
  try { return await operation(await readAdministration(root)); }
  finally { await rm(lock,{recursive:true,force:true}); }
}
export async function persistAccessDocument(root,key,document) {
  return administrationTransaction(root,async state=>{
    if(!state) { await atomicJson(join(root,`access-${key}.json`),document); return; }
    if(document.access_revision!==state[key].access_revision) throw Object.assign(new Error('账号资料已变化，请刷新后重试。'),{status:409});
    state[key]=document; state.revision++; state[key].access_revision=state.revision;
    await atomicJson(adminFile(root),state);
  });
}
