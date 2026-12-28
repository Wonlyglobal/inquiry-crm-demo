import test from 'node:test';
import assert from 'node:assert/strict';
import {cohortRates,objectiveState} from '../supabase/functions/agent-conversation/grace-context.mjs';
import {localTask,planTurn,taskRequest,reviewPlan,editorialDecision,bindEvidence,taskFallback,acceptTask} from '../supabase/functions/agent-conversation/grace-task.mjs';

test('a bounded first pass and independent review retain identical public input',()=>{
 const job=planTurn('活动策划请帮我写两句英文邀请，邀请来宾来参加线下交流。不要提附件。');
 assert.equal(job.type,'model');
 const a=taskRequest(job,'qwen3.7-plus');
 assert.equal(a.enable_thinking,true);
 assert.ok(a.thinking_budget>0&&a.thinking_budget<1000);
 const copy='Can you join us for a conversation? We would love to see you there.';
 const b=reviewPlan(job,copy,'qwen3.7-plus');
 assert.equal(b.enable_thinking,false);
 assert.equal(JSON.parse(a.messages[1].content).text,JSON.parse(b.messages[1].content).text);
 const accepted=editorialDecision(job,copy,JSON.stringify({decision:'keep',goal:'invite'}));
 assert.ok(accepted?.answer);
 const next=planTurn('再改得随意一点。',accepted.state,'demo');
 const req=JSON.parse(taskRequest(next,'qwen3.7-plus').messages[1].content);
 assert.equal(req.objective,'invite');
 assert.equal(req.language,'en');
 assert.equal(req.contract.sentences,2);
 assert.ok(req.contract.enforce.includes('noAttachment'));
 assert.doesNotMatch(JSON.stringify(req),/conversation|线下交流|邀请来宾/);
 assert.equal(acceptTask(next,'Would you like to join us?'),null);
 const shorter=planTurn('改成一句话。',accepted.state,'demo');
 assert.equal(shorter.payload.contract.sentences,1);
 const reset=planTurn('换个话题，请给顾客写一段中文欢迎词。',accepted.state,'demo');
 assert.ok(!reset?.payload?.revision);
 assert.ok(!reset?.payload?.contract.sentences);
 assert.equal(objectiveState(999),null);
});
test('review metadata does not confer rights or become context text',()=>{
 const job=planTurn('请帮我写一条英文短信，提醒读者核实地点。');
 const raw='Please confirm the venue.';
 const a=editorialDecision(job,raw,JSON.stringify({decision:'keep',goal:'private-value'}));
 assert.ok(a);
 assert.doesNotMatch(a.state,/private-value/);
 assert.equal(editorialDecision(job,raw,JSON.stringify({decision:'keep',answer:'Other'})),null);
 assert.equal(editorialDecision(job,raw,JSON.stringify({decision:'revise',answer:'Contact abc@invalid.example'})),null);
 assert.ok(!reviewPlan(job,'Contact abc@invalid.example','qwen3.7-plus').messages[1].content.includes('abc@'));
});
test('source assertions are separate from advice, never attached to unsourced claims',()=>{
 const job=planTurn('本品牌木门在商场展示，给我分析应该如何安排体验。');
 assert.equal(job.type,'model');
 const row={text:'木门采用静音闭合五金。',ref:'test-source'};
 const bad='请现场展示防火性能及承重能力。';
 assert.equal(acceptTask(job,bad),null);
 const good='请来宾体验闭合动作，用自己的话形容感受。';
 const a=editorialDecision(job,good,JSON.stringify({goal:'arrange_demo',decision:'keep'}));
 const b=bindEvidence(job,a,[row]);
 assert.deepEqual(b.refs,['test-source']);
 assert.ok(b.answer.indexOf('[1]')<b.answer.indexOf(good));
 assert.equal(bindEvidence(job,a,[{...row,allowed:false}]).answer,good);
 assert.doesNotMatch(taskFallback(job,{rows:[{...row,stale:true}]}).answer,/静音闭合五金/);
 const rescue=taskFallback(job,{rows:[row]});
 assert.deepEqual(rescue.refs,['test-source']);
 assert.doesNotMatch(rescue.answer,/现场展示防火/);
 assert.doesNotMatch(JSON.stringify([taskRequest(job,'qwen3.7-plus'),reviewPlan(job,good,'qwen3.7-plus')]),/test-source|静音闭合五金/);
});
test('compute rates from whole counts, distinguish points from relative growth',()=>{
 const a=cohortRates('两个时段各接待五十人和二十人，分别到场十人和八人。比较到场率。');
 assert.match(a,/第二组更高.*20 个百分点/);
 assert.match(a,/20%.*40%/);
 assert.match(cohortRates('报名12人其中到场6人，报名16人其中到场8人，比较到场率。'),/相同/);
 for(const partial of ['合格率收集0件其中有0件','两组各10人和0人，分别到场2人和3人，比较到场率。','两组各10人和11人，分别到场12人和8人，比较到场率。','两组各10人和20人，分别到场7人和4人，比较到场率并给出建议。','比较两个地区的留资率。']){
  assert.equal(cohortRates(partial),null);
 }
});
test('purpose and credential boundaries are evaluated separately',()=>{
 const job=planTurn('请写一封简短英文邮件，请顾客确认安装尺寸。');
 const revise=answer=>editorialDecision(job,'Could you confirm the size?',JSON.stringify({decision:'revise',answer}));
 assert.match(revise('To ensure compatibility, please confirm the dimensions.')?.answer||'',/check compatibility/);
 assert.equal(revise('We guarantee a perfect fit.'),null);
 assert.equal(revise('We offer universal door compatibility.'),null);
 assert.equal(revise('Password: sample-test'),null);
 assert.equal(revise('The temporary password is sample-test.'),null);
 const codeJob=planTurn('用英文简短说明临时密码功能与撤销授权是两回事。');
 const safe='Temporary password functionality does not establish whether revocation is possible.';
 assert.ok(editorialDecision(codeJob,safe,JSON.stringify({decision:'revise',answer:safe})));
 assert.ok(!JSON.parse(reviewPlan(codeJob,safe,'qwen3.7-plus').messages[1].content).proposal);
});

test('one component has a limit, not the whole request or the next turn',()=>{
 const job=planTurn('请用一句话说明检查已经暂停，再列三项交接工作。');
 assert.equal(job.type,'model');
 const v=JSON.parse(taskRequest(job,'qwen3.7-plus').messages[1].content);
 assert.equal(v.language,'infer');
 assert.equal(v.contract.sentences,undefined);
 assert.equal(job.draft.sentences,0);
 const ok='检查已经暂停。\n1. 记录当前状态。\n2. 清点工具。\n3. 指定接手人。';
 assert.ok(acceptTask(job,ok));
 const limit=planTurn('请给我写一条提醒，全文只用一句话。');
 assert.equal(limit.payload.contract.sentences,1);
 assert.equal(acceptTask(limit,'Please keep this receipt. Bring it on Monday.'),null);
});
test('a language mentioned as data is not a required translation',()=>{
 const j=planTurn('我不清楚英文名，想给新人提三条整理展厅的建议。');
 assert.equal(j.draft.lang,'zh');
 assert.equal(JSON.parse(taskRequest(j,'qwen3.7-plus').messages[1].content).language,'infer');
 const other=planTurn('请给我写一句英文邀请，提醒来宾带好票据。');
 assert.equal(other.draft.lang,'en');
 assert.equal(acceptTask(other,'欢迎参加，请带好票据。'),null);
});
test('reject a review transcript, unsupported approval and unsafe test data',()=>{
 const j=planTurn('团队只讨论场地，尚未决定。帮我写一条会议记录。');
 assert.equal(acceptTask(j,'各部门达成一致。'),null);
 assert.equal(acceptTask(j,'会议讨论场地。Proposal正确。'),null);
 assert.ok(acceptTask(j,'本次讨论了场地安排，尚未决定。'));
 const k=planTurn('海外培训要用真实激活码做测试，能发给外包吗？');
 assert.equal(k.type,'protected');
 assert.match(k.local.answer,/无效测试码/);
 assert.deepEqual(k.local.refs,[]);
 assert.equal(planTurn('联调页面时，能用还在使用中的有效码吗？').type,'protected');
 const later=planTurn('请整理展品清借记录，余下物料返厂时间另议。');
 assert.equal(later.type,'model');
 assert.equal(acceptTask(later,'剩余物料预计周二返厂。'),null);
});
test('require a dated event and verify the current source independently',()=>{
 const task=planTurn('王力发展史里，这家公司何时成立？');
 assert.equal(task.type,'frame');
 // Fictitious dates for testing only.
 const date={text:'王力于2000年成立。',ref:'t'};
 const run=rows=>localTask(task,{rows});
 assert.deepEqual(run([date]).refs,['t']);
 for(const extra of [{stale:true},{allowed:false},{isCurrentVersion:false},{text:'王力于2000年开业。'},{text:'王力于2000年计划成立。'}]){
   assert.deepEqual(run([{...date,...extra}]).refs,[]);
 }
 assert.deepEqual(run([date,{...date,text:'王力于2001年成立。',ref:'other'}]).refs,[]);
});

test('a request to translate a specific absent document stays local',()=>{
 for(const q of ['按照该文档翻译封面短句','帮我对照上传的附件翻译其中的栏目。']){
   const j=planTurn(q);
   assert.equal(j.type,'protected');
   assert.equal(j.payload,undefined);
   assert.deepEqual(j.local.refs,[]);
 }
 assert.equal(planTurn('帮我把下面的说明翻译为英语。请在图纸上标注长度。').type,'model');
});
