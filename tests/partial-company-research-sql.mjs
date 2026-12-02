// Isolated synthetic DB; never connects to production.
import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';const {PGlite}=await import(process.argv[2]);const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb$$;
grant usage on schema auth to authenticated;
create table public.profiles(id uuid,role text,active boolean,is_test_data boolean default false,data_environment text default 'production');
create table public.companies(id uuid primary key,name text,domain text,country text,company_type text,main_business text,ai_summary text,research_sales_brief jsonb,confirmed_facts jsonb,updated_at timestamptz,owner_id uuid,risk_level text default 'normal');
create table public.audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,before_data jsonb,after_data jsonb,reason text);
grant select on profiles to authenticated;grant select,update on companies to authenticated;grant insert on audit_logs to authenticated;
alter table companies enable row level security;create policy own_select on companies for select to authenticated using(owner_id=auth.uid());create policy own_update on companies for update to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
insert into profiles values('11111111-1111-4111-8111-111111111111','sales',true,false,'production'),('22222222-2222-4222-8222-222222222222','sales',true,false,'production');
insert into companies(id,name,domain,country,main_business,ai_summary,research_sales_brief,confirmed_facts,updated_at,owner_id)values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Synthetic Hardware','example.com','UK','manual business',null,'{"next_best_action":"manual action"}','[]','2026-12-02T00:00:00Z','11111111-1111-4111-8111-111111111111');`);
await db.exec(await readFile(new URL('../supabase/migrations/20261202133000_partial_company_research.sql',import.meta.url),'utf8'));
const report={schema:'partial-research-v1',company_registered:{name:'Synthetic Hardware',domain:'example.com',country:'UK'},facts:[{field:'profile',fact:'Synthetic Hardware supplies doors and hardware.',source_url:'https://example.com/',verification:'official_self_report',accessed_at:'2026-12-02T00:00:00Z'}],independently_verified_facts:[],gaps:[{field:'employees',next_action:'check official disclosure'}],source_checks:[{url:'https://example.com/',status:'checked_found'}],summary:'官网披露：Synthetic Hardware supplies doors and hardware. 人数未披露。'};
const call=async(r=report,version='2026-12-02T00:00:00Z',request='33333333-3333-4333-8333-333333333333')=>db.query('select public.save_partial_company_research($1,$2,$3,$4) result',['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',version,r,request]);
await db.exec("select set_config('test.uid','11111111-1111-4111-8111-111111111111',false);set role authenticated");
await assert.rejects(()=>call({...report,independently_verified_facts:[{fact:'unsupported'}]}));
await assert.rejects(()=>call({...report,customer_email:'private@example.com'}));
await assert.rejects(()=>call({...report,company_registered:{...report.company_registered,name:'Other'}}));
await assert.rejects(()=>call({...report,facts:[{...report.facts[0],source_url:null}]}));
await assert.rejects(()=>call(report,'2026-12-01T00:00:00Z'));
let r=await call();assert.equal(r.rows[0].result.saved,true);
let c=(await db.query('select * from companies')).rows[0];assert.equal(c.main_business,'manual business');assert.equal(c.research_sales_brief.next_best_action,'manual action');assert.equal(c.risk_level,'normal');assert.equal(c.name,'Synthetic Hardware');assert.equal(c.confirmed_facts.length,1);assert.match(c.ai_summary,/官网披露/);
r=await call();assert.equal(r.rows[0].result.unchanged,true);assert.equal((await db.query('select * from companies')).rows[0].confirmed_facts.length,1);
await db.exec("reset role;select set_config('test.uid','22222222-2222-4222-8222-222222222222',false);set role authenticated");await assert.rejects(()=>call());
await db.exec("reset role;select set_config('test.uid','11111111-1111-4111-8111-111111111111',false);select set_config('test.jwt','{\"role\":\"crm_marketing_readonly\"}',false);set role authenticated");await assert.rejects(()=>call());
for(const role of ['anon','service_role']){await db.exec('reset role;set role '+role);await assert.rejects(()=>call())}
await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from audit_logs')).rows[0].n,1);
// Audit failure rolls back update, including report, so no silent unaudited success.
await db.exec("select set_config('test.jwt','{}',false);revoke insert on audit_logs from authenticated;set role authenticated");
await assert.rejects(()=>call({...report,summary:'new partial summary'},c.updated_at,'44444444-4444-4444-8444-444444444444'));
await db.exec('reset role');assert.equal((await db.query('select * from companies')).rows[0].research_sales_brief.public_research.request_id,'33333333-3333-4333-8333-333333333333');
await db.close();console.log('20 isolated partial research persistence / RLS / provenance / atomic audit checks passed');
