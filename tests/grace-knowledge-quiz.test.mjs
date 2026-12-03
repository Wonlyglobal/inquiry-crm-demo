import assert from 'node:assert/strict';
import test from 'node:test';
import {knowledgeQuizRequest,knowledgeQuizReply,knowledgeQuizFollowup,knowledgeQuizAnswer} from '../supabase/functions/agent-conversation/knowledge-quiz.mjs';

import {nextMaterialHistory} from '../assets/agent-question-plan.mjs';

const catalog={facts:[
 {topic:'founding',catalog:'c2',page:3,zh:'成立于1996年。'},
 {topic:'listing',catalog:'c2',page:3,zh:'2021年2月24日在上海证券交易所A股主板上市，股票代码605268。'},
]};
const foldout={recordPage:1,exportSuffix:'-G',file:{name:'授权正式折页.pdf'},products:[
 {model:'S60Max-G',page:2,specs:{Type:'4.0 远感识别系列'}},
 {model:'S936-G',page:2,specs:{Type:'1.0 基础指纹系列','Key features':'指纹、密码、微信小程序离线码'}},
]};

test('the original production request returns five business training questions without the answers',()=>{
 const request=knowledgeQuizRequest('帮我准备5个问题关于公司和产品知识');
 assert.deepEqual(request,{count:5,answers:false});
 const result=knowledgeQuizReply(request,{catalog,foldout});
 assert.equal(result.count,5);
 assert.equal(result.answer.match(/^\d\. .+？$/gm)?.length,5);
 assert.match(result.answer,/吉尼斯[\s\S]*S936-G[\s\S]*上市[\s\S]*S60Max-G/);
 assert.doesNotMatch(result.answer,/参考答案|提供完整型号|解析|2021年|4\.0|微信小程序离线码/);
});

test('answer key is opt-in and includes page provenance',()=>{
 const request=knowledgeQuizRequest('给业务员出三道关于王力公司和产品知识的题，附答案。');
 const result=knowledgeQuizReply(request,{catalog,foldout});
 assert.equal(result.count,3);
 assert.match(result.answer,/参考答案[\s\S]*微信小程序离线码[\s\S]*2021年2月24日/);
 assert.match(result.answer,/出处：第 1 题 《授权正式折页.pdf》第 1 页[\s\S]*第 2 页[\s\S]*零售画册 PDF第3页/);
 assert.deepEqual(knowledgeQuizRequest('准备两道公司和产品知识题，只给题目，不要答案。'),{count:2,answers:false});
});

test('quiz does not invent questions requiring evidence outside the authorized sources',()=>{
 const request={count:5,answers:true};
 const companyOnly=knowledgeQuizReply(request,{catalog,foldout:null});
 assert.equal(companyOnly.count,4);
 assert.doesNotMatch(companyOnly.answer,/S936|吉尼斯|正式折页/);
 assert.equal(knowledgeQuizReply(request,{catalog:null,foldout:null}).count,0);
 assert.doesNotMatch(knowledgeQuizReply(request,{catalog,foldout:{...foldout,products:[
  {model:'S936-G',page:2,specs:{'Key features':'不支持微信小程序离线码'}},
 ]}}).answer,/S936/);
});

test('answering an existing question, named documents and competitor requests stay on their original routes',()=>{
 for(const q of ['公司和产品知识这五个问题怎么回答？','客户问了五个关于公司和产品的问题，我要回复',
  '根据《公司和产品知识.pdf》出五道题','给我列五道关于竞品公司和产品的问题']){
  assert.equal(knowledgeQuizRequest(q),null,q);
 }
});

test('numbered follow-ups retain the same quiz across the actual client history contract',()=>{
 const sources={catalog,foldout};
 const quiz=knowledgeQuizReply({count:5,answers:false},sources);
 const contextFor=reply=>nextMaterialHistory({provider:'internal',context:{route:'conversation',material_question:reply.context}});
 const first=knowledgeQuizAnswer(knowledgeQuizFollowup('第一题答案是什么？',contextFor(quiz)),sources);
 assert.match(first.answer,/第 1 题.*最长时间技术性开锁[\s\S]*第 1 页/);
 assert.doesNotMatch(first.answer,/微信小程序离线码/);
 const second=knowledgeQuizAnswer(knowledgeQuizFollowup('第二题呢？',contextFor(first)),sources);
 assert.match(second.answer,/第 2 题.*微信小程序离线码[\s\S]*第 2 页/);
 const third=knowledgeQuizAnswer(knowledgeQuizFollowup('接着答下一题',contextFor(second)),sources);
 assert.match(third.answer,/第 3 题.*2021年2月24日[\s\S]*零售画册 PDF第3页/);
 const multiple=knowledgeQuizAnswer(knowledgeQuizFollowup('第一题答案是什么，第二题答案是什么，以此回复',contextFor(quiz)),sources);
 assert.match(multiple.answer,/第 1 题.*最长时间技术性开锁[\s\S]*第 2 题.*微信小程序离线码/);
});

test('unavailable sources, out-of-range numbers and a new topic never substitute a different answer',()=>{
 const quiz=knowledgeQuizReply({count:5,answers:false},{catalog,foldout});
 const history=[quiz.context];
 const changed={...foldout,products:[{...foldout.products[0],model:'S70Max-G'},...foldout.products]};
 const fourth=knowledgeQuizAnswer(knowledgeQuizFollowup('第4题的答案',history),{catalog,foldout:changed});
 assert.match(fourth.answer,/第 4 题.*S60Max-G 属于 4\.0/);
 assert.doesNotMatch(fourth.answer,/S70Max-G/);
 const absent=knowledgeQuizAnswer(knowledgeQuizFollowup('第二题答案',history),{catalog,foldout:null});
 assert.match(absent.answer,/第 2 题的资料暂时无法核对/);
 assert.match(knowledgeQuizAnswer(knowledgeQuizFollowup('第六题答案',history),{catalog,foldout}).answer,/共 5 道/);
 assert.equal(knowledgeQuizFollowup('第一题答案是什么？',[]),null);
 assert.equal(knowledgeQuizFollowup('第一题答案是什么？',[quiz.context,'新话题']),null);
 assert.equal(knowledgeQuizFollowup('第一题答案是什么？',['knowledge-quiz:v1|0|forged']),null);
 assert.equal(knowledgeQuizFollowup('第一题答案是什么？',['knowledge-quiz:v1|0|series:S60MAX-G,series:S60MAX-G']),null);
});
