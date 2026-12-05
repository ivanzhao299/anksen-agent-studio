import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalSoundWorkbench,transcriptionArtifacts} from '../lib/local-sound-workbench.mjs';
const transcript={text:'湖面晨光。',language:'zh',segments:[{start:0.125,end:2.5,text:'湖面晨光。',words:[{word:'湖面',start:.125,end:1},{word:'晨光。',start:1,end:2.5}],private_path:'/private/reference'}]};
test('transcription creates UTF-8 SRT and word timestamps while stripping private engine fields',()=>{
 const result=transcriptionArtifacts(transcript),json=JSON.parse(result.json);
 assert.equal(result.wordCount,2);assert.match(result.srt.toString(),/00:00:00,125 --> 00:00:02,500\n湖面晨光。/);
 assert.equal(json.segments[0].words[1].start,1);assert.doesNotMatch(result.json.toString(),/private_path|reference/);
 assert.throws(()=>transcriptionArtifacts({...transcript,segments:[{...transcript.segments[0],start:-1}]}),/TIMESTAMPS_INVALID/);
 assert.throws(()=>transcriptionArtifacts({...transcript,segments:[{...transcript.segments[0],words:[]}]}),/时间戳/);
});
test('Gradio upload, heartbeat SSE, and fixed-origin output retrieval never follow supplied file URLs',async()=>{
 const calls=[];const adapter=new LocalSoundWorkbench({fetchImpl:async(url,options={})=>{
  calls.push([url,options]);const path=new URL(url).pathname;
  if(path==='/config')return Response.json({dependencies:[{api_name:'asr'},{api_name:'music'}]});
  if(path==='/gradio_api/upload'){assert.equal(options.body.get('files').name,'source.wav');return Response.json(['/tmp/gradio/source.wav']);}
  if(path==='/gradio_api/call/asr')return Response.json({event_id:'owned-event'});
  if(path==='/gradio_api/call/asr/owned-event')return new Response('event: heartbeat\ndata: null\n\nevent: complete\ndata: ["文字",{"path":"/tmp/gradio/result.json"}]\n\n');
  if(path.startsWith('/gradio_api/file='))return Response.json(transcript);
  throw Error('unexpected route');
 }});
 assert.deepEqual(await adapter.operations(),['transcribe','music']);const file=await adapter.upload(Buffer.from('fixture'),'source.wav');
 assert.equal(file.meta._type,'gradio.FileData');const event=await adapter.submit('asr',[file]);const result=await adapter.result('asr',event);
 assert.equal(JSON.parse((await adapter.file({...result[1],url:'https://untrusted.example/secret'})).toString()).text,transcript.text);
 assert.ok(calls.every(([url,options])=>url.startsWith('http://127.0.0.1:7868/')&&options.redirect==='error'));
 await assert.rejects(adapter.submit('shell',[]),/OPERATION_INVALID/);await assert.rejects(adapter.result('asr','../../escape'),/EVENT_INVALID/);
});
test('model failure, missing completion and lost leases fail without synthesizing results',async()=>{
 const failed=new LocalSoundWorkbench({fetchImpl:async()=>new Response('event: error\ndata: null\n\n')});
 await assert.rejects(failed.result('music','x'),/声音任务失败/);
 failed.fetch=async()=>new Response('event: heartbeat\ndata: null\n\n');await assert.rejects(failed.result('music','x'),/勿重复提交/);
 failed.checkLease=()=>{throw Error('MEDIA_LEASE_LOST');};await assert.rejects(failed.upload(Buffer.from('x'),'x.wav'),/LEASE_LOST/);
});
