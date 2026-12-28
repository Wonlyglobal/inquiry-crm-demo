import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from './outreach-fixture.mjs';
const {PGlite}=await import(process.argv[2]);
const db=new PGlite();
try {
 const {owner,manager,market,sale,other,second,q,act,rpc}=await fixture(db);
 const won=crypto.randomUUID(),live=crypto.randomUUID();
 await db.exec(`
 alter table profiles add created_at timestamptz default now()-interval '20 days';
 alter table inquiries add owner_id uuid,add archived_at timestamptz,add merged_into_id uuid,add excluded_from_dashboard bool default false,
 add target_country text,add product_category text,add source text,add status text,add won_at timestamptz,add won_amount numeric,add won_currency text,
 add company_id uuid,add inquiry_no text,add created_at timestamptz,add assigned_at timestamptz,add first_contact_due_at timestamptz,
 add first_valid_contact_at timestamptz,add expected_close_date date,add next_follow_up_at timestamptz,add external_owner_name text,add validity text;
 alter table email_messages add raw_headers jsonb default '{}';
 alter table mail_engagement add inquiry_id uuid,add source_lead_id uuid,add has_cc boolean default false,add recipient text,add last_open timestamptz;
 create table private.sales_leads(id uuid default gen_random_uuid(),sales_id uuid,inquiry_id uuid,recorded_at timestamptz,converted_at timestamptz,email text,country text,source text);
 create table quotation_versions(inquiry_id uuid,status text,sent_at timestamptz);
 create table sample_shipments(inquiry_id uuid,shipped_at timestamptz);
 create table email_reply_reminders(inquiry_id uuid,owner_id uuid,status text,received_at timestamptz);
 create table follow_ups(inquiry_id uuid,author_id uuid,created_at timestamptz,source text,is_task bool);
 create table companies(id uuid,research_status text,ai_summary text,research_sales_brief jsonb);
 create schema cron;
 create table cron.job(jobname text,schedule text,command text);
 create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job values($1,$2,$3) returning 1::bigint$$;
 create table auth.users(id uuid,email text,last_sign_in_at timestamptz);
 alter table profiles add email text;
 update profiles set email='operator@example.invalid' where id='${owner}';
 insert into auth.users select id,email,null from profiles;
 create table public.inquiry_research_attempts(actor_id uuid,status text,created_at timestamptz);
 create table public.outreach_final_copies(finalized_by uuid,finalized_at timestamptz);
 create table private.sales_lead_events(actor_id uuid,action text,at timestamptz);
 create table private.company_candidate_events(actor_id uuid,action text,at timestamptz);
 create table public.daily_sales_reports(sales_id uuid,submitted_at timestamptz,status text,is_simulated boolean);
 insert into private.sales_lead_events values ('${sale}','recorded',now()-interval '2 days');
 insert into inquiries(id,owner_id,is_test_data,data_environment,target_country,source,status,won_at,won_amount,won_currency)
 values ('${won}','${sale}',false,'production','Brazil','website','won','2026-01-05',1234,'USD');
 insert into private.sales_leads(sales_id,inquiry_id,recorded_at,converted_at,email,country,source)
 values ('${sale}','${won}','2025-01-01','2026-01-04','example@example.invalid','Brazil','linkedin');
 insert into quotation_versions values ('${won}','sent','2026-01-04'),('${won}','sent','2026-01-05');
 insert into sample_shipments values ('${won}','2025-01-04');
 insert into email_messages(mailbox_connection_id,in_reply_to,sender_email,subject,body_text,received_at,direction,raw_headers) values
 ('${sale}','<1>','example@example.invalid','Re: thanks','hello','2026-01-03','inbound','{}'),
 ('${sale}','2','example@example.invalid','Re: thanks','hello','2026-01-03','inbound','{"Auto-Submitted":"auto-replied"}'),
 ('${sale}','2','example@example.invalid','Fuera de la oficina','hello','2026-01-03','inbound','{}'),
 ('${sale}','2','postmaster@example.invalid','delivery failed','hello','2026-01-03','inbound','{}');
 insert into inquiries(id,owner_id,is_test_data,data_environment,status,inquiry_no,created_at,assigned_at,expected_close_date)
 values ('${live}','${sale}',false,'production','open','000012',now()-interval '20 days',now()-interval '12 days',current_date-2);
 insert into email_reply_reminders values ('${live}','${sale}','open',now()-interval '1 day');
 insert into quotation_versions values ('${live}','sent',now()-interval '8 days');
 insert into mail_engagement(sender,inquiry_id,sent_at,opens,last_open) values ('${sale}','${live}',now()-interval '3 days',2,now()-interval '1 hour');
 update mailbox_connections set last_synced_at=now()-interval '2 days' where user_id='${sale}';
 `);
 await db.exec(readFileSync('supabase/migrations/20261102200000_email_needs_extraction.sql','utf8')
  .match(/create function private\.email_need_countries\(\)[\s\S]*?\$\$;/)[0]);
 // Substitute only the fixture identity. Run the real usage, profile, risk and origin gates.
 await db.exec(readFileSync('supabase/migrations/20261221110000_sales_usage.sql','utf8')
  .replace(/viewer is distinct from '[a-f0-9-]{36}'/,"viewer is distinct from '"+owner+"'")
  .replace(/lower\(p.email\)='[^']+'/, "lower(p.email)='operator@example.invalid'"));
 await db.exec(readFileSync('supabase/migrations/20261029190000_inquiry_channel_origins.sql','utf8'));
 await db.exec("alter table quotation_versions add created_by uuid,add created_at timestamptz;update inquiries set source='website' where status='open';update private.sales_usage_start set started_at=now()-interval '21 days'");
 for(const name of ['20261228100500_outreach_conversion','20261228101000_operations_review'])
  await db.exec(readFileSync('supabase/migrations/'+name+'.sql','utf8'));
 await db.exec('set role authenticated');
 const conv=(dim='staff',who=null,hist=false,op='read')=>q(`outreach_conversion('2026-01-01','2026-01-02',${who?"'"+who+"'":"null"},${hist},'${dim}','${op}')`);
 const ops=(key,decision)=>q(key?`operations_review('${key}','${decision}')`:'operations_review()');
 await act(sale);await assert.rejects(conv());await assert.rejects(ops());
 await act(second);await assert.rejects(ops());
 await act(owner);
 for(const dim of ['staff','product','language','country','source','mailbox','channel','template']){
  const r=await conv(dim);
  if(dim==='country')assert.ok(r.rows.some(x=>x.label==='Brazil'&&x.sent===2));
  assert.equal(r.rows.reduce((n,x)=>n+x.sent,0),3);
  for(const [key,v] of Object.entries({sent:3,contacts:1,replies:1,bounces:1,leads:1,projects:1,converted:1,quoted:1,sampled:0,won:1,unlinked:1,lead_links:2,first_contacts:1}))
   assert.equal(r.totals[key],v,key);
  assert.deepEqual(r.totals.revenue,{USD:1234});
 }
 assert.equal((await conv('staff',other)).totals.replies,0);
 const empty=await q("outreach_conversion('2025-01-01','2025-01-02')");
 assert.equal(empty.totals.sent,0);assert.deepEqual(empty.rows,[]);
 await assert.rejects(q("outreach_conversion('2026-01-02','2026-01-01')"));
 const orig=await rpc('letter',sale,null,'0');
 const letter=()=>q(`outreach_letter_result('2026-01-01','2026-01-02','${sale}',0,'${orig.id}')`);
 assert.equal((await letter()).reply,true);
 await assert.rejects(conv('unknown'));await assert.rejects(conv('staff',null,false,'letter'));
 assert.equal((await conv('staff',sale)).totals.sent,2);
 await act(manager);assert.equal((await conv()).totals.sent,2);assert.equal((await conv()).totals.leads,0);await assert.rejects(conv('staff',other));
 await act(market);await db.exec(`set role crm_marketing_readonly;set test.jwt='{"role":"crm_marketing_readonly","app_metadata":{"crm_read_only":true}}'`);
 await assert.rejects(ops());await assert.rejects(letter());
 const m=await conv('staff',null,false,'xlsx');assert.equal(m.totals.revenue,null);
 assert.doesNotMatch(JSON.stringify(m),/private body|@|message_id|recipient/);assert.ok(m.rows.every(x=>x.revenue===null));
 await db.exec(`set role authenticated;set test.jwt='{"role":"authenticated"}'`);await act(owner);
 const queue=await ops();const byKind=Object.fromEntries(queue.items.map(x=>[x.kind,x]));
 assert.deepEqual(Object.keys(byKind).sort(),['connect','contact','idle','opens','purchase','quote','reply','research','sync']);
 await assert.rejects(q('(select count(*) from private.ops_checks)'));
 await db.exec(`reset role;insert into audit_logs(entity_id,entity_type,action) values ('${live}','inquiry','multichannel_customer_opportunity_created');
 update email_messages set body_text=E'Final-Recipient: rfc822; example@example.invalid\\nAction: failed\\nStatus: 5.1.1' where sender_email='postmaster@example.invalid';
 set role authenticated`);
 assert.equal((await conv()).totals.bad_address,1);
 assert.ok(!(await ops()).items.some(x=>x.kind==='contact'));
 assert.equal(byKind.idle.uid,other);assert.equal(byKind.reply.number,'000012');
 await db.exec(`reset role;
 insert into private.sales_leads(sales_id,recorded_at,email,country,source)
 values ('${sale}','2025-12-01','example@example.invalid','PRIVATE CONTACT','sensitive');
 set role authenticated`);
 assert.equal((await conv()).totals.projects,0);
 await db.exec(`reset role;
 update email_messages set inquiry_id='${won}' where mailbox_connection_id='${sale}' and direction='outbound' and message_id in ('1','2');
 insert into sample_shipments values ('${won}','2026-01-07');
 set role authenticated`);
 const direct=await conv();
 assert.equal(direct.totals.projects,1);assert.equal(direct.totals.explicit_links,2);
 assert.equal(direct.totals.converted,0);assert.equal(direct.totals.sampled,1);
 await db.exec(`reset role;update inquiries set archived_at=now() where id='${won}';set role authenticated`);
 assert.equal((await conv()).totals.won,0);
 await assert.rejects(ops('unknown','follow'));await assert.rejects(ops(byKind.reply.key,'resolved'));
 for(const state of ['follow','reviewed','reopen']){
  await ops(byKind.reply.key,state);assert.equal((await ops()).items.find(x=>x.kind==='reply').state,state==='reopen'?'new':state);
 }
 await ops(byKind.opens.key,'resolved');assert.equal((await ops()).history.length,4);
 await db.exec(`reset role;update email_reply_reminders set status='replied';update profiles set active=false where id='${other}';
 update private.ops_checks set checked_at=now()-interval '25 hours';set role authenticated`);
 await assert.rejects(ops(byKind.reply.key,'follow'));assert.equal((await ops()).items.find(x=>x.kind==='opens').state,'new');
 assert.equal((await conv()).totals.sent,2);assert.equal((await conv('staff',null,true)).totals.sent,3);
 await db.exec(`reset role;insert into risk_user_controls values ('${owner}',false,true,false);set role authenticated`);
 await assert.rejects(conv('staff',null,false,'xlsx'));await assert.rejects(ops());await assert.rejects(letter());
 console.log('sales control SQL passed');
}finally{await db.close()}
