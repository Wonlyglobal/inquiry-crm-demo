import {questionScope} from '../supabase/functions/agent-conversation/question-scope.mjs';
import {enterpriseDataTurn,enterpriseDocumentTurn} from '../supabase/functions/agent-conversation/enterprise-document.mjs';
import {salesWorkflow} from '../supabase/functions/agent-conversation/sales-workflow.mjs';
import {catalogueSalesReply} from '../supabase/functions/agent-conversation/catalog-list-answer.mjs';
import {doorWindowCatalogueRequest,doorWindowCatalogueReply} from '../supabase/functions/agent-conversation/door-window-catalogues.mjs';
import {projectIntent,projectTurn} from '../supabase/functions/agent-conversation/catalog-projects.mjs';
import {crmStatisticQuestion} from '../supabase/functions/agent-conversation/data-charts.mjs';
import {foldoutAliasQuestion,foldoutAliasReply,foldoutFeatureCheck,foldoutFeatureCheckReply} from '../supabase/functions/agent-conversation/catalog-foldout.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {staleInquiryDays,staleInquiryRows,staleInquiryReply,inquiryBacklogQuestion,inquiryBacklogReply} from '../supabase/functions/agent-conversation/crm-stale-inquiries.mjs';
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
 const d={status:'available',assets:[asset('王力学校门画册.pdf',1,'文档'),asset('智能锁安装.mp4',2,'视频'),asset('WONLY金色Logo.svg',3,'图片'),asset('WONLY智能锁折页_Print.pdf',4,'文档','最新画册-英文'),asset('S60Max产品图.jpg',5,'图片'),asset('S60产品图.jpg',6,'图片')]};
 assert.deepEqual([video,logo,fold,image].map(req=>materialDirectoryReply([d],req).materials.map(a=>a.name)),[['智能锁安装.mp4'],['WONLY金色Logo.svg'],['WONLY智能锁折页_Print.pdf'],['S60Max产品图.jpg']]);
});
test('cut-out queries exclude front-panel dimensions and loitering claims require an excerpt',()=>{
 const work=asset('S60Max-G安装.pdf',1,'文档');
 const wrap=text=>[{status:'available',evidence_gate:{version:1},assets:[{...work,document:{pages:[{page:2,chunks:[text]}]}}]}];
 const plan=salesProductEvidencePlan('S60Max-G 的安装开孔尺寸是多少？');
 const miss=salesProductEvidenceReply(plan,wrap('前面板尺寸 425.2 × 84.7 × 54mm'));
 assert.equal(miss.status,'not_found');
 assert.doesNotMatch(miss.answer,/425\.2/);
 assert.match(miss.answer,/S60Max-G/);
 assert.equal(salesProductEvidenceReply(plan,wrap('开孔尺寸 25 mm。').map(r=>({...r,assets:r.assets.map(a=>({...a,name:'S60Max安装.pdf'}))}))).status,'not_found');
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

test('sales advice stays on the current task and preserves conditions supplied by the user',()=>{
 const cases=[
  ['客户说想要一款好门，但没给尺寸，我要先问哪几个问题？',/门洞宽、高、墙厚和开启方向/],
  ['客户问有没有 CE 认证，我能直接说王力的锁都通过了吗？',/^不能向客户承诺/],
  ['客户采购防火门，怎么按型号和目标市场核对证书？',/报告或证书的持有人、有效状态.*五金、墙体和安装条件/],
  ['客户问王力产品可以发到西班牙吗？需要先确认哪些事项？',/邮编.*贸易条款/],
  ['给我一份新询盘从收到、确认需求到报价的跟进清单。',/缺项一次问清/],
  ['客户要我现在给交期，但还没确认尺寸和数量，我怎么先回复？',/请先确认门洞尺寸、所需数量/],
  ['给海外经销商写一条英文初次联系邮件，介绍王力有安全门和智能锁，并询问对方采购方向。',/Which product categories are you currently sourcing/],
  ['给客户写一条简短英文 WhatsApp，说明样品已经寄出，物流单号用占位符。',/have been shipped.*\[TRACKING NUMBER\]/],
  ['给首次询价的西班牙经销商写一条英文回复，问清品类、数量和应用场景。',/product categories.*estimated quantity.*used/],
  ['客户说想把智能锁接入第三方平台，我应该向客户确认什么，哪些不能先承诺？',/固件及网关版本.*账号权限/],
 ];
 for(const [q,expected] of cases)assert.match(salesWorkflow(q)?.answer||'',expected,q);
});

test('the four date and dimension questions follow the same server path with Beijing boundaries',()=>{
 const questions=[
  ['近30天询盘数量是多少？','total',null],
  ['近30天询盘渠道分布，给我总数和各来源。','channels',null],
  ['这个月新增询盘有多少？按北京时间。','total','2026-11-30T16:00:00.000Z'],
  ['上个月询盘按国家分布怎样？','countries','2026-10-31T16:00:00.000Z']
 ];
 for(const [q,dimension,start] of questions){
  const route=crmStatisticQuestion(q,now);
  assert.deepEqual(route?.dimensions,[dimension],q);
  assert.equal(route.period?.start||null,start,q);
  assert.equal(crmLiveAnswer(q,{compute:()=>assert.fail('must use shared server scope'),ready:true}),null,q);
 }
});

test('stage aging and stale counts exclude unknown stage entry time and future follow-ups',async()=>{
 const datasets={
  inquiries:[
   {id:'a',status:'quoted',created_at:'2026-11-01',next_follow_up_at:'2026-11-20'},
   {id:'b',status:'quoted',created_at:'2026-11-01',next_follow_up_at:'2026-12-04'},
   {id:'c',status:'qualified',created_at:'2026-11-01',next_follow_up_at:null}
  ],
  inquiry_stage_history:[{inquiry_id:'a',to_status:'quoted',entered_at:new Date(now-20*86400000).toISOString()},{inquiry_id:'c',to_status:'contacted',entered_at:'2026-11-30'}],
  follow_ups:[{inquiry_id:'a',created_at:'2026-12-04',content:'合成未来样本'},{inquiry_id:'b',created_at:'2026-12-01',content:'已确认尺寸'}]
 };
 const client={from(table){
  const q={select:()=>q,eq:()=>q,is:()=>q,not:()=>q,in:()=>q,order:()=>q,range:async()=>({data:datasets[table]})};
  return q;
 }};
 const question='当前询盘哪些阶段最容易积压？需要先看哪些数据？';
 assert.equal(inquiryBacklogQuestion(question),true);
 assert.equal(crmLiveAnswer(question,{compute:()=>assert.fail('must use stage history'),ready:true}),null);
 const result=await inquiryBacklogReply(client,now);
 assert.match(result.answer,/已报价 · 2 条 · 停留中位数 20\.0 天（1\/2 条有记录） · 15 天无进度 1 条 · 跟进逾期 1 条/);
 assert.match(result.answer,/确认需求 · 1 条 · 缺阶段时间/);
});

test('file language, original asset and project geography are checked before answering',()=>{
 const english=doorWindowCatalogueRequest('有门窗相关的英文画册吗？');
 const doc=(name,id,path)=>({...asset(name,id,'文档'),relativePath:path});
 const res=doorWindowCatalogueReply({status:'available',assets:[
  doc('门窗零售画册.pdf',1,'门窗画册/门窗零售画册.pdf'),
  doc('Door and Window Catalogue.pdf',2,'门窗画册/English/Door and Window Catalogue.pdf')
 ]},english);
 assert.deepEqual(res.materials.map(m=>m.name),['Door and Window Catalogue.pdf']);
 const offFolder=doorWindowCatalogueReply({status:'available',assets:[
  {...doc('门窗英文画册.pdf',5,'海外/门窗英文画册.pdf'),language:'English'},
  {...doc('门窗英文画册_预览.pdf',6,'海外/门窗英文画册_预览.pdf'),language:'English'},
  {...doc('门窗画册_孟加拉语.pdf',7,'海外/英语/门窗画册_孟加拉语.pdf'),language:'English'}
 ]},english);
 assert.deepEqual(offFolder.materials.map(m=>m.id),['00000000-0000-4000-8000-000000000005']);
 const license=materialDirectoryReply([{status:'available',assets:[asset('王力门业营业执照.jpg',3,'图片'),asset('营业执照模板.doc',4,'文档')]}],materialDirectoryRequest('发我王力门业的营业执照。'));
 assert.deepEqual(license.materials.map(m=>m.name),['王力门业营业执照.jpg']);
 const q='客户问王力有没有英国项目案例，能给我可引用的出处吗？';
 assert.equal(projectIntent(projectTurn(q)).geography,'英国');
});

test('foldout claims require the listed feature and compare only same-edition catalogue fields',()=>{
 const check=foldoutFeatureCheck('P10 Pro-G 有没有猫眼和逗留抓拍？');
 const file={name:'正式折页.pdf'};
 const lock=(model,page,specs)=>({model,page,catalog:'c4',category:'smart_lock',specs});
 const reply=foldoutFeatureCheckReply(check,[lock('P10 Pro-G',2,{'主要功能':'猫眼 + 不支持逗留抓拍'})],{file});
 assert.match(reply,/猫眼：正式折页明确列出/);
 assert.match(reply,/逗留抓拍：正式折页写明不支持或未配备/);
 assert.match(reply,/第 2 页/);
 const catalog={products:[lock('S80 Max',3,{'主要功能':'指纹'}),lock('S60 Max',4,{'主要功能':'密码'})],sources:[{id:'c4',edition:'2026-08'}]};
 assert.match(catalogueSalesReply('compare',['S80 Max','S60 Max'],catalog,null),/主要功能 \| 指纹 \| 密码/);
 assert.match(catalogueSalesReply('intro',[],catalog,null),/智能锁.*\n出处/);
});

test('generic coating, component lists and wrong overseas variant cannot stand in for formal evidence',()=>{
 const row=(name,quote)=>[{status:'available',evidence_gate:{version:1},assets:[{...asset(name,1,'文档'),document:{pages:[{page:2,chunks:[quote]}]}}]}];
 const cloth=salesProductEvidencePlan('木门怎么清洁和保养？发给客户前我想核对原文。');
 assert.match(salesProductEvidenceReply(cloth,row('木门保养.pdf','清洁时使用软布擦拭。')).answer,/软布擦拭[\s\S]*第 2 页/);
 const fit=salesProductEvidencePlan('客户说木门关不严，发给他一段售后排查说明，有出处的内容才写。');
 assert.equal(salesProductEvidenceReply(fit,row('木门.pdf','木门基本构成：门扇、五金与合页。')).status,'not_found');
 const coastal=salesProductEvidencePlan('沿海项目想选防盗门，王力有哪些有资料依据的耐腐蚀方案？');
 assert.equal(salesProductEvidenceReply(coastal,row('防盗门.pdf','产品使用防腐涂层。')).status,'not_found');
 const power=salesProductEvidencePlan('这款 S60Max-G 没电后，客户怎么确认应急供电方式？');
 assert.equal(salesProductEvidenceReply(power,row('S60Max.pdf','应急供电使用 Type-C 接口。')).status,'not_found');
 assert.match(salesProductEvidenceReply(power,row('S60Max-G.pdf','应急供电使用 Type-C 接口。')).answer,/Type-C/);
 const warranty=salesProductEvidencePlan('S60Max-G 的保修期是多少？按正式资料回答。');
 assert.equal(salesProductEvidenceReply(warranty,row('S60Max.pdf','保修期两年。')).status,'not_found');
});

test('Grace conversation renders available file controls even when a timeline entry exists',async()=>{
 const {readFile}=await import('node:fs/promises');
 const content=await readFile(new URL('../assets/agent-conversation.mjs',import.meta.url),'utf8');
 const index=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(content,/\(!entry\|\|document\.documentElement\.dataset\.graceApp==='true'\)&&Array\.isArray\(result\.materials\)&&result\.materials\.length\)onMaterials\?\.\(result\.materials\)/);
 assert.match(index,/onMaterials:assets=>\{[^\n]*agentMaterialRow\(asset\)[^\n]*appendQuestionMaterials/);
 assert.match(index,/button\.textContent=operation==='preview'\?'打开资料':'下载原文件'/);
});

test('conversational framing keeps the business subject, explicit source text and new-topic boundary',()=>{
 assert.deepEqual(questionScope('请问，发我王力门业的营业执照，请直接给简洁结果？'),{question:'发我王力门业的营业执照',newTopic:false});
 for(const punctuation of ['？','?','！','!']){
  const dateQuestion=questionScope('向领导汇报前，上个月询盘按国家分布怎样'+punctuation+'请直接给简洁结果。').question;
  assert.equal(dateQuestion,'上个月询盘按国家分布怎样');
  assert.equal(crmStatisticQuestion(dateQuestion,now).period.start,'2026-10-31T16:00:00.000Z');
 }
 const checkout='有没有门窗英文画册？';
 for(const intro of ['麻烦确认一下，','给销售同事做交接，需要确认：','要给业务同事准备资料，']){
  assert.equal(questionScope(intro+checkout).question,checkout);
 }
 assert.equal(questionScope('本月询盘数量。回答简短些？').question,'本月询盘数量');
 assert.equal(questionScope('给销售同事准备 11 月询盘资料，按国家统计').question,'给销售同事准备 11 月询盘资料，按国家统计');
 const copy='把这句翻成西班牙语：客户说，请直接给简洁结果？！';
 assert.equal(questionScope('请问，'+copy).question,copy);
 assert.deepEqual(questionScope('请问，这次换一个问题，不用沿用之前的回答。发我画册'),{question:'发我画册',newTopic:true});
 assert.equal(questionScope('请只引用第 3 页的原文。').question,'请只引用第 3 页的原文。');
 assert.equal(questionScope('请问，'+ '原'.repeat(3000)).question.length,3003);
});
test('expanded CRM variations preserve the selected time and explicit dimension',()=>{
 const seed='企业数据：上个月询盘按国家分布';
 assert.equal(enterpriseDataTurn(questionScope('接着刚才的问题，再看地区分布？').question,[seed]),'上个月询盘地区统计');
 assert.equal(enterpriseDataTurn('继续看上个月渠道？',['企业数据：近30天询盘国家分布']),'上个月询盘渠道统计');
 assert.deepEqual(crmStatisticQuestion('本月询盘数量？',now).dimensions,['total']);
 assert.equal(crmStatisticQuestion('近60天询盘数量？',now).unsupportedPeriod,true);
 assert.equal(enterpriseDocumentTurn('合同归档内部怎么登记？').field,'合同归档指引');
});

test('door quote checks distinguish evidence scope from finding or downloading a product document',()=>{
 for(const q of [
  '防火门的门框和五金换了，报价还用原检测报告吗？',
  '两份防火门资料都写60分钟，能直接认定符合客户项目要求吗？',
  '客户要求防火门耐火60分钟，业务员报价前要核对什么资料？',
  '客户只说耐火一小时，报防火门前还要核对什么文件？',
  '防火门项目不同市场的耐火等级能不能直接换算？报价怎么核实？',
  '怎么检查防火门认证文件？',
 ]){
  const workflow=salesWorkflow(q);
  assert.equal(workflow?.kind,'fire_checks',q);
  assert.match(workflow.answer,/覆盖的门型、尺寸、门框、五金、墙体和安装条件/,q);
 }
 const intake=salesWorkflow('客户只说要防盗门，报价前先问哪几个问题？');
 assert.equal(intake?.kind,'door_intake');
 assert.match(intake.answer,/室内还是室外/);
 assert.equal(salesWorkflow('防火门耐火多久？'),null);
 assert.equal(salesWorkflow('给项目下载防火门的检测报告'),null);
});
