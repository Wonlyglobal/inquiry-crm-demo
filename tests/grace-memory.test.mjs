import test from 'node:test';
import assert from 'node:assert/strict';
import {planTurn,taskRequest,reviewPlan,holdCopy,editorialDecision,acceptTask,bindEvidence,taskFallback} from '../supabase/functions/agent-conversation/grace-task.mjs';
import {derivedPercent,requestsFor} from '../supabase/functions/agent-conversation/grace-memory.mjs';
const read=j=>JSON.parse(taskRequest(j,'qwen3.7-plus').messages[1].content);
const held=(j,v)=>holdCopy('demo',j,acceptTask(j,v));
test('carry only abstract user topics with a valid actor and handle',()=>{
 const j=planTurn('请写英文描述工厂的橡木贴皮样品，等对方核实饰面。','','demo');
 const h=held(j,'Please review the sample.');
 assert.match(h.state,/~[a-f0-9-]+$/);
 const q='改成一句英文，不再提工厂。';
 const t=planTurn(q,h.state,'demo'),a=read(t);
 assert.ok(a.priorTopics[0].includes('veneer'));
 assert.doesNotMatch(JSON.stringify(a),/请写英文描述|Please review the sample|橡木贴皮样品|task2\/|~[a-f0-9-]{36}/);
 const review=reviewPlan(t,'Please check the finish.','qwen3.7-plus');
 assert.deepEqual(JSON.parse(review.messages[1].content).priorTopics,a.priorTopics);
 assert.equal(read(planTurn(q,h.state,'other')).priorTopics,undefined);
 assert.equal(read(planTurn(q,h.state.slice(0,-2)+'xx','demo')).priorTopics,undefined);
 const u=held(t,'Please check this sample.');
 const v=read(planTurn('继续改得自然一点。',u.state,'demo'));
 assert.ok(v.priorTopics.flat().includes('omit:factory'));
 assert.ok(!v.priorTopics.flat().includes('factory'));
 assert.ok(!planTurn('换个话题，写一句欢迎词。',h.state,'demo')?.memory);
 assert.equal(planTurn('只改第一段，写成一句话。',h.state,'demo').type,'protected');
});
test('citation selection must stay within scope and use current evidence',()=>{
 const j=planTurn('本品牌木门在商场展示，给我分析应该如何安排体验。');
 const raw='请来宾体验闭合动作，用自己的话形容感受。';
 const a=editorialDecision(j,raw,JSON.stringify({decision:'keep',basis:['quiet']}));
 const rows=[{ref:'A',text:'木门采用双阶止口和四面密封。'},{ref:'B',text:'木门采用静音闭合五金。'}];
 assert.deepEqual(bindEvidence(j,a,rows).refs,['B']);
 for(const blocked of [{allowed:false},{isCurrentVersion:false},{stale:true},{readable:false}]){
   assert.deepEqual(bindEvidence(j,a,[rows[0],{...rows[1],...blocked}]).refs,[]);
 }
 const h=holdCopy('demo',j,a);
 const n=planTurn('继续分析，给出更具体的建议。',h.state,'demo');
 assert.equal(n.needsEvidence,'wood');
 assert.equal(bindEvidence(n,a,[]).answer,raw);
 assert.doesNotMatch(JSON.stringify(read(n)),/静音|闭合动作|密封|basis/);
 for(const x of [['leads'],['quiet','no'],['__proto__'],[{}]]){
  assert.deepEqual(requestsFor('wood',x),[]);
  const b=editorialDecision(j,raw,JSON.stringify({decision:'keep',basis:x}));
  assert.deepEqual(bindEvidence(j,b,rows).refs,[]);
 }
});
test('verify derived ratios without accepting new performance figures',()=>{
 const q='对比两组复购率，第一组30家有9家复购，第二组20家有10家复购，说明原因。';
 const j=planTurn(q);
 assert.ok(derivedPercent(q,'第一组30%，第二组50%。'));
 assert.ok(acceptTask(j,'第一组30%，第二组50%。'));
 for(const a of ['第一组30%，第二组60%。','第二组50%，预计提升30%。','合格率60%。'])assert.ok(!derivedPercent(q,a));
 assert.equal(acceptTask(j,'第一组30%，第二组60%。'),null);
 assert.equal(acceptTask(j,'第一组30%，门厚80 mm。'),null);
});
test('a limit on a replacement does not erase the requested explanation',()=>{
 const j=planTurn('展厅提示写着 Welcome，哪里容易误解？给一句新提示替换。');
 assert.equal(j.type,'model');
 assert.ok(!j.payload.contract.sentences);
});

test('measure keys retain local units, never prior values, even on the third turn',()=>{
 const first=planTurn('给参会者写英文活动简介，开场13分钟，演示17分钟，最后讨论8分钟。');
 const body='Opening 13 minutes. Demonstration 17 minutes. Discussion 8 minutes.';
 const verdict=(roles,extra={})=>JSON.stringify({decision:'keep',roles,...extra});
 const created=editorialDecision(first,body,verdict(['intro','demonstration','discussion']));
 const initial=holdCopy('demo',first,created);
 const edit='演示改成12分钟，另外两段不变，请给出英文新版。';
 const job=planTurn(edit,initial.state,'demo');
 assert.deepEqual(read(job).priorMeasures.map(x=>x.role),['intro','demonstration','discussion']);
 const draft='Opening [[V1]] minutes. Demonstration 12 minutes. Discussion [[V3]] minutes.';
 const review=reviewPlan(job,draft,'qwen3.7-plus');
 for(const input of [read(job),JSON.parse(review.messages[1].content)]){
  assert.doesNotMatch(JSON.stringify(input),/\b(?:13|17|8)\b|开场13|Opening 13|task2/);
 }
 assert.ok(!read(planTurn(edit,initial.state,'wrong')).priorMeasures);
 const changes=verdict(['demonstration']);
 const result=editorialDecision(job,draft,changes);
 assert.equal(result.answer,body.replace('17','12'));
 for(const invalid of ['Opening [[V1]] hours.','Demo [[V2]] minutes.','Opening [[V7]] minutes.','Opening [[V1]]0 minutes.','Opening [[V1]]+1 minutes.']){
   assert.equal(editorialDecision(job,invalid,changes),null);
 }
 const second=holdCopy('demo',job,result);
 const third=planTurn('请保留演示时间，只重写英文结尾。',second.state,'demo');
 if(third.type==='model')assert.doesNotMatch(JSON.stringify(read(third)),/\b(?:13|17|8|12)\b/);
 const again=planTurn('改成一行，其他条件不变。',second.state,'demo');
 const hints=read(again).priorMeasures;
 assert.equal(hints.filter(x=>x.role==='demonstration').length,1);
 const tag=hints.find(x=>x.role==='demonstration').key;
 assert.equal(editorialDecision(again,'Demo [['+tag+']] minutes.',verdict([])).answer,'Demo 12 minutes.');
});
test('optional metadata cannot insert a reference, user text or a numeric value',()=>{
 const j=planTurn('给参会者写英文活动简介，开场15分钟。');
 const output=editorialDecision(j,'Welcome to the opening session.',JSON.stringify({decision:'keep',basis:['fake-reference'],roles:['made-up-role']}));
 assert.ok(output?.answer);
 assert.deepEqual(output.refs,[]);
 const h=holdCopy('demo',j,output);
 const n=planTurn('改成两句英文，其他要求不变。',h.state,'demo');
 assert.ok(!read(n).priorMeasures);
 assert.doesNotMatch(JSON.stringify(read(n)),/made-up|fake-reference|15/);
});
test('a restricted drafting task has no fallback to a catalogue excerpt',()=>{
 const j=planTurn('项目报价涉及客户付款条件，请给我写三条内部回复建议。');
 assert.equal(j?.type,'protected');
 assert.throws(()=>taskRequest(j,'test'));
 assert.deepEqual(j.local.refs,[]);
});

test('equation syntax never relaxes request or identity checks',async()=>{
 const {maskEquation}=await import('../supabase/functions/agent-conversation/grace-memory.mjs');
 const j={payload:{text:'计算并列式'},values:['56','14','19','8']};
 assert.equal(maskEquation(j,'56-(14+19-8)=31').trim(),'equation');
 for(const s of ['56-(14+19-8)=30','+123 456 789','56+108=164','56+14=7000','56-14-19-8']){
   assert.equal(maskEquation(j,s),s);
 }
 assert.equal(maskEquation({...j,payload:{text:'给我一个标题'}},'14+19=33'),'14+19=33');
});
test('failed draft preserves abstract subjects but no values or answer text',()=>{
 const j=planTurn('为橡木贴皮样品写一句展厅介绍。');
 const result=taskFallback(j,{},'demo');
 assert.ok(result.state.includes('~'));
 const next=planTurn('只给英文短名，其他不变。',result.state,'demo');
 const info=read(next);
 assert.ok(info.priorTopics.flat().includes('veneer'));
 assert.equal(info.priorMeasures,undefined);
 assert.doesNotMatch(JSON.stringify(info),/重试|贴皮样品|这次没有生成/);
});
test('transfer time once, preserve the revised duration through another change',()=>{
 const j=planTurn('给参会者写英文活动简介，开场13分钟，演示17分钟，最后讨论8分钟。');
 const original=editorialDecision(j,'Opening 13 minutes. Demo 17 minutes. Discussion 8 minutes.',
   JSON.stringify({decision:'keep',roles:['intro','demonstration','discussion']}));
 const first=holdCopy('demo',j,original);
 const k=planTurn('演示改成12分钟，余下时间转给开场。其他不变。',first.state,'demo');
 const verdict={decision:'revise',roles:['demonstration'],transfer:['V2','V1'],answer:'Opening [[V1]] minutes. Demo 12 minutes. Discussion [[V3]] minutes.'};
 const judge=v=>editorialDecision(k,'Please review.',JSON.stringify(v));
 const updated=judge(verdict);
 assert.equal(updated?.answer,'Opening 18 minutes. Demo 12 minutes. Discussion 8 minutes.');
 for(const selection of [['V1','V2'],['V2','V2'],['V2','V4']]){
   assert.equal(judge({...verdict,transfer:selection}),null);
 }
 const second=holdCopy('demo',k,updated);
 const change=planTurn('改成更简洁的一行英文日程，其他不变。',second.state,'demo');
 const tags=read(change).priorMeasures;
 assert.doesNotMatch(JSON.stringify(tags),/\b(?:13|17|8|12|18)\b/);
 const key=role=>tags.find(x=>x.role===role).key;
 const answer='Opening [['+key('intro')+']] minutes, demo [['+key('demonstration')+']] minutes, discussion [['+key('discussion')+']] minutes.';
 assert.equal(editorialDecision(change,answer,'{"decision":"keep"}')?.answer,'Opening 18 minutes, demo 12 minutes, discussion 8 minutes.');
 assert.equal(acceptTask(change,'Training duration 76 minutes.'),null);
});
