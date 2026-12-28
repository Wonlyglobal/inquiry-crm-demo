const {PGlite}=await import(process.argv[2]);
import assert from 'node:assert/strict';
import fs from 'node:fs';
const db=new PGlite(), read=f=>fs.readFileSync(f,'utf8'),src='supabase/migrations/';
let origin=read(src+'20261029190000_inquiry_channel_origins.sql'),stats=read(src+'20261221120000_sales_behavior.sql');
const filter=stats.slice(stats.indexOf("count(*) filter(where assigned_at>=since"),stats.indexOf(' official,',stats.indexOf("count(*) filter(where assigned_at>=since")));
assert(filter.length>10&&filter.length<950);
const id=n=>'00000000-0000-4000-8000-00000000000'+n;
await db.exec(`
create schema private;create schema auth;create role authenticated;create role anon;create role service_role;create role crm_marketing_readonly;
create function auth.uid() returns uuid language sql as $$select '${id(8)}'::uuid$$;
create function private.crm_manager_covers_inquiry(uuid,uuid) returns boolean language sql as $$select false$$;
create table public.profiles(id uuid,full_name text,role text,active boolean,is_test_data boolean,data_environment text);
insert into public.profiles values('${id(8)}','Test Sales','owner',true,false,'production');
create table public.inquiries(id uuid,owner_id uuid,inquiry_no int,source text,source_detail text,data_environment text default 'production',archived_at timestamptz,merged_into_id uuid,is_test_data boolean default false,excluded_from_dashboard boolean default false,assigned_at timestamptz default now(),external_owner_name text);
create table private.sales_leads(inquiry_id uuid);
create table public.audit_logs(entity_type text,entity_id uuid,action text,before_data jsonb,after_data jsonb,reason text);
insert into public.inquiries(id,owner_id,inquiry_no,source,source_detail)
select ('00000000-0000-4000-8000-00000000000'||n)::uuid,'${id(8)}',8764+n,case when n=5 then 'other' else 'social_media' end,'Instagram sample' from generate_series(1,5) n;
insert into private.sales_leads values('${id(4)}');
insert into public.audit_logs(entity_type,entity_id,action) select 'inquiry',id,'multichannel_customer_opportunity_created' from public.inquiries where inquiry_no in (8765,8766);
${origin}
create function public.sales_behavior_review(date,date) returns jsonb language plpgsql security definer set search_path='' as $$
begin return (select to_jsonb(${filter}) from (select i.*,source channel,now()-interval '1 day' since,now()+interval '1 day' hi from public.inquiries i) project_detail);end$$;
`);
const hashes=(await db.query("select proname,md5(prosrc) hash from pg_proc where proname in ('get_inquiry_channel_origins','sales_behavior_review')")).rows;
const h=Object.fromEntries(hashes.map(x=>[x.proname,x.hash]));
assert.equal(h.get_inquiry_channel_origins,'47cde96ca6a5cc07bf5f4909724acb37');
await db.exec(`
 alter table profiles add column must_change_password boolean default false;
 alter table inquiries add column updated_at timestamptz default '2026-12-01';
 alter table audit_logs add column actor_id uuid default auth.uid();
 update audit_logs set after_data='{"source":"social_media"}';
 create function auth.jwt() returns jsonb language sql as $$select '{"role":"authenticated"}'::jsonb$$;
 create function public.create_project_with_term(text,text,text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean)
 returns jsonb language sql as $$select jsonb_build_object('inquiry_id','${id(1)}','deduplicated',$3='duplicate')$$;
`);
const migration=read(src+'20261228093000_official_manual.sql').replace('2fac6b582e2eccf6727aa08b05323eec',h.sales_behavior_review);
await db.exec(migration);
const count=async()=> (await db.query('select public.sales_behavior_review(current_date,current_date) total')).rows[0].total;
const change=(n,flag)=>db.query("select public.review_manual_origin($1,$2,'核实官方平台社媒来询','2026-12-01') result",[id(n),flag]);
const create=name=>db.query("select public.register_official_inquiry(jsonb_build_object('company_name',$1::text))",[name]);
assert.equal(await count(),1);
await create('duplicate');assert.equal(await count(),1);
await create('new');assert.equal(await count(),2);
await change(2,true);assert.equal(await count(),3);
await change(1,false);assert.equal(await count(),2);
await assert.rejects(change(1,false));
await assert.rejects(change(4,true));
await db.exec("update profiles set role='sales'");
await assert.rejects(create('new'));await assert.rejects(change(2,false));
assert.equal((await db.query("select count(*) n from audit_logs where action='manual_origin_reviewed'")).rows[0].n,3);
await db.close();console.log('manual origin checks passed');
