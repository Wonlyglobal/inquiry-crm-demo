import assert from 'node:assert/strict';
import test from 'node:test';
import {productFieldQuestion,productCatalogueFieldAnswer} from '../supabase/functions/agent-conversation/product-field-answers.mjs';
import {enterpriseFactPlan,renderEnterpriseFacts} from '../supabase/functions/agent-conversation/enterprise-fact-plan.mjs';
import {trainingAnswer} from '../supabase/functions/agent-conversation/training-answer.mjs';
import {woodTrainingSearchTerm} from '../supabase/functions/agent-conversation/document-topic.mjs';

const foldout={exportSuffix:'-G',file:{id:'mock',name:'合成海外折页.pdf'},products:[
 {model:'S936-G',page:2,specs:{'Key features':'指纹 + 微信小程序离线码 + 密码'}},
 {model:'S60Max-G',page:2,specs:{Type:'4.0 远感识别系列'}},
]};
const retail={category:'smart_door',catalog:'c2'};
const pro={...retail,model:'X50 Pro',page:18,specs:{'Door leaf':'1.5 mm engraved steel panel','Front panel':'6 mm aluminium panel'}};
const catalog={products:[
 {model:'WL-ZT001',category:'wooden_door',catalog:'c3',page:40,specs:{'Glass option':'5mm+15A+5mm hollow glass available'}},
 {...retail,model:'X50 Max',page:17,specs:{'Door leaf':'1.0mm Steel Sheet with Copper-Look Finish'}},pro,
]};
const training={evidence_gate:{version:1},assets:[{name:'合成木门培训.pptx',isCurrentVersion:true,document:{pages:[
 {page:5,chunks:['木门产品组成\n1、门扇\n2、门套(含竖门套板和横门套板)\n3、门套线\n1.0平开木门']},
 {page:6,chunks:['木门产品组成\n1、门扇\n2、门套\n3、副套\n4、门套线\n3.0钢木防变形']},
]}}]};
const catalogReply=(q,source=catalog)=>productCatalogueFieldAnswer(productFieldQuestion(q),q,source);

test('the six simplified questions reach the appropriate first-party product evidence',()=>{
 const lock='S936-G 没联网时，可以用什么方式开锁？';
 assert.match(renderEnterpriseFacts(enterpriseFactPlan(lock),{foldout,catalog}).answer,/微信小程序离线码开锁[\s\S]*第 2 页/u);
 const series='S60Max-G 属于基础指纹系列，还是远感识别系列？';
 assert.match(renderEnterpriseFacts(enterpriseFactPlan(series),{foldout,catalog}).answer,/4\.0 远感识别系列[\s\S]*第 2 页/u);
 const wood='一套平开木门，除了门扇，还有哪两部分？';
 assert.equal(productFieldQuestion(wood),'wood-structure');
 assert.equal(woodTrainingSearchTerm(wood),'木门产品组成');
 assert.match(trainingAnswer(training,wood),/门扇、门套和门套线[\s\S]*第 5 页/u);
 assert.doesNotMatch(trainingAnswer(training,wood),/第 6 页/u);
 assert.match(catalogReply('客户想选中空玻璃，WL-ZT001 可以选吗？'),/可选 5 mm \+ 15A \+ 5 mm[\s\S]*静音木门画册 PDF第40页/u);
 const copper='X50 Max 看起来像铜板，报价单上应该怎么写？';
 assert.equal(enterpriseFactPlan(copper),null);
 assert.match(catalogReply(copper),/报价单可写“钢板仿铜饰面”[\s\S]*零售画册 PDF第17页/u);
 const thickness='X50 Max 和 X50 Pro，哪款的门扇面板更厚？';
 assert.match(catalogReply(thickness),/1\.0 mm[\s\S]*1\.5 mm[\s\S]*X50 Pro 的门扇面板更厚[\s\S]*第17页、零售画册 PDF第18页/u);
});

test('answers preserve scope, specific values, and negative evidence',()=>{
 const lock='S936-G 断网时怎么开门？';
 const negative={...foldout,products:[{...foldout.products[0],specs:{'Key features':'密码 + 不支持微信小程序离线码'}}]};
 assert.doesNotMatch(renderEnterpriseFacts(enterpriseFactPlan(lock),{foldout:negative,catalog}).answer,/可使用/u);
 assert.equal(catalogReply('X50 Max 和 X51 Pro 的钢质门扇面板哪个更厚？'),null);
 const absent={products:[...catalog.products.slice(0,2),{...pro,specs:{'Front panel':'6 mm aluminium panel'}}]};
 const comparison=catalogReply('X50 Max 和 X50 Pro 的门扇面板哪个更厚？',absent);
 assert.match(comparison,/暂未查到 X50 Pro/u);
 assert.doesNotMatch(comparison,/6 mm|的门扇面板更厚/u);
 const conflict={products:[...catalog.products,{...pro,catalog:'c1',page:8,specs:{'Door leaf':'2 mm steel sheet'}}]};
 assert.match(catalogReply('X50 Pro 门扇面板有多厚？',conflict),/不同记录[\s\S]*第18页、工程画册 PDF第8页/u);
 assert.equal(trainingAnswer({...training,evidence_gate:null},'一套平开木门，除了门扇，还有哪两部分？'),null);
 for(const q of ['3.0 钢木防变形木门有哪些主要结构？','X50 Max 门扇面板厚度，以最新版《产品手册》为准','X50 Max 铜板外观价格多少钱？']){
  assert.equal(productFieldQuestion(q),'',q);
 }
});
