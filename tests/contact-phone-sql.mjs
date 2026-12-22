// Offline PGlite fixture. No production identities or phone numbers.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.argv[2]);
const db=new PGlite(), run=q=>db.exec(q);
const value=async(q,...params)=>(await db.query('select '+q+' as v',params)).rows[0].v;
const [actor,other,company,first,second]=Array.from({length:5},()=>crypto.randomUUID());
try {
  await run(`
    create role authenticated; create role anon; create role crm_marketing_readonly; create role service_role;
    create schema private; create schema auth;
    create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select current_setting('test.claims')::jsonb$$;
    set test.claims='{"role":"authenticated"}';
    create table profiles(id uuid, role text, active boolean, is_test_data boolean, data_environment text);
    insert into profiles values('${actor}','sales',true,false,'production');
    create table companies(id uuid primary key,is_test_data boolean,data_environment text);
    insert into companies values('${company}',false,'production');
    create table contacts(id uuid primary key,company_id uuid references companies,full_name text,phone text,
      whatsapp text,is_test_data boolean,data_environment text,updated_at timestamptz default '2026-01-01Z');
    insert into contacts values
      ('${first}','${company}','同名','5550100','5550111',false,'production'),
      ('${second}','${company}','同名','5550101','5550112',false,'production');
    create table inquiries(id serial,company_id uuid,contact_id uuid,owner_id uuid,
      public_pool_entered_at timestamptz,archived_at timestamptz,merged_into_id uuid,excluded_from_dashboard boolean,
      is_test_data boolean default false,data_environment text default 'production');
    insert into inquiries(company_id,owner_id) values('${company}','${actor}'),('${company}','${actor}');
    create table risk_user_controls(user_id uuid,sensitive_reveal_suspended boolean);
    create table audit_logs(actor_id uuid,entity_type text,entity_id uuid,action text,before_data jsonb,after_data jsonb,reason text);
    alter table inquiries enable row level security;
  `);
  await run(readFileSync('supabase/migrations/20261222090500_contact_phone.sql','utf8'));
  const check=()=>value('can_correct_customer_phone($1)',company);
  const save=(number='+1 (555) 0102',why='客户确认',id=second,prev='5550101',stamp='2026-01-01Z')=>
    value('correct_customer_phone($1,$2,$3,$4,$5,$6)',company,id,prev,stamp,number,why);
  await run('set role authenticated');
  assert.equal(await check(),true);
  await assert.rejects(run('update contacts set phone=null'),/permission/);
  await assert.rejects(run('select * from private.contact_phone_changes'),/permission/);
  for (const sql of [
    `update inquiries set owner_id='${other}' where id=2`, 'update inquiries set owner_id=null where id=1',
    'update inquiries set public_pool_entered_at=now() where id=2', 'update inquiries set archived_at=now()',
    'update inquiries set excluded_from_dashboard=true','delete from inquiries',
    'update profiles set active=false', "update profiles set role='marketing'", "update profiles set role='sales_manager'",
    'update companies set is_test_data=true', "update profiles set data_environment='test'",
    'update inquiries set is_test_data=true', `insert into risk_user_controls values('${actor}',true)`,
    `set test.claims='{"role":"authenticated","app_metadata":{"crm_read_only":true}}'`,
    `set test.claims='{"role":"authenticated","app_metadata":{"crm_disabled":true}}'`
  ]) {
    await run('begin; reset role; '+sql+'; set role authenticated');
    assert.equal(await check(),false,sql);
    await assert.rejects(save(),/本人独立/);
    await run('rollback');
  }
  for (const role of ['anon','crm_marketing_readonly','service_role']) {
    await run('reset role; set role '+role);
    await assert.rejects(save(),/permission/);
  }
  await run('reset role; set role authenticated');
  for (const args of [[''],['12'],[null],['5550101'],['5550103','　'],['5550103','x'.repeat(201)],
      ['5550103','确认',other],['5550103','确认',second,'5550101',null]]) await assert.rejects(save(...args));
  for (const sql of [
    `update contacts set is_test_data=true`,
    `update inquiries set contact_id='${second}',company_id='${other}' where id=2`,
    'alter table audit_logs add constraint simulated_failure check(false)'
  ]) {
    await run('begin; reset role; '+sql+'; set role authenticated');
    await assert.rejects(save(),/不可修改|simulated_failure/);
    await run('rollback');
  }
  const changed=await save();
  assert.equal(changed.id,second);
  assert.equal(changed.phone,'+1 (555) 0102');
  await assert.rejects(save('5550107'),/已更新/);
  await run('reset role');
  assert.equal(await value('(select phone from contacts where id=$1)',first),'5550100');
  assert.equal(await value('(select whatsapp from contacts where id=$1)',second),'5550112');
  assert.equal(await value('(select count(*) from private.contact_phone_changes)'),1);
  assert.equal(await value(`exists(select from private.contact_phone_changes h join audit_logs a
    on a.after_data->>'change_id'=h.id::text where h.actor_id=$1 and a.entity_id=$2 and h.previous_phone='5550101'
    and h.new_phone=$3 and h.reason='客户确认' and a.after_data::text not like '%555%0102%')`,actor,second,changed.phone),true);
  console.log('Contact phone ownership, ACL, concurrency, isolation and atomic audit passed');
} finally { await db.close(); }
