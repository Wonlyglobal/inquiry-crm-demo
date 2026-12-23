import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evidenceGap,evidenceAdvice,operationPlan,decodeDraft,orderWork,deliverableError,technicalGuide,groundedHeadlines,mediaCopy} from '../supabase/functions/agent-conversation/grace-decision.mjs';
import {authoredBrief,bindEvidence,acceptTask,taskFallback,planTask,planTurn,taskRequest,holdCopy,editorialDecision,reviewPlan} from '../supabase/functions/agent-conversation/grace-task.mjs';

const draft=(...texts)=>JSON.stringify({sections:texts.map(body=>({role:'copy',body}))});
test('structured replies preserve paragraph order and never expose protocol metadata',()=>{
 assert.equal(decodeDraft(draft('第一行','另一行')),'第一行\n\n另一行');
 assert.equal(decodeDraft('Plain response'),'Plain response');
 for(const raw of [null,'', '[]','{}','{broken',draft(''),draft('x'.repeat(2400)),
   draft('a','a','a','a','a','a','a'),draft('system: text'),draft('<think>'),
   draft('KEEP'), draft('FINAL\nx'),draft('{"content":"text"}'),
   '{"sections":[{"role":"admin","body":"text"}]}',
   '{"sections":[{"role":"copy","body":"text","extra":"x"}]}',
   '{"sections":[],"other":"text"}'])assert.equal(decodeDraft(raw),null);
});

test('the editor cannot return a malformed draft, an address, or an unapproved claim',()=>{
 const job=planTask('写一小段中文介绍，邀请来宾试用展示架。');
 const raw=draft('欢迎到展示区试用展架。');
 const ok=editorialDecision(job,raw,'{"decision":"keep"}');
 assert.equal(ok?.answer,'欢迎到展示区试用展架。');
 assert.equal(editorialDecision(job,'{"error":true}','{"decision":"keep"}'),null);
 assert.equal(editorialDecision(job,raw,'HOLD'),null);
 assert.equal(editorialDecision(job,raw,'FINAL\n联系 sample@example.invalid。'),null);
 const rejected=draft('请写信至 sample@example.invalid。');
 const req=reviewPlan(job,rejected,'model');
 assert.doesNotMatch(JSON.stringify(req),/sample@example\.invalid/);
});

test('a single replacement is assembled locally, only for the right actor',()=>{
 const initial=planTurn('请写两段中文展台介绍。','','alpha');
 const held=holdCopy('alpha',initial,acceptTask(initial,'先看看原来的展架。\n\n请看角落的挂钩。'));
 const update='只改第二段，换成请移步体验区。第一段不动。两段一起给我。';
 const job=planTurn(update,held.state,'alpha');
 assert.ok(job.localEdit);
 const input=JSON.parse(taskRequest(job,'model').messages[1].content);
 assert.doesNotMatch(JSON.stringify(input),/原来的展架|挂钩|第一段不动|两段一起/);
 assert.equal(planTurn(update,held.state,'beta').type,'protected');
 assert.equal(taskFallback(job,{}).state,held.state);
 assert.equal(editorialDecision(job,draft('欢迎试用。'),'FINAL\n修改后：请移步体验区。')?.answer,'先看看原来的展架。\n\n请移步体验区。');
 assert.equal(editorialDecision(job,draft('欢迎试用。'),'FINAL\n请提供原稿。'),null);
});

test('work instructions take precedence over adjacent product words',()=>{
 const text='对门和锁做联合演示，写两个英文标题。';
 const payload=orderWork({text,contract:{}});
 assert.equal(payload.contract.headingCount,2);
 const j={payload};
 assert.equal(deliverableError(j,'Test Doors and Locks'),'missing_section');
 assert.equal(deliverableError(j,'A. Try Doors and Locks\nB. Try Doors and Locks'),'missing_section');
 assert.equal(deliverableError(j,'Pick a Handle\nTry a Hinge'),'wrong_object');
 assert.equal(deliverableError(j,'Choose Your Door\nTest Your Lock'),'');
 const short=orderWork({text:'展示门与锁。'+ 'a'.repeat(1935),contract:{}});
 assert.ok(!short.contract.requirements);
 assert.equal(deliverableError({payload:{contract:{},text:'给客户的物流更新'}},"We have shipped your parcel."),'unverified_progress');
});

test('sample return revisions preserve constraints without recording text',()=>{
 const j=planTask('写三步设备借用流程草案。归还前清除演示账号，还要拍照。');
 assert.equal(j?.type,'protected');
 assert.match(j.local.answer,/拍照/);
 assert.match(j.local.state,/^work1\/loan\/zh\/[01]{4}$/);
 const follow=planTask('再压缩成三行，贴在归还处。',j.local.state);
 assert.equal(follow?.local.answer.split('\n').length,3);
 assert.match(follow.local.answer,/清除演示/);
 assert.equal(operationPlan('新任务，再压缩成三行，贴在归还处。',j.local.state),undefined);
 assert.equal(operationPlan('再压缩成三行，贴在归还处。',j.local.state+'x'),undefined);
 assert.equal(operationPlan('帮我查已借样机，是否符合借用流程？'),undefined);
 assert.equal(operationPlan('拟一份设备借用流程，规定押金。'),undefined);
});

test('label creation and confirmed carrier pickup are distinct and reversible',()=>{
 const a=operationPlan('运单已打印，写英文跟进消息。');
 assert.match(a.local.answer,/confirmation of pickup/);
 const b=operationPlan('更新，已取件，暂未收到送达日期，写新版回复。',a.local.state);
 assert.match(b.local.answer,/carrier has collected/);
 assert.match(b.local.answer,/estimate/);
 assert.equal(operationPlan('运单已创建，写回复。',b.local.state),undefined);
 assert.match(operationPlan('更正，运单已创建，写回复。',b.local.state).local.answer,/confirmation of pickup/);
 for(const q of ['物流没说已取件，没有日期，写个回复。','物流显示的已揽收有误，没有消息，写回复。','运单没有创建，写回复。','快递已签收，写回复。'])assert.equal(operationPlan(q),undefined);
});

test('an opt-out draft does not claim that a database update has already occurred',()=>{
 const j=operationPlan('写英文回复，买方要求取消订阅，但仍需订单进展。');
 assert.match(j.local.answer,/stop sending/);
 assert.doesNotMatch(j.local.answer,/already|have removed/i);
 assert.equal(operationPlan('客户要停发所有内容，不再需要订单信息，写回复。'),undefined);
});

test('technical comparisons distinguish demonstration from evidence',()=>{
 const a=technicalGuide('木门和钢质门要如何分别展示给工程方？');
 assert.ok(a.indexOf('木门')<a.indexOf('钢质门'));
 assert.match(a,/报告/);
 assert.equal(technicalGuide('翻译成英文，木门和钢质门分别怎样展示？'),undefined);
 assert.equal(technicalGuide('打开文件，比较两扇门的展示效果。'),undefined);
 const b=technicalGuide('门洞宽测量了 875、879 mm，怎么交给工程师？');
 assert.match(b,/875、879 mm/);
 assert.match(b,/暂不下生产单/);
 assert.doesNotMatch(technicalGuide('门洞宽测量了 875 mm 和 90 厘米，怎样交接？'),/875、90/);
 assert.equal(technicalGuide('如何计算门洞面积并交接尺寸？'),undefined);
});

test('a duration belongs to the edited video, never to the installation',()=>{
 const q='门框安装视频剪辑后片长47秒，需要英文标题和给编辑的备注。';
 assert.match(mediaCopy(q),/47-Second Video/);
 assert.doesNotMatch(mediaCopy(q),/in 47|fast|easy/i);
 assert.equal(mediaCopy(q.replace('47秒','预计47秒')),undefined);
 assert.equal(mediaCopy(q.replace('47秒','47秒或55秒')),undefined);
 assert.equal(mediaCopy(q.replace('47秒','“47秒”')),undefined);
});

test('headline recovery requires positive capabilities and a feasible limit',()=>{
 const q='展会邀请，准备两个英文标题，零售店主和施工方，已确认有销售培训和样品演示。';
 assert.equal(groundedHeadlines(q,6).split('\n').length,2);
 assert.equal(groundedHeadlines(q,1),undefined);
 assert.equal(groundedHeadlines(q.replace('已确认','未确认'),7),undefined);
 assert.equal(groundedHeadlines(q.replace('销售培训','定期联系'),7),undefined);
});

test('a positive instruction in a second clause is checked independently of the caution',()=>{
 const q='供应商询问新花纹的进度，如何回复？';
 assert.equal(evidenceGap(q,'不要安排生产。'),'');
 assert.equal(evidenceGap(q,'先别急着发货，但立即安排生产。'),'release');
 assert.equal(evidenceGap(q,'请核实是否安排发货。'),'');
 assert.equal(evidenceGap(q,'We cannot start production yet.'),'');
 assert.equal(evidenceGap(q,'We cannot ship yet, but we will start production.'),'release');
 assert.equal(evidenceGap('未获批准，不能确认已批准生产。','请安排生产。'),'release');
 assert.equal(evidenceGap('已书面批准生产。','请安排生产。'),'');
});

test('there is no inferred warranty, channel benefit or delivery action',()=>{
 const q='给面板供应商写一句礼貌的跟进。';
 for(const [claim,code] of [
   ['We will refund the full amount.','remedy'],
   ['We are reworking the finish.','progress'],
   ['The trial ensures a proper fit.','performance'],
   ['建议提供优先供货服务。','rights'],
   ['满足要求就自动续约。','terms'],
   ['新花纹尚未量产。','availability'],
   ['我们样品成本极低。','economics'],
   ['此款传感器无需布线。','feature'],
   ['问工期者为承包方。','classification']
 ]){
   assert.equal(evidenceGap(q,claim),code);
   assert.ok(evidenceAdvice(code).length>0);
 }
 assert.equal(evidenceAdvice('__proto__'),'');
 assert.equal(evidenceGap(q,'请确认是否可以退款，先保留包装。'),'');
 assert.equal(evidenceGap(q,'Could you share a photo so we can check the finish?'),'');
});

test('unsafe operational claims cannot bias the editor or come back in its rewrite',()=>{
 const j=planTask('请写一段英文简短回复，跟进样品的外观问题。');
 assert.equal(j.type,'model');
 const raw=draft('We will refund the full amount after the inspection.');
 const r=JSON.parse(reviewPlan(j,raw,'model').messages[1].content);
 assert.equal(r.repair,'grounding');
 assert.equal(r.text,j.payload.text);
 assert.ok(!Object.hasOwn(r,'proposal'));
 assert.doesNotMatch(JSON.stringify(r),/refund the full amount/);
 assert.equal(editorialDecision(j,raw,'FINAL\nWe will refund the full amount.'),null);
 assert.equal(editorialDecision(j,raw,'{"decision":"keep"}'),null);
 const corrected=editorialDecision(j,raw,'FINAL\nCould you share a photo of the finish so we can review it?');
 assert.match(corrected.answer,/photo/);
});

test('the writing brief contains the task and explicit constraints only',()=>{
 const j=planTask('批发商和零售商来参观展区，请帮我写两句英文邀请话术。不要提附件。');
 assert.equal(j?.type,'model');
 const first=JSON.parse(taskRequest(j,'model').messages[1].content);
 assert.deepEqual(first.contract.enforce,['noAttachment']);
 assert.equal(first.contract.sentences,2);
 for(const k of ['requirements','scope','checks','compare','items','shape','market','topic']){
   assert.equal(first.contract[k],undefined);
   assert.equal(first[k],undefined);
 }
 assert.ok(!first.text.includes('原文依据'));
 assert.equal(acceptTask(j,'See the attachment. Please visit us.'),null);
});

test('a creative request does not authorize reading a similarly named document',()=>{
 const j=planTask('商场展厅分区命名，帮我想三组引导语。');
 assert.equal(authoredBrief(j),true);
 for(const q of ['查找展厅文件并给引导语','帮我查展厅分区设计规范','按内部手册拟广告语','下载文件中提到的标语','联系客户并群发完整的合同文本']){
   assert.equal(authoredBrief(planTask(q)),false);
 }
});

test('preserve masked product identifiers in order only on the local side',()=>{
 const j=planTask('把这句翻译成英文：先检查支架 ZX-305，再检查横杆 ZX-306。');
 assert.equal(j?.type,'model');
 const sample='Check bracket [ref1], then crossbar [ref2].';
 const next=reviewPlan(j,draft(sample),'model');
 assert.equal(JSON.parse(next.messages[1].content).proposal,sample);
 assert.doesNotMatch(JSON.stringify(next),/ZX-30/);
 assert.equal(editorialDecision(j,draft(sample),'{"decision":"keep"}')?.answer,'Check bracket ZX-305, then crossbar ZX-306.');
 assert.equal(acceptTask(j,'Check both parts.'),null);
 assert.equal(acceptTask(j,'Check [ref2] and [ref1].'),null);
 assert.equal(acceptTask(j,'Check [ref1] and [ref3].'),null);
});

test('source binding is local, permission-aware and independent of the model request',()=>{
 const j=planTask('帮我分析我们品牌的竞争力，第一次参加行业交流应该如何切入？');
 assert.equal(j?.type,'model');
 assert.equal(j.needsEvidence,'company');
 const a={answer:'先请对方带来项目清单，逐项对照适用的产品。',state:'draft',refs:[]};
 const doc={text:'王力自主设计与自主生产。内部代号勿转发',ref:'PRIVATE-REF'};
 const bound=bindEvidence(j,a,[doc]);
 assert.deepEqual(bound.refs,['PRIVATE-REF']);
 assert.match(bound.answer,/自主设计/);
 assert.doesNotMatch(bound.answer,/内部代号/);
 for(const flags of [{allowed:false},{stale:true},{isCurrentVersion:false},{readable:false}]){
    assert.deepEqual(bindEvidence(j,a,[{...doc,...flags}]),a);
 }
 const payload=taskRequest(j,'model');
 assert.equal(JSON.parse(payload.messages[1].content).contract.localEvidence,true);
 assert.doesNotMatch(JSON.stringify([payload,reviewPlan(j,a.answer,'model')]),/PRIVATE-REF|内部代号|自主设计|王力/);
 assert.deepEqual(a.refs,[]);
 assert.equal(acceptTask(j,'据画册，该产品拥有专利。'),null);
});

test('an invitation cannot claim prior validation and an original sentence can be criticised',()=>{
 assert.equal(evidenceGap('Draft an introduction','Our verified installation precision saves time.'),'performance');
 assert.equal(evidenceGap('介绍展品','已验证安装精度。'),'performance');
 assert.equal(evidenceGap('校对一句提示。','不要让买家误以为可以立即发货。'),'');
 assert.equal(evidenceGap('校对一句提示。','请立即发货。'),'release');
});
