export const mediaPermissions = [
  {id:'video.read',label:'查看影音工作台',group:'影音工作台'},
  {id:'media.video.generate',label:'生成视频',group:'影音工作台'},
  {id:'media.voice.generate',label:'自动配音、声音克隆与音色管理',group:'影音工作台'},
  {id:'media.transcribe.generate',label:'转写与字幕',group:'影音工作台'},
  {id:'media.music.generate',label:'生成配乐',group:'影音工作台'},
  {id:'media.upload',label:'上传素材',group:'影音工作台'},
  {id:'media.download',label:'预览与下载作品',group:'影音工作台'}
];
export const mediaOperationPermission = {video:'media.video.generate',voice:'media.voice.generate',dub:'media.voice.generate',profile:'media.voice.generate',separate:'media.voice.generate',transcribe:'media.transcribe.generate',music:'media.music.generate'};
export const mediaPresetRoles = [
  {role_id:'media_creator',display_name:'影音创作者',enabled:true,capabilities:['console.access',...mediaPermissions.map(p=>p.id)],direct_execute_max_risk:'LOW'},
  {role_id:'media_viewer',display_name:'影音查看者',enabled:true,capabilities:['console.access','video.read','media.download'],direct_execute_max_risk:'LOW'}
];
export function permits(context,capability) { return context?.authenticated === true && (context.capabilities?.includes('*') || context.capabilities?.includes(capability)); }
