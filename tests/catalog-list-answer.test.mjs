import test from 'node:test';import assert from 'node:assert/strict';
import {conciseCatalogList} from '../supabase/functions/agent-conversation/catalog-list-answer.mjs';
import {catalogIntent,catalogPrecheck} from '../supabase/functions/agent-conversation/catalog-knowledge.mjs';
test('list answer is bounded, relevant and preserves evidence limits',()=>{
 const catalog={sources:[{id:'c4',edition:'Synthetic V1'}],products:[...Array.from({length:20},(_,i)=>({model:'TEST'+i,category:'locks',catalog:'c4',page:i+1})),{model:'UNRELATED',category:'doors',catalog:'c3',page:1}]};
 const a=conciseCatalogList({kind:'list',categories:['locks']},catalog,{status:'available'});
 assert.match(a,/TEST0/);assert.match(a,/20 个型号/);assert.match(a,/先列 12/);assert.match(a,/Synthetic V1/);assert.match(a,/第1、2/);assert.match(a,/尚未人工核验/);assert.doesNotMatch(a,/UNRELATED|检索覆盖|竞品/);assert.ok(a.length<600);
 assert.match(conciseCatalogList({kind:'list',categories:['locks']},catalog,{status:'unavailable'}),/补充检索未完成/);
 assert.equal(conciseCatalogList({kind:'models'},catalog,null),null);
 assert.match(conciseCatalogList({kind:'list',categories:['none']},catalog,null),/不代表没有/);
});

test('overseas smart lock lists preserve model spelling and show only supported Chinese features',()=>{
 const catalog={products:[
  {model:'TEST FACE 900',category:'smart_lock',catalog:'c4',page:2,specs:{'Key features':'3D Face Recognition + Fingerprint'}},
  {model:'TEST-FACE-900',category:'smart_lock',catalog:'c4',page:3},
  {model:'TEST 80 Max',category:'smart_lock',catalog:'c4',page:4,specs:{'Key features':'Unknown feature'}},
  {model:'TEST 20',category:'smart_door',catalog:'c2',page:5},
 ]};
 for(const question of ['海外智能锁有哪些','海外智能锁系列']){
  const answer=conciseCatalogList(catalogIntent(question,catalog),catalog,{status:'available'});
  assert.match(answer,/^王力海外画册收录 2 个型号。选型时[^\n]+\n\n1\. TEST FACE 900\n   • 主要功能：3D人脸识别、指纹\n\n2\. TEST 80 Max\n\n来源：TEST FACE 900 · 真智能锁画册第2、3页\n来源：TEST 80 Max · 真智能锁画册第4页/u);
  assert.doesNotMatch(answer,/Unknown feature|TEST-FACE-900|TEST 20|中文释义/u);
 }
});

test('same model fields agree or report source-specific differences without blending variants',()=>{
 const specs={Type:'Remote-sensing True Smart Lock','Signature features':'Remote-sensing Recognition + AI Smart Display + Sentinel Door Viewer (24/7 Real-Time Monitoring) + 3D Face Recognition + Remote Unlocking + 220 V Mains Supply (Optional) + Unknown feature','Standard features':'Fingerprint + Passcode',Colour:'Space Black','适用场景':'住宅入户门','支持语言':'中文、英语'};
 const catalog={sources:[{id:'c4',edition:'V1'},{id:'c2',edition:'V2'}],products:[
  {model:'TEST Max',category:'smart_lock',catalog:'c4',page:2,specs},
  {model:'TEST-Max',category:'smart_lock',catalog:'c2',page:8,specs:{Colour:'Gold','标准功能':'PIN · Fingerprint','海外版本':'国际版','Key features':'5.0" interior screen','特色功能':'3D Face Recognition + Remote unlock + Video Intercom'}},
  {model:'TEST Pro',category:'smart_lock',catalog:'c2',page:9,specs:{Colour:'Grey'}},
 ]};
 const question='用多个画册交叉比对海外智能锁';
 assert.ok(catalogPrecheck(question));
 const answer=conciseCatalogList(catalogIntent(question,catalog),catalog,{status:'available'});
 assert.match(answer,/已对照真智能锁画册、零售画册中的同型号资料/u);
 assert.match(answer,/1\. TEST Max（远感真智能锁）/u);
 assert.match(answer,/特色功能：共同列出3D人脸识别、远程开锁；真智能锁画册第2页另列远感识别、AI智能显示屏、哨兵猫眼 \(全天候实时监控\).*220 V 市电供电 \(可选\).*零售画册第8页另列视频对讲/u);
 assert.match(answer,/常用开锁与控制：指纹、密码\n/u);
 assert.match(answer,/颜色：真智能锁画册第2页写作太空黑；零售画册第8页写作金色/u);
 assert.match(answer,/支持语言：中文、英语（真智能锁画册列出）/u);
 assert.match(answer,/海外版本：国际版（零售画册列出）/u);
 assert.match(answer,/主要功能：5\.0英寸 内屏（零售画册列出）/u);
 assert.match(answer,/2\. TEST Pro\n   • 颜色：灰色/u);
 assert.match(answer,/来源：TEST Max · 真智能锁画册（V1）第2页、零售画册（V2）第8页/u);
 assert.doesNotMatch(answer,/Unknown feature/u);
});
