import assert from 'node:assert/strict';
import test from 'node:test';
import {knowledgeQuizRequest,knowledgeQuizReply,knowledgeQuizFollowup,knowledgeQuizAnswer,quizNeedsWoodTraining,quizNeedsSteelTraining} from '../supabase/functions/agent-conversation/knowledge-quiz.mjs';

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

const mixedQuiz='准备2个关于企业的问题，2个智能锁，2个木门和2个钢质门的产品知识问题';
const doorProducts=[
 {model:'WL-LHJ001',category:'wooden_door',catalog:'c3',page:39,specs:{Craft:'8mm Ultra-Clear Double-Sided Sandblast'}},
 {model:'WL-ZT001',category:'wooden_door',catalog:'c3',page:40,specs:{'Glass option':'5mm+15A+5mm hollow glass available'}},
 {model:'X50 Max',category:'smart_door',catalog:'c2',page:17,specs:{'Door leaf':'1.0mm Steel Sheet with Copper-Look Finish'}},
 {model:'X50 Pro',category:'smart_door',catalog:'c2',page:18,specs:{'Door leaf':'1.5 mm engraved steel panel'}},
 {model:'L5601',category:'security_door',catalog:'c2',page:25,specs:{'Door leaf':'4.0 mm aluminium panel','Lock body':'stainless steel'}},
];

test('honors four requested counts and preserves the eight positions for follow-ups',()=>{
 const sources={catalog:{...catalog,products:doorProducts},foldout};
 for(const prompt of [mixedQuiz,'准备企业、智能锁、木门和钢制门各两道知识题',
  '出题：企业2道、智能锁2道、木门2道、钢质门2道']){
  const request=knowledgeQuizRequest(prompt);
  assert.deepEqual(request,{count:8,answers:false,groups:['企业','智能锁','木门','钢质门'].map(label=>({label,count:2}))});
  const quiz=knowledgeQuizReply(request,sources);
  assert.equal(quiz.count,8);
  assert.match(quiz.answer,/企业\n1\.[^\n]+\n2\.[^\n]+\n\n智能锁\n3\.[^\n]+\n4\.[^\n]+\n\n木门\n5\.[^\n]+\n6\.[^\n]+\n\n钢质门\n7\.[^\n]+\n8\.[^\n]+/u);
  assert.doesNotMatch(quiz.answer,/L5601|参考答案/u);
  const answers=knowledgeQuizAnswer(knowledgeQuizFollowup('第五题答案、第八题答案',[quiz.context]),sources);
  assert.match(answers.answer,/第 5 题.*8 mm[\s\S]*第 8 题.*1\.5 mm[\s\S]*静音木门画册 PDF第39页[\s\S]*零售画册 PDF第18页/);
 }
});

test('reports gaps by group instead of filling them with other categories',()=>{
 const request=knowledgeQuizRequest(mixedQuiz+'，附答案');
 const result=knowledgeQuizReply(request,{catalog:{...catalog,products:doorProducts.slice(0,1)},foldout});
 assert.equal(result.count,5);
 assert.match(result.answer,/木门要求 2 道，本次可提供 1 道；钢质门要求 2 道，本次可提供 0 道/u);
 assert.match(result.answer,/参考答案[\s\S]*第 5 题 静音木门画册 PDF第39页/u);
});

const woodTraining={evidence_gate:{version:1},assets:[{
 name:'合成木门培训.pptx',isCurrentVersion:true,document:{pages:[
  {page:5,chunks:['木门产品组成1：\n1、门扇\n2、门套(含竖门套板和横门套板)\n3、门套线\n1.0平开木门']},
  {page:10,chunks:['木门产品组成3：\n1、门扇\n2、门套\n3、副套\n4、门套线\n3.0钢木防变形静音木门']},
 ]},
}]};

test('grouped quizzes cover customer scenarios, company verification and comparing steel doors',()=>{
 const sources={catalog:{...catalog,products:doorProducts},foldout,woodTraining};
 const request=knowledgeQuizRequest(mixedQuiz);
 assert.ok(quizNeedsWoodTraining(request,null));
 const quiz=knowledgeQuizReply(request,sources);
 assert.equal(quiz.count,8);
 assert.match(quiz.answer,/1\. 同事把王力创立年份当成了上市年份[\s\S]*2\. 客户看到吉尼斯纪录[\s\S]*5\. 客户拿到平开木门报价[\s\S]*7\..*外观处理[\s\S]*8\..*分别多厚？哪一款更厚？/u);
 const turn=knowledgeQuizFollowup('第一题答案、第五题答案和第八题答案',[quiz.context]);
 assert.ok(quizNeedsWoodTraining(null,turn));
 const answers=knowledgeQuizAnswer(turn,sources);
 assert.match(answers.answer,/1996[\s\S]*2021年2月24日[\s\S]*上海证券交易所[\s\S]*605268[\s\S]*门扇、门套和门套线[\s\S]*X50 Pro 更厚/u);
 assert.match(answers.answer,/合成木门培训\.pptx，第 5 页[\s\S]*零售画册 PDF第17页、零售画册 PDF第18页/u);
 assert.doesNotMatch(answers.answer,/第 10 页/u);
});

test('explicit subtopics restrict each group and explain any source gap',()=>{
 const request=knowledgeQuizRequest('给业务员出题：智能锁1道考开锁方式，木门1道考平开门结构，钢质门1道考面板厚度，附答案');
 assert.deepEqual(request.groups.map(group=>group.focus),['开锁方式','平开门结构','面板厚度']);
 const sources={catalog:{...catalog,products:doorProducts},foldout,woodTraining};
 const result=knowledgeQuizReply(request,sources);
 assert.equal(result.count,3);
 assert.match(result.answer,/离线开锁方式[\s\S]*平开木门报价[\s\S]*面板分别多厚/u);
 assert.doesNotMatch(result.answer,/超白玻璃|外观处理/u);
 const restricted=knowledgeQuizReply(request,{...sources,woodTraining:null});
 assert.equal(restricted.count,2);
 assert.match(restricted.answer,/木门（平开门结构）要求 1 道，本次可提供 0 道/u);
 assert.doesNotMatch(restricted.answer,/超白玻璃/u);
});

test('older saved question IDs still return their original answers and pages',()=>{
 const sources={catalog:{...catalog,products:doorProducts},foldout,woodTraining};
 const old=['knowledge-quiz:v1|0|record,company-date,offline:S936-G,series:S60MAX-G,wc:WL-LHJ001,wg:WL-ZT001,sl:X50MAX,sl:X50PRO'];
 const turn=knowledgeQuizFollowup('第五题和第八题的答案',old);
 assert.ok(!quizNeedsWoodTraining(null,turn));
 const answers=knowledgeQuizAnswer(turn,sources);
 assert.match(answers.answer,/第 5 题　8 mm[\s\S]*第 8 题　1\.5 mm[\s\S]*静音木门画册 PDF第39页[\s\S]*零售画册 PDF第18页/u);
});

test('company fallback uses a different sourced topic when listing fields are incomplete',()=>{
 const factory={topic:'factory',catalog:'c2',page:3,text:'The Yongkang plant was named China’s first “Future Factory” in the industry in 2021 and its first MIIT-certified 5G factory in 2025.'};
 const sources={catalog:{facts:[factory,catalog.facts[0]]},foldout};
 const quiz=knowledgeQuizReply(knowledgeQuizRequest('出题：公司2道、智能锁1道'),sources);
 assert.match(quiz.answer,/1\. .*永康工厂[^\n]+\n2\. .*吉尼斯纪录/u);
 const answer=knowledgeQuizAnswer(knowledgeQuizFollowup('第一题的答案',[quiz.context]),sources);
 assert.match(answer.answer,/2021年获评[\s\S]*2025年获工信部[\s\S]*零售画册 PDF第3页/u);
});

test('twelve steel door questions use each concept once across models and sources, then report the shortage',()=>{
 const [max,pro]=doorProducts.slice(2,4);
 const powers='220 V/24 V mains + 4200 mAh backup lithium battery';
 const products=[
  {...max,specs:{...max.specs,Power:powers,Hinges:'Concealed-mount hinges'}},
  {...pro,specs:{...pro.specs,Power:powers,'Burglary resistance':'Grade 4'}},
  {...max,catalog:'c1',page:15,specs:{'Core fill':'Standard fill with steel mesh frame'}},
  {...doorProducts[4],specs:{...doorProducts[4].specs,'Video storage':'3-day rolling cloud storage (optional)'}},
 ];
 const training={evidence_gate:{version:1},assets:[{
  name:'钢质门培训.pptx',isCurrentVersion:true,document:{pages:[
   {page:4,chunks:['型号：X50 Pro\n室内开门：电子按键 + 机械释放']},
   {page:5,chunks:['型号：X50 Max\n合页：隐藏式合页']},
   {page:6,chunks:['型号：X50 Pro\n型号：L5601\n视频存储：可选 3 天循环云存储']},
   {page:7,truncated:true,chunks:['型号：X50 Pro\n防夹：物理防夹']},
   {page:8,chunks:['']},
  ]},
 }]};
 const request=knowledgeQuizRequest('出12道钢质门题');
 assert.deepEqual(request,{count:12,answers:false,groups:[{label:'钢质门',count:12}]});
 const sources={catalog:{products},steelTraining:[training]};
 const quiz=knowledgeQuizReply(request,sources);
 assert.equal(quiz.count,7);
 assert.match(quiz.answer,/钢质门要求 12 道，本次可提供 7 道/u);
 assert.equal(quiz.answer.split('\n').filter(line=>line.includes('厚')).length,1);
 assert.doesNotMatch(quiz.answer,/参考答案|L5601|录像|防夹/u);
 assert.ok(quizNeedsSteelTraining(request,null));
 const turn=knowledgeQuizFollowup('第七题答案',[quiz.context]);
 assert.ok(quizNeedsSteelTraining(null,turn));
 assert.match(knowledgeQuizAnswer(turn,sources).answer,/电子按键和机械释放[\s\S]*钢质门培训\.pptx》第 4 页/u);
 const all=knowledgeQuizReply({...request,answers:true},sources);
 assert.match(all.answer,/工程画册 PDF第15页/u);
 assert.match(all.answer,/钢质门培训\.pptx》第 5 页、零售画册 PDF第17页/u);
 assert.equal(knowledgeQuizReply(request,{...sources,steelTraining:[{...training,evidence_gate:null}]}).count,6);
});


test('mixed ten-question quizzes retain the two English scenarios and resolve all ten answers individually',()=>{
 const sources={catalog:{...catalog,products:doorProducts},foldout,woodTraining};
 const prompts=[
  '请给业务员出一套10道测验题：企业2道、智能锁2道、木门2道、钢质门2道。第9、10题考门锁专业英文词义，第9题用 60 mm backset 的情境，问从哪里量到哪里；第10题用 Make sure the deadbolt fully extends into the strike plate. 问其中两个术语的意思。只给题目。',
  '出题：企业2道、智能锁2道、木门2道、钢质门2道，再加两道门锁相关英文题。只给题目。',
  mixedQuiz+'，门锁英文术语2道，只给题目。',
  '出题：企业2道、智能锁2道、木门2道、钢质门2道、2道智能锁英文术语。只给题目。',
 ];
 for(const prompt of prompts){
  const request=knowledgeQuizRequest(prompt);
  assert.equal(request?.count,10,prompt);
  assert.deepEqual(request.groups.at(-1),{label:'门锁英文',count:2});
  assert.equal(request.answers,false);
  const quiz=knowledgeQuizReply(request,sources);
  assert.equal(quiz.count,10);
  assert.match(quiz.answer,/门锁英文\n9\. 客户说.*60 mm backset[\s\S]*\n10\. 安装说明.*deadbolt fully extends into the strike plate/u);
  assert.doesNotMatch(quiz.answer,/参考答案|出处：/u);
  let reply=quiz;
  for(const [index,number] of [...'一二三四五六七八九十'].entries()){
   const history=nextMaterialHistory({provider:'internal',context:{route:'conversation',material_question:reply.context}});
   reply=knowledgeQuizAnswer(knowledgeQuizFollowup(`第${number}题答案是什么`,history),sources);
   assert.equal(reply.count,1);
   assert.ok(reply.answer.startsWith(`第 ${index+1} 题`));
   assert.match(reply.answer,/出处：/u);
   if(index===8)assert.match(reply.answer,/锁距.*门扇的锁边水平量到把手方轴的中心线.*锁芯中心线.*型号的安装图[\s\S]*Windsor.*第 1 页/u);
   if(index===9)assert.match(reply.answer,/方舌.*门框上的锁扣板.*完全伸入锁扣板的孔内[\s\S]*Schlage Touch BE375.*第 3 页/u);
  }
 }
 assert.equal(knowledgeQuizRequest('给我出两道英文词汇题'),null);
});

test('a stated total cannot silently disappear when fewer categories were allocated',()=>{
 const request=knowledgeQuizRequest('请给业务员出一套10道测验题：企业2道、智能锁2道、木门2道、钢质门2道。');
 const quiz=knowledgeQuizReply(request,{catalog:{...catalog,products:doorProducts},foldout});
 assert.equal(quiz.count,8);
 assert.match(quiz.answer,/还差 2 道题未指定类别/u);
});
