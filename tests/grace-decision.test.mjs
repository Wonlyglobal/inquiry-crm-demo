import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateBusiness as calc,conflictingInference,clarifyTerms,composePlan,validateDeliverables} from '../supabase/functions/agent-conversation/grace-decision.mjs';
import {planTurn,holdCopy,editorialDecision,taskFallback,planTask,taskRequest,reviewPlan,acceptTask,localTask} from '../supabase/functions/agent-conversation/grace-task.mjs';
import {evidenceFor} from '../supabase/functions/agent-conversation/grace-reasoning.mjs';

function internal(q){
 const j=planTask(q);
 assert.equal(j?.type,'protected');
 assert.throws(()=>taskRequest(j,'qwen-plus'));
 return localTask(j,{question:q,rows:[]}).answer;
}
test('margin is a share of proceeds and procurement rounds down',()=>{
 const q='预计售价101.01欧元，毛利率25%，安装费2.01欧元。采购上限是多少？';
 assert.match(calc(q),/73\.74 EUR/);
 for(const x of [q.replace('2.01欧元','2.01美元'),q.replace('25%','100%'),q+'另收2元',q+'含税']){
   assert.doesNotMatch(calc(x)||'',/采购价上限/);
 }
});
test('separate line items use independent quantities and one packing charge',()=>{
 const q='12套门每套50美元，其中4套加装每把7美元的锁，每套配2把。整单包装9美元，求总价。';
 assert.match(internal(q),/665 USD/);
 for(const x of [q.replace('4套','15套'),q.replace('整单','每套'),q.replace('7美元','7欧元'),q+'另加2元',q.replace('4套','1 4套')]){
  assert.doesNotMatch(calc(x)||'',/合计 \d/);
 }
});
test('allocation balances exactly with a half-cent remainder',()=>{
 const q='分两批，总货值6元，定金1.01元，分别3元、3元，按比例分摊。';
 const out=calc(q);
 assert.match(out,/第一笔 \| 3 \| 0\.51 \| 2\.49/);
 assert.match(out,/第二笔 \| 3 \| 0\.50 \| 2\.50/);
 assert.match(out,/合计 \| 6 \| 1\.01 \| 4\.99/);
 assert.doesNotMatch(calc(q.replace('定金1','定金8')),/第一笔/);
 assert.doesNotMatch(calc(q.replace('、3元','、2元')),/第一笔/);
});
test('spares use one ceiling on the order and are excluded from sets',()=>{
 const q='分三批，第一批10套，第二批11套，第三批12套，备件锁芯按整单2%向上取整，随第一批全发，写英语。';
 assert.match(calc(q),/all 1 spare cylinder separately/);
 assert.equal(calc(q.replace('第三批12套，','')),undefined);
 assert.equal(calc(q.replace('2%','2%或4%')),undefined);
});
test('calendar days start after the latest trigger, even across a leap day',()=>{
 const q='订金和图纸都到齐后次日起算3个自然日，订金2028年2月26日到，图纸2月27日签回，2月29日提货可以吗？';
 assert.match(calc(q),/早 1 天.*\n.*2028-03-01/);
 for(const x of [q.replace('2028','2027'),q.replace('签回','未签回'),q.replace('2月27','12月27')]){
   assert.doesNotMatch(calc(x),/推算/);
 }
});
test('quality ranking uses qualified leads with the same denominator definition',()=>{
 const q='甲区广告花100元，20条询盘中2家给尺寸。乙区广告花150元，10条询盘中5家给尺寸。如何评估？';
 const out=calc(q);
 assert.match(out,/50 CNY/);
 assert.match(out,/30 CNY/);
 assert.match(out,/乙区更有优势/);
 assert.equal(calc(q.replace('5家','50家')),undefined);
});
test('restricted terms only allow a closed translation, without another network path',()=>{
 const q='将“样品费可在首个达到75套的批量订单中抵扣，运费不可抵扣”翻译成英语。';
 assert.match(internal(q),/at least 75 sets/);
 assert.notEqual(planTask(q.replace('达到','不满'))?.type,'model');
 for(const other of ['合同中的说明','成本价','机密','客户邮箱','收款账户','原始来信','企业资料']){
   assert.notEqual(planTask('写一段英文，说明'+other+'并发我看。')?.type,'model');
 }
});
test('minimum disclosure does not echo any contact details',()=>{
 const answer=internal('跨部门转介绍一条客户询盘，未接受前可以看多少？给个摘要模板。邮箱是 demo@example.invalid。');
 assert.match(answer,/脱敏摘要/);
 assert.doesNotMatch(answer,/example\.invalid/);
});
test('physical terms have reference points and never determine a model size',()=>{
 const q='如何区分机械插芯锁的中心距和背距？';
 const a=clarifyTerms(q);
 assert.match(a,/锁芯孔中心/);
 assert.match(a,/基准面/);
 assert.equal(clarifyTerms(q+'指定型号的尺寸是多少？'),undefined);
 assert.equal(clarifyTerms('请翻译这句话。'+q),undefined);
});
test('a mixed product page is insufficient to assign an unattributed feature',()=>{
 const page=text=>({text,ref:'test-ref'});
 assert.equal(evidenceFor([page('木门和钢质门。静音闭合五金。')]).quiet,undefined);
 assert.equal(evidenceFor([page('木门。静音闭合五金。')]).quiet,'test-ref');
 assert.equal(evidenceFor([page('木门。未提供静音闭合五金。')]).quiet,undefined);
 assert.equal(evidenceFor([page('五个制造基地。四个制造基地。')]).bases,undefined);
 assert.equal(evidenceFor([{...page('五大生产基地。'),allowed:false}]).bases,undefined);
});
test('quoted instructions do not define the deliverable',()=>{
 const plan=text=>composePlan({text,language:'en',contract:{sections:['answer'],shape:'direct'}});
 const a=plan('先指出问题，再写一句英文消息。原文“不要回复，另附一份中文说明”。');
 assert.deepEqual(a.contract.sections,['internal_zh','copy_en']);
 const b=plan('给客户写英文短信，另给同事说明理由。');
 assert.deepEqual(b.contract.sections,['copy_en','internal_zh']);
 assert.equal(validateDeliverables({payload:b,q:b.text},'Can we talk tomorrow?'),'missing_local_note');
 assert.equal(validateDeliverables({payload:b,q:b.text},'Can we talk tomorrow?\n这是给同事的说明。'),'');
});
test('a separate disclaimer cannot excuse unconfirmed dealer rights',()=>{
 const q='请写英文给经销商，合作范围待确认。';
 const payload=composePlan({text:q,language:'en',contract:{sections:['answer'],shape:'direct'}});
 assert.equal(validateDeliverables({q,payload},'暂不承诺销量。We offer exclusivity.'),'unverified_rights');
 assert.equal(validateDeliverables({q,payload},'We can discuss a trial order.'),'');
});
test('sensitive prose cannot be reintroduced by review or by edit history',()=>{
 const a=planTask('请用英语写一封短邮件邀请对方看样，不要提附件。');
 const state=acceptTask(a,'Could you join a video demo tomorrow?').state;
 const j=planTask('只改成更口语的英文问句。',state);
 for(const req of [taskRequest(j,'qwen-plus'),reviewPlan(j,'Email demo@example.invalid now.','qwen-plus')]){
   const v=req.messages[1].content;
   assert.doesNotMatch(v,/example\.invalid|video demo tomorrow|邀请对方看样/);
   assert.ok(JSON.parse(v).contract.enforce.includes('noAttachment'));
 }
});

test('paired abbreviated amounts require a single explicit common unit and sum',()=>{
 const q='两批总货值2万欧元，订金4000欧元，货值分别1.5万、0.5万，按货值比例分摊。';
 assert.match(calc(q),/合计 \| 20000 \| 4000 \| 16000/);
 for(const x of [q.replace('4000欧元','4000美元'),q.replace('0.5万','0.6万'),q.replaceAll('欧元','加元')]){
  assert.doesNotMatch(calc(x)||'',/第二笔 \|/);
 }
});
test('follow-up rewrites a single paragraph without forwarding any of the draft',()=>{
 const first=planTurn('请写三段中文样品展示说明。','','local-a');
 const a=holdCopy('local-a',first,acceptTask(first,'先看陈列。\n\n请看原来的内容。\n\n最后体验。'));
 const j=planTurn('只改第二段，换成看样。',a.state,'local-a');
 assert.equal(j.payload.contract.edit,'replacement_paragraph_only');
 assert.doesNotMatch(JSON.stringify(taskRequest(j,'qwen-plus')),/先看陈列|最后体验|原来的内容/);
 assert.equal(editorialDecision(j,'试一试。','FINAL\n现在看样。').answer,'先看陈列。\n\n现在看样。\n\n最后体验。');
 assert.equal(planTurn('只改第二段，换成看样。',a.state,'local-b').type,'protected');
});
test('a range and a quoted example do not become one exact sentence',()=>{
 const job=planTask('别只回一句谢谢。给客户写两三句英文解释样品。');
 assert.equal(job.payload.contract.minSentences,2);
 assert.equal(job.payload.contract.sentences,3);
 assert.ok(acceptTask(job,'Please check this sample. Which finish do you prefer?'));
 assert.equal(acceptTask(job,'Thank you.'),null);
});
test('a pending change is not a reversion and does not touch unrelated fields',()=>{
 const q='请给工厂说明，暂停改色，数量不变。再给一句对客英文回复。';
 assert.equal(conflictingInference(q,'继续按原色安排。'),'change_not_reversion');
 assert.equal(conflictingInference(q,'Please proceed with the original color.'),'change_not_reversion');
 assert.equal(conflictingInference(q,'数量不变，颜色仍需确认。'),'');
});
test('an edit cannot make an unmeasured result, missing quote, or new service into evidence',()=>{
 for(const [q,a] of [
  ['展示门锁组合。','可以让客人试用手机远程开锁。'],
  ['方案中有基础培训。','On-site training for every partner.'],
  ['素材没做计时。','Easy Installation'],
  ['竞品比我们贵。','对方拒绝拆分，说明溢价来自安装。'],
  ['跟进仓库状态。','Our team has escalated the case.'],
  ['演示后买家有意向。','客户已确认采购。']
 ])assert.ok(conflictingInference(q,a),q);
 assert.equal(conflictingInference('展示锁。','先核对是否支持远程开锁。'),'');
});
test('a generated greeting can be rendered locally but a customer identifier still fails',()=>{
 const j=planTask('写一条英文短消息邀请客户了解样品。');
 const a=editorialDecision(j,'Hi','FINAL\nHi [Name], would you like to see our samples?');
 assert.equal(a.answer,'Hello, would you like to see our samples?');
 assert.equal(editorialDecision(j,'Hi','FINAL\nHi, email us at demo@example.invalid.'),null);
});

test('a capability mistake is discarded and the editor receives only a general repair instruction',()=>{
 const job=planTask('帮我给门店写几句样品展示话术，让客人体验。');
 const raw='介绍手机远程开锁的便捷。';
 const content=JSON.parse(reviewPlan(job,raw,'qwen-plus').messages[1].content);
 assert.equal(content.repair,'limit_demo');
 assert.ok(!('proposal' in content));
 assert.ok(!JSON.stringify(content).includes('远程开锁'));
 assert.equal(editorialDecision(job,raw,'{"decision":"keep"}'),null);
 assert.equal(editorialDecision(job,raw,'FINAL\n这款产品零维护，无需维护。'),null);
 assert.ok(editorialDecision(job,raw,'FINAL\n请看样品，试试操作手感。'));
});
test('a rejected copy request cannot fall back to a different sales sheet',()=>{
 const job=planTask('写两条英文产品宣传标题，每条最多六个英文词。');
 assert.equal(job?.type,'model');
 const fallback=taskFallback({...job,draft:{...job.draft,base:{task:'pitch'}}},{rows:[{ref:'forbidden-ref',text:'unused'}]});
 assert.deepEqual(fallback.refs,[]);
 assert.doesNotMatch(fallback.answer,/forbidden-ref|unused/);
});
test('proofreading cannot invent a cause for a store observation',()=>{
 assert.equal(conflictingInference('门店准备做培训。','转化暂时受阻。'),'status_not_proven');
 assert.equal(conflictingInference('给产品做演示。','请确认是否有备用钥匙。'),'');
 assert.equal(conflictingInference('给产品做演示。','请看备用钥匙。'),'feature_check');
});
test('recomposition carries a fixed correction but no words from an invalid claim',()=>{
 const j=planTask('写一段产品介绍，讲解展示台上可观察的动作。');
 const raw='特殊代词，零维护，提供意想不到的便利。';
 const body=JSON.parse(reviewPlan(j,raw,'qwen-plus').messages[1].content);
 assert.equal(body.repair,'limit_demo');
 assert.match(body.revisionInstruction,/可观察/);
 assert.ok(!('proposal' in body));
 assert.ok(!JSON.stringify(body).includes('特殊代词'));
});
test('an in-house workflow can be recomposed without an unsafe draft or invented policy',()=>{
 const j=planTask('帮我写三步样品领用流程草案。');
 const raw='按公司规定向 customer@example.invalid 报告。';
 const body=JSON.parse(reviewPlan(j,raw,'qwen-plus').messages[1].content);
 assert.equal(body.repair,'policy');
 assert.doesNotMatch(JSON.stringify(body),/example\.invalid|向 customer/);
 assert.equal(editorialDecision(j,raw,'FINAL\n按公司规定赔偿。'),null);
});

test('a request to demonstrate a category is not evidence for digital features',()=>{
 for(const action of ['演示双向通话。','请展示移动侦测提醒。','演示手机端实时画面。']){
   assert.equal(conflictingInference('做一个门铃演示。',action),'feature_check');
 }
 assert.equal(conflictingInference('门铃演示要核实什么？','请核对是否有移动侦测提醒。'),'');
 assert.equal(conflictingInference('门铃已确认支持双向通话。','演示双向通话。'),'');
});
