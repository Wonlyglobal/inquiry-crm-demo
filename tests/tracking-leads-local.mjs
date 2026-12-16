// Isolated PostgreSQL fixture only.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
await db.exec(`create role anon; create role authenticated; create role service_role;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql as $$select '${a}'::uuid$$;
create table profiles(id uuid primary key,role text,active bool,is_test_data bool,data_environment text);
insert into profiles values ('${a}','sales',true,false,'production'),('${b}','sales',true,false,'production');
create table inquiries(id uuid primary key);
grant usage on schema auth to authenticated;
grant select on profiles,inquiries to authenticated;
create function private.sales_lead_actor() returns profiles language sql as $$select * from public.profiles where id=auth.uid()$$;
create function private.crm_manager_covers_user(uuid,uuid) returns boolean language sql as $$select false$$;
create table private.sales_leads(id uuid default gen_random_uuid(),sales_id uuid,company text,contact text,email text,recorded_at timestamptz,recorded_on date default current_date,inquiry_id uuid);
`);
await db.exec(readFileSync('supabase/migrations/20261216150000_mail_engagement.sql','utf8'));
await db.exec(`alter table mail_engagement add column connection_id uuid,add column message_id text;
grant select(connection_id,message_id) on mail_engagement to authenticated;
create table email_messages(direction text,mailbox_connection_id uuid,received_at timestamptz,sender_email text,in_reply_to text);
grant select on email_messages to authenticated;`);
for(const file of ['20261216170000_mail_tracking_leads'])
 await db.exec(readFileSync('supabase/migrations/'+file+'.sql','utf8'));
await db.exec(`insert into mail_engagement(id,sender,subject,recipient,pixel_hash,links,sent_at) values
('${a}','${a}','test','A@example.org','a','{}',now()),('${b}','${b}','test','A@example.org','b','{}',now());
insert into private.sales_leads(sales_id,company,email,recorded_at) values
('${a}','One',' a@example.org ',now()-interval '1 day'),
('${b}','Hidden','a@example.org',now()-interval '1 day'),
('${a}','Late','a@example.org',now()+interval '1 day');
set role authenticated;`);
const lookup=async()=> (await db.query(`select * from mail_tracking_leads(array['${a}','${b}']::uuid[])`)).rows;
const first=await lookup();
assert.equal(first.length,1);
assert.equal(first[0].label,'One');
await db.exec(`reset role;
create table mail_outbox(created_at timestamptz default now(),id uuid default gen_random_uuid(),sender_user_id uuid,status text,delivery_mode text,inquiry_id uuid,recipient_email text,body_text text);
create table mailbox_connections(id uuid,user_id uuid,email text,mailbox_kind text);
insert into mailbox_connections values('${a}','${a}','me@example.org','personal');
grant select on mailbox_connections to authenticated;
alter table email_messages add column subject text,add column cc_emails text[], add column recipient_emails text[],add column sent_at timestamptz,add column message_id text,add column inquiry_id uuid;
create function public.schedule_mailbox_message_from(uuid,uuid,text,text[],text,text,text,timestamptz,uuid) returns uuid language sql security definer as $$
insert into public.mail_outbox(sender_user_id,status,delivery_mode,inquiry_id,recipient_email,body_text) values(auth.uid(),'pending','scheduled',$2,$3,$6) returning id
$$;`);
await db.exec(readFileSync('supabase/migrations/20261216180000_mail_channels.sql','utf8'));
await db.exec(`insert into email_messages(direction,mailbox_connection_id,sender_email,recipient_emails,sent_at,message_id) values
('outbound','${a}','me@example.org',array['a@example.org'],now(),'test'),
('outbound','${a}','me@example.org',array['a@example.org'],now(),'ali');
set role authenticated`);
const channels=async()=> (await db.query('select * from personal_lead_mail_channels($1)',[first[0].lead_id])).rows;
assert.equal((await channels()).length,3);
await db.exec(`reset role; insert into email_messages(direction,mailbox_connection_id,sender_email,in_reply_to,received_at)
 values ('inbound','${a}','a@example.org','<ali>',now());set role authenticated`);
const synced=(await channels()).find(x=>x.basis==='sync'&&x.last_reply);
assert.ok(synced);
assert.equal(synced.opens,null);
assert.equal(synced.clicks,null);
const schedule=recipient=>db.query("select schedule_mailbox_message_from_tracked($1,null,$2,'{}','test','body',null,now(),null,true,$3)",[a,recipient,first[0].lead_id]);
await schedule('a@example.org');
await assert.rejects(schedule('other@example.org'));
await db.exec('reset role');
assert.deepEqual((await db.query('select edge_scheduled,track_interactions from mail_outbox')).rows,[{edge_scheduled:true,track_interactions:true}]);
await db.exec(readFileSync('supabase/migrations/20261216190000_mail_signature_boundary.sql','utf8'));
const sig='WONLY GROUP\n\nAlex 🌻\nwww.wonlyglobal.com';
const signed=(text,signature)=>db.query("select schedule_mailbox_message_from_signed($1,null,'a@example.org','{}','test',$2,null,now(),null,true,$3,$4)",[a,text,first[0].lead_id,signature]);
await db.exec('set role authenticated');
await signed('Reply\n\n'+sig+'\n\n------------------ 原始邮件 ------------------\nHi',sig);
await assert.rejects(signed('mismatch',sig));
await signed('No signature','');
await db.exec('reset role;set role anon');
await assert.rejects(signed(sig,sig));
await db.exec('reset role');
assert.deepEqual((await db.query('select signature_chars from mail_outbox order by signature_chars nulls last')).rows.map(x=>x.signature_chars),[Array.from(sig).length,null,null]);
await db.exec('set role authenticated');
const timeline=async()=> (await db.query('select * from personal_lead_mail($1)',[first[0].lead_id])).rows;
await db.exec(`reset role;update mail_engagement set connection_id='${a}',message_id='<test>';
insert into email_messages values ('inbound','${b}',now(),'a@example.org','test'),('inbound','${a}',now(),'wrong@example.org','test');set role authenticated`);
assert.equal((await timeline())[0].last_reply,null);
assert.equal((await channels()).length,2);
await db.exec(`reset role;insert into email_messages values ('inbound','${a}',now(),'a@example.org','test');set role authenticated`);
assert.ok((await timeline())[0].last_reply);
await db.exec('reset role;alter table email_messages enable row level security;set role authenticated');
assert.equal((await timeline())[0].last_reply,null);
await db.exec(`reset role; insert into private.sales_leads(sales_id,company,email,recorded_at) values ('${a}','Two','a@example.org',now()-interval '1 day');set role authenticated`);
assert.deepEqual(await timeline(),[]);
assert.deepEqual(await channels(),[]);
assert.deepEqual(await lookup(),[{tracking_id:a,lead_id:null,label:null,recorded:null,basis:'multiple'}]);
await db.exec(`reset role; update mail_engagement set source_lead_id=(select id from private.sales_leads where company='Two') where id='${a}';set role authenticated`);
assert.equal((await lookup())[0].basis,'direct');
assert.equal((await lookup())[0].label,'Two');
await db.exec(`reset role; update mail_engagement set source_lead_id=null; insert into inquiries values ('${a}'); update mail_engagement set inquiry_id='${a}'; update private.sales_leads set inquiry_id='${a}' where company='One'; set role authenticated`);
assert.equal((await lookup())[0].basis,'inquiry');
await db.exec('reset role;alter table inquiries enable row level security;set role authenticated');
assert.deepEqual(await lookup(),[]);
assert.deepEqual(await timeline(),[]);
assert.deepEqual(await channels(),[]);
await db.exec('reset role;set role anon');
await assert.rejects(lookup);
await db.close();
console.log('tracking leads OK');
