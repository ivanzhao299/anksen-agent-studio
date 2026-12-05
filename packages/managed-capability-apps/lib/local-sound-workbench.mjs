// Fixed loopback Gradio adapter. No shell, caller-selected host, or arbitrary file reads.
const origin = 'http://127.0.0.1:7868';
export class LocalSoundWorkbench {
  constructor({fetchImpl=fetch,checkLease=()=>{}}={}) {this.fetch=fetchImpl;this.checkLease=checkLease;}
  async request(path,options={},timeout=30000) {
    this.checkLease();
    const response=await this.fetch(origin+path,{...options,redirect:'error',signal:AbortSignal.timeout(timeout)});
    if(!response.ok)throw new Error(`本地声音工作台请求失败（${response.status}），请检查服务状态。`);
    return response;
  }
  async operations() {
    try {const config=await(await this.request('/config',{},3000)).json();const names=new Set(config.dependencies?.map(d=>d.api_name));return [...(names.has('asr')?['transcribe']:[]),...(names.has('music')?['music']:[])];}
    catch {return [];}
  }
  async upload(raw,name) {
    const data=new FormData();data.append('files',new Blob([raw]),name);
    const paths=await(await this.request('/gradio_api/upload',{method:'POST',body:data})).json();
    if(!Array.isArray(paths)||typeof paths[0]!=='string')throw new Error('声音工作台没有返回上传文件。');
    return {path:paths[0],orig_name:name,meta:{_type:'gradio.FileData'}};
  }
  async submit(operation,data) {
    if(!['asr','music'].includes(operation))throw new Error('SOUND_OPERATION_INVALID');
    const result=await(await this.request('/gradio_api/call/'+operation,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({data})})).json();
    if(!/^[a-zA-Z0-9_-]{1,120}$/.test(result.event_id??''))throw new Error('声音工作台未返回可追踪任务编号。');
    return result.event_id;
  }
  async result(operation,eventId) {
    if(!['asr','music'].includes(operation)||!/^[a-zA-Z0-9_-]{1,120}$/.test(eventId))throw new Error('SOUND_EVENT_INVALID');
    const response=await this.request('/gradio_api/call/'+operation+'/'+eventId,{},3600000);
    const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',event='',payload='',total=0;
    try {while(true){this.checkLease();const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>20*1024**2)throw new Error('声音任务返回内容过大。');buffer+=decoder.decode(value,{stream:true});let end;
      while((end=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,end).replace(/\r$/,'');buffer=buffer.slice(end+1);
        if(line.startsWith('event:'))event=line.slice(6).trim();
        else if(line.startsWith('data:'))payload+=line.slice(5).trimStart();
        else if(!line){if(event==='error')throw new Error('本地声音任务失败，请在声音工作台检查模型和任务日志。');if(event==='complete'){const data=JSON.parse(payload);if(!Array.isArray(data))throw new Error('声音任务结果无效。');return data;}event='';payload='';}
      }
    }}finally{await reader.cancel().catch(()=>{});}
    throw new Error('声音任务连接已结束但未收到结果；保留任务编号，请勿重复提交。');
  }
  async file(value) {
    if(!value||typeof value.path!=='string')throw new Error('SOUND_OUTPUT_MISSING');
    // Build the fixed local file endpoint ourselves; never follow a supplied URL.
    const response=await this.request('/gradio_api/file='+encodeURIComponent(value.path),{},90000);
    const max=100*1024**2,reader=response.body.getReader(),chunks=[];let size=0;
    try{while(true){this.checkLease();const {done,value:chunk}=await reader.read();if(done)break;size+=chunk.length;if(size>max)throw new Error('SOUND_OUTPUT_TOO_LARGE');chunks.push(Buffer.from(chunk));}}finally{await reader.cancel().catch(()=>{});}
    return Buffer.concat(chunks);
  }
}

const stamp=seconds=>{const ms=Math.round(seconds*1000);return `${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;};
export function transcriptionArtifacts(data) {
  if(typeof data?.text!=='string'||data.text.length>200000||!Array.isArray(data.segments)||data.segments.length>20000)throw new Error('TRANSCRIPT_INVALID');
  let previous=0;const words=[],segments=data.segments.map(segment=>{
    const {start,end,text}=segment;
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<previous||end<=start||typeof text!=='string')throw new Error('TRANSCRIPT_TIMESTAMPS_INVALID');previous=start;
    for(const word of segment.words??[]){if(!Number.isFinite(word.start)||!Number.isFinite(word.end)||word.start<0||word.end<word.start||typeof word.word!=='string')throw new Error('TRANSCRIPT_WORDS_INVALID');words.push({word:word.word,start:word.start,end:word.end});}
    return {start,end,text,words:(segment.words??[]).map(w=>({word:w.word,start:w.start,end:w.end}))};
  });
  if(!segments.length||!words.length)throw new Error('没有识别到带时间戳的语音，请换用清晰的人声录音。');
  const normalized={text:data.text,language:data.language??'zh',segments};
  return {text:data.text,wordCount:words.length,json:Buffer.from(JSON.stringify(normalized,null,2)),srt:Buffer.from(segments.map((s,i)=>`${i+1}\n${stamp(s.start)} --> ${stamp(s.end)}\n${s.text.replace(/\r?\n/g,' ').trim()}\n`).join('\n'))};
}
