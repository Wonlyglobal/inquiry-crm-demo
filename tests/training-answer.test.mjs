import test from 'node:test';
import assert from 'node:assert/strict';
import {trainingPassages,trainingAnswer} from '../supabase/functions/agent-conversation/training-answer.mjs';
import {documentTopicMatch} from '../supabase/functions/agent-conversation/document-topic.mjs';
import {resolveMaterialTurn} from '../supabase/functions/agent-conversation/material-dialogue.mjs';
test('training followups retain scope without inventing a model or carrying a stale topic',()=>{
 const next=resolveMaterialTurn('那怎么保养？',['木门安装要求']);
 assert.equal(next.question,'物料：木门 怎么保养?');assert.equal(next.clarification,undefined);
 assert.equal(resolveMaterialTurn('留缝多少？',[next.question]).question,'物料：木门 留缝多少?');
 assert.equal(resolveMaterialTurn('智能锁怎么保养？',['木门安装要求']).question.includes('木门'),false);
 assert.equal(resolveMaterialTurn('怎么保养？',[]).question,'怎么保养?');
 assert.notEqual(resolveMaterialTurn('怎么保养？',['木门与智能锁对比']).question,'物料：木门 怎么保养?');
});
test('maintenance retains precautions and the distinction between hinge and lock lubrication',()=>{
 const source='一、日常使用\n1. 保持通风干燥。\n2. 避免冲击。\n二、维护和保养\n1. 清洁用软布。\n2. 合页响声应注油，锁孔使用铅笔粉。不可随便注油。';
 assert.deepEqual(trainingPassages([source],'木门怎么保养'),[source]);
});
test('thickness stays attached to the source configuration, excluding unrelated configuration rows',()=>{
 const source='A配置说明：\n1、颜色为白色；\n2、门扇厚度40mm；\n3、五金另选。';
 const answer=trainingPassages([source],'木门厚度').join('\n');
 assert.match(answer,/A配置说明：\n2、门扇厚度40mm/);assert.doesNotMatch(answer,/白色|五金/);
});
test('acceptance does not retrieve a generic hardware configuration',()=>{
 assert.equal(documentTopicMatch(['产品五金配置标准'],'木门验收留缝').score,0);
 assert.equal(trainingPassages(['产品五金配置标准'],'木门验收留缝').length,0);
});
test('ungated data and superseded sources cannot become training answers',()=>{
 const asset={name:'木门培训',isCurrentVersion:false,document:{pages:[{page:1,chunks:['厚度40mm']}]}};
 assert.equal(trainingAnswer({assets:[asset]},'木门厚度'),null);
 assert.equal(trainingAnswer({evidence_gate:{version:1},assets:[asset]},'木门厚度'),null);
});

import {materialQuery} from '../supabase/functions/agent-conversation/document-knowledge.mjs';
import {knowledgeRoute} from '../supabase/functions/agent-conversation/knowledge-routing.mjs';
test('training uses internal retrieval and selects a topic term before the source page limit',()=>{
 for(const [q,term] of [['木门如何保养','维护和保养'],['木门验收留缝','空隙'],['木门1.0和2.0厚度','门扇厚度']]){
  assert.equal(knowledgeRoute(q).materials,true);
  const request=materialQuery(q);
  assert.equal(request.query,'木门');
  assert.deepEqual(request.terms,[term]);
 }
});

import {nativeProductTurn} from '../supabase/functions/agent-conversation/private-product-knowledge.mjs';
test('wood training switches away from a prior lock and keeps the new scope on follow-up',()=>{
 const lock='私有产品：TEST80 PRO；尺寸';
 const wood='木门怎么保养';
 assert.equal(resolveMaterialTurn(wood,[lock]).question,wood);
 assert.equal(nativeProductTurn(wood,[lock]),null);
 assert.equal(nativeProductTurn('那厚度呢',[lock,wood]),null);
 assert.equal(resolveMaterialTurn('那厚度呢',[lock,wood]).question,'物料：木门 厚度呢');
 assert.equal(nativeProductTurn('那后面板尺寸呢',[lock])?.model,'TEST80 PRO');
});

test('wood structure questions retrieve the authorized training section and distinguish the frame from the whole door',()=>{
 const asset={name:'木门培训.pdf',isCurrentVersion:true,document:{pages:[{
  page:7,chunks:['木门产品组成：\n1. 门扇\n2. 门套（含竖门套板、横门套板）\n3. 门套线'],
 }]}};
 const data={evidence_gate:{version:1},assets:[asset]};
 for(const [q,term,expected] of [
  ['王力平开木门的门套由哪两种板件组成？','门套板',/门套包括竖门套板和横门套板/],
  ['木门门套由什么组成？','门套板',/门套包括竖门套板和横门套板/],
  ['平开木门的三项主要结构分别是什么？','木门产品组成',/门扇、门套和门套线/],
  ['给同事介绍，平开木门的门扇、门套和门套线各属于哪一部分？','木门产品组成',/门扇、门套和门套线/],
 ]){
  assert.equal(knowledgeRoute(q).materials,true,q);
  assert.deepEqual(materialQuery(q).terms,[term],q);
  const answer=trainingAnswer(data,q);
  assert.match(answer,expected,q);
  assert.match(answer,/木门培训.pdf，第 7 页/,q);
  assert.equal(trainingAnswer({assets:[asset]},q),null);
 }
 asset.document.pages[0].chunks=['其他材料包含竖门套板、横门套板。'];
 assert.equal(trainingAnswer(data,'木门门套由什么组成？'),null);
});

test('split slide runs retain the flat door components without including another generation',()=>{
 const flat=['二、木门产品组成\n1\n：\n1\n、门\n扇','2\n、门套\n(\n含竖门套板和横门套板\n)','3\n、门套线\n4\n、常规选配五金\n1.0\n平开木门'];
 const alternative=['二、木门产品组成\n3：\n1、门扇\n2、门套（含竖门套板和横门套板）\n3、副套\n4、门套线\n3.0钢木防变形'];
 const asset={name:'木门结构培训.pptx',isCurrentVersion:true,document:{pages:[{page:5,chunks:flat},{page:10,chunks:alternative}]}};
 const data={evidence_gate:{version:1},assets:[asset]};
 assert.match(trainingAnswer(data,'平开木门的三项主要结构是什么？'),/门扇、门套和门套线[\s\S]*第 5 页/);
 assert.doesNotMatch(trainingAnswer(data,'平开木门的三项主要结构是什么？'),/第 10 页/);
 const frame=trainingAnswer(data,'平开木门的门套包括哪两部分？');
 assert.match(frame,/竖门套板和横门套板[\s\S]*第 5 页/);
 assert.doesNotMatch(frame,/第 10 页/);
});
