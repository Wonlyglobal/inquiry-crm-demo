import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const {PGlite} = await import(process.argv[2]);
const db = new PGlite();
const actor = '00000000-0000-0000-0000-000000000001';
const otherSalesperson = '00000000-0000-0000-0000-000000000002';
const migrationPath = name => new URL('../supabase/migrations/' + name, import.meta.url);

const oldMigration = await readFile(migrationPath('20260915120000_harden_outcome_approval_integrity.sql'), 'utf8');
const oldGuard = /create or replace function private\.enforce_inquiry_update_scope\(\)[\s\S]*?\n\$\$;/.exec(oldMigration)[0];
const newMigration = await readFile(migrationPath('20261213160500_received_inquiry_missing_estimate.sql'), 'utf8');

try {
  await db.exec(`
    create schema private;
    create schema auth;
    create type public.crm_role as enum ('owner','sales','sales_manager','marketing');
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid',true),'')::uuid
    $$;
    create function private.current_crm_role() returns public.crm_role language sql stable as $$
      select nullif(current_setting('test.role',true),'')::public.crm_role
    $$;
    create table public.inquiries (
      id integer primary key, status text not null, validity text not null, owner_id uuid,
      company_id uuid, contact_id uuid, created_by uuid, invalid_reason text,
      invalid_review_status text, invalid_requested_by uuid, invalid_requested_at timestamptz,
      invalid_request_reason text, won_amount numeric, won_currency text, won_exchange_rate numeric,
      won_at timestamptz, first_valid_contact_at timestamptz, lost_reason text,
      estimated_amount numeric(18,2), currency text, updated_at timestamptz, title text
    );
    ${oldGuard}
    create trigger inquiry_update_scope before update on public.inquiries
    for each row execute function private.enforce_inquiry_update_scope();
    insert into public.inquiries(id,status,validity,owner_id,title) values
      (1,'received','pending','${actor}','自己的商机'),
      (2,'received','pending','${otherSalesperson}','他人商机'),
      (3,'received','pending',null,'未分配商机'),
      (4,'received','invalid','${actor}','无效商机'),
      (5,'received','valid','${actor}','有效商机'),
      (6,'qualified','pending','${actor}','待核实阶段商机'),
      (7,'received','pending','${actor}','管理员样本');
  `);

  const role = (name, id = actor) => db.query(
    "select set_config('test.role',$1,false),set_config('test.uid',$2,false)", [name, id],
  );
  const fill = (id, amount = 210, code = 'CNY') => db.query(
    'update public.inquiries set estimated_amount=$1,currency=$2,updated_at=now() where id=$3 returning estimated_amount,currency,status,validity',
    [amount, code, id],
  );
  const stageGate = /询盘确认有效并完成分配后才能推进阶段/;
  await role('sales');
  await assert.rejects(fill(1), stageGate);
  await assert.rejects(db.exec(newMigration), /定义已变化/);
  await db.exec('rollback');

  // PostgreSQL canonicalized the original development migration differently
  // from production. Keep the production pin in the real migration.
  const {rows:[{digest}]} = await db.query(
    "select md5(prosrc) digest from pg_proc where oid='private.enforce_inquiry_update_scope()'::regprocedure",
  );
  await db.exec(newMigration.replace('e32420cc1dc9fd830e17dff7bba70ea7', digest));

  await assert.rejects(fill(2), /只能修改本人负责/);
  await assert.rejects(fill(4), stageGate);
  await assert.rejects(fill(6), stageGate);
  await assert.rejects(fill(1, -1), stageGate);
  await assert.rejects(fill(1, 1, '人民币'), stageGate);
  await assert.rejects(db.exec("update inquiries set estimated_amount=210,currency='CNY',title='变化' where id=1"), stageGate);
  await assert.rejects(db.exec("update inquiries set estimated_amount=210,currency='CNY',status='qualified' where id=1"), stageGate);
  await assert.rejects(db.exec("update inquiries set estimated_amount=210,currency='CNY',status='won' where id=1"), /必须通过申请与主管审批/);
  await assert.rejects(db.exec("update inquiries set estimated_amount=210,currency='CNY',validity='valid',owner_id=null where id=1"), /必须通过对应审批流程/);

  await role('marketing');
  await assert.rejects(fill(1), stageGate);
  await role('sales');
  assert.deepEqual((await fill(1)).rows, [{estimated_amount:'210.00',currency:'CNY',status:'received',validity:'pending'}]);
  await assert.rejects(fill(1, 211), stageGate);

  await role('owner');
  await assert.rejects(db.exec("update inquiries set estimated_amount=210,currency='CNY',validity='valid' where id=3"), stageGate);
  assert.equal((await fill(3, 0)).rows[0].estimated_amount, '0.00');
  await assert.rejects(db.exec("update inquiries set status='contacted' where id=5"), /完成首次有效联系/);
  await assert.rejects(db.exec("update inquiries set status='quoted' where id=5"), /必须填写预计金额和币种/);
  assert.equal((await fill(5, 88, 'USD')).rows[0].currency, 'USD');

  await role('', '');
  assert.equal((await fill(7)).rows[0].status, 'received');
  console.log('Amount-only fill, original stage gates, role scope and drift protection verified');
} finally {
  await db.close();
}
