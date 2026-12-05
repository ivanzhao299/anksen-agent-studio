import test from 'node:test';
import assert from 'node:assert/strict';
import {renderConsolePage} from './render.mjs';
import {compactPageHeading} from './surface-system.mjs';
const owner={authenticated:true,capabilities:['*'],project_allowlist:['*']};

test('page heading promotion preserves actions and detail dialog titles',()=>{
  const source='<section class="product-hero"><div><h2>财务平台</h2></div><button id="create">新建</button></section><dialog><h2>业务详情</h2></dialog>';
  const result=compactPageHeading(source,'财务');
  assert.equal(result.title,'财务平台');
  assert.match(result.content,/<button id="create">新建<\/button>/);
  assert.match(result.content,/<dialog><h2>业务详情<\/h2><\/dialog>/);
  assert.doesNotMatch(result.content,/<h2>财务平台/);
  const media=compactPageHeading('<div class="mw-head ui-toolbar"><div><h1>影音工作台</h1></div><label>所属项目<select></select></label></div>','影音');
  assert.equal(media.title,'影音工作台');
  assert.doesNotMatch(media.content,/<h1>/);
  assert.match(media.content,/<select>/);
});

test('business and settings pages have one main heading and retain operational controls',async()=>{
  for(const path of ['/finance','/hr','/projects','/agent-admin','/account','/config']){
    const html=await renderConsolePage(path,owner),main=html.split('<main>')[1].split('</main>')[0];
    assert.equal((main.match(/<h1[ >]/g)||[]).length,1,path);
  }
  const html=await renderConsolePage('/finance',owner);
  assert.match(html,/id="business-filter-apply"/);
  assert.match(html,/id="business-delegation-confirm"/);
  assert.match(html,/expectedObjectVersion/);
});

test('read-only role does not gain write controls from presentation refinement',async()=>{
  const auth={authenticated:true,user:{user_id:'reader'},roles:[{role_id:'viewer'}],capabilities:['finance.read'],project_allowlist:['*']};
  const html=await renderConsolePage('/finance',auth);
  assert.doesNotMatch(html,/<button[^>]+id="business-create"/);
});
