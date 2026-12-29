import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dashboardChannelRows} from '../assets/official-inquiries.mjs';
import {buildActionCharts} from '../assets/dashboard-action-charts.mjs';

const migration=readFileSync(new URL('../supabase/migrations/20261229135000_dashboard_forward_count.sql',import.meta.url),'utf8');

test('dashboard totals, distribution, overdue and stage details omit communications',async()=>{
 const data=['a','b'].map(id=>({id,created_at:'2026-12-05',validity:'valid'}));
 const origins=new Map([['a','official'],['b','communication']]);
 const rows=await dashboardChannelRows(data,async()=>({data:data.map(({id})=>({id,origin:origins.get(id)}))}));
 assert.deepEqual(rows.map(r=>r.id),['a']);
 const model=buildActionCharts({inquiries:data,origins});
 assert.equal(model.distribution[0].unknown.length,0);
 for(const groups of [model.due,model.stagnation])assert.deepEqual(groups.flatMap(g=>g.items.map(r=>r.id)),['a']);
});

test('central audit evidence, precedence, private links, cross-batch visibility and precise project matching',
 {skip:!process.env.PGLITE_MODULE},async t=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE);
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`
 create schema private;
 create role anon;create role authenticated;create role service_role;create role crm_marketing_readonly;
 create table public.inquiries(id uuid primary key,source text default 'email',created_at timestamptz default now(),
  project_name text,contact_id uuid,company_id uuid,target_country text default 'DE',product_category text default 'door',
  quantity text default '40',validity text default 'valid',archived_at timestamptz,merged_into_id uuid,
  excluded_from_dashboard bool default false,visible bool default true,origin text default 'official');
 create function public.get_inquiry_channel_origins(target_ids uuid[]) returns table(id uuid,origin text)
 language plpgsql stable as $$begin
 if cardinality(target_ids)>200 then raise exception 'too many';end if;
 return query select i.id,i.origin from public.inquiries i where i.visible and i.id=any(target_ids);end$$;
 create table private.official_social_corrections(inquiry_id uuid,revoked_at timestamptz);
 create table public.audit_logs(entity_type text,entity_id uuid,actor_id uuid,action text,after_data jsonb,reason text);
 create table public.email_intake(id uuid,inquiry_id uuid,trashed_at timestamptz,triage_label text,auto_intent jsonb,
  triaged_at timestamptz,triaged_by uuid,processing_status text);
 create table private.central_forward_route_events(inquiry_id uuid,message_id uuid,outcome text,evidence jsonb);
 `);
 await db.exec(migration);
 const ids=Array.from({length:8},()=>randomUUID());
 const [mail,assigned,pending,invalid,noProof,mismatch,personal,manual]=ids;
 const get=async list=>new Map((await db.query('select * from public.get_dashboard_inquiry_origins($1::uuid[])',[list])).rows.map(r=>[r.id,r.origin]));
 for(const id of ids){
  const kind=id===assigned?'assignment_forward':'central_received';
  const outcome=id===assigned?'assigned':'validity_confirmed';
  const msg=randomUUID(),rule='central-forward-v2';
  await db.query('insert into public.inquiries(id,validity,origin) values ($1,$2,$3)',[id,id===pending?'pending':id===invalid?'invalid':'valid',id===personal?'personal':'official']);
  await db.query('insert into private.central_forward_route_events values ($1,$2,$3,$4)',[id,msg,outcome,{kind,actor:'mail_sync',rule}]);
  if(id!==noProof)await db.query("insert into audit_logs values ('inquiry',$1,null,'central_forward_route',$2,null)",[id,{rule,outcome,email_message_id:id===mismatch?randomUUID():msg,state:{validity:'valid'}}]);
 }
 await db.query("insert into private.mail_reporting_class(inquiry_id,kind) values ($1,'verify')",[manual]);
 await db.exec('set role crm_marketing_readonly');
 const result=await get(ids);
 assert.deepEqual(ids.map(id=>result.get(id)),['official','official','intake','intake','intake','intake','personal','communication']);
 await assert.rejects(db.query('select * from private.dashboard_inquiry_pairs'),/permission denied/);
 await assert.rejects(get(Array(201).fill(mail)),/too many/);
 await db.exec('reset role; set role anon');
 await assert.rejects(get([mail]),/permission denied/);
 await db.exec('reset role');
 const main=randomUUID();
 await db.query("insert into inquiries(id,source) values($1,'social_media')",[main]);
 await db.query('insert into private.official_social_corrections values($1,null)',[main]);
 await db.query("insert into private.dashboard_inquiry_pairs(duplicate_id,primary_id,reason) values($1,$2,'same confirmed request')",[mail,main]);
 assert.deepEqual([...(await get([mail]))],[[mail,'communication']]);
 assert.equal((await get([main,mail])).get(main),'official');
 await db.query('update inquiries set visible=false where id=$1',[main]);
 assert.equal((await get([mail])).get(mail),'official');
 await db.query('update inquiries set visible=true,archived_at=now() where id=$1',[main]);
 assert.equal((await get([mail])).get(mail),'official');
 await db.exec('update private.dashboard_inquiry_pairs set revoked_at=now()');
 const company=randomUUID();
 await db.query("update inquiries set company_id=$1,project_name='Warehouse North' where id in ($2,$3)",[company,assigned,mail]);
 await db.query("update inquiries set source='website',created_at=now()-interval '1 day',project_name='Warehouse   NORTH' where id=$1",[assigned]);
 assert.equal((await get([mail])).get(mail),'communication');
 assert.equal((await get([assigned])).get(assigned),'official');
 for(const change of ["quantity='50'","project_name='Warehouse South'","source='website'","created_at=now()+interval '9 days'","project_name=null"]){
  await db.exec('begin');
  await db.query('update inquiries set '+change+' where id=$1',[mail]);
  assert.equal((await get([mail])).get(mail),'official',change);
  await db.exec('rollback');
 }
 await db.query("insert into private.mail_reporting_class(inquiry_id,kind) values ($1,'new')",[mail]);
 assert.equal((await get([mail])).get(mail),'official');
});
