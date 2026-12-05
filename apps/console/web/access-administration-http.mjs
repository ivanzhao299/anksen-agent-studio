import { administrationView, mutateAdministration } from '../../../packages/access-center/lib/access-administration.mjs';
import { permits } from '../../../packages/access-center/lib/media-permissions.mjs';
export async function handleAccessAdministration({request,response,pathname,accessBundle,accessContext,sendJson,readJsonBody,requireSameOrigin,projectIds=[]}) {
 if(!pathname.startsWith('/api/access/admin')) return false;
 try {
  if(!accessContext.authenticated||!permits(accessContext,'access.manage')||accessContext.user.must_change_password) {sendJson(response,403,{reason:'需要管理员权限，并完成首次密码修改。'});return true;}
  if(pathname!=='/api/access/admin') {sendJson(response,404,{reason:'操作不存在。'});return true;}
  if(request.method==='GET')sendJson(response,200,administrationView(accessBundle,accessContext,projectIds));
  else if(request.method==='POST') {
    if(!requireSameOrigin(request)) {sendJson(response,403,{reason:'请在本站内操作。'});return true;}
    const {revision,...input}=await readJsonBody(request);
    sendJson(response,200,await mutateAdministration(accessContext.user.user_id,revision,input));
  } else sendJson(response,405,{reason:'不支持此请求方式。'});
 }catch(error){sendJson(response,error.status??400,{reason:error.message});}return true;
}
