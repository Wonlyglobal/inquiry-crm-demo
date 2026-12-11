// Isolated PostgreSQL. No CRM data, notifications or external endpoints.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {PGlite} = await import(process.argv[2]);
const db = new PGlite();
const id = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const sqlFile = name => readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role;
  create role crm_marketing_readonly;
  create schema private;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('test.uid',true),'')::uuid
  $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb
  $$;
  create table public.profiles(id uuid primary key, role text, full_name text, active boolean, is_test_data boolean, data_environment text);
  create table public.companies(id uuid primary key, name text, country text, is_test_data boolean, data_environment text);
  create table public.contacts(id uuid primary key, company_id uuid, full_name text, is_test_data boolean, data_environment text);
  create table public.inquiries(id uuid primary key, owner_id uuid, company_id uuid, contact_id uuid, inquiry_no text,
    title text, source text, origin_channel text, target_country text, first_valid_contact_at timestamptz,
    archived_at timestamptz, merged_into_id uuid, is_test_data boolean default false, data_environment text default 'production',
    excluded_from_dashboard boolean default false, status text default 'received', validity text default 'valid', invalid_review_status text);
  create table public.follow_ups(id uuid primary key default gen_random_uuid(), inquiry_id uuid, author_id uuid, method text,
    content text, customer_feedback text, source text, is_first_valid_contact boolean, is_task boolean, priority text);
  create table public.audit_logs(actor_id uuid, entity_type text, entity_id uuid, action text, after_data jsonb, reason text);
  create function private.crm_manager_covers_user(manager uuid, subject_id uuid) returns boolean language sql stable as $$
    select manager='${id(3)}'::uuid and subject_id='${id(1)}'::uuid
  $$;
  create function private.crm_manager_covers_inquiry(manager uuid, inquiry uuid) returns boolean language sql stable as $$
    select private.crm_manager_covers_user(manager,owner_id) from public.inquiries where id=inquiry
  $$;
  insert into public.profiles values
    ('${id(1)}','sales','业务员甲',true,false,'production'),
    ('${id(2)}','sales','业务员乙',true,false,'production'),
    ('${id(3)}','sales_manager','主管甲',true,false,'production'),
    ('${id(4)}','marketing','运营',true,false,'production'),
    ('${id(5)}','owner','老板',true,false,'production'),
    ('${id(6)}','sales','停用账号',false,false,'production');
  insert into public.companies values
    ('${id(21)}','A 客户','中国',false,'production'),
    ('${id(22)}','B 客户','波兰',false,'production');
  insert into public.contacts values ('${id(31)}','${id(21)}','A 联系人',false,'production');
  insert into public.inquiries(id,owner_id,company_id,contact_id,inquiry_no,title,source,origin_channel,first_valid_contact_at) values
    ('${id(11)}','${id(1)}','${id(21)}','${id(31)}','002701','A 机会','manual','instagram','2020-11-29 16:00Z'),
    ('${id(12)}','${id(2)}','${id(22)}',null,'002702','B 机会','exhibition',null,null),
    ('${id(13)}','${id(2)}','${id(21)}',null,'002703','跨权限机会','manual',null,'2019-01-01 00:00Z');
  update public.inquiries set is_test_data=true where id='${id(13)}';
`);

const leadWorkspace = await sqlFile('20261026090000_sales_lead_workspace.sql');
await db.exec(leadWorkspace.match(/create function private\.sales_lead_actor\(\)[\s\S]+?end \$\$;/)[0]);
await db.exec(await sqlFile('20261202120000_inquiry_plain_notes.sql'));
await db.exec(await sqlFile('20261211170000_customer_visits.sql'));

const setActor = async (actor, role = 'authenticated', readOnly = false) => {
  await db.exec('reset role');
  await db.query("select set_config('test.uid',$1,false),set_config('test.jwt',$2,false)", [
    id(actor), JSON.stringify({role, app_metadata: {crm_read_only: readOnly}}),
  ]);
  await db.exec('set role ' + role);
};
const value = async (sql, params = []) => (await db.query('select ' + sql + ' as value', params)).rows[0].value;
const search = term => value('public.customer_visit_targets($1)', [term]);
const list = (from = '2020-12-01', to = from) => value('public.customer_visit_workspace($1,$2,0)', [from, to]);
const details = number => value('public.customer_visit_details($1)', [id(number)]);
const sync = (number, revision) => value('public.sync_customer_visit_followup($1,$2)', [id(number), revision]);
const fields = {
  inquiry_id: id(11), planned_at: '2020-12-01T00:00:00+08:00', status: 'scheduled',
  purpose: 'factory', visitors: [{name: 'A 来宾', title: '经理'}], gift_status: 'pending',
};
const save = (number, revision, payload) => value('public.save_customer_visit($1,$2,$3)', [id(number), revision, JSON.stringify(payload)]);

try {
  await setActor(1);
  assert.deepEqual((await search('客户')).map(row => row.id), [id(11)]);
  assert.equal((await search('#002701'))[0].contact_name, 'A 联系人');
  assert.deepEqual(await search('%'), []);
  await assert.rejects(save(100, 0, {...fields, inquiry_id: id(12)}), /权限范围/);
  await assert.rejects(save(100, 0, {...fields, visitors: [{name: ''}]}), /姓名/);
  await assert.rejects(save(100, 0, {...fields, gift_status: 'ready'}), /礼物/);
  await assert.rejects(save(100, 0, {...fields, planned_at: null}), /计划到访/);
  await assert.rejects(save(100, 0, {...fields, status: 'visited', actual_at: '2999-01-01'}), /真实的实际/);
  assert.equal((await save(100, 0, fields)).revision, 1);
  assert.equal((await save(100, 0, fields)).revision, 1);
  assert.equal((await details(100)).source, 'instagram');
  assert.equal((await list()).items.length, 1);
  assert.equal((await list('2020-11-30')).items.length, 0);
  await save(101, 0, {...fields, planned_at: '2020-12-02T00:00:00+08:00'});
  assert.equal((await list()).items.length, 1);
  assert.equal((await list('2020-12-02')).items.length, 1);
  await assert.rejects(save(100, 2, fields), /记录已更新/);
  await assert.rejects(sync(100, 1), /先保存/);
  const completed = await save(100, 1, {...fields, status: 'completed', actual_at: '2020-12-01T08:00:00+08:00',
    result: '已选样', minutes: '核对图纸需求', next_action: '整理方案', followup_on: '2020-12-03'});
  assert.equal(completed.can_sync, true);
  assert.equal(new Date(completed.first_contact_at).toISOString(), '2020-11-29T16:00:00.000Z');
  assert.equal(new Date(completed.first_visit_at).toISOString(), '2020-12-01T00:00:00.000Z');

  await setActor(2);
  await save(102, 0, {...fields, inquiry_id: id(12)});
  assert.deepEqual((await list()).items.map(row => row.id), [id(102)]);
  await assert.rejects(details(100), /不可查看/);
  await assert.rejects(sync(100, 2), /不可记录/);

  await setActor(3);
  assert.deepEqual((await list()).items.map(row => row.id), [id(100)]);
  assert.equal((await details(100)).can_edit, true);
  await assert.rejects(details(102), /不可查看/);
  await assert.rejects(sync(100, 2), /负责人/);

  await setActor(4);
  assert.equal((await list()).items.length, 2);
  const coordinated = await save(100, 2, {gift_status: 'ready', gift_name: '样册', gift_quantity: 2,
    gift_preparer_id: id(4), result: '越权写入'});
  assert.equal(coordinated.gift_status, 'ready');
  assert.equal('minutes' in coordinated, false);
  assert.equal(coordinated.can_coordinate, true);
  await assert.rejects(save(104, 0, fields), /不可新建/);
  await setActor(4, 'crm_marketing_readonly', true);
  assert.equal((await details(100)).can_coordinate, false);
  await assert.rejects(save(100, 3, fields), /permission denied/);

  await setActor(1);
  assert.equal((await details(100)).result, '已选样');
  const note = await sync(100, 3);
  assert.equal(await sync(100, 3), note);
  assert.equal((await details(100)).can_sync, false);
  await assert.rejects(save(100, 4, fields), /已写入客户跟进/);
  await assert.rejects(db.query('select * from private.customer_visits'), /permission denied/);

  await db.exec('reset role');
  const rows = (await db.query('select method,content,is_task,is_first_valid_contact from public.follow_ups')).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].method, 'meeting');
  assert.match(rows[0].content, /已选样[\s\S]*核对图纸需求[\s\S]*整理方案[\s\S]*2020-12-03/);
  assert.equal(rows[0].is_task, false);
  assert.equal(rows[0].is_first_valid_contact, false);
  assert.equal(await value("(select status from public.inquiries where id=$1)", [id(11)]), 'received');
  assert.equal(await value("(select count(*)::int from public.audit_logs where action='customer_visit_followup_synced')"), 1);
  await db.query('update public.inquiries set owner_id=$1 where id=$2', [id(2), id(11)]);
  await setActor(1);
  assert.equal((await list()).items.length, 0);
  await setActor(2);
  assert.deepEqual((await list()).items.map(row => row.id), [id(100), id(102)]);
  await setActor(6);
  await assert.rejects(list(), /不可查看/);
  await db.exec('reset role');
  await db.exec(await sqlFile('20261211184500_customer_visit_lodging_expenses.sql'));
  await setActor(2);
  const existing = await details(102);
  assert.equal(existing.lodging_status, 'unknown');
  assert.deepEqual(existing.expenses, []);
  assert.equal(existing.revision, 1);

  const expenses = [
    {category: 'lodging', amount: '230.05', currency: 'CNY', note: '一晚'},
    {category: 'transport', amount: '38.50', currency: 'USD', note: '机场接送'},
  ];
  const accommodation = {...fields, inquiry_id: id(12), lodging_status: 'arranged',
    lodging_hotel: '测试酒店', lodging_check_in: '2020-12-01', lodging_check_out: '2020-12-03',
    lodging_rooms: 2, lodging_coordinator_id: id(4), expenses};
  await assert.rejects(save(102, 1, {...accommodation, lodging_check_out: '2020-11-30'}), /退房日期/);
  for (const amount of [0, '-15', '12.345', '1e3', '1.20x']) {
    await assert.rejects(save(102, 1, {...accommodation, expenses: [{...expenses[0], amount}]}), /费用类别/);
  }
  await assert.rejects(save(102, 1, {...accommodation, expenses: {amount: '20'}}), /逐项/);
  assert.deepEqual((await save(102, 1, accommodation)).expenses, expenses);
  assert.equal((await details(102)).lodging_coordinator_name, '运营');
  const summaryRow = (await list()).items.find(item => item.id === id(102));
  assert.equal('lodging_hotel' in summaryRow || 'expenses' in summaryRow, false);

  await setActor(4);
  assert.equal((await details(102)).lodging_hotel, '测试酒店');
  assert.equal('expenses' in await details(102), false);
  const operatorEdit = await save(102, 2, {gift_status: 'pending', lodging_status: 'arranged',
    lodging_hotel: '另一个测试酒店', expenses: [{category: 'other', amount: '1', currency: 'CNY'}]});
  assert.equal(operatorEdit.lodging_hotel, '另一个测试酒店');
  assert.equal('expenses' in operatorEdit, false);
  await setActor(4, 'crm_marketing_readonly', true);
  assert.equal('expenses' in await details(102), false);
  await assert.rejects(save(102, 3, accommodation), /permission denied/);

  await setActor(2);
  const cachedClient = await save(102, 3, {...fields, inquiry_id: id(12)});
  assert.equal(cachedClient.lodging_hotel, '另一个测试酒店');
  assert.deepEqual(cachedClient.expenses, expenses);

  console.log('Customer visits SQL checks passed: role scoping, audit, date boundaries, follow-up idempotence, lodging and expense protection');
} finally {
  await db.close();
}
