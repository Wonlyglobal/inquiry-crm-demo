import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {groupAccounts} from '../assets/mail-connection-report.mjs'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
test('connection report keeps multiple addresses on one line of business, no inferred connected address',()=>{
 const g=groupAccounts([{name:'A',sales:['a','b'],main:['c']},{name:'B',main:['d']},{name:'C',login:'e'}])
 assert.deepEqual(g,[[['A','a\nb','c']],[['B','—','d']],[['C','e']]])
})
test('lead workspace login and spreadsheet processing use same-origin, versioned libraries',()=>{
 const page=read('assets/sales-leads-page.mjs')
 assert.doesNotMatch(page,/import\(['"]https:|cdn\.jsdelivr|cdn\.sheetjs/)
 for(const filename of ['supabase-2.57.4.js','xlsx-0.20.3.full.min.js']){
  assert.ok(page.includes('./assets/vendor/'+filename))
  assert.ok(read('assets/vendor/'+filename).length>10000)
 }
 assert.match(page,/重新加载线索工作台/)
})
test('server grants, isolation, deduplication, audit and risk blocks',{skip:!process.env.PGLITE_MODULE},async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE)
 const db=new PGlite()
 try{
 await db.exec(`
 create role authenticated;create role anon;create role service_role;create role crm_marketing_readonly;
 create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role',current_setting('test.claim'))$$;
 create table profiles(id uuid default gen_random_uuid(),role text,full_name text,email text,active boolean default true,is_test_data boolean default false,data_environment text default 'production',must_change_password boolean default false);
 create table mailbox_connections(user_id uuid,email text,status text,mailbox_kind text);
 create table audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,after_data jsonb,reason text,created_at timestamptz default now());
 create table risk_user_controls(user_id uuid,download_suspended boolean,export_suspended boolean,sensitive_reveal_suspended boolean);
 insert into profiles(id,role) values(auth.uid(),'marketing');
 insert into profiles(role,full_name,email,active) values('sales','A','hidden',true),('sales','B','hidden',true),('sales','C','login',true),('sales','D','disabled',false);
 insert into mailbox_connections select id,'a@sales.wonlyglobal.com','connected','personal' from profiles where full_name='A';
 insert into mailbox_connections select * from mailbox_connections;
 insert into mailbox_connections select id,'main@example.com','connected','personal' from profiles where full_name in('A','B');
 insert into mailbox_connections select id,'ignored@example.com','connected','shared_inquiry' from profiles where full_name='C';
 insert into mailbox_connections select id,'stale@example.com','error','personal' from profiles where full_name='C';
 set test.claim='crm_marketing_readonly';`)
 await db.exec(read('supabase/migrations/20261229123100_mail_connection_report.sql'))
 const render=async()=>groupAccounts((await db.query('select export_mail_connection_report() r')).rows[0].r.rows)
 await db.exec('set role crm_marketing_readonly')
 assert.deepEqual(await render(),[[['A','a@sales.wonlyglobal.com','main@example.com']],[['B','—','main@example.com']],[['C','login']]])
 await db.exec("reset role;set test.claim='authenticated';update profiles set role='owner' where id=auth.uid()")
 assert.equal((await render()).length,3)
 for(const role of ['sales','sales_manager']){
  await db.query('update profiles set role=$1 where id=auth.uid()',[role])
  await assert.rejects(render,/无权/)
 }
 await db.exec("update profiles set role='marketing' where id=auth.uid();insert into risk_user_controls values(auth.uid(),false,true,false)")
 await assert.rejects(render,/暂停/)
 const {rows:[audit]}=await db.query("select count(*)::int n, bool_or(after_data::text like '%@%') disclosed from audit_logs")
 assert.deepEqual(audit,{n:2,disclosed:false})
 await db.exec('set role anon')
 await assert.rejects(render,/permission denied/)
 }finally{await db.close()}
})

for(const page of ['index.html','grace.html']){
 test(page+' marketing read-only controls permit just the board image and its parameterless request',async()=>{
  const {runInNewContext}=await import('node:vm')
  const html=read(page)
  const ctx={URL,location:{href:'https://crm.example.test/'},profile:{role:'marketing'},
   customerImportWorkspace:{},memberAccountWorkspace:{},memberCreateRequestAllowed:()=>false,customerImportRequestAllowed:()=>false}
  runInNewContext(html.slice(html.indexOf('      function readOnlyRequestAllowed'),html.indexOf('      function applyReadOnlyControls')),ctx)
  const btn={textContent:'导出邮箱连接长图',dataset:{act:'connection-image'},matches:()=>false,closest:s=>s==='#outreach-board-page'}
  const path='/rest/v1/rpc/export_mail_connection_report'
  const allowed=(body='{}',method='POST')=>ctx.readOnlyRequestAllowed(path,method,{body})
  assert.equal(ctx.readOnlyMutationControl(btn),false)
  assert.equal(allowed(),true)
  assert.equal(allowed('{"user_id":"other"}'),false)
  assert.equal(allowed('not json'),false)
  assert.equal(allowed('{}','PATCH'),false)
  assert.equal(ctx.readOnlyRequestAllowed(path+'_other','POST',{body:'{}'}),false)
  assert.equal(ctx.readOnlyMutationControl({...btn,closest:()=>false}),true)
  assert.equal(ctx.readOnlyMutationControl({...btn,textContent:'连接邮箱',dataset:{act:'connect'}}),true)
  for(const role of ['sales','sales_manager','owner']){
   ctx.profile.role=role
   assert.equal(ctx.readOnlyMutationControl(btn),true)
   assert.equal(allowed(),false)
  }
 })
}
