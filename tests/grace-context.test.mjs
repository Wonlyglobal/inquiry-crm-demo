import test from 'node:test';
import assert from 'node:assert/strict';
import {cohortRates,objectiveState} from '../supabase/functions/agent-conversation/grace-context.mjs';
import {planTurn,taskRequest,reviewPlan,editorialDecision,bindEvidence,taskFallback,acceptTask} from '../supabase/functions/agent-conversation/grace-task.mjs';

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
