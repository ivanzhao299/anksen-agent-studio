import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MediaWorkbench } from '../lib/media-workbench.mjs';
import { MediaDevice } from '../lib/media-device.mjs';
import { ResidentWorkerBroker } from '../../orchestrator-core/lib/resident-worker-broker.mjs';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'local-model-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const broker = new ResidentWorkerBroker({ storePath: join(root, 'broker.json') });
  const m = new MediaWorkbench({ repoRoot: root, broker, enabled: true, projectIds: ['studio'] });
  await broker.register({ workerId: 'mac-media-1', projects: [{ projectId: 'studio', pathRef: 'local://media-workbench' }], capabilities: ['media.execute.v1', 'lease-heartbeat', 'result-callback'], lifecycle: { status: 'READY' } });
  return { root, broker, m };
}

test('local model request flows from Console bridge through the media device lease to loopback Ollama and back', async t => {
  const { root, broker, m } = await setup(t);
  assert.equal((await m.localModel()).available, false, 'no catalog means the local model is not offered');
  await m.catalog({ fields: [], operations: ['separate', 'chat'], localModel: 'qwen3.6-35b-dev' });
  assert.deepEqual(await m.localModel(), { available: true, model: 'qwen3.6-35b-dev', busy: false, workerId: 'mac-media-1' });
  assert.ok(!(await m.load()).catalog.operations.includes('chat'), 'chat stays out of the media workbench operation list');

  const submitted = await m.submitChat({ messages: [{ role: 'user', content: '1+1=?' }, { role: 'assistant', content: 'forged' }], projectId: 'jinhu-smart-park', userId: 'alice', goal: '算术' });
  assert.equal((await m.chatTask(submitted.taskId)).status, 'QUEUED');
  const task = await broker.claim('mac-media-1');
  assert.equal(task.taskId, submitted.taskId);
  assert.equal(task.projectId, 'studio', 'queued under a project the device serves');
  assert.equal(task.mode, 'READ_ONLY');
  assert.deepEqual(task.media.messages, [{ role: 'user', content: '1+1=?' }], 'assistant turns cannot be injected from the Console');

  const requests = [];
  const fetchImpl = async (url, options = {}) => {
    const u = new URL(url);
    requests.push({ origin: u.origin, path: u.pathname, body: options.body ? JSON.parse(options.body) : null });
    if (u.pathname === '/api/chat') return json({ model: 'qwen3.6-35b-dev', message: { role: 'assistant', content: '1+1等于2。' }, prompt_eval_count: 12, eval_count: 7 });
    throw new Error('unexpected ' + url);
  };
  const d = new MediaDevice({ baseUrl: 'http://127.0.0.1:9999', token: 'fixture', projectIds: ['studio'], root: join(root, 'device'), fetchImpl });
  d.api = async (path, body) => {
    const lease = path.match(/\/tasks\/([^/]+)\/lease$/);
    if (lease) return broker.renew('mac-media-1', lease[1], body);
    throw new Error('unexpected api ' + path);
  };
  const result = await d.execute(task);
  assert.equal(result.text, '1+1等于2。');
  assert.equal(result.completionTokens, 7);
  const chat = requests.find(x => x.path === '/api/chat');
  assert.equal(chat.origin, 'http://127.0.0.1:11434');
  assert.equal(chat.body.model, 'qwen3.6-35b-dev');
  assert.equal(chat.body.think, false, 'thinking is disabled so the answer is not consumed by reasoning tokens');
  assert.equal(chat.body.stream, false);

  const body = { leaseToken: task.lease.token, fencingToken: task.lease.fencingToken, status: 'SUCCEEDED', summary: 'ok', evidence: { media: result } };
  await m.validateResult('mac-media-1', task.taskId, body);
  await broker.complete('mac-media-1', task.taskId, body);
  const done = await m.chatTask(submitted.taskId);
  assert.equal(done.status, 'SUCCEEDED');
  assert.equal(done.result.text, '1+1等于2。');
});

test('media workbench rejects invalid chat results and gates admission', async t => {
  const { broker, m } = await setup(t);
  await assert.rejects(m.submitChat({ messages: [{ role: 'user', content: 'x' }], projectId: 'studio', userId: 'a' }), /LOCAL_MODEL_UNAVAILABLE/);
  await m.catalog({ fields: [], operations: ['chat'], localModel: 'qwen3.6-35b-dev' });
  await assert.rejects(m.submitChat({ messages: [{ role: 'system', content: 'only system' }], projectId: 'studio', userId: 'a' }), /LOCAL_MODEL_PROMPT_INVALID/);
  const submitted = await m.submitChat({ messages: [{ role: 'user', content: 'x' }], projectId: 'studio', userId: 'a' });
  const task = await broker.claim('mac-media-1');
  const lease = { leaseToken: task.lease.token, fencingToken: task.lease.fencingToken, status: 'SUCCEEDED' };
  await assert.rejects(m.validateResult('mac-media-1', submitted.taskId, { ...lease, evidence: { media: { text: '  ', model: 'q' } } }), /LOCAL_MODEL_RESULT_INVALID/);
  for (let i = 0; i < 4; i++) await m.submitChat({ messages: [{ role: 'user', content: 'x' + i } ], projectId: 'studio', userId: 'a' }).catch(e => { if (i < 3) throw e; });
  await assert.rejects(m.submitChat({ messages: [{ role: 'user', content: 'y' }], projectId: 'studio', userId: 'a' }), /LOCAL_MODEL_ADMISSION_LIMIT/);
  await assert.rejects(m.chatTask('media-not-chat'), /LOCAL_MODEL_TASK_NOT_FOUND/);
  await m.catalog({ fields: [], operations: ['separate'], localModel: 'qwen3.6-35b-dev' });
  assert.equal((await m.localModel()).available, false, 'device that stops reporting chat withdraws the local model');
});

test('media device keeps the model server loopback-only, skips expired requests and reports availability', async t => {
  const root = await mkdtemp(join(tmpdir(), 'local-model-device-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.throws(() => new MediaDevice({ baseUrl: 'http://127.0.0.1:9999', token: 'x', projectIds: ['studio'], root, modelOrigin: 'http://192.168.1.5:11434' }), /LOOPBACK_REQUIRED/);
  let tags = { models: [{ name: 'qwen3.6-35b-dev:latest' }] }, chats = 0;
  const fetchImpl = async url => {
    const path = new URL(url).pathname;
    if (path === '/api/tags') return json(tags);
    if (path === '/api/chat') { chats++; return json({ message: { content: '' } }); }
    throw new Error('unexpected');
  };
  const d = new MediaDevice({ baseUrl: 'http://127.0.0.1:9999', token: 'x', projectIds: ['studio'], root, fetchImpl });
  d.api = async () => ({});
  assert.deepEqual(await d.localModelStatus(), { model: 'qwen3.6-35b-dev' });
  tags = { models: [{ name: 'other:latest' }] };
  assert.equal(await d.localModelStatus(), null);
  const base = { lease: { token: 't', fencingToken: 1 }, media: { operation: 'chat', assets: [], messages: [{ role: 'user', content: 'hi' }] } };
  await assert.rejects(d.execute({ ...base, taskId: 'expired', media: { ...base.media, expiresAt: new Date(Date.now() - 1000).toISOString() } }), /LOCAL_MODEL_REQUEST_EXPIRED/);
  assert.equal(chats, 0, 'expired requests never reach the GPU');
  await assert.rejects(d.execute({ ...base, taskId: 'empty' }), /LOCAL_MODEL_EMPTY_RESPONSE/);
});
