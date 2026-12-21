import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {PGlite}=await import(process.argv[2]);
const db=new PGlite();
const reviewer='c43bd3c2-6e3a-4228-99c7-dc95f33643f2',sales=crypto.randomUUID(),other=crypto.randomUUID(),idle=crypto.randomUUID();
const run=sql=>db.exec(sql),val=async sql=>(await db.query('select '+sql+' as v')).rows[0].v;
const act=id=>run("set test.uid='"+id+"'");
try{
 await run(`
 create role authenticated; create role anon; create role service_role; create schema auth; create schema private;
 create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select current_setting('test.jwt')::jsonb$$;
 set test.jwt='{"role":"authenticated"}';
 create schema cron;
 create table cron.job(jobname text,schedule text,command text);
 create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job values($1,$2,$3) returning 1::bigint$$;
 create table auth.users(id uuid,email text,last_sign_in_at timestamptz);
 create table profiles(id uuid,full_name text,email text,role text,active boolean default true,must_change_password boolean default false,is_test_data boolean default false,data_environment text default 'production',created_at timestamptz default '2020-01-01');
 insert into profiles(id,full_name,email,role) values('${reviewer}','review','chloelee@wonlyglobal.com','owner'),('${other}','other','other@example.invalid','owner'),('${sales}','a','a@example.invalid','sales'),('${idle}','b','b@example.invalid','sales');
 insert into auth.users select id,email,null from profiles;
 create table public.risk_user_controls(user_id uuid,download_suspended boolean,export_suspended boolean,sensitive_reveal_suspended boolean);
 create table audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,reason text,after_data jsonb,created_at timestamptz default now());
 create table public.inquiries(id uuid,is_test_data boolean,excluded_from_dashboard boolean);
 create table public.inquiry_research_attempts(actor_id uuid,status text,created_at timestamptz);
 create table public.outreach_final_copies(finalized_by uuid,finalized_at timestamptz);
 create table private.sales_lead_events(actor_id uuid,action text,at timestamptz);
 create table private.company_candidate_events(actor_id uuid,action text,at timestamptz);
 create table public.follow_ups(author_id uuid,is_task boolean,created_at timestamptz,source text,inquiry_id uuid);
 create table public.daily_sales_reports(sales_id uuid,submitted_at timestamptz,status text,is_simulated boolean);
 create table public.quotation_versions(created_by uuid,created_at timestamptz,inquiry_id uuid);
 insert into private.sales_lead_events values('${sales}','recorded','2024-04-30 16:00+00'),('${sales}','recorded','2024-05-01 15:59:59+00'),('${sales}','recorded','2024-05-01 16:00+00');
 insert into audit_logs(actor_id,action,created_at,reason) values('${sales}','research_update','2024-05-01','自动检索'),('${sales}','outreach_email_sent','2024-05-01','PRIVATE');
 insert into inquiries values('${other}',false,false);
 insert into follow_ups values('${sales}',false,'2024-05-01','manual','${other}'),('${sales}',false,'2024-05-01','email_sync','${other}');
 `);
 await run(readFileSync('supabase/migrations/20261221110000_sales_usage.sql','utf8'));
 const cleanup=await val("(select command from cron.job where jobname='crm-sales-usage-retention-v1')");
 assert.match(cleanup,/delete from private[.]sales_usage_days/);
 await run(`insert into private.sales_usage_days select '${sales}',(now() at time zone 'Asia/Shanghai')::date-age,'research_run',1,now() from (values(89),(90)) s(age);`);
 await run(cleanup);
 assert.equal(await val("(select count(*) from private.sales_usage_days)"),1);
 assert.equal(await val("(select day_cn=(now() at time zone 'Asia/Shanghai')::date-89 from private.sales_usage_days)"),true);
 const read="sales_usage_review('2024-05-01','2024-05-01')";
 await act(sales);await run('set role authenticated');
 await assert.rejects(val(read));await assert.rejects(val('(select count(*) from private.sales_usage_days)'));
 const record=(code,actor=sales)=>val("record_sales_usage('"+code+"','"+actor+"')");
 assert.equal(await record('research_run'),true);assert.equal(await record('research_run'),false);
 await assert.rejects(record('outreach_email_sent'));await assert.rejects(record('research_run',idle));
 await act(other);await assert.rejects(val(read));await act(reviewer);await assert.rejects(record('outreach_generate',reviewer));
 await assert.rejects(val("sales_usage_review('2024-04-01','2024-05-02')"));
 await assert.rejects(val("sales_usage_review('2024-04-11','2024-04-01')"));
 const data=await val(read);
 assert.equal(data.people.length,2);assert.equal(data.rows.length,4);
 assert.equal(data.rows.find(r=>r.k==='lead_recorded').n,2);
 assert.equal(data.rows.find(r=>r.k==='manual_follow').n,1);
 assert.ok(data.rows.some(r=>r.k==='research_auto_saved'));
 assert.doesNotMatch(JSON.stringify(data),/@|PRIVATE/);
 await run('reset role');assert.equal(await val("(select count(*) from audit_logs where action='sales_usage_reviewed')"),1);
 await run(`update profiles set active=false where id='${sales}'; set role authenticated`);
 assert.equal((await val(read)).rows.length,0);await act(sales);await assert.rejects(record('open:customers'));
 await act(reviewer);await run('set role anon');await assert.rejects(val(read));
 await run(`reset role;insert into risk_user_controls values('${reviewer}',true,false,false);set role authenticated`);await assert.rejects(val(read));
 await run(`
 reset role;
 delete from risk_user_controls;
 update profiles set active=true;
 alter table inquiries add column owner_id uuid,add column company_id uuid,add column created_at timestamptz,add column assigned_at timestamptz,add column first_valid_contact_at timestamptz,add column first_contact_due_at timestamptz,
 add column next_follow_up_at timestamptz,add column status text,add column won_at timestamptz,add column deal_type text,add column lead_priority text,add column validity text,add column data_environment text default 'production',add column archived_at timestamptz,add column merged_into_id uuid,add column external_owner_name text;
 alter table quotation_versions add column sent_at timestamptz;
 alter table outreach_final_copies add column inquiry_id uuid;
 create table email_messages(direction text,received_at timestamptz,mailbox_connection_id uuid,sender_email text,in_reply_to text,inquiry_id uuid,sent_at timestamptz);
 create table mailbox_connections(id uuid,mailbox_kind text,user_id uuid,email text);
 create table mail_engagement(sender uuid,source_lead_id uuid,sent_at timestamptz);
 create table mail_outbox(sender_user_id uuid,source_lead_id uuid,sent_at timestamptz,status text);
 alter table inquiries add column source text default 'website';
 alter table follow_ups add column original_due_at timestamptz,add column next_follow_up_at timestamptz,add column completed_at timestamptz;
 insert into follow_ups(author_id,is_task,inquiry_id,original_due_at,next_follow_up_at,completed_at) values ('${sales}',true,'${other}','2024-05-04','2024-05-06','2024-05-05');
 create table email_reply_reminders(owner_id uuid,inquiry_id uuid,received_at timestamptz,status text,replied_at timestamptz);
 create table inquiry_stage_history(id bigint,inquiry_id uuid,from_status text,to_status text,changed_by uuid,entered_at timestamptz);
 create table private.sales_leads(id uuid,sales_id uuid,recorded_at timestamptz,acquired_on date,company text,country text,email text,phone text,inquiry_id uuid,converted_at timestamptz);
 update inquiries set owner_id='${sales}',company_id='${idle}',created_at='2024-05-01',assigned_at='2024-05-01',status='won',won_at='2024-05-06';
 insert into private.sales_leads values('${idle}','${sales}','2024-05-01','2024-04-30','PRIVATE','US','a@example.invalid',null,'${other}','2024-05-02'),
 (gen_random_uuid(),'${sales}','2024-05-02','2024-05-01',null,'US','a@example.invalid',null,null,null),
 (gen_random_uuid(),'${sales}','2024-05-07 16:00+00','2024-05-07',null,'US','b@example.invalid',null,null,null);
 alter table private.sales_leads add column customer_grade text,add column progress_at timestamptz,add column next_due_at timestamptz,add column next_done_at timestamptz;
 update private.sales_leads set customer_grade='A',progress_at=now()-interval '1 day',next_due_at=now()-interval '1 hour' where company is null and country='US' and email='a@example.invalid';
 insert into audit_logs values ('${sales}','company','${idle}','research_update','manual','{"main_business":"test","company_type":"test"}','2024-05-02'),
 ('${sales}','inquiry','${other}','outreach_email_sent','sent','{"recipient":"a@example.invalid","message_id":"<abc>","mailbox_connection_id":"${idle}"}','2024-05-03');
 insert into email_messages values ('inbound','2024-05-04','${idle}','a@example.invalid','abc','${other}',null),
 ('inbound','2024-05-03','${sales}','a@example.invalid','abc','${other}',null);
 alter table email_messages add column recipient_emails text[], add column message_id text;
 insert into mailbox_connections values ('${idle}','personal','${sales}','u@example.invalid');
 insert into email_messages(direction,sent_at,mailbox_connection_id,sender_email,recipient_emails,message_id)
 values('outbound','2024-05-04','${idle}','u@example.invalid',array['a@example.invalid'],'out');
 insert into quotation_versions values ('${sales}','2024-05-01','${other}','2024-05-05'),('${sales}','2024-05-01','${other}',null);
 insert into inquiry_stage_history values(1,'${other}','received','qualified','${sales}','2024-05-02');
 insert into email_reply_reminders values ('${sales}','${other}','2024-05-04 00:00+00','replied','2024-05-04 03:00+00');
 `);
 await run(readFileSync('supabase/migrations/20261221120000_sales_behavior.sql','utf8'));
 const analysis="sales_behavior_review('2024-05-01','2024-05-07')";
 await run('set role authenticated');
 await act(sales);assert.equal(await record('login_success'),true);
 for(const id of [sales,other,idle]){await act(id);await assert.rejects(val(analysis),/无权/)}
 await act(reviewer);
 await assert.rejects(val("sales_behavior_review('2024-04-01','2024-05-07')"),/31/);
 const result=await val(analysis),m=result.business.people[sales];
 assert.doesNotMatch(JSON.stringify(result),/@|PRIVATE|<abc>/);
 assert.deepEqual(result.business.people[idle],{});
 for(const [key,n] of Object.entries({leads:2,contacted:1,official:0,due_tasks:1,late_tasks:1,finished_on_time:0,missing:1,repeats:1,converted:1,grade_a:1,grade_a_recent:1,grade_a_due:1,researched:1,sent:1,replied:1,quoted:1,won:1,steps:1,quotes:1,quote_won:1,response_hours:3,filled:1,responded:1}))assert.equal(m[key],n,key);
 await run("reset role; update email_messages set in_reply_to='other' where mailbox_connection_id='"+idle+"';set role authenticated");
 const mismatch=(await val(analysis)).business.people[sales];
 assert.equal(mismatch.replied,0);assert.equal(mismatch.quoted,0);assert.equal(mismatch.won,0);
 await run("reset role;update private.sales_leads set email='enough@example.invalid' where id='"+idle+"';set role authenticated");
 assert.equal((await val(analysis)).business.people[sales].contacted,2);
 await run("reset role;insert into risk_user_controls values('"+reviewer+"',false,true,false);set role authenticated");
 await assert.rejects(val(analysis),/无权/);await run("set role anon");await assert.rejects(val(analysis),/permission denied/);
 console.log('PASS sales usage SQL and behavior analytics');
}finally{await db.close()}
