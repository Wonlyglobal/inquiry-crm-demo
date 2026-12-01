import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalogFoldout,foldoutNamingQuestion,foldoutNamingReply,foldoutPageReply} from '../supabase/functions/agent-conversation/catalog-foldout.mjs';
import {conciseCatalogList} from '../supabase/functions/agent-conversation/catalog-list-answer.mjs';
import {namedMaterialRequest} from '../supabase/functions/agent-conversation/named-material.mjs';

const name='Synthetic smart lock foldout.pdf';
const sha256='a'.repeat(64);
const manifest={schema:'smart-lock-foldout-v1',name,sha256,exportSuffix:'-G',products:[{model:'Q60Max-G',page:2,specs:{'Key features':'视频对讲'}}]};
const admin={storage:{from:()=>({download:async()=>({data:new Blob([JSON.stringify(manifest)])})})}};
const asset={id:'11111111-2222-3333-4444-555555555555',name,type:'文档',versionLabel:'V1',isCurrentVersion:true,document:{sha256,status:'ready',pages_total:2}};

test('foldout requires current authorized matching bytes and preserves the exact variant and page',async()=>{
 const foldout=await loadCatalogFoldout(admin,async filename=>{assert.equal(filename,name);return {status:'available',assets:[asset]}});
 const q=namedMaterialRequest(`物料《${name}》第2页有哪些型号？`);
 assert.equal(q.kind,'model_page');
 assert.ok(foldoutNamingQuestion('海外版智能锁型号的命名规则是什么？'));
 assert.ok(!foldoutNamingQuestion('Q60Max-G 有哪些功能？'));
 assert.match(foldoutNamingReply(foldout),/统一以 -G 结尾.*回答会为旧画册的海外版型号补上后缀/u);
 assert.match(foldoutPageReply(foldout,q.page).answer,/Q60Max-G\n来源：.*第 2 页/u);
 assert.doesNotMatch(foldoutPageReply(foldout,3).answer,/第 3 页/u);
 const catalog={products:[...foldout.products,{model:'Q60 Max',category:'smart_lock',catalog:'c4',page:6}],sources:[foldout.source]};
 const answer=conciseCatalogList({kind:'list',categories:['smart_lock']},catalog,{status:'available'});
 assert.match(answer,/正式折页中的型号[\s\S]*1\. Q60Max-G[\s\S]*2\. Q60 Max[\s\S]*来源：Q60Max-G · 智能锁正式折页（V1）第2页/u);
 for(const assets of [[],[{...asset,isCurrentVersion:false}],[{...asset,document:{...asset.document,sha256:'b'.repeat(64)}}]]){
  assert.equal(await loadCatalogFoldout(admin,async()=>({status:'available',assets})),null);
 }
});


test('legacy overseas names display the new suffix while the citations keep the original spelling',async()=>{
 const foldout=await loadCatalogFoldout(admin,async()=>({status:'available',assets:[asset]}));
 const catalog={exportSuffix:foldout.exportSuffix,sources:[foldout.source],products:[
  ...foldout.products,
  {model:'Q60 Max',category:'smart_lock',catalog:'c4',page:3,specs:{'Standard features':'Fingerprint'}},
  {model:'Q70',category:'smart_lock',catalog:'c2',page:5},
 ]};
 const answer=conciseCatalogList({kind:'list',categories:['smart_lock']},catalog,{status:'available'});
 assert.match(answer,/收录 2 个型号.*型号按新规则补后缀/u);
 assert.match(answer,/1\. Q60Max-G（海外版）[\s\S]*2\. Q70-G（旧画册型号/u);
 assert.match(answer,/旧画册原名 Q60 Max/u);
 assert.doesNotMatch(answer,/-G-G/u);
});
