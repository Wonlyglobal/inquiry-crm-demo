import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.argv[2]||'@electric-sql/pglite');
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role; create schema private;
create table public.profiles(id uuid, role text);
create function private.sales_lead_actor() returns public.profiles language sql stable as $$
 select row('11111111-1111-4111-8111-111111111111'::uuid,current_setting('test.role'))::public.profiles
$$;
create table public.companies(id uuid primary key,name text);
create table public.inquiries(id uuid primary key,company_id uuid,title text,owner_id uuid,archived_at timestamptz,merged_into_id uuid,is_test_data boolean default false,data_environment text default 'production');
create table private.sales_leads(id uuid primary key,sales_id uuid,inquiry_id uuid,next_due_at timestamptz,company text,contact text,next_action text,next_done_at timestamptz);
create table public.follow_ups(id uuid primary key,inquiry_id uuid,author_id uuid,next_follow_up_at timestamptz,completed_at timestamptz);
set test.role='sales';
insert into public.inquiries(id,title,owner_id) values
 ('33333333-3333-4333-8333-333333333333','本人商机','11111111-1111-4111-8111-111111111111'),
 ('44444444-4444-4444-8444-444444444444','他人商机','22222222-2222-4222-8222-222222222222');
insert into private.sales_leads values
 (gen_random_uuid(),'11111111-1111-4111-8111-111111111111',null,'2026-11-30 16:00Z','月初',null,'联系','2026-12-01 01:00Z'),
 (gen_random_uuid(),'11111111-1111-4111-8111-111111111111',null,'2026-12-31 16:00Z','次月',null,null,null),
 (gen_random_uuid(),'22222222-2222-4222-8222-222222222222',null,'2026-12-02Z','他人线索',null,null,null),
 (gen_random_uuid(),'11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','2026-12-02Z','已转走',null,null,null),
 (gen_random_uuid(),'11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333','2026-12-03Z','本人转化',null,null,null);
insert into public.follow_ups values
 (gen_random_uuid(),'33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','2026-12-03Z',null),
 (gen_random_uuid(),'33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','2026-12-04Z',null),
 (gen_random_uuid(),'33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','2026-12-04Z',null);
`);
await db.exec(await readFile(new URL('../supabase/migrations/20261208180000_personal_calendar_month.sql',import.meta.url),'utf8'));
await db.exec('set role authenticated');
const result=(await db.query("select public.personal_calendar_month('2026-12-01') as data")).rows[0].data;
assert.deepEqual(result.items.map(row=>row.title),['月初','本人转化','本人商机']);
assert.equal(result.items[0].completed,true);
await assert.rejects(db.query("select public.personal_calendar_month('2026-12-02')"),/月份或分页/);
await db.exec("set test.role='owner'");
await assert.rejects(db.query("select public.personal_calendar_month('2026-12-01')"),/仅业务员/);
await db.exec('reset role; set role anon');
await assert.rejects(db.query("select public.personal_calendar_month('2026-12-01')"),/permission denied/);
await db.close();
console.log('Month boundaries, deduplication, completion and role isolation passed.');
