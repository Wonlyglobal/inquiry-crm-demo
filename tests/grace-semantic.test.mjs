import test from 'node:test';
import assert from 'node:assert/strict';
import {planTurn,privateFallback,taskRequest,reviewPlan,editorialDecision,bindEvidence} from '../supabase/functions/agent-conversation/grace-task.mjs';
const ask=()=>planTurn('我司的木门在门店怎么让顾客亲自体验？请给一个实际的展示方案。');
const work={task:'advice',topic:'wood',support:'wood'};
const answer='请顾客试关样门，记下最在意的声音。';
const source={text:'木门采用静音闭合五金。',ref:'demo-proof'};
const raw=(w=work,text=answer)=>JSON.stringify({work:w,sections:[{role:'copy',body:text}]});
const judge=(w=work)=>JSON.stringify({work:w,decision:'keep'});
const payload=req=>JSON.parse(req.messages[1].content);
test('new task inference sees no local rows or free-form model annotations',()=>{
 const j=ask();
 for(const p of [payload(taskRequest(j,'test')),payload(reviewPlan(j,raw(),'test'))]){
  assert.equal(p.intent,'infer');
  assert.equal(p.audience,'infer');
  assert.ok(p.contract.localEvidence);
  assert.doesNotMatch(JSON.stringify(p),/demo-proof|静音闭合五金|"work"/);
 }
 const forged=raw({...work,extra:'private-token'});
 assert.ok(!JSON.stringify(reviewPlan(j,forged,'test')).includes('private-token'));
 assert.equal(editorialDecision(j,forged,judge()),null);
 assert.equal(editorialDecision(j,raw(),judge({...work,support:'__proto__'})),null);
 assert.equal(editorialDecision(j,raw(),judge({...work,support:['wood']})),null);
});
test('require matched model decisions, scoped fresh evidence and exact product family',()=>{
 const j=ask();
 const r=editorialDecision(j,raw(),judge());
 assert.equal(r.support,'wood');
 const general={...work,support:'company'};
 assert.equal(editorialDecision(j,raw(general),judge(general)).support,'wood');
 assert.deepEqual(bindEvidence(j,r,[source]).refs,['demo-proof']);
 assert.equal(bindEvidence(j,r,[]).answer,answer);
 for(const opts of [{stale:true},{allowed:false},{isCurrentVersion:false},{readable:false}]){
   assert.deepEqual(bindEvidence(j,r,[{...source,...opts}]).refs,[]);
 }
 const conflict=editorialDecision(j,raw(),judge({...work,support:'none'}));
 assert.deepEqual(bindEvidence(j,conflict,[source]).refs,[]);
 const other={task:'advice',topic:'steel',support:'steel'};
 assert.ok(!editorialDecision(j,raw(other),judge(other)).support);
 assert.deepEqual(bindEvidence(j,editorialDecision(j,raw(),judge({...work,support:'steel'})),[source]).refs,[]);
});
test('the model cannot turn an ordinary task into a document lookup',()=>{
 const j=planTurn('请用中文写一段口语化的样品邀请文案。');
 assert.equal(j.type,'model');
 const result=editorialDecision(j,raw(),judge());
 assert.ok(result);
 assert.deepEqual(bindEvidence(j,result,[source]).refs,[]);
 assert.equal(editorialDecision(j,raw(),JSON.stringify({decision:'hold',work})),null);
 assert.equal(editorialDecision(j,raw(),JSON.stringify({decision:'revise',work,answer:'We guarantee delivery.'})),null);
});
test('continuation permits only validated enums, no raw messages or retrieved passages',()=>{
 const j=ask();
 const result=editorialDecision(j,raw(),judge());
 const next=planTurn('再短一点，保留原意。',result.state,'tester');
 const p=payload(taskRequest(next,'test'));
 assert.equal(p.revision,true);
 assert.equal(p.topic,'wood');
 assert.doesNotMatch(JSON.stringify(p),/demo-proof|静音闭合五金|记下最在意|亲自体验/);
 const restricted='发给客户，联系人是某先生，联系方式待补。';
 assert.notEqual(planTurn(restricted)?.type,'model');
 assert.ok(privateFallback(restricted));
 assert.equal(planTurn('帮我写一段文字，联系人是某先生。')?.type,'protected');
});

test('a keep verdict can never replace the checked proposal',()=>{
 const j=ask();
 const verdict=answer=>JSON.stringify({decision:'keep',work,answer});
 for(const same of [null,'',answer])assert.equal(editorialDecision(j,raw(),verdict(same))?.answer,answer);
 for(const other of [false,0,{},[],answer+' different'])assert.equal(editorialDecision(j,raw(),verdict(other)),null);
 assert.equal(editorialDecision(j,raw(),JSON.stringify({decision:'keep',work,extra:'x'})),null);
 const raw2=raw(work,'Please contact test@invalid.example first.');
 assert.ok(!payload(reviewPlan(j,raw2,'test')).proposal);
 assert.equal(editorialDecision(j,raw2,verdict('')),null);
});
test('unknown capability is neither a warranty nor a denial',()=>{
 const j=planTurn('请用英文写一段解释，临时密码是否能够被远程撤销尚未确认。');
 assert.equal(j.type,'model');
 for(const bad of ['The product does not support remote revocation.','The code cannot be revoked remotely.','These units integrate seamlessly with your existing doors.']){
  assert.equal(editorialDecision(j,raw(),JSON.stringify({decision:'revise',answer:bad})),null);
 }
});
test('a requested customer action is not a second internal analysis',()=>{
 const j=planTurn('给客户写一封英文邮件，请他先发样品照片，再确定是否退回。');
 assert.equal(j.type,'model');
 assert.ok(j.payload.contract.sections.length===1);
 assert.deepEqual(taskRequest(j,'test').response_format,{type:'json_object'});
});
