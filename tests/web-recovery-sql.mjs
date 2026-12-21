// Run with node tests/web-recovery-sql.mjs /path/to/pglite/dist/index.js
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.argv[2]);
const db=new PGlite();
const q=async(sql,values=[])=> (await db.query(sql,values)).rows;
try {
await db.exec(`create schema private;
create role service_role;create role anon;create role authenticated;
create table profiles(id uuid default gen_random_uuid(),active boolean,role text,created_at timestamptz);
insert into profiles(active,role) values(true,'marketing');
create table website_intake_attempts(id uuid default gen_random_uuid(), event_key text unique,status text,request_payload jsonb,inquiry_id uuid,submitted_at timestamptz,attempts int,last_error text,updated_at timestamptz,processed_at timestamptz,latency_ms int, received_at timestamptz default now());
create table inquiries(id uuid default gen_random_uuid(),company_id uuid,contact_id uuid,title text,product_category text,quantity text,target_country text,source text,source_detail text,original_message text,status text,primary_source text,contact_name text,contact_job_title text,demand_summary text,created_by uuid,updated_by uuid,created_at timestamptz,first_contact_due_at timestamptz,last_change_reason text,merged_into_id uuid, inquiry_no serial, validity text default 'pending');
create table email_intake(id uuid default gen_random_uuid(),message_id text unique,sender_email text,sender_name text,recipient_email text,subject text,body_text text,received_at timestamptz,parsed_data jsonb,processing_status text,inquiry_id uuid,created_by uuid);
create table email_messages(id uuid default gen_random_uuid(),message_id text,body_text text,received_at timestamptz,inquiry_id uuid,sender_email text,association_method text);
create role crm_marketing_readonly;
create table mailbox_connections(id uuid default gen_random_uuid(),mailbox_kind text,email text,created_by uuid);
insert into mailbox_connections(mailbox_kind,email,created_by) values('shared_inquiry','inquiry@wonlyglobal.com',gen_random_uuid());
alter table email_messages add column mailbox_connection_id uuid,add column direction text,add column folder text,add column uid bigint,
  add column recipient_emails text[],add column association_status text,add column attachment_count int default 0,add column subject text;

grant select,insert,update on all tables in schema public to service_role;
`);
await db.exec(`alter role service_role bypassrls;
alter table mailbox_connections add column sync_enabled boolean default true,add column status text default 'connected';
alter table email_messages add column cc_emails text[],add column body_html text,add column raw_headers jsonb,
 add column reference_ids text[],add column in_reply_to text,add unique(mailbox_connection_id,folder,uid);
create table email_sync_cursors as select id mailbox_connection_id,'INBOX' folder,'2' uid_validity,500 last_uid from mailbox_connections;
grant select,update on email_sync_cursors to service_role;`);
await db.exec(await readFile('supabase/migrations/20261221054000_p10_website_proof.sql','utf8'));
await db.exec(await readFile('supabase/migrations/20261221072300_web_receipt_recovery.sql','utf8'));
await db.exec(await readFile('supabase/migrations/20261221073600_web_receipt_audit_scope.sql','utf8'));
assert.deepEqual(await q("select has_schema_privilege('service_role','private','USAGE') priv,has_schema_privilege('authenticated','web_receipt_audit','USAGE') exposed"),[{priv:false,exposed:false}]);
const [{id}]=await q('select id from mailbox_connections');
const lead=randomUUID(),sid=randomUUID();
const f={name:'Internal QA',email:'qa@example.invalid',submission_id:sid,form_version:'p7_1',message:'Details',source:'quote_modal',
 landing_page:'/en/',journey_session:randomUUID(),utm_source:'wonly_internal',utm_campaign:'P12QA1221M2'};
await q("insert into inquiries(id,inquiry_no,source,validity) values($1,2297,'website','invalid')",[lead]);
await q("insert into website_intake_attempts(event_key,status,inquiry_id,request_payload) values($1,'completed',$2,$3)",[sid,lead,{...f,session_ref:f.journey_session,customer_message:f.message,delivery:'crm'}]);
const item={mailbox_connection_id:id,uid:490,folder:'INBOX',message_id:randomUUID(),sender_email:'notify@web3forms.com',
 direction:'inbound',attachment_count:0,recipient_emails:['inquiry@wonlyglobal.com'],received_at:new Date().toISOString(),
 body_text:Object.entries(f).map(([k,v])=>k+': '+v).join('\n')};
await db.exec('set role service_role');
const run=async (override={},epoch='2')=>(await q('select recover_web_receipt($1,$2) r',[{...item,...override},epoch]))[0].r;
assert.equal(await run({},'1'),'stale_cursor');
assert.equal(await run({uid:1}),'stale_cursor');
assert.equal(await run({body_text:item.body_text+'\nEmail: spoof'}),'ambiguous_fields');
assert.equal(await run({body_text:item.body_text.replace('Details','Other')}),'identity_or_message_conflict');
assert.equal(await run({body_text:item.body_text.replace(f.journey_session,randomUUID())}),'attribution_conflict');
assert.equal(await run({recipient_emails:[]}),'envelope_conflict');
await db.exec("update inquiries set inquiry_no=2298");
assert.equal(await run(),'unavailable_inquiry');
await db.exec("update inquiries set inquiry_no=2297");
assert.equal(await run({inquiry_id:randomUUID()}),'linked');
assert.equal(await run(),'duplicate');
assert.equal(await run({uid:491,message_id:randomUUID()}),'existing_copy');
assert.deepEqual(await q('select inquiry_id from email_messages'),[{inquiry_id:lead}]);
assert.deepEqual(await q('select inquiry_id from email_intake'),[{inquiry_id:lead}]);
console.log('PASS recovery proof, isolation, cursor, deduplication');
}finally{await db.close()}
