import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scheduledRow,scheduledDetails,scheduledSummary,scheduledForLead} from '../assets/scheduled-mail.mjs';
const job={id:'job',subject:'<img onerror=alert(1)>',body_text:'<script>1</script>',source_lead_id:'lead',recipient_email:'hello@example.org',status:'pending',next_attempt_at:'2026-12-16T17:17:00Z',created_at:'2026-12-16T07:18:00Z'};
test('mailbox actions are independent and only pending can be cancelled',()=>{
 for(const status of ['pending','sent','failed','sending','cancelled']){
  const calls=[];
  const row=scheduledRow({...job,status},id=>calls.push(id),()=>calls.push('cancel'));
  assert.equal(row.cells[3],'客户线索');
  assert.equal(row.scheduledId,job.id);
  assert.equal(row.actions.length,status==='pending'?2:1);
  row.actions[0].onClick();
  assert.deepEqual(calls,['job']);
  if(status==='pending'){row.actions[1].onClick();assert.deepEqual(calls,['job','cancel'])}
 }
});
test('Beijing time, text only, correct state and no delivery or cancellation controls',()=>{
 const detail=scheduledDetails(job);
 assert.match(detail,/12\/17 01:17/);
 assert.match(detail,/等待发送/);
 assert.match(detail,/&lt;script&gt;/);
 assert.match(detail,/sales-leads.html\?lead=lead/);
 assert.doesNotMatch(detail,/<script|<img|<button|已发送/);
 assert.match(scheduledDetails({...job,status:'sent',sent_at:'2026-12-16T17:18:00Z'}),/实际发送.*01:18/);
 assert.match(scheduledDetails({...job,status:'cancelled'}),/已取消/);
 assert.match(scheduledDetails({...job,status:'failed',last_error:'<err>'}),/异常说明.*&lt;err&gt;/);
 assert.match(scheduledDetails({...job,attempts:1}),/等待重试/);
 assert.equal(scheduledSummary([]),'');
 assert.match(scheduledSummary([job]),/未计入已发统计/);
 assert.doesNotMatch(scheduledSummary([job]),/<img|<script|已发送/);
});
test('only same actor, same lead and scheduled queue, no body on list or email guessing',async()=>{
 const conditions={};
 const db={from(t){assert.equal(t,'mail_outbox');return this},select(s){assert.doesNotMatch(s,/body_text/);return this},
  eq(k,v){conditions[k]=v;return this},in(k,v){conditions[k]=v;return this},order(){return this},limit(){return {data:[job]}}};
 assert.deepEqual(await scheduledForLead(db,'sales','lead'),[job]);
 assert.deepEqual(conditions,{sender_user_id:'sales',delivery_mode:'scheduled',source_lead_id:'lead',status:['pending','sending','failed']});
 await assert.rejects(scheduledForLead(db,null,'lead'));
 await assert.rejects(scheduledForLead(db,'sales',''));
 db.limit=()=>({error:Error('offline')});
 await assert.rejects(scheduledForLead(db,'sales','lead'),/offline/);
});
test('both entrypoints handle scheduled rows and the lead workspace refreshes independently',()=>{
 for(const path of ['index.html','grace.html']){
  const html=readFileSync(path,'utf8');
  assert.match(html,/row.scheduledId\?viewScheduledMail\(row.scheduledId\)/);
  assert.match(html,/scheduledRow\(x,viewScheduledMail,cancelScheduledMail\)/);
  assert.match(html,/scheduled-mail.css/);
 }
 assert.match(readFileSync('assets/sales-leads-page.mjs','utf8'),/personalWorkflow\?\.refreshMail/);
 assert.doesNotMatch(readFileSync('assets/scheduled-mail.mjs','utf8'),/\.(insert|update|delete|rpc|invoke)\(/);
});
