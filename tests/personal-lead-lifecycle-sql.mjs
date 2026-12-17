// Isolated, synthetic records only. No connection to production.
import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.argv[2]||'@electric-sql/pglite');const db=new PGlite();let checks=0;
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role',coalesce(nullif(current_setting('test.role',true),''),'authenticated'))$$;
create type public.crm_role as enum('owner','marketing','sales_manager','sales');create type public.inquiry_status as enum('received','pending_assignment','won','lost');
create table public.profiles(id uuid primary key,full_name text,team text,active boolean default true,role crm_role,is_test_data boolean default false,data_environment text default 'production');
create table public.companies(id uuid primary key,name text,domain text,country text,created_by uuid,is_test_data boolean,data_environment text,created_at timestamptz default clock_timestamp(),updated_at timestamptz);
create table public.contacts(id uuid primary key,company_id uuid,full_name text,email text,phone text,whatsapp text,created_by uuid,is_test_data boolean,data_environment text,created_at timestamptz default clock_timestamp());
create table public.inquiries(id uuid primary key,company_id uuid,contact_id uuid,title text,product_category text,quantity text,target_country text,source text,source_detail text,original_message text,demand_summary text,primary_source text,status inquiry_status,validity text,owner_id uuid,created_by uuid,updated_by uuid,estimated_amount numeric,currency text,expected_close_date date,first_contact_due_at timestamptz,last_change_reason text,is_test_data boolean,data_environment text,created_at timestamptz default clock_timestamp());
create table public.inquiry_marketing_touches(inquiry_id uuid,touch_at timestamptz,channel text,evidence_note text,is_primary boolean,created_by uuid);
create table public.audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,reason text,after_data jsonb);
create table public.notifications(id uuid default gen_random_uuid(),recipient_id uuid,inquiry_id uuid,type text,title text,body text);
create table public.follow_ups(inquiry_id uuid,author_id uuid,created_at timestamptz);
create function private.reject_risk_event_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create function private.crm_manager_covers_user(manager uuid,subject uuid) returns boolean language sql as $$select exists(select 1 from public.profiles m join public.profiles s on m.team=s.team where m.id=manager and s.id=subject)$$;
grant usage on schema auth to authenticated,anon;
`);
const ids={s:'11111111-1111-4111-8111-111111111111',s2:'22222222-2222-4222-8222-222222222222',m:'33333333-3333-4333-8333-333333333333',o:'44444444-4444-4444-8444-444444444444',boss:'55555555-5555-4555-8555-555555555555'};
for(const [k,id] of Object.entries(ids))await db.query('insert into public.profiles(id,full_name,team,role) values($1,$2,$3,$4)',[id,'合成'+k,k==='s2'?'B':'A',k==='s'||k==='s2'?'sales':k==='m'?'marketing':k==='boss'?'sales_manager':'owner']);
for(const f of ['20260922190000_multichannel_customer_opportunity.sql','20261026090000_sales_lead_workspace.sql','20261026091000_sales_lead_reminders.sql','20261026093000_sales_lead_future_exemptions.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));
const as=async(k)=>{await db.exec('reset role');await db.query("select set_config('test.uid',$1,false)",[ids[k]||'']);await db.exec('set role '+(k?'authenticated':'anon'))};
const call=async(name,args)=>{const placeholders=args.map((_,i)=>'$'+(i+1)).join(',');return (await db.query('select public.'+name+'('+placeholders+') r',args)).rows[0].r};
const reject=async fn=>{await assert.rejects(fn);checks++};const ok=x=>{assert.ok(x);checks++};
await db.exec(await readFile(new URL('../supabase/migrations/20261028170000_sales_lead_pending_contact.sql',import.meta.url),'utf8'));


await db.exec(await readFile(new URL('../supabase/migrations/20261112140000_sales_lead_estimate.sql',import.meta.url),'utf8'));

await db.exec(await readFile(new URL('../supabase/migrations/20261117163000_unconverted_lead_progress.sql',import.meta.url),'utf8'));

await db.exec(await readFile(new URL('../supabase/migrations/20261117173000_personal_lead_lifecycle.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../supabase/migrations/20261125180000_personal_lead_country_sort.sql',import.meta.url),'utf8'));
await db.exec('alter table public.inquiries add column archived_at timestamptz');
await db.exec(await readFile(new URL('../supabase/migrations/20261119173000_personal_followup_schedule.sql',import.meta.url),'utf8'));
await as('s');const today=(await db.query("select (clock_timestamp() at time zone 'Asia/Shanghai')::date::text d")).rows[0].d;
const make=(name)=>({request_id:crypto.randomUUID(),acquired_on:today,company:name,contact:'合成联系人',country:'合成国家',email:'test@example.invalid',source:'outbound',demand:'合成安全门需求'});
const saved=await call('record_sales_leads',[JSON.stringify([make('旧线索'),make('新线索')]),'manual']);
await db.exec('reset role');await db.query("update private.sales_leads set recorded_on=recorded_on-200,recorded_at=recorded_at-interval '200 days' where id=$1",[saved[0].id]);await as('s');
const before=await call('personal_sales_lead_detail',[saved[0].id,0]);ok((await call('sales_lead_workspace',[today,today])).leads.length===1);ok((await call('personal_sales_lead_list',['','pending',0])).total===2);
const due=new Date(Date.now()-60000).toISOString(),request=crypto.randomUUID();
await call('record_personal_lead_activity',[saved[0].id,request,'已联系客户，安排复核','核对门洞尺寸',due,false]);
await call('record_personal_lead_activity',[saved[0].id,request,'已联系客户，安排复核','核对门洞尺寸',due,false]);
let detail=await call('personal_sales_lead_detail',[saved[0].id,0]);ok(detail.history_total===1&&detail.lead.next_action==='核对门洞尺寸');ok(detail.lead.recorded_at===before.lead.recorded_at);ok((await call('personal_sales_lead_list',['','due',0])).total===1);
const savedReminder=await call('personal_followup_schedule',['prospect','today',0]);ok(savedReminder.total===1&&savedReminder.items[0].id===saved[0].id&&savedReminder.items[0].next_action==='核对门洞尺寸');ok((await call('personal_followup_schedule',['opportunity','today',0])).total===0);
await reject(()=>call('record_personal_lead_activity',[saved[0].id,request,'不同的重试不能覆盖','核对门洞尺寸',due,false]));
await reject(()=>call('record_personal_lead_activity',[saved[0].id,crypto.randomUUID(),'不允许缺少截止时间','核对门洞尺寸',null,false]));
const profile={company:detail.lead.company,contact:detail.lead.contact,country:detail.lead.country,demand:detail.lead.demand};
await reject(()=>call('correct_personal_sales_lead',[saved[0].id,JSON.stringify(profile),JSON.stringify({...profile,company:{bad:true}})]));await call('correct_personal_sales_lead',[saved[0].id,JSON.stringify(profile),JSON.stringify({...profile,company:'已纠错客户'})]);await reject(()=>call('correct_personal_sales_lead',[saved[0].id,JSON.stringify(profile),JSON.stringify({...profile,company:'过期覆盖'})]));
detail=await call('personal_sales_lead_detail',[saved[0].id,0]);ok(detail.lead.company==='已纠错客户'&&detail.lead.recorded_at===before.lead.recorded_at);
for(const k of ['s2','m','o','boss','']){await as(k);await reject(()=>call('personal_sales_lead_detail',[saved[0].id,0]));await reject(()=>call('record_personal_lead_activity',[saved[0].id,crypto.randomUUID(),'越权不能跟进','',null,false]));await reject(()=>call('correct_personal_sales_lead',[saved[0].id,JSON.stringify(profile),JSON.stringify(profile)]));if(k!=='s2')await reject(()=>call('personal_sales_lead_list',['','all',0]));}
await as('s2');ok((await call('personal_sales_lead_for_inquiry',[crypto.randomUUID()]))===null);ok((await call('personal_sales_lead_list',['','all',0])).total===0);
await as('s');for(const args of [['','bad',0],['','all',-1],['','all',1],['x'.repeat(301),'all',0]])await reject(()=>call('personal_sales_lead_list',args));
const opportunity=await call('convert_sales_lead',[saved[0].id]);detail=await call('personal_sales_lead_detail',[saved[0].id,0]);ok(detail.lead.inquiry_id===opportunity.inquiry_id&&detail.history_total===1);ok((await call('personal_sales_lead_for_inquiry',[opportunity.inquiry_id]))===saved[0].id);await as('s2');ok((await call('personal_sales_lead_for_inquiry',[opportunity.inquiry_id]))===null);await as('s');ok((await call('personal_sales_lead_list',['','pending',0])).total===1);ok((await call('personal_sales_lead_list',['','converted',0])).total===1);
ok((await call('personal_followup_schedule',['prospect','today',0])).total===0);ok((await call('personal_followup_schedule',['opportunity','today',0])).total===1);
await as('s2');ok((await call('personal_followup_schedule',['prospect','today',0])).total===0);ok((await call('personal_followup_schedule',['opportunity','today',0])).total===0);await as('s');
await reject(()=>call('personal_followup_schedule',['other','today',0]));await reject(()=>call('personal_followup_schedule',['prospect','bad',0]));await reject(()=>call('personal_followup_schedule',['prospect','today',1]));
await as('s');const reminderReadback=await call('personal_followup_schedule',['opportunity','today',0]);ok(reminderReadback.items[0].next_due_at===savedReminder.items[0].next_due_at);ok((await call('personal_sales_lead_detail',[saved[0].id,0])).lead.recorded_at===before.lead.recorded_at);
await reject(()=>call('correct_personal_sales_lead',[saved[0].id,JSON.stringify(profile),JSON.stringify(profile)]));
await call('record_personal_lead_activity',[saved[0].id,crypto.randomUUID(),'行动已经完成，等待客户反馈','核对门洞尺寸',due,true]);detail=await call('personal_sales_lead_detail',[saved[0].id,0]);ok(detail.history_total===2&&detail.lead.next_done_at);ok((await call('personal_sales_lead_list',['','due',0])).total===0);ok(detail.lead.recorded_at===before.lead.recorded_at&&detail.lead.source===before.lead.source);
await reject(()=>db.exec('select * from private.sales_lead_events'));await db.exec('reset role');
for(const signature of ['public.personal_sales_lead_for_inquiry(uuid)','public.personal_sales_lead_list(text,text,integer)','public.personal_sales_lead_detail(uuid,integer)','public.record_personal_lead_activity(uuid,uuid,text,text,timestamptz,boolean)','public.correct_personal_sales_lead(uuid,jsonb,jsonb)'])for(const role of ['anon','service_role'])ok(!(await db.query("select has_function_privilege($1,$2,'EXECUTE') allowed",[role,signature])).rows[0].allowed);
ok((await db.query('select count(*)::int n from public.follow_ups')).rows[0].n===0);ok((await db.query('select count(*)::int n from public.inquiries')).rows[0].n===1);
await as('s');const batch=Array.from({length:55},(_,i)=>make('分页客户'+i));await call('record_sales_leads',[JSON.stringify(batch),'excel']);const first=await call('personal_sales_lead_list',['','all',0]),second=await call('personal_sales_lead_list',['','all',50]);ok(first.items.length===50&&second.items.length===7&&first.total===57);ok(new Set([...first.items,...second.items].map(x=>x.id)).size===57);ok((await call('personal_sales_lead_list',['%','all',0])).total===0);await reject(()=>call('personal_sales_lead_detail',[saved[0].id,1]));
// Exact Beijing midnight boundary; completed actions and transferred opportunities do not leak.
await db.exec('reset role');const boundary=(await db.query("select ((date_trunc('day',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 day') at time zone 'Asia/Shanghai')::text t")).rows[0].t;
await db.query('update private.sales_leads set next_action=$2,next_due_at=$3,next_done_at=null where id=$1',[saved[1].id,'明日行动',boundary]);await as('s');ok((await call('personal_followup_schedule',['prospect','today',0])).total===0);ok((await call('personal_followup_schedule',['prospect','week',0])).total===1);ok((await call('personal_followup_schedule',['opportunity','week',0])).total===0);
for(const k of ['m','o','boss','']){await as(k);await reject(()=>call('personal_followup_schedule',['prospect','today',0]))}
await db.exec('reset role');for(const role of ['anon','service_role'])ok(!(await db.query("select has_function_privilege($1,'public.personal_followup_schedule(text,text,integer)','EXECUTE') allowed",[role])).rows[0].allowed);
await db.query('update private.sales_leads set next_done_at=clock_timestamp() where id=$1',[saved[1].id]);await as('s');ok((await call('personal_followup_schedule',['prospect','week',0])).total===0);
// Country grouping uses the entire own ledger before paging, never the current 50 rows.
await db.exec('reset role');await db.exec("update private.sales_leads set country=case when company like '分页客户%' then case when right(company,1) in ('0','2','4','6','8') then 'Kenya' else '肯尼亚' end else '尼日利亚 拉各斯' end");
await db.exec("select private.sales_lead_country_key('Ｋｅｎｙａ')");ok((await db.query("select private.sales_lead_country_key('Ｋｅｎｙａ') k")).rows[0].k==='肯尼亚');
await as('s');const grouped=await call('personal_sales_lead_country_list',['','all',0,'肯尼亚','country']),grouped2=await call('personal_sales_lead_country_list',['','all',50,'肯尼亚','country']);ok(grouped.total===55&&grouped.items.length===50&&grouped2.items.length===5);ok(new Set([...grouped.items,...grouped2.items].map(x=>x.id)).size===55);ok(grouped.items.every(x=>['Kenya','肯尼亚'].includes(x.country)));ok(grouped.countries.some(c=>c.country==='尼日利亚 拉各斯'));ok((await call('personal_sales_lead_country_list',['','all',0,'尼日利亚','country'])).total===2);
await reject(()=>call('personal_sales_lead_country_list',['','all',1,'','country']));await reject(()=>call('personal_sales_lead_country_list',['','all',0,'','bad']));
await as('s2');const others=await call('personal_sales_lead_country_list',['','all',0,'','country']);ok(others.total===0&&others.countries.length===0);
for(const actor of ['m','boss','o','']){await as(actor);await reject(()=>call('personal_sales_lead_country_list',['','all',0,'','country']))}
await db.exec('reset role');for(const role of ['anon','service_role'])ok(!(await db.query("select has_function_privilege($1,'public.personal_sales_lead_country_list(text,text,integer,text,text)','EXECUTE') allowed",[role])).rows[0].allowed);
await db.exec('reset role');await db.query('update public.profiles set active=false where id=$1',[ids.s]);await as('s');await reject(()=>call('personal_sales_lead_list',['','all',0]));await reject(()=>call('personal_sales_lead_detail',[saved[0].id,0]));
await reject(()=>call('personal_followup_schedule',['prospect','today',0]));await reject(()=>call('personal_sales_lead_country_list',['','all',0,'','country']));

// Manual creation, initial shared note and planned follow-up are one transaction.
await db.exec('reset role');await db.query('update public.profiles set active=true where id=$1',[ids.s]);
await db.exec(await readFile(new URL('../supabase/migrations/20261204145000_personal_lead_grade.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../supabase/migrations/20261204150000_lead_entry_followup.sql',import.meta.url),'utf8'));
const migration=async name=>readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
await db.exec('alter table public.inquiries add column inquiry_no bigint generated always as identity,add column merged_into_id uuid,add column excluded_from_dashboard boolean default false');
await db.exec(await migration('20261112130000_company_export_summary_links'));
const source=await migration('20261112141000_company_export_lead_estimate');
await db.exec(source.slice(source.indexOf('CREATE OR REPLACE FUNCTION private.company_export_snapshot')));
await db.exec(await migration('20261217090000_lead_numbers'));
const snapshot=async kinds=>(await db.query('select private.company_export_snapshot($1,null,null) result',[kinds])).rows[0].result;
const mixed=await snapshot(['leads','opportunities']);
const convertedLead=mixed.leads.find(l=>l.id===saved[0].id);
ok(/^L[0-9]{6}$/.test(convertedLead.lead_no)&&!!convertedLead.inquiry_id);
ok(new Set(mixed.leads.map(l=>l.lead_no)).size===mixed.leads.length);
ok(!(await snapshot(['opportunities'])).leads);
ok((await db.query('select private.sales_lead_number(1000000) n')).rows[0].n==='L1000000');
await as('s');
const found=await call('personal_sales_lead_grade_list',[convertedLead.lead_no.toLowerCase(),'all',0,'','recent','']);
ok(found.total===1&&found.items[0].id===saved[0].id&&found.items[0].inquiry_no>0);
await as('s2');ok((await call('personal_sales_lead_grade_list',[convertedLead.lead_no,'all',0,'','recent',''])).total===0);
await as('s');const initialRow=make('合成同时保存客户'),initialNote='已通过电话确认规格，等待客户补充数量';
const initial=await call('record_sales_lead_with_activity',[JSON.stringify(initialRow),initialNote,due]);
const initialDetail=await call('personal_sales_lead_detail',[initial[0].id,0]);
ok(initialDetail.lead.sales_id===ids.s&&initialDetail.lead.progress_note===initialNote&&initialDetail.lead.next_action==='跟进客户');
ok(new Date(initialDetail.lead.next_due_at).getTime()===new Date(due).getTime()&&initialDetail.history_total===1);
const retryInitial=await call('record_sales_lead_with_activity',[JSON.stringify(initialRow),initialNote,due]);ok(retryInitial[0].id===initial[0].id);
ok((await call('personal_sales_lead_detail',[initial[0].id,0])).history_total===1);
await reject(()=>call('record_sales_lead_with_activity',[JSON.stringify(initialRow),'已经改写本次跟进内容',due]));
const noteOnly=await call('record_sales_lead_with_activity',[JSON.stringify(make('合成仅填写备注')),'尚未联系，计划核实具体产品',null]);ok((await call('personal_sales_lead_detail',[noteOnly[0].id,0])).lead.next_due_at===null);
const noNote=await call('record_sales_lead_with_activity',[JSON.stringify(make('合成没有填写跟进')),'',null]);ok((await call('personal_sales_lead_detail',[noNote[0].id,0])).history_total===0);
await db.exec('reset role');const countBefore=(await db.query('select count(*)::int n from private.sales_leads')).rows[0].n;await as('s');
await reject(()=>call('record_sales_lead_with_activity',[JSON.stringify(make('合成未来计划错误客户')),'已有真实跟进内容','2050-01-01T00:00:00Z']));
await reject(()=>call('record_sales_lead_with_activity',[JSON.stringify(make('合成缺少跟进客户')),'',due]));
await reject(()=>call('record_sales_lead_with_activity',[JSON.stringify({...make('合成越权归属客户'),sales_id:ids.s2}),initialNote,due]));
await db.exec('reset role');ok((await db.query('select count(*)::int n from private.sales_leads')).rows[0].n===countBefore);
for(const k of ['m','o','boss','']){await as(k);await reject(()=>call('record_sales_lead_with_activity',[JSON.stringify(make('合成越权创建客户')),initialNote,due]))}
await as('s2');await reject(()=>call('personal_sales_lead_detail',[initial[0].id,0]));
await db.exec('reset role');for(const role of ['anon','service_role'])ok(!(await db.query("select has_function_privilege($1,'public.record_sales_lead_with_activity(jsonb,text,timestamptz,text)','EXECUTE') allowed",[role])).rows[0].allowed);
await db.exec('reset role');await db.query("update private.sales_leads set customer_grade='C' where sales_id=$1 and country in ('Kenya','肯尼亚')",[ids.s]);await as('s');
const gradePage1=await call('personal_sales_lead_grade_list',['','all',0,'肯尼亚','country','C']),gradePage2=await call('personal_sales_lead_grade_list',['','all',50,'肯尼亚','country','C']);ok(gradePage1.total===55&&gradePage1.items.length===50&&gradePage2.items.length===5);ok(new Set([...gradePage1.items,...gradePage2.items].map(x=>x.id)).size===55);
await as('s');await call('set_personal_lead_grade',[initial[0].id,'A']);
ok((await call('personal_sales_lead_detail',[initial[0].id,0])).lead.customer_grade==='A');
const gradeA=await call('personal_sales_lead_grade_list',['','all',0,'','recent','A']);ok(gradeA.total===1&&gradeA.items[0].id===initial[0].id);
await call('set_personal_lead_grade',[initial[0].id,'B']);ok((await call('personal_sales_lead_grade_list',['','all',0,'','recent','A'])).total===0);
ok((await call('personal_sales_lead_grade_list',['','all',0,'','recent','B'])).total===1);
await reject(()=>call('set_personal_lead_grade',[initial[0].id,'S']));await reject(()=>call('personal_sales_lead_grade_list',['','all',0,'','recent','S']));
await as('s2');await reject(()=>call('set_personal_lead_grade',[initial[0].id,'C']));ok((await call('personal_sales_lead_grade_list',['','all',0,'','recent','B'])).total===0);
await as('s');await call('set_personal_lead_grade',[initial[0].id,'']);ok((await call('personal_sales_lead_detail',[initial[0].id,0])).lead.customer_grade===null);
const initialGraded=await call('record_sales_lead_with_activity',[JSON.stringify(make('合成重点客户')),'已经联系客户确认需求',due,'A']);ok((await call('personal_sales_lead_detail',[initialGraded[0].id,0])).lead.customer_grade==='A');
for(const actor of ['m','o','boss','']){await as(actor);await reject(()=>call('set_personal_lead_grade',[initial[0].id,'A']));await reject(()=>call('personal_sales_lead_grade_list',['','all',0,'','recent','A']))}
await db.exec('reset role');for(const role of ['anon','service_role'])for(const f of ['public.set_personal_lead_grade(uuid,text)','public.personal_sales_lead_grade_list(text,text,integer,text,text,text)'])ok(!(await db.query("select has_function_privilege($1,$2,'EXECUTE') allowed",[role,f])).rows[0].allowed);
await as('s');
const newLead=(await call('personal_sales_lead_detail',[initial[0].id,0])).lead;
ok(/^L[0-9]{6}$/.test(newLead.lead_no)&&!newLead.inquiry_no);
ok((await call('sales_lead_workspace',[today,today])).leads.some(l=>l.lead_no===newLead.lead_no));
await call('convert_sales_lead',[newLead.id]);
const afterConversion=(await call('personal_sales_lead_detail',[newLead.id,0])).lead;
ok(afterConversion.lead_no===newLead.lead_no&&afterConversion.inquiry_no>0);
await db.exec('reset role');await db.query('update public.profiles set active=false where id=$1',[ids.s]);await as('s');await reject(()=>call('record_sales_lead_with_activity',[JSON.stringify(make('合成停用创建客户')),initialNote,due]));

await db.close();console.log(`${checks} isolated lifecycle assertions passed`);
