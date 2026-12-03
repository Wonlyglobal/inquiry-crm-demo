import assert from 'node:assert/strict';
import test from 'node:test';
import {enterpriseFactPlan, renderEnterpriseFacts} from '../supabase/functions/agent-conversation/enterprise-fact-plan.mjs';
import {doorWindowCatalogueRequest, doorWindowCatalogueReply} from '../supabase/functions/agent-conversation/door-window-catalogues.mjs';
import {materialDirectoryRequest, materialDirectoryReply} from '../supabase/functions/agent-conversation/material-directory.mjs';
import {materialQuery} from '../supabase/functions/agent-conversation/document-knowledge.mjs';
import {knowledgeRoute} from '../supabase/functions/agent-conversation/knowledge-routing.mjs';
import {trainingAnswer} from '../supabase/functions/agent-conversation/training-answer.mjs';
import {salesWorkflow} from '../supabase/functions/agent-conversation/sales-workflow.mjs';

const foldout = {
  file:{id:'foldout',name:'授权正式折页.pdf'}, exportSuffix:'-G',
  products:[
    {model:'S60Max-G',page:2,specs:{Type:'4.0 远感识别系列'}},
    {model:'P10Pro-G',page:2,specs:{Type:'3.0 人脸识别系列'}},
    {model:'S922Pro-G',page:2,specs:{Type:'2.0 视频指纹系列'}},
    {model:'S936-G',page:2,specs:{Type:'1.0 基础指纹系列','Key features':'指纹、密码、卡片、微信小程序离线码、机械钥匙'}},
  ],
};
const catalog = {products:[{model:'P10 Pro',category:'smart_lock',catalog:'c4',page:21,specs:{'特色功能':'猫眼、逗留抓拍'}}]};

const foldoutQuestions = [
  [9,'按正式折页，S936-G 支持微信小程序离线码吗？',/微信小程序离线码：正式折页明确列出/],
  [27,'S922Pro-G、P10Pro-G 的系列分别是什么？',/S922Pro-G 属于 2\.0[\s\S]*P10Pro-G 属于 3\.0/],
  [29,'S936-G 可以用微信小程序离线码开锁吗？',/微信小程序离线码：正式折页明确列出/],
  [49,'客户问 S936-G 有没有微信小程序离线码，怎么答？',/微信小程序离线码：正式折页明确列出/],
  [68,'P10Pro-G 的猫眼、逗留抓拍在旧画册和最新正式折页上怎么写？',/猫眼：正式折页未找到明确说明[\s\S]*旧版 真智能锁画册第 21 页[\s\S]*逗留抓拍/],
  [69,'S936-G 的主要开锁方式有哪些？',/指纹、密码、卡片、微信小程序离线码、机械钥匙/],
  [86,'S60Max-G 是 3.0 还是 4.0？',/S60Max-G 属于 4\.0/],
  [87,'按正式折页列出 P10Pro-G 与 S922Pro-G 的系列及页码。',/P10Pro-G 属于 3\.0[\s\S]*S922Pro-G 属于 2\.0/],
  [88,'P10Pro-G 的猫眼和逗留抓拍，可以按哪份资料确认？',/猫眼：正式折页未找到明确说明[\s\S]*旧版 真智能锁画册第 21 页[\s\S]*逗留抓拍/],
];
for (const [id,question,expected] of foldoutQuestions) {
  test(`线上第 ${id} 题使用对应型号、版本和页码`,()=>{
    const plan=enterpriseFactPlan(question);
    assert.ok(plan,question);
    const result=renderEnterpriseFacts(plan,{catalog,foldout});
    assert.match(result.answer,expected);
    assert.match(result.answer,/出处：《授权正式折页.pdf》第 2 页/);
    assert.deepEqual(result.materials,[foldout.file]);
    const unavailable=renderEnterpriseFacts(plan,{catalog,foldout:null});
    assert.doesNotMatch(unavailable.answer,expected);
    assert.deepEqual(unavailable.materials,[]);
  });
}

const wood = {
  name:'平开木门培训.pdf',isCurrentVersion:true,
  document:{pages:[{page:7,chunks:['木门产品组成：\n1、门扇\n2、门套（含竖门套板、横门套板）\n3、门套线']}]},
};
const woodQuestions = [
  [11,'按王力木门学习资料，平开木门的门套包括哪两部分？',true],
  [12,'平开木门的三项主要结构是什么？',false],
  [31,'木门门套由什么组成？',true],
  [32,'按木门学习资料，王力平开木门主要由什么组成？',false],
  [51,'平开木门的门套是竖板和横板吗？请按培训资料核对。',true],
  [52,'木门主要结构除了门扇还有什么？',false],
  [71,'木门的门套具体包含哪些板件？',true],
  [72,'给同事介绍，平开木门的门扇、门套和门套线各属于哪一部分？',false],
  [91,'业务培训问到平开木门门套的组成，应该说哪两部分？',true],
  [92,'平开木门的门套线是不是单独列出的组成部分？请列出组成。',false],
];
for (const [id,question,frame] of woodQuestions) {
  test(`线上第 ${id} 题检索木门培训原页`,()=>{
    assert.equal(knowledgeRoute(question).materials,true);
    assert.deepEqual(materialQuery(question).terms,[frame?'门套板':'木门产品组成']);
    const answer=trainingAnswer({evidence_gate:{version:1},assets:[wood]},question);
    assert.match(answer,frame?/竖门套板和横门套板/:/门扇、门套和门套线/);
    assert.match(answer,/出处：平开木门培训.pdf，第 7 页/);
    assert.equal(trainingAnswer({evidence_gate:{version:1},assets:[]},question),null);
  });
}

const fireQuestions = [
  [13,'客户要求防火门耐火60分钟，业务员报价前要核对什么资料？'],
  [14,'客户要求防火门耐火60分钟，就拿画册上的60分钟直接作为报价依据可以吗？'],
  [34,'防火门检测报告的门扇尺寸和项目要求不一样，能直接沿用吗？'],
  [53,'客户只说耐火一小时，报防火门前还要核对什么文件？'],
  [54,'两份防火门资料都写60分钟，能直接认定符合客户项目要求吗？'],
  [73,'做防火门项目报价，如何核对检测报告是否覆盖这个型号和尺寸？'],
  [74,'防火门的门框和五金换了，报价还用原检测报告吗？'],
  [93,'防火门画册写60分钟，给客户承诺前需要查哪份文件和哪些范围？'],
  [94,'防火门项目不同市场的耐火等级能不能直接换算？报价怎么核实？'],
];
for (const [id,question] of fireQuestions) {
  test(`线上第 ${id} 题说明报告覆盖条件`,()=>{
    const result=salesWorkflow(question);
    assert.equal(result?.kind,'fire_checks');
    assert.match(result.answer,/适用标准[\s\S]*尺寸、门框、五金、墙体和安装条件/);
  });
}
for (const [id,question] of [
  [15,'客户只说想买王力的防盗门，要你现在报价。报价前你至少要确认哪些信息？'],
  [55,'防盗门还没给尺寸，业务员报价前要先问什么？'],
  [75,'海外客户一开口就要防盗门报价，业务员先怎么确认需求？'],
  [95,'客户问防盗门价格但没提供项目条件。哪些信息问清再报价？'],
]) {
  test(`线上第 ${id} 题先确认用途、规格、市场和数量`,()=>{
    const result=salesWorkflow(question);
    assert.equal(result?.kind,'door_intake');
    assert.match(result.answer,/室内还是室外[\s\S]*门洞宽、高[\s\S]*哪个国家[\s\S]*多少樘/);
    assert.doesNotMatch(result.answer,/SASO|\bCE\b/);
  });
}

const id = '00000000-0000-4000-8000-000000000001';
const name='WONLY Project Solutions - 王力海外工程画册.pdf';
const brochure={id,name,type:'文档',isCurrentVersion:true,relativePath:'英文/'+name};
for (const [caseId,question] of [
  [36,'帮我找英文门窗画册，有可下载的给我。'],
  [56,'有英文版的门窗产品图册吗？'],
]) {
  test(`线上第 ${caseId} 题从物料库返回正式英文画册`,()=>{
    const request=doorWindowCatalogueRequest(question);
    assert.deepEqual(request,{edition:'',english:true});
    const assets=[brochure,{...brochure,name:'门窗画册.pdf',relativePath:'门窗画册/门窗画册.pdf',language:'中文'}];
    assert.deepEqual(doorWindowCatalogueReply({status:'available',assets},request).materials,[{id,name,type:'文档'}]);
    assert.deepEqual(doorWindowCatalogueReply({status:'available',assets:[]},request).materials,[]);
  });
}

test('线上第 98 题客户端场景仍返回该海外型号原图',()=>{
  const request=materialDirectoryRequest('业务员要给客户发 S60Max-G 的高清产品图，库里有吗？');
  assert.equal(request?.model,'S60Max-G');
  const name='S60Max-G_Studio_HD_3600x4800.png';
  const assets=[{id,name,type:'图片',isCurrentVersion:true}];
  assert.deepEqual(materialDirectoryReply([{status:'available',assets}],request).materials,[{id,name,type:'图片'}]);
  assert.equal(materialDirectoryReply([{status:'unavailable',assets:[]}],request),null);
});

test('new sales phrasing still resolves both series and asks the library for photos',()=>{
  const series=enterpriseFactPlan('请分别写清 P10Pro-G 与 S922Pro-G 的系列及各自页码。');
  assert.deepEqual(series?.requests,[
    {kind:'series',model:'P10Pro-G'},
    {kind:'series',model:'S922Pro-G'},
  ]);
  const photo=materialDirectoryRequest('准备客户提案，库里有 S60Max-G 的高清产品照片吗？');
  assert.equal(photo?.kind,'product_image');
  assert.equal(photo.model,'S60Max-G');
  assert.equal(materialDirectoryRequest('库里有 S60Max-G 的产品照片尺寸说明吗？'),null);
});
