import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.argv[2]).href),db=new PGlite();
const central='10000000-0000-4000-8000-000000000001',sales='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',inq='30000000-0000-4000-8000-000000000001';
await db.exec(`create schema private;create role anon;create role authenticated;create role service_role;grant usage on schema public to anon,authenticated,service_role;
create type inquiry_status as enum('pending_assignment','received','contacted');
create table profiles(id uuid primary key,email text,active boolean,role text,is_test_data boolean default false,data_environment text default 'production');
create table mailbox_connections(id uuid primary key,email text,mailbox_kind text,status text,sync_enabled boolean,user_id uuid);
create table inquiries(id uuid primary key,validity text default 'pending',owner_id uuid,status inquiry_status default 'pending_assignment',is_test_data boolean default false,data_environment text default 'production',archived_at timestamptz,merged_into_id uuid,excluded_from_dashboard boolean default false,invalid_review_status text,last_change_reason text,updated_at timestamptz,updated_by uuid,assigned_at timestamptz,first_contact_due_at timestamptz);
create table email_messages(id uuid primary key,mailbox_connection_id uuid,inquiry_id uuid,folder text,direction text,sender_email text,recipient_emails text[],subject text,body_text text,association_status text default 'matched',association_method text,message_id text,in_reply_to text,reference_ids text[],sent_at timestamptz,received_at timestamptz,created_at timestamptz default now());
create table email_intake(inquiry_id uuid,message_id text,sender_email text,subject text,body_text text);
create table notifications(recipient_id uuid,inquiry_id uuid,type text,title text,body text);
create table audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,before_data jsonb,after_data jsonb,reason text);
insert into profiles values('${sales}','sales@example.com',true,'sales',false,'production'),('${other}','other@example.com',true,'sales',false,'production');
insert into mailbox_connections values('${central}','wonlyglobal@wonly.net','shared_inquiry','connected',true,null);
insert into inquiries(id)values('${inq}');
insert into email_intake values('${inq}','original@example.com','customer@example.com','Product inquiry','original request');`);
await db.exec(await readFile(new URL('../supabase/migrations/20261204110000_central_forward_routing.sql',import.meta.url),'utf8'));
let seq=0;const add=async(patch={})=>{const id='40000000-0000-4000-8000-'+String(++seq).padStart(12,'0');const x={id,mailbox_connection_id:central,inquiry_id:null,folder:'Sent',direction:'outbound',sender_email:'wonlyglobal@wonly.net',recipient_emails:['sales@example.com'],subject:'Fwd: Product inquiry',body_text:'Forwarded message customer@example.com',sent_at:'2026-12-04T00:00:00Z',...patch};const keys=Object.keys(x);await db.query(`insert into email_messages(${keys.join(',')})values(${keys.map((_,i)=>'$'+(i+1)).join(',')})`,Object.values(x));return id};
const apply=async id=>(await db.query('select public.apply_central_forward_route($1) x',[id])).rows[0].x;
const item=async()=>(await db.query('select * from inquiries where id=$1',[inq])).rows[0];
const reset=async()=>{await db.exec(`update inquiries set owner_id=null,validity='pending',invalid_review_status=null,status='pending_assignment'`)};
let checks=0;
const id=await add();let r=await apply(id);assert.equal(r.outcome,'assigned');assert.equal((await item()).owner_id,sales);assert.equal((await item()).validity,'valid');assert.equal((await item()).updated_by,null);checks++;
r=await apply(id);assert.equal(r.unchanged,true);assert.equal((await db.query('select count(*)::int n from notifications')).rows[0].n,1);checks++;
await reset();let inbound=await add({direction:'inbound',folder:'INBOX',sender_email:'customer@example.com',recipient_emails:['wonlyglobal@wonly.net'],inquiry_id:inq,subject:'Inquiry',association_method:'shared_mailbox_created'});r=await apply(inbound);assert.equal((await item()).validity,'valid');assert.equal((await item()).owner_id,null);checks++;
for(const patch of [{folder:'Junk'},{folder:'Drafts'},{sender_email:'attacker@example.com'},{subject:'Re: Product inquiry',body_text:'ordinary reply'}]){await reset();r=await apply(await add(patch));assert.equal(r.ignored,true);assert.equal((await item()).validity,'pending');checks++}
await reset();r=await apply(await add({recipient_emails:['sales@example.com','other@example.com']}));assert.equal(r.outcome,'recipient_not_unique');assert.equal((await item()).owner_id,null);checks++;
await reset();await db.exec(`update inquiries set owner_id='${other}',validity='valid',status='contacted'`);r=await apply(await add());assert.equal(r.outcome,'owner_conflict');assert.equal((await item()).owner_id,other);assert.equal((await item()).status,'contacted');checks++;
await reset();await db.exec("update inquiries set validity='invalid'");r=await apply(await add());assert.equal(r.outcome,'manual_validity_conflict');assert.equal((await item()).validity,'invalid');checks++;
await reset();r=await apply(await add({body_text:'unknown sender',subject:'Fwd: Different inquiry'}));assert.equal(r.pending,true);assert.equal((await item()).owner_id,null);checks++;
await db.exec(`insert into inquiries(id) values('30000000-0000-4000-8000-000000000002');insert into email_intake values('30000000-0000-4000-8000-000000000002','second@example.com','customer@example.com','Product inquiry','other')`);r=await apply(await add());assert.equal(r.pending,true);checks++;
// Real original message header resolves despite repeated customer+subject.
r=await apply(await add({subject:'Fwd: Header-only',body_text:'Forwarded message',in_reply_to:'<original@example.com>'}));assert.equal(r.outcome,'assigned');checks++;
for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(()=>apply(id));await assert.rejects(()=>db.query('select public.process_central_forward_routes($1,25)',[central]));await db.exec('reset role');checks++}
await db.exec('set role service_role');assert.equal((await apply(id)).unchanged,true);await db.exec('reset role');checks++;
await reset();const rollback=await add({subject:'Fwd: Header-only',in_reply_to:'original@example.com',body_text:'Forwarded message'});
await db.exec("create function fail_audit()returns trigger language plpgsql as $$begin raise exception 'audit failure';end$$;create trigger fail before insert on audit_logs for each row execute function fail_audit()");
await assert.rejects(()=>apply(rollback),/audit failure/);assert.equal((await item()).owner_id,null);assert.equal((await db.query('select count(*)::int n from private.central_forward_route_events where message_id=$1',[rollback])).rows[0].n,0);checks++;
await db.close();console.log(JSON.stringify({checks,passed:true}));
