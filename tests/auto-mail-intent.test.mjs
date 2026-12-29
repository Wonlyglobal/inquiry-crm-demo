import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const worker=read('mail-sync/src/index.mjs')
test('shared sync is identical at both entry points and consumes the final decision',async()=>{
 assert.doesNotMatch(worker.slice(0,worker.indexOf('async function createInquiryFromShared')),/parsedData.intent_route/)
 assert.equal(worker,read('supabase/functions/mail-sync-worker/runtime/index.mjs'))
 const code=worker.slice(worker.indexOf('async function createInquiryFromShared'),worker.indexOf('function ruleSummary'))
 let row
 const db={from(name){assert.equal(name,'email_intake');return this},insert(val){row=val;return this},select(cols){this.cols=cols;return this},eq(){return this},limit(){return this},maybeSingle:()=>({data:null}),single(){return {data:this.cols==='id'?{id:'receipt'}:{inquiry_id:'lead',triage_label:'real'}}}}
 const intake=vm.runInNewContext(code+';createInquiryFromShared',{db,isCentralMailbox:()=>false,parseWebsiteFormMessage:()=>null,cleanEmail:v=>v.toLowerCase()})
 const msg={message_id:'x',folder:'INBOX',direction:'inbound',reference_ids:['y']}
 const box={email:'inquiry@wonlyglobal.com',mailbox_kind:'shared_inquiry',id:'box'}
 assert.equal(await intake(msg,{...box,mailbox_kind:'personal'}),null)
 const result=await intake(msg,box,{freshDelivery:true})
 assert.equal(result.id,'lead');assert.equal(result.screened,true)
 assert.equal(row.parsed_data.intent_route,'shared_inbox_v1')
 assert.equal(row.parsed_data.reply,true)
})
test('private shared inbox decisions, safe holds, atomicity, dashboard evidence', {skip:!process.env.PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE)
 const db=new PGlite()
 const one=async(q,args=[])=>(await db.query(q,args)).rows[0]
 try{
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;grant usage on schema auth,private to authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb$$;
create table profiles(id uuid primary key,role text,full_name text,active boolean default true,is_test_data boolean default false,data_environment text default 'production');
create table companies(id uuid primary key default gen_random_uuid(),name text,domain text,created_by uuid);
create table contacts(id uuid primary key default gen_random_uuid(),company_id uuid,full_name text,email text,created_by uuid);
create table inquiries(id uuid primary key default gen_random_uuid(),inquiry_no bigint default 1,company_id uuid,contact_id uuid,title text,source text default 'email',original_message text,product_category text,target_country text,quantity text,demand_summary text,status text default 'pending_assignment',validity text default 'pending',owner_id uuid,created_by uuid,updated_by uuid,created_at timestamptz default now(),updated_at timestamptz default now(),first_contact_due_at timestamptz,last_change_reason text,archived_at timestamptz,is_test_data boolean default false,data_environment text default 'production',excluded_from_dashboard boolean default false);
create table email_intake(id uuid primary key default gen_random_uuid(),inquiry_id uuid,triage_label text,processing_status text,triaged_by uuid,triaged_at timestamptz,updated_at timestamptz,subject text,body_text text,sender_name text,sender_email text,received_at timestamptz default now(),created_at timestamptz default now());
create table audit_logs(id uuid default gen_random_uuid(),actor_id uuid,entity_type text,entity_id uuid,action text,before_data jsonb,after_data jsonb,reason text,created_at timestamptz default clock_timestamp());
create function private.current_crm_role() returns text language sql stable security definer set search_path='' as $$select role from public.profiles where id=auth.uid() and active$$;
create function private.link_email_intake_messages(uuid,uuid) returns void language sql as $$select$$;
create function private.reject_risk_event_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create function private.sales_lead_actor() returns public.profiles language plpgsql security definer set search_path='' as $$declare p public.profiles;begin select * into p from public.profiles where id=auth.uid() and active;return p;end$$;
create function private.crm_manager_covers_user(uuid,uuid) returns boolean language sql as $$select false$$;
alter table inquiries enable row level security;alter table profiles enable row level security;alter table audit_logs enable row level security;
create policy p on profiles for select to authenticated using(id=auth.uid());
create policy i on inquiries for all to authenticated using(owner_id=auth.uid() or private.current_crm_role() in('owner','marketing')) with check(owner_id=auth.uid() or private.current_crm_role() in('owner','marketing'));
create policy a_read on audit_logs for select to authenticated using(actor_id=auth.uid());create policy a_insert on audit_logs for insert to authenticated with check(actor_id=auth.uid());
grant select on profiles to authenticated;grant select,update on inquiries to authenticated;grant select,insert on audit_logs to authenticated;`);
await db.exec(readFileSync(new URL('../supabase/migrations/20261102180000_pipeline_feishu_events.sql',import.meta.url),'utf8'));
const originalConversion=(readFileSync(new URL('../supabase/migrations/20260917090000_link_manual_email_conversion_messages.sql',import.meta.url),'utf8')).match(/create or replace function public\.convert_email_intakes_to_inquiries\([\s\S]*?\$\$;/)[0];await db.exec(originalConversion);
await db.exec('revoke all on function public.convert_email_intakes_to_inquiries(uuid[]) from public,anon,service_role;grant execute on function public.convert_email_intakes_to_inquiries(uuid[]) to authenticated');
await db.exec(readFileSync(new URL('../supabase/migrations/20261102200000_email_needs_extraction.sql',import.meta.url),'utf8'));
 await db.exec(`
 create role crm_marketing_readonly;
 create function auth.role() returns text language sql stable as $$select current_setting('test.role',true)$$;
 create table private.official_social_corrections(inquiry_id uuid,revoked_at timestamptz);
 create function public.get_inquiry_channel_origins(ids uuid[]) returns table(id uuid, origin text)
   language sql as $$ select unnest(ids),'official'::text $$;
 alter table inquiries add column merged_into_id uuid;
 create table mailbox_connections(id uuid default gen_random_uuid(),email text,created_by uuid,mailbox_kind text,status text,sync_enabled boolean);
 insert into mailbox_connections(email,created_by,mailbox_kind,status,sync_enabled)
   values ('inquiry@wonlyglobal.com',gen_random_uuid(),'shared_inquiry','connected',true);
 alter table email_intake add column created_by uuid,add column parsed_data jsonb,add column recipient_email text,
   add column message_id text unique,add column trashed_at timestamptz,
   add constraint email_intake_triage_label_check check(triage_label in ('real','warmup'));
 set test.role='service_role';`)
 await db.exec(read('supabase/migrations/20261228223000_dashboard_screening.sql'))
 await db.exec(read('supabase/migrations/20261229123000_mail_intent.sql'))
 const box=await one('select * from mailbox_connections')
 let seq=0
 const send=async(body,addr='buyer'+(++seq)+'@buy.testshop.co',extra={},subject='Inquiry')=>{
   const route={mailbox_id:box.id,mailbox_folder:'INBOX',intent_route:'shared_inbox_v1',detected_source:'email',reply:false,automated:false,fresh_delivery:true,...extra}
   const {id}=await one("insert into email_intake(sender_email,body_text,parsed_data,message_id,created_by,recipient_email,subject,processing_status) values($1,$2,$3,gen_random_uuid()::text,$4,$5,$6,'pending_review') returning id",[addr,body,route,box.created_by,box.email,subject])
   return one('select * from email_intake where id=$1',[id])
 }
 const body='Please quote 30 fire doors for our project.'
 const cases=[[body,'明确采购'],
 ['Please send your prices for your doors','明确采购'],
 ['What is the price of your smart lock?','明确采购'],
 ['Please find attached our quotation for doors','供应推广'],
 ['Please send us your catalog of doors','产品咨询'],
 ['Thank you\n> Please quote 15 steel doors','其他来信'],
 ['Necesitamos una cotización para 80 puertas de acero','明确采购'],['请报价100套智能锁','明确采购'],['We offer doors, please contact us for prices','供应推广'],['We do not need to buy doors','其他来信'],['Catalog of locks','产品咨询'],['Warranty for a broken door','售后服务'],['Distribution partnership','渠道合作'],['Out of office','系统通知'],['Please reset your password','风险提示'],['Thank you\nOn Friday John wrote:\n'+body,'其他来信'],['Please quote a machine. Our door is open.','产品咨询']]
 for(const [txt,label] of cases){
   const {r}=await one("select private.shared_mail_intent('buyer@shop.co','', $1,false,false) r",[txt])
   assert.equal(r.label,label,txt)
 }
 const mail=await send(body,'buyer@shop.co')
 assert.ok(mail.inquiry_id,JSON.stringify(mail.auto_intent))
 const lead=await one('select * from inquiries where id=$1',[mail.inquiry_id])
 assert.equal(lead.validity,'pending');assert.equal(lead.owner_id,null);assert.equal(lead.status,'pending_assignment')
 assert.equal(mail.triaged_by,null)
 const origin=async()=>(await one('select origin from get_dashboard_inquiry_origins(array[$1::uuid])',[lead.id])).origin
 assert.equal(await origin(),'official')
 for(const [a,extra,subject] of [['buyer@shop.co',{}],['a@example.com',{}],[undefined,{reply:true}],[undefined,{automated:true}],[undefined,{fresh_delivery:false}],[undefined,{},'RE: RFQ']]){
  const item=await send(body,a,extra,subject)
  assert.equal(item.triage_label,'classified');assert.equal(item.inquiry_id,null)
 }
 await db.exec("insert into contacts(email) values('many@shop.co'),('many@shop.co')")
 assert.match((await send(body,'many@shop.co')).auto_intent.hold,/多位联系人/)
 for(const extra of [{mailbox_folder:'Junk'},{triage_reason:'website_identity_review'},{mailbox_id:'unknown'},{intent_route:null}]){
  assert.equal((await send(body,undefined,extra)).triage_label,null)
 }
 await db.exec("set test.role='authenticated'")
 assert.equal((await send(body)).auto_intent,null)
 await db.exec("set test.role='service_role';update inquiries set validity='invalid'")
 assert.equal(await origin(),'intake')
 await db.exec("update inquiries set validity='pending';update email_intake set trashed_at=now()")
 assert.equal(await origin(),'intake')
 await db.exec("update email_intake set trashed_at=null;delete from audit_logs where action='auto_screen_mail'")
 assert.equal(await origin(),'intake')
 await db.exec("alter table inquiries add constraint deny_insert check(false) not valid")
 assert.ok((await send(body)).auto_intent.hold)
 assert.equal((await one('select count(*)::int n from companies')).n,1)
 }finally{await db.close()}
})
