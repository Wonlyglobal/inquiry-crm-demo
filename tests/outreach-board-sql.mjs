import assert from 'node:assert/strict';
import {fixture} from './outreach-fixture.mjs';
const {PGlite}=await import(process.argv[2]);
const db=new PGlite();
try{
const {owner,manager,market,sale,other,second,q,act,rpc}=await fixture(db);
await db.exec('set role authenticated');
await act(sale);await assert.rejects(rpc());
await act(market);await db.exec(`set role crm_marketing_readonly;set test.jwt='{"role":"crm_marketing_readonly","app_metadata":{"crm_read_only":true}}'`);
for(const op of ['read','xlsx']){
 const r=await rpc(op);assert.equal(r.people.length,2);assert.equal(r.daily.reduce((n,x)=>n+x.sent,0),3);
 assert.equal(r.daily.reduce((n,x)=>n+x.opens,0),3);assert.equal(r.daily.reduce((n,x)=>n+x.clicks,0),2);
 assert.equal(r.people.filter(x=>x.sales_connected).length,1);
 assert.equal(r.daily.reduce((n,x)=>n+x.sales_sent,0),2);
 assert.doesNotMatch(JSON.stringify(r),/private body|subject|message_id|recipient|example.invalid|@sales/);
}
for(const op of ['letter','request','queue','approve','print'])await assert.rejects(rpc(op,sale));
await db.exec(`set role authenticated;set test.jwt='{"role":"authenticated"}'`);
await act(manager);assert.equal((await rpc()).people.length,1);await assert.rejects(rpc('letter',other));assert.equal((await rpc('letter',sale)).body,'private body');
await assert.rejects(q("outreach_board('2026-01-02','2026-01-01')"));
await act(owner);const id=await rpc('request',sale);await assert.rejects(rpc('approve',null,id));await assert.rejects(rpc('print',null,id));
await act(manager);assert.equal((await rpc('queue'))[0].canReview,true);await rpc('approve',null,id);
await act(second);await rpc('approve',null,id);await assert.rejects(rpc('print',null,id));
await act(owner);assert.equal((await rpc('print',null,id)).letters.length,2);await assert.rejects(rpc('print',null,id));
// Two reporting teams may share one supervisor with a different profile label.
await assert.rejects(rpc('request'));

// Disable one sender without erasing history or releasing their message bodies.
await db.exec("reset role;update profiles set active=false where id='"+other+"';set role authenticated");
assert.equal((await rpc()).daily.reduce((sum,d)=>sum+d.sent,0),2);
for(const op of ['read','xlsx']){
 const history=await rpc(op,null,null,'period-senders');
 assert.equal(history.daily.reduce((sum,d)=>sum+d.sent,0),3);
 assert.equal(history.people.find(p=>p.uid===other).inactive,true);
 assert.doesNotMatch(JSON.stringify(history),/private body|subject|message_id|recipient/);
}
await assert.rejects(rpc('letter',other,null,'period-senders'));
await act(manager);assert.equal((await rpc('read',null,null,'period-senders')).people.length,1);
await act(owner);
const west=crypto.randomUUID();
await db.exec("reset role;update profiles set active=true where id='"+other+"';insert into profiles(id,role,full_name,team) values('"+west+"','sales_manager','W','west');insert into private.test_scope values('"+west+"','west');set role authenticated");
const batch=await rpc('request');
const parts=(await rpc('queue')).filter(j=>j.batch===batch);
assert.equal(parts.length,2);
const east=parts.find(p=>p.team==='east').id;
await act(west);await assert.rejects(rpc('approve',null,east));
await act(manager);await rpc('approve',null,east);
await act(second);await rpc('approve',null,east);
await assert.rejects(rpc('bundle',null,batch));
await act(owner);
const combined=await rpc('bundle',null,batch);
assert.deepEqual(combined.meta.omitted,['west']);
assert.equal(combined.letters.length,2);
await assert.rejects(rpc('bundle',null,batch));
await rpc('cancel',null,parts.find(p=>p.team==='west').id);
await db.exec("reset role;delete from private.test_scope where manager='"+west+"';set role authenticated");
await db.exec("reset role;update profiles set team='regional' where role='sales_manager';insert into private.test_scope values ('"+manager+"','west');set role authenticated");
const all=await rpc('request');
await act(manager);
assert.equal((await rpc()).people.length,2);
assert.equal((await rpc('queue'))[0].team,'east、west');
await assert.rejects(rpc('request'));
await rpc('approve',null,all);
await act(second);await rpc('approve',null,all);
await act(owner);
await db.exec("reset role;delete from private.test_scope where team='west';set role authenticated");
await assert.rejects(rpc('print',null,all));
await act(manager);assert.equal((await rpc('queue')).length,0);await assert.rejects(rpc('letter',other));
await db.exec("reset role;insert into private.test_scope values ('"+manager+"','west');set role authenticated");
await act(owner);const fresh=await rpc('request');
await act(manager);await rpc('approve',null,fresh);
await act(second);await rpc('approve',null,fresh);
await act(owner);assert.equal((await rpc('print',null,fresh)).letters.length,3);
await assert.rejects(rpc('print',null,fresh));
await db.exec("reset role;insert into risk_user_controls values ('"+owner+"',true,false,false);set role authenticated");
await assert.rejects(rpc('xlsx'));await assert.rejects(rpc('letter',sale));console.log('outreach SQL checks passed')
}finally{await db.close()}
