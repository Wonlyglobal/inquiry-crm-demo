import test from 'node:test';
import assert from 'node:assert/strict';
import {productSellingPointPlan,sellingPointPage,sellingPointReply,loadSellingPointPages,loadSellingPointEvidence} from '../supabase/functions/agent-conversation/product-selling-points.mjs';
import {normalizeDocument} from '../supabase/functions/agent-conversation/document-knowledge.mjs';
import {knowledgeQuizRequest} from '../supabase/functions/agent-conversation/knowledge-quiz.mjs';

const models='X70、S80 MAX、S60 MAX、S58 PRO、P10 PRO、P15 PRO、S922 MAX、S936、A5N';
const batch='请为 Instagram 海报查询 '+models+' 各款差异化核心卖点、生活利益、版本/选配限制、资料版本和页码。不是开发信，不查客户、询盘或经营数据，不要用相同的指纹套所有型号。';
const screen='查询 S80 Max 产品资料：灵动智能屏有什么具体功能，为什么称为“你的小管家”？请返回该型号产品页的核心卖点、版本和页码。不是出题，不是知识问答练习。';
const page=(chunks,page=15)=>({chunks,page,facts:[]});
const asset=(model,raw,p=15)=>({id:model,name:model+'.pdf',type:'PDF',isCurrentVersion:true,versionLabel:'V1',document:{status:'ready',sha256:'a'.repeat(64),pages_total:80,pages:[page(raw,p)]}});
const gated=assets=>({status:'available',assets,evidence_gate:{version:1}});
const spec=(model,features)=>['Model  '+model+' (Smart Lock)\nVersion  Max\nSignature features  '+features];

test('a nine-model selling-point task and the exact screen question take the product route',()=>{
 assert.deepEqual(productSellingPointPlan(batch).models,models.split('、'));
 assert.deepEqual(productSellingPointPlan(screen).models,['S80 MAX']);
 assert.equal(knowledgeQuizRequest(screen),null);
 assert.equal(productSellingPointPlan('请准备关于 S80 Max 卖点的 3 道知识题'),null);
 assert.ok(knowledgeQuizRequest('请出5道关于企业和智能锁的知识题'));
});

test('confirmed model and edition are required, and standard options do not migrate between variants',()=>{
 assert.equal(sellingPointPage(page(spec('S80 MAX','AI Smart Display')),'S80'),null);
 assert.equal(sellingPointPage(page(spec('S80','AI Smart Display')),'S80 MAX'),null);
 assert.equal(sellingPointPage(page(spec('S936','WeChat Mini Program offline codes')),'S936-G'),null);
 assert.equal(sellingPointPage(page(spec('S80 MAX','AI Smart Display').concat(spec('S80','Fingerprint'))),'S80 MAX'),null);
 const screenPlan=productSellingPointPlan(screen);
 const own=asset('S80 MAX',spec('S80 MAX','AI Smart Display + 5.0-inch HD Display + Smart Video Door Viewer + Auto-open (Auto-opener Optional)'));
 const reply=sellingPointReply(screenPlan,new Map([['S80 MAX',[gated([own])]]]));
 assert.match(reply.answer,/灵动智能屏.*5.0-inch HD Display/s);
 assert.match(reply.answer,/选配的自动开门/);
 assert.match(reply.answer,/第 15 页，V1，型号配置 Max/);
 assert.deepEqual(reply.materials.map(a=>a.id),['S80 MAX']);
});

test('only affirmative, current, product-bound app claims are used',()=>{
 const request=productSellingPointPlan('核实 S936 是否支持微信小程序离线临时码，给出版本和页码');
 const legacy=asset('S936',spec('S936','Fingerprint + Passcode'),26);
 const foldout={file:{id:'formal',name:'正式英文印刷版.pdf',type:'PDF'},source:{edition:'V1'},products:[{model:'S936-G',page:2,specs:{'Key features':'WeChat Mini Program offline codes'}}]};
 const reply=sellingPointReply(request,new Map([['S936',[gated([legacy])]]]),foldout);
 assert.match(reply.answer,/S936-G.*WeChat Mini Program offline codes/s);
 assert.match(reply.answer,/第 2 页，V1/);
 assert.match(reply.answer,/生成端联网条件/);
 const p10=productSellingPointPlan('请核实 P10 Pro 支持 Tuya App 视频和远程开锁吗？版本和页码。');
 const noTuya=asset('P10 PRO',spec('P10 PRO','Tuya does not support remote unlocking'));
 assert.match(sellingPointReply(p10,new Map([['P10 PRO',[gated([noTuya])]]])).answer,/未取得/);
});

test('source reads carry one exact spelling and stop on a validated page or a hard failure',async()=>{
 const plan=productSellingPointPlan(screen),seen=[];
 const own=asset('S80 MAX',spec('S80 MAX','AI Smart Display'));
 const data=await loadSellingPointPages('S80 MAX',plan,request=>{seen.push(request);return {status:'available',has_more:true,assets:[own]}});
 assert.equal(seen.length,1);
 assert.deepEqual(seen[0].terms,['S80 MAX']);
 assert.equal(data[0].evidence_gate.version,1);
 const unavailable=[];
 await loadSellingPointPages('S80 MAX',plan,request=>{unavailable.push(request);return {status:'unavailable',assets:[]}});
 assert.equal(unavailable.length,1);
});

test('batch evidence groups searches by catalogue and preserves the requested product order',async()=>{
 const plan=productSellingPointPlan(batch),seen=[];
 const locks='20260828 王力海外智能锁画册.pdf',doors='20260828 王力海外工程画册2.0.pdf';
 const catalogue=(name,pages)=>({...asset(name,[]),name,document:{...asset(name,[]).document,pages}});
 const one=(model,n)=>page(spec(model,'3D Face Recognition'),n);
 const results=await loadSellingPointEvidence(plan,async request=>{
  seen.push(request.sourceName);
  const matches=plan.models.filter(model=>request.terms.includes(model));
  const rows=request.sourceName===locks?matches.filter(model=>model!=='X70'):matches.filter(model=>model==='X70');
  return {status:'available',assets:[catalogue(request.sourceName,rows.map(model=>one(model,plan.models.indexOf(model)+1)))]};
 });
 const reply=sellingPointReply(plan,results);
 assert.equal(reply.verified,9);
 assert.deepEqual(seen,[locks,locks,locks,doors]);
 assert.deepEqual([...reply.answer.matchAll(/出处：(.+?) ·/gu)].map(match=>match[1]),plan.models);
});

test('a complete authorized page binds App claims to each column and normalizes compound model labels',async()=>{
 const name='王力智能锁六折页-英语（高清印刷版）.pdf';
 const row=(left,right)=>' '.repeat(15)+left.padEnd(90)+right;
 const layout=[
  row('S936-G','P10Pro-G'),
  row('The model offers WeChat Mini Program','Tuya'),
  row('offline codes for door entry.','app provides remote unlocking and video intercom.'),
  row('UNLOCKING METHODS','UNLOCKING METHODS'),
  row('Tuya remote unlocking', 'WeChat Mini Program offline codes'),
 ].join('\n');
 const pdf={...asset('print',[]),name,document:{...asset('print',[]).document,pages:[
  {page:2,kind:'native_text',layout_complete:true,chunks:[layout.slice(0,150),layout.slice(150)],facts:[]},
 ]}};
 const scoped=async question=>{
  const plan=productSellingPointPlan(question);
  const responses=await loadSellingPointEvidence(plan,async request=>{
   assert.equal(request.sourcePage,2);
   const normalized={...pdf,document:normalizeDocument(pdf.document,question,{sourceLayout:true})};
   return {status:'available',assets:[normalized]};
  });
  return sellingPointReply(plan,responses);
 };
 const wechat=await scoped('核实 S936-G 是否支持微信小程序生成访客临时密码，锁离线时能否使用？请给出适用版本和资料页码。');
 assert.match(wechat.answer,/原页依据：The model offers WeChat Mini Program offline codes for door entry/);
 assert.doesNotMatch(wechat.answer,/Tuya/);
 const tuya=await scoped('核实 P10Pro-G 是否支持 Tuya App 视频查看、双向通话及远程解锁，给出适用版本和页码。');
 assert.match(tuya.answer,/原页依据：Tuya app provides remote unlocking and video intercom/);
 assert.match(tuya.answer,/实时视频查看、双向音频方向/);
 assert.doesNotMatch(tuya.answer,/WeChat/);
 assert.match(tuya.answer,/第 2 页，V1/);
 assert.equal(normalizeDocument(pdf.document).pages[0].layoutText,undefined);
 const strict=await scoped('请只查《'+name+'》第 2 页，找 S936-G 和 P10Pro-G 的产品功能原文，并保留出处。');
 assert.equal(strict.verified,2);
 assert.match(strict.answer,/原页功能摘录/);
});
