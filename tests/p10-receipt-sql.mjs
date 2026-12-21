// Run with node tests/p10-receipt-sql.mjs /path/to/pglite/dist/index.js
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
grant usage on schema private to service_role;
grant select,insert,update on all tables in schema public to service_role;
`);
await db.exec(await readFile('supabase/migrations/20261221054000_p10_website_proof.sql','utf8'));
const p={name:'Project QA',form_version:'p7_1',source:'quote_modal',email:'example@example.invalid',message:'Line one\nLine two',landing_page:'/projects/'};
const make=f=>({body_text:Object.entries(f).map(([k,v])=>k+'  : '+v).join('\n')});
const run=async f=>{
 const id=randomUUID();
 await q("insert into inquiries(id,source) values($1,'website')",[id]);
 await q("insert into website_intake_attempts(event_key,inquiry_id,status,request_payload) values($1,$2,'completed',$3)",[f.submission_id,id,{...f,customer_message:f.message,delivery:'crm'}]);
 return {inquiry_id:id,status:'completed'};
};
const proof=async (patch={},mutate=x=>x,expected=null,prepare=async()=>{})=>{
 const sid=randomUUID(), session='p10-'+randomUUID();
 const f={...p,session_ref:session,journey_session:session,submission_id:sid,...patch};
 const direct=await run(f);
 assert.equal(direct.status,'completed');
 await prepare(direct.inquiry_id);
 const origin=make({name:f.name,email:f.email,message:f.message,source:f.source,journey_session:f.session_ref,submission_id:sid,form_version:f.form_version,landing_page:f.landing_page}).body_text;
 const raw=mutate(origin);
 const m=randomUUID();
 const wrong=randomUUID();
 await db.exec('set role service_role');
 const [stored]=await q(`insert into email_messages(mailbox_connection_id,uid,folder,message_id,direction,sender_email,recipient_emails,association_method,association_status,inquiry_id,body_text,received_at)
 select id, (select count(*) from email_messages)+1,'INBOX',$1,'inbound','notify@web3forms.com',array[email],'email_and_subject','matched',$2,$3,now() from mailbox_connections returning *`,[m,wrong,raw]);
 await db.exec('reset role');
 const [r]=await q('select * from email_intake where message_id=$1',[m]);
 assert.ok(r);
 assert.notEqual(stored.inquiry_id,wrong);
 assert.equal(r.parsed_data.review_code??null,expected);
 assert.equal(stored.inquiry_id,expected?null:direct.inquiry_id);
 assert.equal(r.inquiry_id,stored.inquiry_id);
 assert.equal(r.body_text,raw);
 assert.equal(r.processing_status,expected?'pending_review':'converted');
 return stored;
};
const first=await proof();
const [copy]=await q('select * from email_intake where message_id=$1',[first.message_id]);
assert.equal(copy.parsed_data.receipt_proof,'p10_direct_exact');
for(const [change,reason] of [
  ["update inquiries set validity='invalid' where id=$1",'unavailable_inquiry'],
  ["update inquiries set merged_into_id=gen_random_uuid() where id=$1",'unavailable_inquiry'],
  ["update website_intake_attempts set received_at=now()-interval '1 day' where inquiry_id=$1",'outside_receipt_window'],
  ["insert into email_intake(message_id,parsed_data) select gen_random_uuid()::text,jsonb_build_object('submission_id',event_key) from website_intake_attempts where inquiry_id=$1",'existing_copy']
])await proof({},x=>x,reason,id=>q(change,[id]));

await proof({},s=>s.replaceAll('\n','\r\n'));
await proof({},s=>s.replace('Line one','other'),'identity_or_message_conflict');
await proof({},s=>s.replace('example@example.invalid','other@example.invalid'),'identity_or_message_conflict');
await proof({},s=>s.replace('Project QA','Another'),'identity_or_message_conflict');
await proof({},s=>s.replace('/projects/','/else/'),'attribution_conflict');
await proof({},s=>s.replace('p10-','p9-'),'attribution_conflict');
await proof({},s=>s+'\nSubmission ID: '+randomUUID(),'ambiguous_fields');
await proof({},s=>s+'\nemail: other@example.invalid','ambiguous_fields');
await proof({},s=>s.replace(/submission_id +: [^\n]+/,'submission_id: '+randomUUID()),'missing_direct_receipt');

for (const code of [null,'invalid','review']) {
 const [row]=await q("insert into email_intake(processing_status,parsed_data) values('pending_review',$1) returning parsed_data",[{triage_reason:'website_identity_review',review_code:code,submission_id:randomUUID()}]);
 assert.equal(row.parsed_data.review_code,code||'unspecified_client_review');
}
console.log('PASS independent proof, conflict reasons and legacy fallback');
} finally {await db.close()}
