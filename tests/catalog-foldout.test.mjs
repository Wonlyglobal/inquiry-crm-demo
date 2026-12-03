import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalogFoldout,foldoutFactQuestion,foldoutFactReply,foldoutFeatureModel,matchFoldoutFeatures,foldoutNamingQuestion,foldoutNamingReply,foldoutPageReply} from '../supabase/functions/agent-conversation/catalog-foldout.mjs';
import {compareFoldoutFeatures,conciseCatalogList} from '../supabase/functions/agent-conversation/catalog-list-answer.mjs';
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


test('old and full export model feature questions use the same authorized foldout and cite differences by page',async()=>{
 const catalog={products:[
  {model:'Q60 Max',category:'smart_lock',catalog:'c4',page:16,specs:{'Key features':'视频对讲、远程开锁'}},
  {model:'Q60Max',category:'smart_lock',catalog:'c2',page:65,specs:{'Key features':'视频对讲、指纹'}},
  {model:'Q60 Pro',category:'smart_lock',catalog:'c4',page:17,specs:{'Key features':'掌静脉识别'}},
  {model:'Q60 Max-L',category:'smart_lock',catalog:'c4',page:18,specs:{'Key features':'逗留抓拍'}},
 ],sources:[{id:'c4',edition:'V2'},{id:'c2',edition:'V1'}]};
 const replies=[];
 for(const question of ['Q60 Max 有哪些功能','Q60Max-G 有哪些功能']){
  const model=foldoutFeatureModel(question);
  const foldout=await loadCatalogFoldout(admin,async exactName=>{
   assert.equal(exactName,name);
   return {status:'available',assets:[asset]};
  },{featureModel:model});
  const answer=compareFoldoutFeatures(matchFoldoutFeatures(foldout,model),foldout,catalog);
  assert.match(answer,/^Q60Max-G（海外版），旧画册型号写作 Q60 Max、Q60Max/u);
  assert.match(answer,/共同列出视频对讲；真智能锁画册第16页另列远程开锁；零售画册第65页另列指纹/u);
  assert.match(answer,/来源：《Synthetic smart lock foldout.pdf》第2页/u);
  assert.match(answer,/来源：真智能锁画册（V2）第16页、零售画册（V1）第65页/u);
  assert.doesNotMatch(answer,/掌静脉识别|逗留抓拍|第17页|第18页/u);
  replies.push(answer);
 }
 assert.equal(replies[0],replies[1]);
 assert.equal(foldoutFeatureModel('Q60 Max 和 Q60 Pro 有哪些功能'),null);
 assert.equal(foldoutFeatureModel('Q60 Max 第九版有哪些功能'),null);
 assert.equal(foldoutFeatureModel('Q60Max-G 门厚是多少'),null);
 assert.equal(await loadCatalogFoldout(admin,()=>assert.fail('an unmatched variant must not read materials'),{featureModel:'Q60Max-L'}),null);
});

test('formal series lookup answers both directions and keeps the file page',()=>{
 const foldout={exportSuffix:'-G',file:{name},products:[
  {model:'Q60Max-G',page:2,specs:{Type:'4.0 远感识别系列'}},
  {model:'Q10Pro-G',page:2,specs:{Type:'3.0 人脸识别系列'}},
 ]};
 for(const q of ['Q60Max-G 属于王力智能锁的几点零系列？','Q60 Max 是几点零？']){
  assert.match(foldoutFactReply(foldout,foldoutFactQuestion(q)),/Q60Max-G 属于 4\.0 远感识别系列[\s\S]*第 2 页/);
 }
 assert.match(foldoutFactReply(foldout,foldoutFactQuestion('什么锁属于四点零系列？')),/Q60Max-G/);
 assert.equal(foldoutFactQuestion('Q60Max-G 有哪些功能？'),null);
 assert.match(foldoutFactReply(foldout,foldoutFactQuestion('Q62Max-G 属于哪个系列？')),/暂未找到 Q62Max-G/);
});

test('record reply cites only the verified page of the authorized edition',()=>{
 const q=foldoutFactQuestion('王力安防获得的是哪项吉尼斯世界纪录？');
 assert.equal(q.kind,'record');
 assert.match(foldoutFactReply(null,q),/暂未取得/);
 assert.match(foldoutFactReply({file:{name}},q),/尚未核对/);
 assert.match(foldoutFactReply({file:{name},recordPage:1},q),/最长时间技术性开锁[\s\S]*第 1 页/);
 assert.equal(foldoutFactQuestion('王力吉尼斯世界纪录挑战进行了多久？'),null);
});
