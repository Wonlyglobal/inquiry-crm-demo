import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.argv[2]).href),db=new PGlite();
const central='10000000-0000-4000-8000-000000000001',sales='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',inq='30000000-0000-4000-8000-000000000001';
await db.exec(`create schema private;create role anon;create role authenticated;create role service_role;grant usage on schema public to anon,authenticated,service_role;
create type inquiry_status as enum('pending_assignment','received','contacted');
create table profiles(id uuid primary key,email text,active boolean,role text,is_test_data boolean default false,data_environment text default 'production');
create table mailbox_connections(id uuid primary key,email text,mailbox_kind text,status text,sync_enabled boolean,user_id uuid);
create table inquiries(id uuid primary key,validity text default 'pending',owner_id uuid,status inquiry_status default 'pending_assignment',is_test_data boolean default false,data_environment text default 'production',archived_at timestamptz,merged_into_id uuid,excluded_from_dashboard boolean default false,invalid_review_status text,last_change_reason text,updated_at timestamptz,updated_by uuid,assigned_at timestamptz,first_contact_due_at timestamptz);
create table email_messages(id uuid primary key,mailbox_connection_id uuid,inquiry_id uuid,folder text,direction text,sender_email text,recipient_emails text[],subject text,body_text text,association_status text default 'matched',association_method text,message_id text,in_reply_to text,reference_ids text[],sent_at timestamptz,received_at timestamptz,created_at timestamptz default now());
create table email_intake(inquiry_id uuid,message_id text,sender_email text,subject text,body_text text,recipient_email text);
create table notifications(recipient_id uuid,inquiry_id uuid,type text,title text,body text);
create table audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,before_data jsonb,after_data jsonb,reason text);
insert into profiles values('${sales}','sales@example.com',true,'sales',false,'production'),('${other}','other@example.com',true,'sales',false,'production');
insert into mailbox_connections values('${central}','wonlyglobal@wonly.net','shared_inquiry','connected',true,null);
insert into inquiries(id)values('${inq}');
insert into email_intake(inquiry_id,message_id,sender_email,subject,body_text) values('${inq}','original@example.com','customer@example.com','Product inquiry','original request');`);
await db.exec(await readFile(new URL('../supabase/migrations/20261204110000_central_forward_routing.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../supabase/migrations/20261204120000_central_forward_existing_inquiry.sql',import.meta.url),'utf8'));
let seq=0;const add=async(patch={})=>{const id='40000000-0000-4000-8000-'+String(++seq).padStart(12,'0');const x={id,mailbox_connection_id:central,inquiry_id:null,folder:'Sent',direction:'outbound',sender_email:'wonlyglobal@wonly.net',recipient_emails:['sales@example.com'],subject:'Fwd: Product inquiry',body_text:'Forwarded message customer@example.com',sent_at:'2026-12-04T00:00:00Z',...patch};const keys=Object.keys(x);await db.query(`insert into email_messages(${keys.join(',')})values(${keys.map((_,i)=>'$'+(i+1)).join(',')})`,Object.values(x));return id};
const apply=async id=>(await db.query('select public.apply_central_forward_route($1) x',[id])).rows[0].x;
const item=async()=>(await db.query('select * from inquiries where id=$1',[inq])).rows[0];
const reset=async()=>{await db.exec(`update inquiries set owner_id=null,validity='pending',invalid_review_status=null,status='pending_assignment'`)};
let checks=0;
const id=await add();let r=await apply(id);assert.equal(r.outcome,'assigned');assert.equal((await item()).owner_id,sales);assert.equal((await item()).validity,'valid');assert.equal((await item()).updated_by,null);checks++;
r=await apply(id);assert.equal(r.unchanged,true);assert.equal((await db.query('select count(*)::int n from notifications')).rows[0].n,1);checks++;
await reset();let inbound=await add({direction:'inbound',folder:'INBOX',sender_email:'customer@example.com',recipient_emails:['wonlyglobal@wonly.net'],inquiry_id:inq,subject:'Inquiry',body_text:'Direct customer message',association_method:'shared_mailbox_created'});r=await apply(inbound);assert.equal((await item()).validity,'valid');assert.equal((await item()).owner_id,null);checks++;
await reset();const receivedForward=await add({direction:'inbound',folder:'INBOX',sender_email:'inquiry@wonlyglobal.com',recipient_emails:['wonlyglobal@wonly.net'],inquiry_id:null,subject:'Fw: Product inquiry',message_id:'forward@example.com'});await db.exec("insert into email_intake(message_id,sender_email,subject,body_text,recipient_email) values('forward@example.com','inquiry@wonlyglobal.com','Fw: Product inquiry','Forwarded message customer@example.com','wonlyglobal@wonly.net')");r=await apply(receivedForward);assert.equal(r.inquiry_id,inq);assert.equal((await item()).validity,'valid');assert.equal((await item()).owner_id,null);assert.equal((await db.query("select inquiry_id from email_intake where message_id='forward@example.com'")).rows[0].inquiry_id,inq);checks++;
for(const patch of [{folder:'Junk'},{folder:'Drafts'},{sender_email:'attacker@example.com'},{subject:'Re: Product inquiry',body_text:'ordinary reply'}]){await reset();r=await apply(await add(patch));assert.equal(r.ignored,true);assert.equal((await item()).validity,'pending');checks++}
await reset();r=await apply(await add({recipient_emails:['sales@example.com','other@example.com']}));assert.equal(r.outcome,'recipient_not_unique');assert.equal((await item()).owner_id,null);checks++;
await reset();await db.exec(`update inquiries set owner_id='${other}',validity='valid',status='contacted'`);r=await apply(await add());assert.equal(r.outcome,'owner_conflict');assert.equal((await item()).owner_id,other);assert.equal((await item()).status,'contacted');checks++;
await reset();await db.exec("update inquiries set validity='invalid'");r=await apply(await add());assert.equal(r.outcome,'manual_validity_conflict');assert.equal((await item()).validity,'invalid');checks++;
await reset();r=await apply(await add({body_text:'unknown sender',subject:'Fwd: Different inquiry'}));assert.equal(r.pending,true);assert.equal((await item()).owner_id,null);checks++;
await db.exec(`insert into inquiries(id) values('30000000-0000-4000-8000-000000000002');insert into email_intake(inquiry_id,message_id,sender_email,subject,body_text) values('30000000-0000-4000-8000-000000000002','second@example.com','customer@example.com','Product inquiry','other')`);r=await apply(await add());assert.equal(r.pending,true);checks++;
// Real original message header resolves despite repeated customer+subject.
r=await apply(await add({subject:'Fwd: Header-only',body_text:'Forwarded message',in_reply_to:'<original@example.com>'}));assert.equal(r.outcome,'assigned');checks++;
for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(()=>apply(id));await assert.rejects(()=>db.query('select public.process_central_forward_routes($1,25)',[central]));await db.exec('reset role');checks++}
await db.exec('set role service_role');assert.equal((await apply(id)).unchanged,true);await db.exec('reset role');checks++;
await reset();const rollback=await add({subject:'Fwd: Header-only',in_reply_to:'original@example.com',body_text:'Forwarded message'});
await db.exec("create function fail_audit()returns trigger language plpgsql as $$begin raise exception 'audit failure';end$$;create trigger fail before insert on audit_logs for each row execute function fail_audit()");
await assert.rejects(()=>apply(rollback),/audit failure/);assert.equal((await item()).owner_id,null);assert.equal((await db.query('select count(*)::int n from private.central_forward_route_events where message_id=$1',[rollback])).rows[0].n,0);checks++;

await db.exec(`drop trigger fail on audit_logs;
alter table email_intake add column id uuid default gen_random_uuid(),add column sender_name text,add column received_at timestamptz default now(),add column created_at timestamptz default now(),add column created_by uuid,add column triage_label text,add column triaged_by uuid,add column triaged_at timestamptz,add column processing_status text default 'pending_review',add column updated_at timestamptz;
alter table inquiries alter column id set default gen_random_uuid();
alter table inquiries add column company_id uuid,add column contact_id uuid,add column title text,add column source text,add column original_message text,add column product_category text,add column target_country text,add column quantity text,add column demand_summary text,add column created_by uuid,add column created_at timestamptz;
create table contacts(id uuid default gen_random_uuid(),company_id uuid,full_name text,email text,created_by uuid,is_test_data boolean default false,data_environment text default 'production');
create function private.parse_email_needs(text,text) returns jsonb language sql as $$select '{"fields":{"product_category":"Steel doors","target_country":"Poland"}}'::jsonb$$;
create function private.link_email_intake_messages(target uuid,inq uuid) returns jsonb language plpgsql as $$begin update public.email_messages set inquiry_id=inq where message_id=(select message_id from public.email_intake where id=target);return '{}'::jsonb;end$$;
`);
await db.exec("create function private.capture_pipeline_feishu() returns trigger language plpgsql as $$\nbegin\n return new;end;$$;");
await db.exec(await readFile(new URL('../supabase/migrations/20261207093000_central_forward_alias_resolution.sql',import.meta.url),'utf8'));
await reset();
const canonical='sales@wonlyglobal.com';await db.query('update profiles set email=$1 where id=$2',[canonical,sales]);
let aliasId=await add({subject:'Fwd: Header-only',body_text:'Forwarded message',in_reply_to:'original@example.com',recipient_emails:[canonical,'sales@sales.wonlyglobal.com']});r=await apply(aliasId);assert.equal(r.outcome,'assigned');assert.equal((await item()).owner_id,sales);checks++;
await reset();const joinedRefs=await add({in_reply_to:'forward-only@example.com',reference_ids:['<original@example.com>,<forward-only@example.com>'],recipient_emails:[canonical]});r=await apply(joinedRefs);assert.equal(r.inquiry_id,inq);assert.equal(r.outcome,'assigned');checks++;
await reset();r=await apply(await add({in_reply_to:'original@example.com',recipient_emails:[canonical,'unknown@other.example']}));assert.equal(r.outcome,'recipient_not_unique');assert.equal((await item()).owner_id,null);checks++;
await reset();await db.query('insert into private.central_forward_aliases(email,profile_id,evidence) values($1,$2,$3)',['alternate@wangligroup.com',sales,'synthetic user-confirmed mapping']);r=await apply(await add({in_reply_to:'original@example.com',recipient_emails:[canonical,'alternate@wangligroup.com']}));assert.equal(r.outcome,'assigned');checks++;
await reset();await db.query('update profiles set active=false where id=$1',[sales]);r=await apply(await add({in_reply_to:'original@example.com',recipient_emails:['alternate@wangligroup.com']}));assert.equal(r.outcome,'recipient_not_unique');checks++;await db.query('update profiles set active=true where id=$1',[sales]);
// A previously unresolved To alias can be retried after explicit mapping without resetting events.
await reset();const retry=await add({in_reply_to:'original@example.com',recipient_emails:['new-alias@example.com']});r=await apply(retry);assert.equal(r.outcome,'recipient_not_unique');await db.query('insert into private.central_forward_aliases values($1,$2,$3,now())',['new-alias@example.com',sales,'approved fixture']);r=await apply(retry);assert.equal(r.outcome,'assigned');checks++;
// One trusted forwarded original waiting in triage becomes a single valid inquiry.
const rawId='50000000-0000-4000-8000-000000000001';await db.query("insert into email_intake(id,message_id,sender_email,subject,body_text,sender_name,created_by,received_at) values($1,'new-original@example.com','new-customer@example.com','New real inquiry','Need aluminium doors and certificates','Synthetic customer',$2,'2026-12-05T06:22:47Z')",[rawId,sales]);
const forward=await add({direction:'inbound',folder:'INBOX',sender_email:'inquiry@wonlyglobal.com',recipient_emails:['wonlyglobal@wonly.net'],subject:'Fw: New real inquiry',in_reply_to:'new-original@example.com'});r=await apply(forward);assert.equal(r.outcome,'validity_confirmed');const created=r.inquiry_id;assert.ok(created);assert.equal((await db.query('select validity from inquiries where id=$1',[created])).rows[0].validity,'valid');checks++;
r=await apply(forward);assert.equal(r.unchanged,true);assert.equal((await db.query('select count(*)::int n from inquiries where original_message=$1',['Need aluminium doors and certificates'])).rows[0].n,1);checks++;
const assignment=await add({subject:'Fwd: New real inquiry',reference_ids:['<new-original@example.com>,<intermediate@example.com>'],recipient_emails:[canonical,'sales@sales.wonlyglobal.com']});r=await apply(assignment);assert.equal(r.inquiry_id,created);assert.equal(r.outcome,'assigned');checks++;
for(const role of ['anon','authenticated','service_role']){await db.exec('set role '+role);await assert.rejects(()=>db.query('select * from private.central_forward_aliases'));await db.exec('reset role');checks++}

// Rejected/warmup originals never bypass triage, even through the trusted mailbox.
for(const label of ['warmup','rejected']){
 const mid='excluded-'+label+'@example.com';await db.query('insert into email_intake(message_id,sender_email,subject,body_text,created_by,triage_label,processing_status) values($1,$2,$3,$4,$5,$6,$7)',[mid,'excluded@example.com','Excluded inquiry','Synthetic excluded original',sales,label==='warmup'?'warmup':null,label==='rejected'?'rejected':'pending_review']);
 const excluded=await add({direction:'inbound',folder:'INBOX',sender_email:'inquiry@wonlyglobal.com',subject:'Fw: Excluded inquiry',in_reply_to:mid,body_text:'Forwarded message'});assert.equal((await apply(excluded)).pending,true);checks++;
}
// Failed audit rolls back newly created contact, inquiry and triage state together.
await db.query("insert into email_intake(message_id,sender_email,subject,body_text,created_by) values('rollback-original@example.com','rollback-customer@example.com','Rollback original','Synthetic atomic original',$1)",[sales]);
const atomic=await add({direction:'inbound',folder:'INBOX',sender_email:'inquiry@wonlyglobal.com',subject:'Fw: Rollback original',in_reply_to:'rollback-original@example.com'});
await db.exec('create trigger fail before insert on audit_logs for each row execute function fail_audit()');await assert.rejects(()=>apply(atomic),/audit failure/);assert.equal((await db.query("select count(*)::int n from inquiries where original_message='Synthetic atomic original'")).rows[0].n,0);assert.equal((await db.query("select count(*)::int n from contacts where email='rollback-customer@example.com'")).rows[0].n,0);checks++;
await db.exec('drop trigger fail on audit_logs');

// Merge context suppresses only external notifications; ordinary changes still notify.
await db.exec(`create table public.synthetic_notice_log(id int);
create or replace function private.capture_pipeline_feishu() returns trigger language plpgsql as $$
begin
 if current_setting('app.central_forward_route',true)='on' then return new;end if;
 insert into public.synthetic_notice_log values(1);return new;
end;$$;
create table public.synthetic_merge_notice(id int);
create trigger notice after insert on public.synthetic_merge_notice for each row execute function private.capture_pipeline_feishu();`);
await db.exec(await readFile(new URL('../supabase/migrations/20261207110000_merge_without_external_notice.sql',import.meta.url),'utf8'));
await db.exec('insert into public.synthetic_merge_notice values(1)');assert.equal((await db.query('select count(*)::int n from public.synthetic_notice_log')).rows[0].n,1);checks++;
await db.exec("begin;select set_config('app.inquiry_merge_rpc','on',true);insert into public.synthetic_merge_notice values(2);commit;");assert.equal((await db.query('select count(*)::int n from public.synthetic_notice_log')).rows[0].n,1);checks++;
await db.exec('insert into public.synthetic_merge_notice values(3)');assert.equal((await db.query('select count(*)::int n from public.synthetic_notice_log')).rows[0].n,2);checks++;
await db.close();console.log(JSON.stringify({checks,passed:true}));
