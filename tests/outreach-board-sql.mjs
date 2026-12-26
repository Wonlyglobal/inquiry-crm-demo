import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.argv[2]);
const db=new PGlite();
const [owner,manager,market,sale,other,second]=Array.from({length:6},()=>crypto.randomUUID());
const q=async sql=>(await db.query('select '+sql+' as data')).rows[0].data;
const act=id=>db.exec("set test.uid='"+id+"'");
const rpc=(op='read',person=null,id=null,note='approved for training')=>q("outreach_board('2026-01-01','2026-01-02',"+(person?"'"+person+"'":"null")+",'"+op+"',"+(id?"'"+id+"'":"null")+",'"+note+"')");
try{
await db.exec(`
create role authenticated;create role crm_marketing_readonly;create role anon;create role service_role;
create schema private;create schema auth;
create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
create function auth.jwt() returns jsonb language sql as $$ select current_setting('test.jwt')::jsonb $$;
set test.jwt='{"role":"authenticated"}';
create table profiles(id uuid,role text,full_name text,team text,active bool default true,is_test_data bool default false,data_environment text default 'production',must_change_password bool default false);
insert into profiles(id,role,full_name,team) values ('${owner}','owner','O',null),('${second}','owner','O2',null),('${manager}','sales_manager','M','east'),('${market}','marketing','K',null),('${sale}','sales','S','east'),('${other}','sales','T','west');
create table mailbox_connections(id uuid,user_id uuid,mailbox_kind text,email text,status text,last_synced_at timestamptz);
insert into mailbox_connections select id,id,'personal','example@example.invalid','connected',now() from profiles where role='sales';
create table email_messages(id uuid default gen_random_uuid(),mailbox_connection_id uuid,message_id text,subject text,body_text text,sent_at timestamptz,received_at timestamptz,inquiry_id uuid,sender_email text,recipient_emails text[] default array['example@example.invalid'],direction text default 'outbound',in_reply_to text);
create function private.sales_mail_type_hash(email_messages) returns text language sql as $$select 'hash'$$;
create function private.sales_mail_participation(email_messages) returns text language sql as $$select 'sender'$$;
create function private.sales_mail_type_detail(uuid,uuid) returns bool language sql as $$select false$$;
create table sales_mail_type_events(id uuid,category text,method text,message_id uuid,source_hash text,created_at timestamptz);
create table inquiries(id uuid,is_test_data bool,data_environment text);
create table risk_user_controls(user_id uuid,download_suspended bool,export_suspended bool,sensitive_reveal_suspended bool);
create table audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,reason text,after_data jsonb,created_at timestamptz default now());
create table mail_engagement(id uuid default gen_random_uuid(),sender uuid,sent_at timestamptz,message_id text,connection_id uuid,opens int,clicks int,links jsonb);
insert into email_messages(mailbox_connection_id,message_id,subject,body_text,sent_at)
select '${sale}',k,'Potential smart locks','private body',d::timestamptz from (values ('1','2025-12-31 16:00Z'),('1','2025-12-31 16:01Z'),('2','2026-01-02 15:59Z'),('3','2026-01-02 16:00Z'),('4','2025-12-31 15:59Z')) t(k,d);
insert into email_messages(mailbox_connection_id,message_id,subject,body_text,sent_at) values
 ('${other}','1','Smart lock proposal','other','2026-01-01'),('${sale}','5','Re: smart lock proposal','reply','2026-01-01'),('${sale}','6','Holiday','hello','2026-01-01');
insert into mail_engagement(sender,sent_at,message_id,opens,clicks,links) values ('${sale}','2026-01-01','<1>',3,2,'["a"]');
`);
await db.exec("update mailbox_connections set email='test@sales.wonlyglobal.com' where user_id='"+sale+"';update email_messages set sender_email='test@sales.wonlyglobal.com' where mailbox_connection_id='"+sale+"';");
await db.exec(readFileSync('supabase/migrations/20261226030000_outreach_board.sql','utf8'));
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
await db.exec("reset role;insert into risk_user_controls values ('"+owner+"',true,false,false);set role authenticated");
await assert.rejects(rpc('xlsx'));await assert.rejects(rpc('letter',sale));console.log('outreach SQL checks passed')
}finally{await db.close()}
