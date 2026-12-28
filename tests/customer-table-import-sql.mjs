import assert from 'node:assert/strict';import fs from 'node:fs';import crypto from 'node:crypto';
const {PGlite}=await import(process.argv[2]);const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role crm_marketing_readonly;create role service_role;create schema private;create schema auth;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb$$;
create table public.profiles(id uuid primary key,role text,full_name text default 'Synthetic User',active boolean default true,is_test_data boolean default false,data_environment text default 'production');
create table public.risk_user_controls(user_id uuid,sensitive_reveal_suspended boolean default false,download_suspended boolean default false,export_suspended boolean default false);
create table public.companies(id uuid primary key default gen_random_uuid(),name text,domain text,country text,created_by uuid,is_test_data boolean,data_environment text);
create table public.contacts(id uuid primary key default gen_random_uuid(),company_id uuid references public.companies(id),full_name text,email text,phone text,whatsapp text,created_by uuid,is_test_data boolean,data_environment text);
create table public.inquiries(id uuid primary key default gen_random_uuid(),inquiry_no bigint generated always as identity,company_id uuid,contact_id uuid,title text,source text,origin_channel text,source_detail text,original_message text,demand_summary text,product_category text,quantity text,target_country text,status text,validity text,owner_id uuid,created_by uuid,updated_by uuid,estimated_amount numeric,currency text,expected_close_date date,is_test_data boolean,data_environment text,last_change_reason text);
create table public.audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,reason text,before_data jsonb,after_data jsonb);
create function private.reject_risk_event_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table public.test_delivery(id uuid);
create function private.test_delivery() returns trigger language plpgsql as $$begin if current_setting('app.central_forward_route',true) is distinct from 'on' then insert into public.test_delivery values(new.id);end if;return new;end$$;
create trigger delivery after insert on public.inquiries for each row execute function private.test_delivery();
insert into public.profiles(id,role) values('00000000-0000-0000-0000-000000000001','owner'),('00000000-0000-0000-0000-000000000002','marketing'),('00000000-0000-0000-0000-000000000003','sales'),('00000000-0000-0000-0000-000000000004','marketing');`);
await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261208120000_delegated_customer_table_import.sql',import.meta.url),'utf8'));
await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261208130000_customer_import_read_timeout.sql',import.meta.url),'utf8'));
const actor=async n=>db.exec(`select set_config('test.uid','00000000-0000-0000-0000-00000000000${n}',false);select set_config('test.jwt','{"role":"crm_marketing_readonly","app_metadata":{"crm_read_only":true}}',false);`);
const row=(company='Synthetic Customer')=>({row_number:2,company,contact:'Example',country:'示例国家',source:'other',demand:'需求待确认',email:company.toLowerCase().replace(/[^a-z]/g,'')+'@example.test',raw:{公司名称:company}});
const preview=async rows=>(await db.query('select public.preview_customer_table_import($1::jsonb) p',[JSON.stringify(rows)])).rows[0].p;
const file=Buffer.from('synthetic fixture only');const sha=crypto.createHash('sha256').update(file).digest('hex');
const commit=async(rows,hash,opts={})=>(await db.query('select public.commit_customer_table_import($1::jsonb,$2,$3,$4,$5) r',[JSON.stringify(rows),opts.name||'synthetic.xlsx',opts.sha||sha,file.toString('base64'),hash])).rows[0].r;
// Prove cached matching is byte-for-byte equivalent to the previous planner.
const previous=fs.readFileSync(new URL('../supabase/migrations/20261208120000_delegated_customer_table_import.sql',import.meta.url),'utf8').split('create function private.plan_customer_table_import')[1].split('revoke all on function private.plan_customer_table_import')[0];
await db.exec('create function private.plan_customer_table_import_previous'+previous);
await db.exec(`begin;insert into public.companies(id,name,domain,data_environment,is_test_data) values('11111111-1111-1111-1111-111111111111',' Existing Co ','vendor.example','production',false),('11111111-1111-1111-1111-111111111112','Test Only','test.example','production',true),('11111111-1111-1111-1111-111111111113','Consumer Domain','gmail.com','production',false);insert into public.contacts(company_id,email,phone,whatsapp) values('11111111-1111-1111-1111-111111111111',' Contact@Example.test ','+86 123-456-7890','123 456 7891');`);
const matchCases=[{company:'existing co',email:''},{company:'Other',email:'buyer@vendor.example'},{company:'Other',email:'contact@example.test'},{company:'Other',email:'',phone:'+861234567890'},{company:'Other',email:'',whatsapp:'1234567891'},{company:'Other',email:'',phone:'123'},{company:'Test Only',email:'buyer@test.example'},{company:'Other',email:'buyer@gmail.com'},{company:'Repeat',email:''},{company:'Repeat',email:''}].map((x,i)=>({...row(),...x,company:x.company==='Other'?'Other '+i:x.company,row_number:i+2}));
const parity=(await db.query('select private.plan_customer_table_import($1::jsonb) updated,private.plan_customer_table_import_previous($1::jsonb) previous',[JSON.stringify(matchCases)])).rows[0];assert.deepEqual(parity.updated,parity.previous);assert.deepEqual(parity.updated.map(x=>x.status),['skip','skip','skip','skip','skip','new','new','new','new','skip']);await db.exec('rollback');
await actor(2);assert.equal((await db.query('select public.customer_table_import_workspace() w')).rows[0].w.can_import,false);await assert.rejects(preview([row()]));
await db.exec(`insert into private.customer_table_import_grants(profile_id,reason) values('00000000-0000-0000-0000-000000000002','用户明确批准独立客户导入')`);
assert.equal((await db.query('select public.customer_table_import_workspace() w')).rows[0].w.can_import,true);
await assert.rejects(preview([{...row(),owner_id:'00000000-0000-0000-0000-000000000002'}]));
let rows=[row(),row(),row('Second Synthetic')];let plan=await preview(rows);assert.deepEqual(plan.rows.map(x=>x.status),['new','skip','new']);
await assert.rejects(commit(rows,'stale'));await assert.rejects(commit(rows,plan.plan_hash,{sha:'0'.repeat(64)}));
const saved=await commit(rows,plan.plan_hash);assert.equal(saved.created_count,2);assert.equal(saved.skipped_count,1);assert.equal((await db.query('select count(*)::int n from public.test_delivery')).rows[0].n,0);
assert.ok((await db.query('select * from public.inquiries')).rows.every(i=>i.owner_id===null&&i.validity==='pending'&&i.status==='pending_assignment'));
assert.equal((await commit(rows,plan.plan_hash)).reused,true);assert.equal((await db.query('select count(*)::int n from public.inquiries')).rows[0].n,2);
assert.ok((await preview([row()])).rows.every(x=>x.status==='skip'));
const download=async(id,kind,index=null)=>(await db.query('select public.download_customer_table_import($1,$2,$3) d',[id,kind,index])).rows[0].d;
assert.equal(Buffer.from((await download(saved.batch_id,'original')).base64,'base64').toString(),file.toString());assert.equal((await download(saved.batch_id,'row',1)).rows.length,1);await download(saved.batch_id,'view');assert.equal((await db.query("select count(*)::int n from public.audit_logs where action='customer_table_import_viewed'")).rows[0].n,1);await assert.rejects(download(saved.batch_id,'row',0));
await actor(4);await db.exec(`insert into private.customer_table_import_grants(profile_id,reason) values('00000000-0000-0000-0000-000000000004','隔离测试独立授权检查')`);await assert.rejects(download(saved.batch_id,'original'));await actor(2);
await db.exec(`update private.customer_table_import_grants set active=false where profile_id=auth.uid()`);await assert.rejects(download(saved.batch_id,'results'));await assert.rejects(preview(rows));await db.exec(`update private.customer_table_import_grants set active=true where profile_id=auth.uid();insert into public.risk_user_controls(user_id,download_suspended) values(auth.uid(),true)`);await assert.rejects(download(saved.batch_id,'original'));await db.exec('delete from public.risk_user_controls');
// Real file shape: 1509 synthetic rows, no real customer data.
const large=Array.from({length:1509},(_,n)=>({...row('Synthetic '+n),row_number:n+2,email:''}));plan=await preview(large);const bulk=await commit(large,plan.plan_hash);assert.equal(bulk.created_count,1509);
assert.equal((await db.query('select public.customer_table_import_workspace() w')).rows[0].w.batches.length,2);assert.equal((await db.query('select public.customer_table_import_workspace(1) w')).rows[0].w.batches.length,1);
await assert.rejects(db.exec('delete from private.customer_table_import_batches'));
for(const role of ['anon','service_role'])assert.equal((await db.query(`select has_function_privilege('${role}','public.commit_customer_table_import(jsonb,text,text,text,text)','EXECUTE') p`)).rows[0].p,false);
assert.equal((await db.query("select has_function_privilege('crm_marketing_readonly','public.commit_customer_table_import(jsonb,text,text,text,text)','EXECUTE') p")).rows[0].p,true);
// If the audit insert fails, customer inserts and saved file must roll back together.
await db.exec(`create function private.fail_import_audit() returns trigger language plpgsql as $$begin if new.action='customer_table_imported' then raise exception 'audit failure';end if;return new;end$$;create trigger fail before insert on public.audit_logs for each row execute function private.fail_import_audit();`);
plan=await preview([row('Rollback Synthetic')]);await assert.rejects(commit([row('Rollback Synthetic')],plan.plan_hash));assert.equal((await db.query("select count(*)::int n from public.companies where name='Rollback Synthetic'")).rows[0].n,0);
// Integration fixture for delegated recycling, using the unchanged customer import workflow.
await db.exec(`alter table public.inquiries add column updated_at timestamptz default now(),add column archived_at timestamptz,add column archive_reason text,add column archived_by uuid,add column merged_into_id uuid,add column excluded_from_dashboard boolean;`);
await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261215122000_import_recycle.sql',import.meta.url),'utf8'));
const guard=fs.readFileSync(new URL('../supabase/migrations/20260921200000_unified_manager_scope.sql',import.meta.url),'utf8').match(/CREATE OR REPLACE FUNCTION private\.enforce_role_overlap_scope\(\)[\s\S]*?\$function\$;/)[0];
await db.exec(`alter table public.inquiries add column invalid_review_status text;
create function private.current_crm_role() returns text language sql as $$select role from public.profiles where id=auth.uid()$$;
create function private.crm_manager_covers_user(uuid,uuid) returns boolean language sql as $$select false$$;
${guard}
create trigger inquiries_role_overlap_scope before update on public.inquiries for each row execute function private.enforce_role_overlap_scope();`);
await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261215123000_import_recycle_guard.sql',import.meta.url),'utf8'));
const archive=(n,reason='同一工程误录两次，申请移入回收站')=>db.query('select public.archive_imported_opportunity(id,inquiry_no,updated_at,$2) from public.inquiries where inquiry_no=$1',[n,reason]);
const firstNum=(await db.query("select min(inquiry_no)::int n from public.inquiries")).rows[0].n;
await assert.rejects(archive(firstNum),/未授权/);
await actor(4);
await db.exec("update private.customer_table_import_grants set can_archive_imported=true where profile_id=auth.uid()");
assert.equal((await db.query('select public.customer_table_import_workspace() w')).rows[0].w.can_archive_imported,true);
await assert.rejects(archive(firstNum,'错'),/原因/);
const manualNo=(await db.query("insert into public.inquiries(title,data_environment) values('manual','production') returning inquiry_no")).rows[0].inquiry_no;
await assert.rejects(archive(manualNo),/原始导入凭证/);
await db.exec("update public.inquiries set owner_id='00000000-0000-0000-0000-000000000003' where inquiry_no="+firstNum);
await assert.rejects(db.query("update public.inquiries set title='changed' where inquiry_no=$1",[firstNum]),/已分配询盘/);
const checkedRow=(await db.query("select id,updated_at::text stamp from public.inquiries where inquiry_no=$1",[firstNum])).rows[0];
await db.exec('set role crm_marketing_readonly');
await db.query('select public.archive_imported_opportunity($1,$2,$3,$4)',[null,firstNum,null,'校验空目标不会写入数据']).then(()=>assert.fail(),err=>assert.match(err.message,/记录不可用/));
await db.query('select public.archive_imported_opportunity($1,$2,$3,$4)',[checkedRow.id,firstNum,checkedRow.stamp,'跨业务员误录归档核对验证']);
await db.exec('reset role');
await assert.rejects(archive(firstNum),/记录不可用/);
assert.equal((await db.query("select count(*)::int n from public.inquiries where archived_at is not null and archived_by=auth.uid() and owner_id is not null")).rows[0].n,1);
assert.equal((await db.query("select count(*)::int n from public.audit_logs where action='inquiry_archived' and after_data->>'import_batch_id' is not null")).rows[0].n,1);
await db.exec("update private.customer_table_import_grants set can_archive_imported=false where profile_id=auth.uid()");
await assert.rejects(archive(firstNum),/未授权/);
// Fill only proven, single-opportunity company placeholders, with immutable receipts.
await db.exec("alter table public.inquiries add column project_name text;alter table public.companies add column updated_at timestamptz default now()");
await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261215195000_partner_supplement.sql',import.meta.url),'utf8'));
await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261216200000_partner_auto_match.sql',import.meta.url),'utf8'));
const partnerPreview=async rows=>(await db.query("select public.import_project_partners($1) p",[JSON.stringify(rows)])).rows[0].p;
const partnerCommit=async(rows,hash)=>(await db.query("select public.import_project_partners($1,$2,'demo.xlsx',$3,$4) p",[JSON.stringify(rows),hash,sha,file.toString('base64')])).rows[0].p;
const ids=bulk.rows.slice(0,3).map(x=>String(x.inquiry_no));
await db.query("update public.inquiries set project_name='项目'||inquiry_no::text where inquiry_no::text=any($1)",[ids]);
await db.query("update public.companies set name='' where id in(select company_id from public.inquiries where inquiry_no::text=any($1))",[ids]);
const sample=(i,company='同一合作方')=>({no:ids[i],title:'项目'+ids[i],company,sheet:'示例',row_number:i+2});
const entries=[sample(0),{...sample(0),no:'#000'+ids[0],row_number:9},sample(1),sample(2),sample(2,'冲突方'),{...sample(0),no:'99999999'}];
const auto={...sample(0),no:''};
assert.equal((await partnerPreview([auto])).rows[0].inquiry_no,ids[0]);
assert.equal((await partnerPreview([{...auto,no:'invalid'}])).rows[0].bucket,'missing');
await db.query("update public.inquiries set project_name=$1,target_country='ZZ' where inquiry_no=$2",[auto.title,ids[1]]);
assert.equal((await partnerPreview([auto])).rows[0].bucket,'conflict');
assert.equal((await partnerPreview([{...auto,country:'ZZ'}])).rows[0].inquiry_no,ids[1]);
await db.query("update public.inquiries set project_name=$1 where inquiry_no=$2",[sample(1).title,ids[1]]);
entries[0]=auto;
const incoming=await partnerPreview(entries);
assert.deepEqual(incoming.rows.map(x=>x.bucket),['fill','skip','fill','conflict','conflict','missing']);
assert.equal((await partnerPreview([{...sample(0),title:'错项目'}])).rows[0].bucket,'conflict');
await assert.rejects(partnerPreview([{...sample(0),owner_id:'no'}]));
await assert.rejects(partnerCommit(entries,'stale'),/变化/);
await db.exec("create or replace function private.fail_import_audit() returns trigger language plpgsql as $$begin if new.action='customer_partners_supplemented' then raise exception 'audit failure';end if;return new;end$$");
await assert.rejects(partnerCommit(entries,incoming.plan_hash),/audit failure/);
assert.equal((await db.query("select count(*)::int n from public.companies where name='同一合作方'")).rows[0].n,0);
await db.exec("drop trigger fail on public.audit_logs");
const before=(await db.query("select * from public.inquiries order by inquiry_no")).rows;
await db.exec('set role crm_marketing_readonly');
const receipt=await partnerCommit(entries,incoming.plan_hash);
assert.equal(receipt.rows.filter(x=>x.status==='filled').length,2);
assert.equal((await partnerCommit(entries,incoming.plan_hash)).reused,true);
assert.equal((await partnerPreview(entries)).rows.filter(x=>x.status==='fill').length,0);
assert.equal((await partnerPreview([sample(0,'另一家')])).rows[0].bucket,'conflict');
assert.equal((await download(receipt.batch_id,'row',1)).rows[0].status,'filled');
assert.equal((await db.query('select public.customer_table_import_workspace() w')).rows[0].w.batches[0].partner_count,2);
await db.exec('reset role');
assert.deepEqual((await db.query("select * from public.inquiries order by inquiry_no")).rows,before);
assert.equal((await db.query("select count(*)::int n from public.audit_logs where action='imported_partner_filled'")).rows[0].n,2);
await db.query("insert into public.inquiries(company_id) select company_id from public.inquiries where inquiry_no=$1",[ids[2]]);
assert.match((await partnerPreview([sample(2)])).rows[0].reason,/关联/);
await actor(3);await assert.rejects(partnerPreview(entries));
await actor(1);await assert.rejects(download(receipt.batch_id,'view'));
console.log('Partner supplement: grouped collisions, shared company, stale plan, replay, immutable receipt and rollback passed');
console.log('Customer import SQL: 1509 synthetic rows, exact grant/revocation/read-only-role ACL, immutable history/file/row downloads, cross-user rejection, stale plan, duplicate reuse, no ownership or delivery, full audit rollback passed');

// A fresh export of both import modes must round-trip the 15 milestones.
const migration=name=>fs.readFileSync(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
await db.exec(migration('20261210180000_sales_customer_table_import'));
await db.exec(migration('20261112130000_company_export_summary_links'));
const snapshot=migration('20261112141000_company_export_lead_estimate');
await db.exec(snapshot.slice(snapshot.indexOf('CREATE OR REPLACE FUNCTION private.company_export_snapshot')));
await db.exec('alter table public.inquiries add column created_at timestamptz default now();alter table public.companies add column created_at timestamptz default now();alter table public.contacts add column created_at timestamptz default now()');
await db.exec(`create type public.inquiry_status as enum ('received','pending_assignment');
 alter table public.inquiries add column primary_source text,add column first_contact_due_at timestamptz;
 create table public.inquiry_marketing_touches(inquiry_id uuid,touch_at timestamptz,channel text,evidence_note text,is_primary boolean,created_by uuid);`);
await db.exec(migration('20260922190000_multichannel_customer_opportunity'));
await db.exec(migration('20260922203000_safe_customer_csv_import'));
await db.exec(migration('20261216110000_project_milestones'));
await db.exec('alter table public.inquiries add column if not exists external_owner_name text, add column if not exists updated_by uuid');
await db.exec(migration('20261216135500_customer_export_audit_fields'));
const importer=migration('20261210180000_sales_customer_table_import').match(/actor.id not in \('([0-9a-f-]+)'/)[1],target='00000000-0000-0000-0000-000000000003';
await db.exec(`insert into public.profiles(id,role) values('${importer}','marketing');
 insert into private.customer_table_import_grants(profile_id,reason) values('${importer}','模拟导入项目节点验证');
 select set_config('test.uid','${importer}',false);`);
const {milestones,projectNode}=await import('../assets/project-nodes.mjs');
const {companyExportXlsx}=await import('../assets/company-export-workbook.mjs');
const {prepareTableImport}=await import('../assets/customer-table-import.mjs');
const X=(await import('node:module')).createRequire(import.meta.url)('../assets/vendor/xlsx-0.20.3.full.min.js');
const wrong=[{...row('Invalid Node'),project_status:'received'}];
assert.equal((await preview(wrong)).rows[0].status,'error');
await assert.rejects(preview([{...row(),status:'won'}]));
await assert.rejects(preview([{...row(),project_type:'锅里'}]));
const delivery=async()=>(await db.query('select count(*)::int n from public.test_delivery')).rows[0].n;
const baseline=await delivery();
for(const sales of [false,true]){
 const samples=milestones.map((status,i)=>({...row('Milestone '+sales+' '+i),row_number:i+2,email:'',title:'工程'+i,project_status:status}));
 samples.push({...row('Classic '+sales),row_number:17,title:'旧版工程',email:''});
 const payload=JSON.stringify(samples);
 const plan=sales?(await db.query('select public.preview_sales_customer_import($1,$2) p',[payload,target])).rows[0].p:await preview(samples);
 assert.ok(plan.rows.every(x=>x.status==='new'),JSON.stringify(plan.rows.filter(x=>x.status!=='new').map(x=>x.reason)));
 const buf=Buffer.from('fixture '+sales);
 const args=[payload,'synthetic.xlsx',crypto.createHash('sha256').update(buf).digest('hex'),buf.toString('base64'),plan.plan_hash];
 const result=(await db.query(sales?'select public.commit_sales_customer_import($1,$2,$3,$4,$5,$6) p':'select public.commit_customer_table_import($1,$2,$3,$4,$5) p',sales?[...args,target]:args)).rows[0].p;
 assert.equal(result.created_count,16);
 const ids=result.rows.map(r=>r.inquiry_id);
 const records=(await db.query("select private.company_export_snapshot(array['opportunities','contacts','customers'],null,null) r")).rows[0].r;
 records.opportunities=records.opportunities.filter(x=>ids.includes(x.id));
 assert.equal(records.opportunities.length,16);
 for(const r of records.opportunities){
  assert.equal(r.status,sales?'received':'pending_assignment');assert.equal(r.owner_id,sales?target:null);
  assert.equal(r.validity,'pending');assert.equal(r.project_status,samples[ids.indexOf(r.id)].project_status??null);
 }
 records.customers=records.customers.filter(c=>records.opportunities.some(o=>c.id===o.company_id));
 records.contacts=records.contacts.filter(c=>records.opportunities.some(o=>c.id===o.contact_id));
 const book=X.read(companyExportXlsx({records,trace:'test'},'customer'),{type:'array'});
 const matrix=X.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,raw:false,defval:''});
 assert.equal(matrix.length,17);
 assert.equal(matrix[0].length,27);
 assert.deepEqual(matrix[0].slice(0,6),['商机编号','线索编号','记录类型','公司名称','合作方所在城市','工程 / 项目名称（商机标题）']);
 assert.deepEqual(matrix[0].slice(17,20),['项目状态','签约期限','项目负责人']);
 for(const [index,opportunity] of records.opportunities.entries()){
  const created=result.rows.find(r=>r.inquiry_id===opportunity.id);
  assert.ok(Number(created.inquiry_no)>0);
  assert.equal(matrix[index+1][0],'#'+String(created.inquiry_no).padStart(6,'0'));
  assert.equal(matrix[index+1][18],'');
 }
 for(const row of records.opportunities)assert.ok('修改人姓名' in row && !('updated_by' in row));
 const parsed=prepareTableImport(matrix);
 assert.deepEqual(parsed.errors,[]);
 for(const s of samples){
  const r=parsed.rows.find(x=>x.title===s.title);
  assert.equal(r.company,s.company);assert.equal(r.demand,s.demand);assert.equal(r.project_status,s.project_status);
  assert.equal(r.raw.类型,projectNode(s.project_status)?.type||'');
 }
}
assert.equal(await delivery(),baseline);
console.log('Ordinary and sales imports: all 15 nodes and classic blank, snapshots and XLSX verified, no extra delivery');
await actor(3);
const priorSelfStart=await delivery();
const selfImport=(status,filename='example.xlsx')=>db.query('select public.import_customer_opportunities($1,$2) r',[
 JSON.stringify([{...row('Example Project'),email:'',phone:'+123000001',project_status:status,title:'Self service project'}]),filename]);
assert.equal((await selfImport('已签合同')).rows[0].r.created_count,1);
assert.equal((await selfImport('未中标','example.csv')).rows[0].r.deduplicated_count,1);
await assert.rejects(selfImport('未中标','example.xlsm'));
assert.deepEqual((await db.query("select project_status from public.inquiries where title='Self service project'")).rows,[{project_status:'已签合同'}]);
const priorSelfInsertEvents=(await delivery())-priorSelfStart;
console.log('Self-service import: XLSX and CSV, no changes to duplicates');
// Exercise the real stage guard and create RPC in the same isolated database.
const stageGuard=migration('20260915120000_harden_outcome_approval_integrity').match(/create or replace function private\.enforce_inquiry_update_scope\(\)[\s\S]*?\n\$\$;/)[0];
await db.exec(`create domain public.crm_role as text;
 alter table public.inquiries add column invalid_reason text,
 add column invalid_requested_by uuid,add column invalid_requested_at timestamptz,add column invalid_request_reason text,
 add column won_amount numeric,add column won_currency text,add column won_exchange_rate numeric,add column won_at timestamptz,
 add column first_valid_contact_at timestamptz,add column lost_reason text;
`);
await db.exec(stageGuard);
await db.exec(`
 create trigger inquiries_enforce_update_scope before update on public.inquiries for each row execute function private.enforce_inquiry_update_scope();`);
const writer=async n=>{await actor(n);await db.exec("select set_config('test.jwt','{}',false)")};await writer(3);
await db.exec(migration('20261216120000_project_status_return'));
const createdNode=async node=>(await db.query(`select public.create_project_opportunity($1,'Return Example','Return',null,'+879992299',null,'China','outbound',null,'Project status input',notify_manager=>false) r`,[node])).rows[0].r;
const newNode=await createdNode('已送样');
assert.equal(newNode.deduplicated,false);
assert.equal((await createdNode('未中标')).deduplicated,true);
assert.equal((await db.query('select project_status from public.inquiries where id=$1',[newNode.inquiry_id])).rows[0].project_status,'已送样');
await writer(1);
await db.exec(`insert into public.inquiries(title,status,validity,owner_id,excluded_from_dashboard,is_test_data,data_environment)
 select 'Return '||i,'received','pending','${target}',false,false,'production' from generate_series(1,360) i;
 insert into private.project_status_returns(row_digest,inquiry_id,original_no,original_owner,original_title)
 select lpad(split_part(title,' ',2),64,'0'),id,inquiry_no,owner_id,title from public.inquiries where title ~ '^Return [0-9]+$'`);
const nodeRows=Array.from({length:360},(_,i)=>({line:i+2,digest:String(i+1).padStart(64,'0'),node:milestones[i%15]}));
const back=async (items,plan=null)=>(await db.query('select public.return_project_statuses($1,$2,$3) r',[JSON.stringify(items),'a'.repeat(64),plan])).rows[0].r;
const snap=async()=>(await db.query("select to_jsonb(i)-'project_status' body from public.inquiries i order by id")).rows;
const beforeNodes=await snap(),sent=await delivery();
const previewNodes=await back(nodeRows);
assert.equal(previewNodes.ready,360);assert.equal(previewNodes.updated,0);
assert.equal((await back([nodeRows[0],{...nodeRows[0],line:4}])).ready,0);
assert.equal((await back([{...nodeRows[0],digest:'c'.repeat(64)}])).ready,0);
await assert.rejects(back([{...nodeRows[0],owner_id:target}]));
await assert.rejects(back([{...nodeRows[0],node:'won'}]));
await assert.rejects(back(nodeRows,'old plan'));
await writer(3);
await assert.rejects(back(nodeRows));
await assert.rejects(db.exec("update public.inquiries set project_status='已送样',status='qualified' where title='Return 1'"));
await db.exec("update public.inquiries set project_status='已送样' where title='Return 1'");
await writer(1);
await assert.rejects(back(nodeRows,previewNodes.plan));
const ready=await back(nodeRows);
assert.equal(ready.ready,359);
assert.equal((await back(nodeRows,ready.plan)).updated,359);
assert.equal((await back(nodeRows)).ready,0);
assert.deepEqual(await snap(),beforeNodes);
assert.equal(await delivery(),sent);
assert.equal((await db.query("select count(*)::int n from public.audit_logs where action='project_status_returned'")).rows[0].n,359);
console.log('Project status creation, deduplication, stale preview, ownership, silent status-only return and replay passed');

// Only the separately authorised marketing importer may return statuses.
await db.exec(migration('20261216124000_delegated_project_status_return'));
const workspace37=async()=>(await db.query('select public.customer_table_import_workspace() w')).rows[0].w;
assert.equal((await workspace37()).can_return_project_status,true);
await db.exec(`insert into public.inquiries(title,status,validity,owner_id,excluded_from_dashboard,is_test_data,data_environment)
 select 'Delegated '||i,'received','pending','${target}',false,false,'production' from generate_series(1,360) i;
 insert into private.project_status_returns(row_digest,inquiry_id,original_no,original_owner,original_title)
 select 'b'||lpad(split_part(title,' ',2),63,'0'),id,inquiry_no,owner_id,title from public.inquiries where title ~ '^Delegated [0-9]+$'`);
const delegateRows=nodeRows.map(r=>({...r,digest:'b'+r.digest.slice(1)}));
const ownerPreview=await back(delegateRows);
assert.equal(ownerPreview.ready,360);
await actor(4);
await db.exec('update private.customer_table_import_grants set active=true,can_archive_imported=true where profile_id=auth.uid()');
assert.equal((await workspace37()).can_return_project_status,false);
await assert.rejects(back(delegateRows),/补填权限/);
await actor(2);
const delegateGrant=enabled=>db.query('update private.customer_table_import_grants set active=true,can_return_project_status=$1 where profile_id=auth.uid()',[enabled]);
await delegateGrant(true);
const protectedBefore=await snap(),notifications=await delivery();
await db.exec('set role crm_marketing_readonly');
assert.equal((await workspace37()).can_return_project_status,true);
const draft=await back(delegateRows);
assert.equal(draft.ready,360);assert.equal(draft.updated,0);
await assert.rejects(back(delegateRows,ownerPreview.plan));
await assert.rejects(db.exec("update public.inquiries set project_status='已送样' where title='Delegated 1'"));
await assert.rejects(db.query("select * from private.project_status_returns"));
await assert.rejects(db.query("select * from private.status_return_permits"));
await db.exec('reset role');
await delegateGrant(false);
await assert.rejects(back(delegateRows,draft.plan),/补填权限/);
await delegateGrant(true);
await db.exec('insert into public.risk_user_controls(user_id,export_suspended) values(auth.uid(),true)');
await assert.rejects(back(delegateRows),/风险/);
await db.exec('update public.risk_user_controls set export_suspended=false where user_id=auth.uid()');
await db.exec('set role crm_marketing_readonly');
const again=await back(delegateRows);
assert.equal((await back(delegateRows,again.plan)).updated,360);
assert.equal((await back(delegateRows)).ready,0);
await db.exec('reset role');
await assert.rejects(db.exec("update public.inquiries set project_status='已送样' where title='Return 2'"));
assert.equal((await db.query('select count(*)::int n from private.status_return_permits')).rows[0].n,0);
assert.deepEqual(await snap(),protectedBefore);
assert.equal(await delivery(),notifications);
assert.equal((await db.query("select count(*)::int n from public.audit_logs where action='project_status_returned' and actor_id=auth.uid()")).rows[0].n,360);
console.log('Delegated project return: isolated 360-row commit, audit, no mixed updates, risk and revocation gates passed');
// Only the exact designated importer and owners can supplement proven rows.
const designated='5636aeeb-5250-4eb8-b22a-b0d52f8c98b2';
await db.exec(`alter table public.contacts add column updated_at timestamptz;
 alter table public.companies add column city text;
 insert into public.profiles(id,role) values('${designated}','marketing');
 insert into private.customer_table_import_grants(profile_id,reason) values('${designated}','模拟专用商机补录授权');`);
await db.exec(migration('20261217113000_imported_opportunity_supplement'));
await db.exec(migration('20261217120000_supplement_business_fields'));
const supplement=async (items,hash=null)=>(await db.query("select public.supplement_imported_opportunities($1,$2,'demo.xlsx',$3,$4) p",
 [JSON.stringify(items),hash,sha,file.toString('base64')])).rows[0].p;
const ref=(await db.query("select inquiry_no::text no from public.inquiries where title='旧版工程' and owner_id=$1",[target])).rows[0];
const fill={no:'#'+ref.no,sheet:'测试',row_number:3,title:'旧版工程',company:'Classic true',city:'示例城市',contact:'Example',phone:'+123456789',email:'a@example.test',whatsapp:'1234567',quantity:'120',estimated_amount:'0',currency:'USD',project_status:'已中标'};
await assert.rejects(supplement([fill]),/未开通/);
await writer(1);
assert.equal((await supplement([fill])).rows[0].status,'fill');
await actor(3); await assert.rejects(supplement([fill]));
await actor(2);await db.exec("select set_config('test.uid','"+designated+"',false)");
assert.equal((await workspace37()).can_supplement_imported,true);
await assert.rejects(supplement([{...fill,owner_id:target}]));
const peek=async f=>(await supplement([f])).rows[0];
assert.equal((await peek({...fill,no:''})).bucket,'conflict');
assert.equal((await peek({...fill,no:'abc'})).status,'skip');
assert.equal((await peek({...fill,title:'不匹配'})).status,'skip');
assert.equal((await peek({...fill,company:'其他'})).status,'skip');
assert.equal((await peek({...fill,contact:'不同'})).changes.email,undefined);
assert.equal((await peek({...sample(2,''),city:'示例城市'})).changes.city,undefined);
const invalid=await peek({...fill,estimated_amount:'-1',phone:'123',email:'wrong',project_status:'未知状态'});
for(const key of ['estimated_amount','email','phone','project_status'])assert.ok(invalid.notes[key]);
assert.deepEqual((await supplement([fill,{...fill,city:'不同'}])).rows.map(r=>r.status),['skip','skip']);
const group=[fill,{...fill,sheet:'重复'}];
const firstFill=await supplement(group);
assert.deepEqual(firstFill.rows.map(r=>r.status),['fill','skip']);
assert.equal(firstFill.rows[0].internal,undefined);
assert.equal(firstFill.rows[0].changes.contact,undefined);
assert.equal(Object.keys(firstFill.rows[0].changes).length,8);
await assert.rejects(supplement([{...fill,city:'另一个'}],firstFill.plan_hash),/变化/);
await db.exec("update private.customer_table_import_grants set can_supplement_imported=false where profile_id=auth.uid()");
await assert.rejects(supplement(group,firstFill.plan_hash),/未开通/);
await db.exec("update private.customer_table_import_grants set can_supplement_imported=true where profile_id=auth.uid()");
await db.exec("create or replace function private.fail_import_audit() returns trigger language plpgsql as $$begin if new.action='customer_opportunities_supplemented' then raise exception 'audit failure';end if;return new;end$$");
await db.exec('create trigger fail before insert on public.audit_logs for each row execute function private.fail_import_audit()');
await assert.rejects(supplement(group,firstFill.plan_hash),/audit failure/);
await db.exec('drop trigger fail on public.audit_logs');
assert.equal((await supplement(group)).plan_hash,firstFill.plan_hash);
await db.exec('set role crm_marketing_readonly');
await assert.rejects(db.exec('select * from private.import_fill_permits'));
const finished=await supplement(group,firstFill.plan_hash);
assert.equal(finished.rows[0].status,'filled');
assert.equal((await supplement(group,firstFill.plan_hash)).reused,true);
assert.equal((await peek({...fill,estimated_amount:'300',quantity:'500'})).status,'skip');
await db.exec('reset role');
const updated=(await db.query('select i.*,c.city,t.email,t.phone,t.whatsapp from public.inquiries i join public.companies c on i.company_id=c.id join public.contacts t on i.contact_id=t.id where inquiry_no=$1',[ref.no])).rows[0];
for(const k of ['city','email','phone','whatsapp','quantity','project_status','currency'])assert.equal(updated[k],fill[k]);
assert.equal(Number(updated.estimated_amount),0);
assert.equal(updated.owner_id,target);assert.equal(updated.status,'received');assert.equal(updated.validity,'pending');
await assert.rejects(db.query("update public.inquiries set quantity='999' where inquiry_no=$1",[ref.no]));
assert.equal((await db.query('select count(*)::int n from private.import_fill_permits')).rows[0].n,0);
assert.equal((await db.query("select count(*)::int n from public.audit_logs where action='imported_opportunity_supplemented'")).rows[0].n,1);
console.log('Multi-field supplement: exact grant, assigned records, audit rollback, stale and duplicate, controls and replay passed');
// Missing contact, shared companies, stale previews, preserved legacy statuses and zero amounts.
await db.exec("insert into public.risk_user_controls(user_id,sensitive_reveal_suspended) values(auth.uid(),true)");
await assert.rejects(supplement([fill]),/风险/);
await db.exec("delete from public.risk_user_controls where user_id=auth.uid()");
const extra={...sample(0,''),no:'',country:'示例国家',estimated_amount:'18.75',currency:'USD',project_status:'已发货',quantity:'30套',city:'杭州'};
await writer(1);
await db.query("update public.inquiries set demand_summary='【类型：锅里；项目状态：已送样】',currency='CNY',estimated_amount=0 where inquiry_no=$1",[ids[0]]);
const keep=await peek(extra);
assert.equal(keep.inquiry_no,ids[0]);
assert.deepEqual(keep.changes,{city:'杭州',quantity:'30套'});
assert.match(keep.notes.project_status,/原表/);
const stale=await supplement([extra]);
await db.query("update public.inquiries set quantity='0' where inquiry_no=$1",[ids[0]]);
await assert.rejects(supplement([extra],stale.plan_hash),/变化/);
assert.deepEqual((await peek(extra)).changes,{city:'杭州'});
const shared=await peek({...sample(2,''),city:'上海',quantity:'23'});
assert.deepEqual(shared.changes,{quantity:'23'});
assert.match(shared.notes.city,/共享/);
const noEvidence=(await db.query("select inquiry_no::text no,title from public.inquiries where title='Return 1'")).rows[0];
assert.equal((await peek({...extra,...noEvidence})).status,'skip');
// Start with a proven imported row without a contact link and no unlinked contacts.
const cleanNum=bulk.rows[5].inquiry_no;
await db.query("update public.inquiries set contact_id=null,project_name='联系测试' where inquiry_no=$1",[cleanNum]);
await db.query("delete from public.contacts where company_id=(select company_id from public.inquiries where inquiry_no=$1)",[cleanNum]);
await db.query("update public.companies set name='' where id=(select company_id from public.inquiries where inquiry_no=$1)",[cleanNum]);
await actor(2);await db.exec("select set_config('test.uid','"+designated+"',false)");
const addContact={...sample(0,'仅示例'),no:String(cleanNum),title:'联系测试',email:'contact@example.test',contact:'模拟联系人',city:'北京'};
const addPlan=await supplement([addContact]);
assert.equal(addPlan.rows[0].changes.company,'仅示例');
assert.equal((await supplement([addContact],addPlan.plan_hash)).rows[0].status,'filled');
const linked=(await db.query("select c.name,c.city,t.full_name,t.email from public.inquiries i join public.companies c on c.id=i.company_id join public.contacts t on t.id=i.contact_id where inquiry_no=$1",[cleanNum])).rows[0];
assert.deepEqual(linked,{name:'仅示例',city:'北京',full_name:'模拟联系人',email:'contact@example.test'});
assert.equal((await peek(addContact)).status,'skip');
assert.equal(await delivery(),notifications);
console.log('Supplement preservation, shared archives, new contact and revoked risk passed');

// Exercise the same authorized, evidence-bound planner with both contact paths.
const expandedPayload=prepareTableImport([
 ['公司名称','项目名称','国家/地区','来源渠道','需求摘要','联系人'],
 ['补录示例甲','业务字段测试甲','中国','','',''],
 ['补录示例乙','业务字段测试乙','中国','其他','需求待确认','测试联系人'],
 ['补录示例丙','业务字段测试丙','中国','未映射渠道','已确认的需求','测试联系人']
]).rows;
const initialPlan=await preview(expandedPayload);
assert.ok(initialPlan.rows.every(r=>r.status==='new'));
const expandedCreated=await commit(expandedPayload,initialPlan.plan_hash);
const inputFields={product_category:'装甲门',source:'exhibition',source_detail:'展会一\n展位二',
 demand_summary:'方案一\n方案二',expected_close_date:'2028-02-29'};
const supplementRows=expandedCreated.rows.map((r,i)=>({
 sheet:'核对',no:String(r.inquiry_no),row_number:i+2,title:expandedPayload[i].title,company:expandedPayload[i].company,...inputFields
}));
Object.assign(supplementRows[0],{contact:'新增联系人',phone:'+1234567890'});
const firstBusiness=await supplement(supplementRows);
assert.deepEqual(firstBusiness.rows[0].changes,{...inputFields,contact:'新增联系人',phone:'+1234567890'});
for(const r of firstBusiness.rows.slice(1)){
 assert.deepEqual(r.changes,{product_category:'装甲门',expected_close_date:'2028-02-29'});
 assert.ok(r.notes.source&&r.notes.demand_summary&&r.notes.source_detail);
}
for(const k of ['origin_channel','original_message','owner_id','primary_source','status','validity','raw']){
 await assert.rejects(supplement([{...supplementRows[0],[k]:'bad'}]),/字段/);
}
const badFields=await peek({...supplementRows[0],source:'not-a-code',expected_close_date:'2027-02-29',demand_summary:'【类型：田里；项目状态：立项/设计】',product_category:'=bad'});
for(const k of Object.keys(inputFields))assert.ok(badFields.notes[k],k);
await assert.rejects(supplement([{...supplementRows[0],demand_summary:'a'.repeat(10001)}]),/字段/);
const multiPlan=await supplement(supplementRows);
await db.exec('set role crm_marketing_readonly');
assert.ok((await supplement(supplementRows,multiPlan.plan_hash)).rows.every(r=>r.status==='filled'));
assert.equal((await supplement(supplementRows,multiPlan.plan_hash)).reused,true);
assert.ok((await supplement(supplementRows)).rows.every(r=>r.status==='skip'));
await db.exec('reset role');
const got=(await db.query("select source,origin_channel,product_category,expected_close_date::text,source_detail,demand_summary,original_message,status,validity from public.inquiries where inquiry_no=$1",[supplementRows[0].no])).rows[0];
assert.deepEqual(got,{...inputFields,origin_channel:'exhibition',original_message:'需求待确认',status:'pending_assignment',validity:'pending'});
const keepSource=(await db.query("select source,origin_channel,demand_summary from public.inquiries where inquiry_no=$1",[supplementRows[1].no])).rows[0];
assert.deepEqual(keepSource,{source:'other',origin_channel:'other',demand_summary:'需求待确认'});
assert.equal((await db.query('select count(*)::int n from private.import_fill_permits')).rows[0].n,0);
assert.equal(await delivery(),notifications);
console.log('Business fields: original receipt defaults, explicit values, multiline text, invalid dates, protected fields, delegated write and replay passed');
const exported=(await db.query("select private.company_export_snapshot(array['opportunities','contacts','customers'],null,null) r")).rows[0].r;
exported.opportunities=exported.opportunities.filter(i=>i.id===expandedCreated.rows[0].inquiry_id);
exported.customers=exported.customers.filter(c=>c.id===exported.opportunities[0].company_id);
exported.contacts=exported.contacts.filter(c=>c.id===exported.opportunities[0].contact_id);
const filledBook=X.read(companyExportXlsx({records:exported,trace:'synthetic'},'customer'),{type:'array'});
const filledMatrix=X.utils.sheet_to_json(filledBook.Sheets[filledBook.SheetNames[0]],{header:1,raw:false,defval:''});
const {partnerRows}=await import('../assets/partner-import.mjs');
const roundTrip=partnerRows(filledMatrix,'示例',undefined,true);
assert.equal(roundTrip.length,1);
for(const [k,v] of Object.entries(inputFields))assert.equal(roundTrip[0][k],v,k);
assert.equal((await peek(roundTrip[0])).status,'skip');
console.log('Fresh 27-column export and re-import of all five additional fields passed');
{
 await db.exec(migration('20261217140000_customer_import_project_owners'));
 const idB='00000000-0000-0000-0000-000000000012',idC='00000000-0000-0000-0000-000000000013';
 await db.exec(`update public.profiles set full_name='甲' where id='${target}';
 insert into public.profiles(id,role,full_name,active) values
 ('${idB}','sales','乙',true),('${idC}','sales','甲',true),('00000000-0000-0000-0000-000000000014','sales','停用',false);`);
 const rows=['甲',' 乙 ','','停用','未知','乙'].map((project_owner,i)=>({...row('Owner Test '+(i===5?0:i)),row_number:i+2,email:'',project_status:'已中标',project_owner}));
 const check=async(a,person=null)=>(await db.query('select public.preview_sales_customer_import($1,$2) p',[JSON.stringify(a),person])).rows[0].p;
 const save=async(a,h,person=null)=>(await db.query('select public.commit_sales_customer_import($1,$2,$3,$4,$5,$6) p',[JSON.stringify(a),'owners.xlsx',sha,file.toString('base64'),h,person])).rows[0].p;
 await actor(2);
 await assert.rejects(check(rows),/按业务员/);
 await db.exec("select set_config('test.uid','"+importer+"',false)");
 await assert.rejects(check([row()]),/项目负责人/);
 await assert.rejects(check([{...rows[0],owner_id:idB}]),/不支持/);
 await assert.rejects(check(rows,target),/不支持/);
 const bad=await check(rows);
 assert.deepEqual(bad.rows.map(e=>e.status),['error','new','error','error','error','skip']);
 assert.match(bad.rows[0].reason,/重名/);
 assert.equal(bad.rows[1].owner_id,idB);
 assert.equal((await check([{...rows[0],owner_choice:importer}])).rows[0].status,'error');
 await assert.rejects(save(rows,bad.plan_hash),/错误行/);
 const corrected=rows.map((r,i)=>bad.rows[i].owner_error?{...r,owner_choice:i===0?idC:target}:r);
 const ok=await check(corrected);
 assert.deepEqual(ok.rows.map(e=>e.owner_id),[idC,idB,target,target,target,null]);
 await assert.rejects(save(corrected.map((r,i)=>i?r:{...r,owner_choice:target}),ok.plan_hash),/变化/);
 await db.exec("update public.profiles set active=false where id='"+idB+"'");
 await assert.rejects(save(corrected,ok.plan_hash),/变化/);
 assert.equal((await db.query("select count(*)::int n from public.companies where name like 'Owner Test %'")).rows[0].n,0);
 await db.exec("update public.profiles set active=true where id='"+idB+"'");
 const receipt=await save(corrected,ok.plan_hash);
 assert.equal(receipt.created_count,5);
 assert.equal(receipt.skipped_count,1);
 assert.equal((await save(corrected,ok.plan_hash)).reused,true);
 for(const r of receipt.rows.slice(0,5)){
  const saved=(await db.query("select i.owner_id,i.project_status,a.after_data->>'owner_id' audited from public.inquiries i join public.audit_logs a on a.entity_id=i.id where i.id=$1 and a.action='multichannel_customer_opportunity_created'",[r.inquiry_id])).rows[0];
  assert.deepEqual(saved,{owner_id:r.owner_id,audited:r.owner_id,project_status:'已中标'});
 }
 const legacy=[row('Single Owner Test')];
 assert.equal((await save(legacy,(await check(legacy,target)).plan_hash,target)).rows[0].owner_id,target);
 assert.equal(await delivery(),notifications);
 console.log('Owner matching: authorization, collisions, invalid and manual choices, replay, audit, atomicity and legacy target passed');
}

{
 await db.exec(migration('20261217150000_customer_signing_terms'));
 await db.exec(migration('20261228103000_review_workflows'));
 const terms=['3个月','6个月','9个月','1年','2年'];
 const samples=terms.map((signing_term,i)=>({...row('Term '+i),row_number:i+2,email:'',project_status:'分包中标',signing_term}));
 const testRow=items=>JSON.stringify(items);
 assert.equal((await preview([{...samples[0],signing_term:'99年'}])).rows[0].status,'error');
 const batch=await commit(samples,(await preview(samples)).plan_hash);
 assert.equal(batch.created_count,5);
 const ids=batch.rows.map(r=>r.inquiry_id);
 const named=[{...row('Assigned term'),email:'',project_owner:'乙',signing_term:'9个月'}];
 const namedPlan=(await db.query('select public.preview_sales_customer_import($1,null) p',[testRow(named)])).rows[0].p;
 const assigned=(await db.query('select public.commit_sales_customer_import($1,$2,$3,$4,$5,null) r',[testRow(named),'signed.xlsx',sha,file.toString('base64'),namedPlan.plan_hash])).rows[0].r;
 assert.equal(assigned.created_count,1);
 assert.equal((await db.query('select signing_term from public.inquiries where id=$1',[assigned.rows[0].inquiry_id])).rows[0].signing_term,'9个月');
 await actor(3);
 assert.equal(await delivery(),notifications);
 const self=term=>db.query("select public.import_customer_opportunities($1,'self.xlsx') r",[testRow([{...row('Term Self'),email:'',phone:'+1230087781',title:'New Term Test',project_status:'已签合同',signing_term:term}])]);
 assert.equal((await self('1年')).rows[0].r.created_count,1);
 assert.equal((await self('2年')).rows[0].r.deduplicated_count,1);
 assert.deepEqual((await db.query("select signing_term,project_status from public.inquiries where title='New Term Test'")).rows,[{signing_term:'1年',project_status:'已签合同'}]);
 await actor(2);await db.exec("select set_config('test.uid','"+designated+"',false)");
 const addition={...fill,signing_term:'9个月'};
 const invalid=await peek({...addition,signing_term:'9年'});
 assert.match(invalid.notes.signing_term,/签约期限/);
 const conflict=await peek({...addition,company:'不同合作方'});
 assert.equal(conflict.bucket,'conflict');
 assert.deepEqual(conflict.changes,{});
 const p=await supplement([addition]);
 assert.equal(p.rows[0].before,undefined);
 assert.equal(p.rows[0].changes.signing_term,'9个月',JSON.stringify(p.rows[0]));
 await assert.rejects(supplement([{...addition,signing_term:'1年'}],p.plan_hash));
 const result=await supplement([addition],p.plan_hash);
 assert.equal(result.rows[0].status,'filled');
 assert.match((await peek({...addition,signing_term:'2年'})).notes.signing_term,/保留/);
 const snap=(await db.query("select private.company_export_snapshot(array['opportunities','contacts','customers'],null,null) r")).rows[0].r;
 snap.opportunities=snap.opportunities.filter(item=>ids.includes(item.id)||String(item.inquiry_no)===ref.no);
 assert.equal(snap.opportunities.length,6);
 snap.customers=snap.customers.filter(c=>snap.opportunities.some(i=>i.company_id===c.id));
 snap.contacts=snap.contacts.filter(c=>snap.opportunities.some(i=>i.contact_id===c.id));
 const workbook=X.read(companyExportXlsx({records:snap,trace:'fixture'},'customer'),{type:'array'});
 const matrix=X.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1,defval:'',raw:false});
 assert.equal(matrix[0].length,27);
 for(const [n,item] of batch.rows.entries()){
  const r=matrix.find(line=>line[0]==='#'+String(item.inquiry_no).padStart(6,'0'));
  assert.deepEqual(r.slice(16,19),['田里','分包中标',terms[n]]);
 }
 assert.equal(matrix.find(line=>line[0]==='#'+ref.no.padStart(6,'0'))[18],'9个月');
 // The test trigger observes every self-service INSERT, including before this migration.
 assert.equal((await delivery())-notifications,priorSelfInsertEvents);
 console.log('Signing term: five choices, creation, sales, self, duplicate, protected fill, original receipt, snapshot, XLSX round trip passed');
}

// Opportunity forms must use the same data as the 27-column workbook.
{
 await db.exec(`alter table public.inquiries add column if not exists assigned_at timestamptz,
 add column if not exists next_follow_up_at timestamptz;
 create table public.follow_ups(id uuid primary key default gen_random_uuid(),inquiry_id uuid,author_id uuid,method text,
 content text,customer_feedback text,next_follow_up_at timestamptz,is_first_valid_contact boolean,is_task boolean,priority text,remind_at timestamptz);`);
 await db.exec(migration('20260921200000_unified_manager_scope').match(/CREATE OR REPLACE FUNCTION public\.record_inquiry_followup_v2\([\s\S]*?\$function\$;/)[0]);
 await db.exec(migration('20261217160000_opportunity_term_editor'));
 const roles=await db.query(`select proname,prosecdef,has_function_privilege('authenticated',oid,'execute') ok
 from pg_proc where proname in ('record_followup_with_term','create_project_with_term')
 and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('crm_marketing_readonly',oid,'execute') order by proname`);
 assert.deepEqual(roles.rows,[{proname:'create_project_with_term',prosecdef:true,ok:true},{proname:'record_followup_with_term',prosecdef:false,ok:true}]);
 await writer(3);
 const create=async(term,node=null)=>(await db.query(`select public.create_project_with_term($1,$2,'Term only account','Term',null,'+879996677',null,'China','outbound',null,'Term only manual test',notify_manager=>false) r`,[term,node])).rows[0].r;
 await assert.rejects(create('12周'));
 const first=await create('3个月');
 assert.equal(first.deduplicated,false);
 assert.equal((await create('1年','已中标')).deduplicated,true);
 const id=first.inquiry_id;
 const read=async()=>(await db.query('select project_status,signing_term,expected_close_date from public.inquiries where id=$1',[id])).rows[0];
 assert.deepEqual(await read(),{project_status:null,signing_term:'3个月',expected_close_date:null});
 const follow=(old,term,note='同步期限')=>db.query(`select public.record_followup_with_term($1,$2,$3,'email',$4,null,now()+interval '1 day',false,'normal',null) id`,[id,old,term,note]);
 await assert.rejects(follow('3个月','9个月',''),/跟进内容/);
 await assert.rejects(follow(null,'9个月'),/已变化/);
 assert.equal((await read()).signing_term,'3个月');
 await writer(1);
 await db.exec("insert into public.profiles(id,role) values('00000000-0000-0000-0000-000000000099','sales') on conflict do nothing");
 await writer(99);
 await assert.rejects(follow('3个月','2年'));
 await assert.rejects(db.query("update public.inquiries set signing_term='2年' where id=$1",[id]));
 await writer(3);
 await follow('3个月','6个月');
 assert.equal((await read()).signing_term,'6个月');
 assert.equal((await db.query('select count(*)::int n from public.follow_ups where inquiry_id=$1',[id])).rows[0].n,1);
 await db.query("update public.inquiries set signing_term='9个月',project_status='已送样' where id=$1",[id]);
 assert.deepEqual(await read(),{project_status:'已送样',signing_term:'9个月',expected_close_date:null});
 await db.query("update public.inquiries set signing_term=null where id=$1",[id]);
 assert.equal((await read()).signing_term,null);
 await assert.rejects(db.query("update public.inquiries set signing_term='1年',status='won' where id=$1",[id]));
 await db.query("update public.inquiries set signing_term='1年' where id=$1",[id]);
 await writer(1);
 const snapshot=(await db.query("select private.company_export_snapshot(array['opportunities','customers','contacts'],null,null) r")).rows[0].r;
 const item=snapshot.opportunities.find(i=>i.id===id);
 assert.equal(item.signing_term,'1年');
 console.log('Form term: creation, duplicate, ACL, changes, stale and invalid follow-up rollback, clearing and export passed');
}

// The correction permit is narrower than a direct update, even for the named importer.
{
 await db.exec(`alter table public.inquiries add column score integer default 90,
  add column grade text generated always as (case when score>=80 then 'A' else 'B' end) stored;`);
 await db.exec(migration('20261218111000_correct_opportunity_estimate'));
 const user=async n=>{await writer(n);await db.exec(`select set_config('test.jwt','{"role":"authenticated"}',false)`)};
 const delegate=async()=>{await actor(2);await db.query("select set_config('test.uid',$1,false)",[designated])};
 await user(3);
 const sample=async (state='received',review=null,amount=80)=>(await db.query(`insert into public.inquiries
 (title,owner_id,estimated_amount,currency,status,validity,invalid_review_status,is_test_data,data_environment)
 values('Synthetic',auth.uid(),$1,'CNY',$2,'pending',$3,false,'production') returning id`,[amount,state,review])).rows[0].id;
 const read=async id=>(await db.query('select *,updated_at::text stamp from public.inquiries where id=$1',[id])).rows[0];
 const save=(i,v='135.50',code='USD',why='客户调整了采购数量')=>db.query(
  'select public.correct_inquiry_estimate($1,$2,$3,$4,$5,$6,$7) r',[i.id,i.stamp,i.estimated_amount,i.currency,v,code,why]);
 const check=async id=>(await db.query('select public.can_correct_imported_estimate($1) ok',[id])).rows[0].ok;
 const id=await sample(), original=await read(id);
 for(const values of [['-1'],['3.123'],['NaN'],['0','US'],['80','CNY'],['4','USD','   '],['4','USD','　']])await assert.rejects(save(original,...values));
 for(const args of [['won'],['lost'],['received','pending'],['received',null,null]])await assert.rejects(save(await read(await sample(...args))));
 await actor(3);await assert.rejects(save(original));
 await user(99);await assert.rejects(save(original));
 await actor(4);await assert.rejects(save(original));
 await delegate();assert.equal(await check(id),false);await assert.rejects(save(original));
 await user(3);
 await assert.rejects(db.query('update public.inquiries set estimated_amount=900 where id=$1',[id]));
 await db.exec('set role authenticated');
 assert.equal((await save(original)).rows[0].r.estimated_amount,'135.50');
 await db.exec('reset role');
 const after=await read(id);
 assert.equal(after.currency,'USD');
 for(const key of ['status','validity','owner_id','won_amount','won_currency','project_status','score','grade'])assert.equal(after[key],original[key]);
 const audit=(await db.query("select * from public.audit_logs where entity_id=$1 and action='inquiry_estimate_corrected'",[id])).rows;
 assert.equal(audit.length,1);assert.equal(audit[0].actor_id,original.owner_id);
 assert.equal(audit[0].reason,'客户调整了采购数量');
 assert.deepEqual(audit[0].before_data,{estimated_amount:80,currency:'CNY'});
 assert.deepEqual(audit[0].after_data,{estimated_amount:135.5,currency:'USD'});
 await assert.rejects(save(original,'40'));
 await assert.rejects(save({...after,stamp:'2020-01-01'},'40'));
 await user(1);await save(after,'500','CNY');
 await delegate();
 const imported=await read((await db.query('select id from public.inquiries where inquiry_no=$1',[ref.no])).rows[0].id);
 assert.equal(await check(imported.id),true);
 await db.exec('set role crm_marketing_readonly');
 await save(imported,'42','GBP');
 await db.exec('reset role');
 const corrected=await read(imported.id);
 assert.equal(corrected.updated_by,designated);
 await db.exec('update private.customer_table_import_grants set can_supplement_imported=false where profile_id=auth.uid()');
 assert.equal(await check(imported.id),false);await assert.rejects(save(corrected));
 await user(1);
 await db.exec(`create or replace function private.fail_import_audit() returns trigger language plpgsql as $$begin
 if new.action='inquiry_estimate_corrected' then raise exception 'audit failure';end if;return new;end$$;
 create trigger fail before insert on public.audit_logs for each row execute function private.fail_import_audit();`);
 await assert.rejects(save(corrected),/audit failure/);
 assert.deepEqual(await read(imported.id),corrected);
 assert.equal((await db.query('select * from private.estimate_correction_permits')).rows.length,0);
 console.log('Estimate correction permissions, evidence, stale writes, isolated delta and audit rollback passed');
}
{
 await writer(1);
 const before=await peek({...fill,signing_term:'2年'});
 assert.equal(before.before.signing_term,'9个月');
 assert.ok(!('email' in before.before)&&!('contact' in before.before));
 assert.equal((await peek({...fill,title:'incorrect'})).before,undefined);
 await db.exec(`alter table public.inquiries add column if not exists quoted_at timestamptz;
 alter table public.follow_ups add column if not exists source text;
 create table public.quotation_versions(inquiry_id uuid);
 create table public.email_messages(inquiry_id uuid);
 create table public.mail_outbox(inquiry_id uuid,sender_user_id uuid,delivery_mode text,status text);
 create table public.mailbox_connections(user_id uuid,status text);
 create table public.email_reply_reminders(owner_id uuid,status text);
 create table private.sales_leads(sales_id uuid,inquiry_id uuid);
 create table auth.sessions(user_id uuid);
 create table auth.users(id uuid,banned_until timestamptz);
 alter table public.inquiries add column if not exists public_pool_entered_at timestamptz,add column if not exists retained_until timestamptz;
 create table public.inquiry_assignment_history(inquiry_id uuid,previous_owner_id uuid,new_owner_id uuid,assigned_by uuid,reason text,stage_at_assignment text,is_reassignment boolean,assigned_at timestamptz);
 create table public.notifications(recipient_id uuid,inquiry_id uuid,type text,title text,body text);
 create table public.email_intake(id uuid,inquiry_id uuid);
 create table public.integration_events(inquiry_id uuid,email_intake_id uuid,event_type text,recipient_profile_id uuid,payload jsonb);
 create function private.assert_crm_manager_inquiry(uuid) returns void language plpgsql as $$begin
  if private.current_crm_role() is distinct from 'owner' then raise exception 'owner only';end if;
 end$$;`);
 // The fixture stores status as text. Use matching casts for the original assignment service.
 await db.exec(migration('20260921200000_unified_manager_scope')
  .match(/CREATE OR REPLACE FUNCTION public\.assign_inquiry_to_sales\([\s\S]*?\$function\$;/)[0]
  .replaceAll('::public.inquiry_status','::text'));
 const fixture=(await db.query(`select b.id batch,i.id,i.updated_at,b.actor_id from private.customer_table_import_batches b
  cross join lateral jsonb_array_elements(b.result_rows) x join public.inquiries i on i.id::text=x->>'inquiry_id'
  where i.inquiry_no=$1 and x->>'status'='created' limit 1`,[ref.no])).rows[0];
 const impact=async()=> (await db.query('select public.review_import_impact($1) r',[fixture.batch])).rows[0].r;
 const review=async()=> (await db.query('select public.review_disabled_member($1) r',[target])).rows[0].r;
 await assert.rejects(review());
 await db.query("update public.profiles set active=false where id=$1",[target]);
 await db.query('insert into auth.sessions values($1)',[target]);
 await db.query("insert into public.mail_outbox values(null,$1,'scheduled','pending')",[target]);
 await db.query("insert into public.email_reply_reminders values($1,'open')",[target]);
 await db.query('insert into public.quotation_versions values($1)',[fixture.id]);
 await db.query('select set_config($1,$2,false)',['test.uid',fixture.actor_id]);
 await db.query('update private.customer_table_import_grants set active=true,can_archive_imported=true where profile_id=$1',[fixture.actor_id]);
 const reviewed=await impact();
 assert.equal(reviewed.find(r=>r.number===ref.no)?.state,'quote');
 assert.equal((await db.query("select count(*)::int n from public.audit_logs where action='import_impact_checked' and entity_type='customer_import'")).rows[0].n,1);
 await writer(3);await assert.rejects(impact());await assert.rejects(review());
 await writer(1);
 const next='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 await db.query("insert into public.profiles(id,role) values($1,'sales')",[next]);
 const info=await review();
 assert.equal(info.sessions,true);assert.equal(info.scheduled,1);assert.equal(info.pending,1);
 assert.ok(!JSON.stringify(info).includes('example.test'));
 const task=info.items.find(x=>x.id===fixture.id);
 assert.ok(task);
 const move=stamp=>db.query('select public.confirm_member_handover($1,$2,$3,$4,$5) id',[target,fixture.id,stamp,next,'synthetic handover']);
 await assert.rejects(move('2022-01-01'),/归属/);
 await actor(1);await assert.rejects(review());await assert.rejects(move(task.version));
 await writer(1);

 if(!task.ready)await assert.rejects(move(task.version));

 await db.exec("select set_config('app.inquiry_workflow_rpc','on',false)");
 await db.query("update public.inquiries set validity='valid',updated_at=now() where id=$1",[task.id]);
 const refreshed=(await review()).items.find(x=>x.id===fixture.id);
 await db.exec(`create function private.test_failed_handover() returns trigger language plpgsql as $$begin
  if new.action='disabled_member_handover' then raise exception 'handover audit failure';end if;return new;end$$;
 create trigger fail_handover before insert on public.audit_logs for each row execute function private.test_failed_handover();`);
 await assert.rejects(move(refreshed.version),/handover audit failure/);
 assert.equal((await db.query('select count(*)::int n from public.inquiry_assignment_history')).rows[0].n,0);
 await db.exec('drop trigger fail_handover on public.audit_logs');
 assert.equal((await move(refreshed.version)).rows[0].id,task.id);
 assert.deepEqual((await db.query('select previous_owner_id,new_owner_id from public.inquiry_assignment_history')).rows,[{previous_owner_id:target,new_owner_id:next}]);
 assert.deepEqual((await db.query('select event_type from public.integration_events')).rows,[{event_type:'notify_sales_assignment'}]);
 await assert.rejects(move(refreshed.version),/归属/);
 assert.ok(!(await review()).items.some(x=>x.id===fixture.id));
 assert.equal((await db.query("select count(*)::int n from audit_logs where action='disabled_member_handover'")).rows[0].n,1);
 console.log('Owner field comparison, batch protection, disabled member review, stale transfers and assignment audit passed');
}
await db.close();
