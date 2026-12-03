import {foldoutAliasQuestion,foldoutAliasReply} from '../supabase/functions/agent-conversation/catalog-foldout.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {staleInquiryDays,staleInquiryRows,staleInquiryReply} from '../supabase/functions/agent-conversation/crm-stale-inquiries.mjs';
import {standaloneCopy} from '../supabase/functions/agent-conversation/standalone-copy.mjs';
import {writingContinuation,workScenarioIntent} from '../supabase/functions/agent-conversation/work-scenarios.mjs';
import {materialDirectoryRequest,materialDirectoryReply} from '../supabase/functions/agent-conversation/material-directory.mjs';
import {salesProductEvidencePlan,salesProductEvidenceReply} from '../supabase/functions/agent-conversation/sales-product-evidence.mjs';
import {companyListingTurn,companyListingAnswer} from '../supabase/functions/agent-conversation/company-listing-turn.mjs';
import {crmLiveAnswer} from '../assets/agent-crm-live.mjs';

const question='当前有哪些进行中的询盘已经连续15天没有进度更新？请逐条列出询盘编号、当前阶段、最近一次进度更新时间和跟进人。';
const now=Date.parse('2026-12-03T07:00:00Z');
const current=[{id:'a',inquiry_no:123,status:'quoted',owner_id:'p',created_at:'2026-11-01'},
 {id:'b',inquiry_no:124,status:'received',owner_id:null,created_at:'2026-11-01'},
 {id:'c',inquiry_no:125,status:'received',owner_id:'hidden',created_at:'2026-11-01'},
 {id:'d',inquiry_no:126,status:'received',owner_id:'p',created_at:'2026-11-01'}];
const changes=[{inquiry_id:'b',entered_at:'2026-12-01'}];
const followups=[{inquiry_id:'c',created_at:'2026-12-02',content:''},
 {inquiry_id:'d',created_at:'2026-12-01',customer_feedback:'客户确认尺寸'}];
const people=[{id:'p',full_name:'测试跟进人'}];
test('original 15-day question bypasses generic browser data and uses stage/follow-up activity',async()=>{
 assert.equal(staleInquiryDays(question),15);
 assert.equal(staleInquiryDays('有哪些询盘是15天还没有进度更新的，加上跟进人'),15);
 assert.equal(staleInquiryDays('近15天新增询盘多少'),null);
 assert.equal(staleInquiryDays('1234天未更新的询盘'),null);
 const edge={id:'e',inquiry_no:127,status:'received',owner_id:null,created_at:new Date(now-15*86_400_000).toISOString()};
 assert.equal(staleInquiryRows([edge],[],[],[],15,now)[0].owner,'未分配');
 assert.equal(staleInquiryRows([edge],[],[],[],15,now-1).length,0);
 assert.equal(crmLiveAnswer(question,{compute:()=>assert.fail('do not use dashboard snapshot'),ready:true}),null);
 assert.deepEqual(staleInquiryRows(current,changes,followups,people,15,now).map(r=>[r.number,r.owner]),[['123','测试跟进人'],['125','姓名当前不可见']]);
 const datasets={inquiries:current,inquiry_stage_history:changes,follow_ups:followups,profiles:people};
 const client={from(table){
  const q={select:()=>q,eq:()=>q,is:()=>q,not:()=>q,lte:()=>q,in:()=>q,order:()=>q,range:async()=>({data:datasets[table]})};
  return q;
 }};
 const result=await staleInquiryReply(client,15,now);
 assert.match(result.answer,/共 2 条[\s\S]*#000123[\s\S]*测试跟进人[\s\S]*#000125/);
 assert.doesNotMatch(result.answer,/#000124|#000126/);
 assert.equal((await staleInquiryReply({from:()=>{throw Error()}},15,now)).status,'unavailable');
});

test('explicit supplied text never continues or confirms a saved company draft',()=>{
 const questions=['把这句已确认的英文客户回复翻成西班牙语：Thank you for your inquiry. Could you share the door opening dimensions and expected order quantity?',
 '把“请提供门洞宽高、墙体厚度和开启方向”翻成西班牙语，一句话。',
 '把这段客户回复改得更自然，保留原意，只给英文：Thanks for your inquiry. We need the door size and order quantity before confirming the lead time.'];
 for(const q of questions){
  const input={action:'chat',persona:'Grace',question:q,materialHistory:['work-writing:v1.old']};
  assert.ok(standaloneCopy(q)?.text);
  assert.equal(workScenarioIntent(input),false);
  assert.equal(writingContinuation(input),false);
 }
 assert.equal(standaloneCopy('我确认最新英文稿，请翻译成西班牙语'),null);
});

const asset=(name,id,type,relativePath='')=>({name,id:`00000000-0000-4000-8000-00000000000${id}`,type,relativePath,isCurrentVersion:true});
test('sales file requests are restricted to the requested formats and metadata',()=>{
 const video=materialDirectoryRequest('有没有智能锁安装视频？我想发给安装商。');
 const logo=materialDirectoryRequest('王力的 WONLY 金色 Logo 有原图吗？');
 const fold=materialDirectoryRequest('发我最新版的英文智能锁折页。');
 const image=materialDirectoryRequest('有 S60Max-G 的产品图，可以下载吗？');
 const d={status:'available',assets:[asset('王力学校门画册.pdf',1,'文档'),asset('智能锁安装.mp4',2,'视频'),asset('WONLY金色Logo.svg',3,'图片'),asset('WONLY智能锁折页.pdf',4,'文档','最新画册-英文'),asset('S60Max产品图.jpg',5,'图片'),asset('S60产品图.jpg',6,'图片')]};
 assert.deepEqual([video,logo,fold,image].map(req=>materialDirectoryReply([d],req).materials.map(a=>a.name)),[['智能锁安装.mp4'],['WONLY金色Logo.svg'],['WONLY智能锁折页.pdf'],['S60Max产品图.jpg']]);
});
test('cut-out queries exclude front-panel dimensions and loitering claims require an excerpt',()=>{
 const work=asset('S60Max安装.pdf',1,'文档');
 const wrap=text=>[{status:'available',evidence_gate:{version:1},assets:[{...work,document:{pages:[{page:2,chunks:[text]}]}}]}];
 const plan=salesProductEvidencePlan('S60Max-G 的安装开孔尺寸是多少？');
 const miss=salesProductEvidenceReply(plan,wrap('前面板尺寸 425.2 × 84.7 × 54mm'));
 assert.equal(miss.status,'not_found');
 assert.doesNotMatch(miss.answer,/425\.2/);
 assert.match(salesProductEvidenceReply(plan,wrap('开孔尺寸 25 mm。')).answer,/25 mm[\s\S]*第 2 页/);
 const loiter=salesProductEvidencePlan('检测到有人在门口徘徊时，猫眼会怎么做？');
 assert.doesNotMatch(salesProductEvidenceReply(loiter,wrap('无相关参数')).answer,/录像.*10|推送.*15/);
 assert.match(salesProductEvidenceReply(loiter,wrap('徘徊侦测唤醒摄像头并抓拍。')).answer,/唤醒摄像头并抓拍[\s\S]*第 2 页/);
});
test('stock code and listing date are delivered together from one page',()=>{
 const ask=companyListingTurn('王力什么时候上市的？股票代码是多少？');
 assert.equal(ask.field,'date_and_code');
 const answer=companyListingAnswer(ask,{facts:[{topic:'listing',catalog:'c2',page:3,zh:'2021年2月24日在上海证券交易所上市。股票代码：605268。'}]});
 assert.match(answer,/2021年2月24日[\s\S]*605268[\s\S]*第3页/);
});

test('an old and current spelling are tied to the authorized foldout entry',()=>{
 const model=foldoutAliasQuestion('客户还在用旧画册，S60 Max 和 S60Max-G 是什么关系？');
 assert.equal(model,'S60 Max');
 assert.equal(foldoutAliasQuestion('S60 Max 和 S80Max-G 是什么关系？'),null);
 assert.match(foldoutAliasReply({exportSuffix:'-G',file:{name:'正式折页.pdf'},products:[{model:'S60Max-G',page:2}]},model),/同一基础型号[\s\S]*正式折页.pdf.*第 2 页/);
 assert.match(foldoutAliasReply(null,model),/暂不能确认/);
});
