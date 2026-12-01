import test from 'node:test';import assert from 'node:assert/strict';
import {conciseCatalogList} from '../supabase/functions/agent-conversation/catalog-list-answer.mjs';
import {catalogIntent} from '../supabase/functions/agent-conversation/catalog-knowledge.mjs';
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
  assert.match(answer,/画册收录 2 个型号。\n\n1\. TEST FACE 900\n   • 主要功能：3D人脸识别 \+ 指纹\n\n2\. TEST 80 Max\n\n来源：.*第2、3、4页/u);
  assert.doesNotMatch(answer,/Unknown feature|TEST-FACE-900|TEST 20|中文释义/u);
 }
});
