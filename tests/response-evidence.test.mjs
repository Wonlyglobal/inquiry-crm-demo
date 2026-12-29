import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {assignmentSummary,readSignals,responseText} from '../assets/response-evidence.mjs';
import {summarizeInquiryMail} from '../assets/inquiry-mail-replies.mjs';
const sql=key=>readFileSync(new URL('../supabase/migrations/'+key+'.sql',import.meta.url),'utf8');
test('assignment denominator, Shanghai time boundary, evidence and restricted projection',async()=>{
 const start=Date.parse('2025-04-01T00:00+08:00'),end=start+86400000-1;
 const rows=[[-1,5],[0,30],[3,31],[12,null],[86400000,null]].map(([d,m],id)=>({id:String(id),validity:'valid',assigned_at:new Date(start+d).toISOString(),first_valid_contact_at:m&&new Date(start+d+m*60000).toISOString()}));
 const a=assignmentSummary(rows,start,end,end);
 assert.deepEqual([a.items.length,a.done.length,a.fast.length,a.late.length],[3,2,1,1]);
 const many=Array.from({length:205},(_,id)=>({id:String(id)}));
 const batches=[];
 const map=await readSignals({rpc:async(_,args)=>{batches.push(args.target_ids.length);return {data:[{id:'outside'},{id:'0'}]}}},many);
 assert.deepEqual(batches,[200,5]);assert.deepEqual([...map.keys()],['0']);
 for(const coverage of ['offline','partial','sync_error'])assert.doesNotMatch(responseText(rows[0],{coverage,response:'unverified'}),/未回复/);
 assert.match(responseText(rows[0],{needs_reassignment:true,coverage:'offline',response:'other'}),/重新分配.*其他渠道跟进.*未接入/);
});
test('only a verified owner copy in the right mailbox can replace missing reply headers',()=>{
 const at='2025-03-04T02:00:00Z';
 const sample={id:'m',mailbox_connection_id:'b',association_status:'matched',inquiry_id:'i',direction:'outbound',sender_email:'demo@wonlyglobal.com',sent_at:at,folder:'INBOX',association_method:'verified_owner_copy'};
 const state=m=>summarizeInquiryMail({id:'i',owner_id:'p'},{connections:[{id:'b',mailbox_kind:'personal',email:'demo@sales.wonlyglobal.com',user_id:'p'}],messages:[m]});
 assert.equal(state(sample).lastReply,at);
 assert.equal(state({...sample,mailbox_connection_id:'x'}).lastReply,null);
 assert.equal(state({...sample,association_method:'thread_header'}).lastReply,null);
});
test('real trigger path on synthetic IMAP messages, protected replay and scope', {skip:!process.env.PGLITE_MODULE},async t=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE),db=new PGlite();
 t.after(()=>db.close());
 const i=randomUUID(),p=randomUUID(),b=randomUUID(),c=randomUUID(),admin=randomUUID(),other=randomUUID();
 const one=async(q,args=[])=>(await db.query(q,args)).rows[0];
 const sync=sql('202608270008_email_thread_sync'),mail=sql('20261229143000_mail_forward_integrity');
 await db.exec(`
 create schema private;create schema auth;create role anon;create role authenticated;create role crm_marketing_readonly;create role service_role;
 create function auth.uid() returns uuid language sql as $$select '${admin}'::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select '{"role":"authenticated"}'::jsonb$$;
 create table profiles(id uuid primary key,active boolean default true,role text default 'sales',email text,must_change_password boolean default false,is_test_data boolean default false,data_environment text default 'production');
 create table mailbox_connections(id uuid primary key,user_id uuid,created_by uuid,email text,status text default 'connected',imap_host text default 'imap.aliyun.com',error_message text);
 create table inquiries(id uuid primary key,owner_id uuid,assigned_at timestamptz,contact_id uuid,company_id uuid,first_valid_contact_at timestamptz,validity text default 'valid',status text default 'received',is_test_data boolean default false,data_environment text default 'production',excluded_from_dashboard boolean default false,archived_at timestamptz,merged_into_id uuid,invalid_review_status text,updated_by uuid,last_change_reason text,updated_at timestamptz);
 create table contacts(id uuid,email text,company_id uuid);
 create table email_intake(inquiry_id uuid,sender_email text,received_at timestamptz,trashed_at timestamptz,message_id text,subject text);
 create table audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,before_data jsonb,after_data jsonb,reason text);
 create table follow_ups(id uuid default gen_random_uuid(),inquiry_id uuid,author_id uuid,method text,content text,customer_feedback text,source text,direction text,email_message_id uuid unique,is_first_valid_contact boolean,is_task boolean,created_at timestamptz,completed_at timestamptz,attribution_correction_id uuid);
 create table private.inquiry_mail_history_jobs(request_id uuid,status text);
 create table private.inquiry_mail_history_requests(id uuid,inquiry_id uuid,owner_id uuid,requested_at timestamptz);
 create function get_inquiry_channel_origins(uuid[]) returns table(id uuid,origin text) language sql as $$ select id,'official' from public.inquiries where id=any($1) and id='${i}' $$;
 ${sync.slice(0,sync.indexOf('create table if not exists public.communication_summaries'))}
 ${sql('20261207093000_central_forward_alias_resolution').split('-- Exact approved aliases only;')[1].split('create function private.central_original_intakes')[0].split('\n').slice(1).join('\n')}
 ${sql('20260910162000_persistent_email_reply_reminders').split('drop trigger if exists sync_email_reply_reminder_on_message')[0].split('create or replace function private.email_conversation_subject').slice(1).map(x=>'create or replace function private.email_conversation_subject'+x).join('')}
 ${sql('20260915200000_record_synced_email_contact_evidence')}
 ${mail.slice(mail.indexOf('create function private.staff_delivery'),mail.indexOf('end $guards$;')+13)}
 begin;
 ${sql('20261229150500_verified_owner_replies')}
 commit;
 insert into profiles(id,email) values('${p}','demo@wonlyglobal.com');
 insert into profiles(id,role) values('${admin}','owner');
 insert into mailbox_connections(id,user_id,email) values('${b}','${p}','demo@sales.wonlyglobal.com');
 insert into inquiries(id,owner_id,assigned_at,contact_id,company_id) values('${i}','${p}','2025-03-01','${c}','${c}');
 insert into contacts values('${c}','customer@buyer.invalid','${c}');
 insert into email_intake values('${i}','customer@buyer.invalid','2025-02-27',null,'initial','Door details');
 `);
 let uid=0;
 const msg=async({sent=false,subject='Re: Door details',to='customer@buyer.invalid',sender='demo@wonlyglobal.com',ref=null,mid=randomUUID()+'@wonlyglobal.com',when='2025-03-03',target=null}={})=>one(`insert into email_messages(mailbox_connection_id,folder,uid,direction,sender_email,recipient_emails,cc_emails,message_id,in_reply_to,subject,received_at,sent_at,inquiry_id,association_status) values($1,$2,$3,$4,$5,array[$6],array['demo@sales.wonlyglobal.com'],$7,$8,$9,$10,$11,$12,$13) returning *`,[b,sent?'已发送':'INBOX',++uid,sent?'outbound':'inbound',sender,to,mid,ref,subject,sent?null:when,sent?when:null,target,target?'matched':'pending']);
 for(const args of [{subject:'FW: Door details'},{to:'staff@wangligroup.com'},{sender:'someone@wonlyglobal.com'},{when:'2025-01-01'},{to:'other@buyer.invalid'},{subject:'Unrelated new project'}])assert.equal((await msg(args)).inquiry_id,null);
 const pending=await msg();assert.equal(pending.inquiry_id,null);
 assert.equal(pending.association_method,'owner_copy_review');
 const fwd=await msg({sent:true,to:'demo@sales.wonlyglobal.com',sender:'salesdesk@wonlyglobal.com',target:i,subject:'FW: Door details',when:'2025-03-02'});
 const copy=await msg({ref:fwd.message_id});
 assert.equal(copy.association_method,'verified_owner_copy');assert.equal(copy.inquiry_id,i);
 const record=id=>one('select record_synced_email_followup($1) as receipt',[id]);
 assert.equal((await record(fwd.id)).receipt.skipped,'staff_delivery');
 assert.equal((await record(copy.id)).receipt.first_valid_contact_recorded,true);
 assert.equal((await record(copy.id)).receipt.first_valid_contact_recorded,false);
 const sent=await msg({sent:true});assert.equal(sent.association_method,'verified_owner_sent');
 assert.equal((await record(sent.id)).receipt.first_valid_contact_recorded,false);
 assert.equal((await one('select count(*)::int n from follow_ups where is_first_valid_contact')).n,1);
 await msg({sender:'customer@buyer.invalid',to:'demo@wonlyglobal.com',ref:pending.message_id,when:'2025-03-04'});
 assert.equal((await one('select direction from email_messages where id=$1',[pending.id])).direction,'outbound');
 const signals=async()=>db.query('select * from inquiry_response_signals($1)',[[i,other]]);
 const reply=await signals();assert.equal(reply.rows.length,1);assert.equal(reply.rows[0].response,'replied');
 assert.equal(reply.rows[0].coverage,'sync_error');
 await db.exec("update profiles set active=false where role='sales'");
 assert.equal((await signals()).rows[0].needs_reassignment,true);
 assert.equal((await one("select has_function_privilege('anon','public.inquiry_response_signals(uuid[])','execute') a")).a,false);
});
