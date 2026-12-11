begin;

alter table private.customer_visits
  add column lodging_status text not null default 'unknown'
    check (lodging_status in ('unknown','not_needed','self_arranged','pending','arranged')),
  add column lodging_hotel text not null default '',
  add column lodging_check_in date,
  add column lodging_check_out date,
  add column lodging_rooms integer check (lodging_rooms between 1 and 10000),
  add column lodging_coordinator_id uuid references public.profiles(id),
  add column expenses jsonb not null default '[]' check (jsonb_typeof(expenses)='array'),
  add constraint customer_visits_lodging_dates
    check (lodging_check_out is null or lodging_check_in is null or lodging_check_out>=lodging_check_in);

-- Preserve the existing RPC grants and revision lock. Marketing writes only
-- logistics and cannot receive or overwrite the expense ledger.
create or replace function public.customer_visit_details(visit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles:=private.customer_visit_actor(); v private.customer_visits; item public.inquiries;
  first_contact timestamptz; first_visit timestamptz; do_write boolean;
begin
  select * into v from private.customer_visits where id=visit_id;
  if not found then raise exception '来访记录不可查看'; end if;
  select * into item from public.inquiries where id=v.inquiry_id;
  if not coalesce(private.customer_visit_can_read(actor,item),false) then raise exception '来访记录不可查看'; end if;
  select min(i.first_valid_contact_at) into first_contact from public.inquiries i where i.company_id=item.company_id
    and private.customer_visit_can_read(actor,i);
  select min(av.actual_at) into first_visit from private.customer_visits av join public.inquiries i on i.id=av.inquiry_id
    where i.company_id=item.company_id and av.status in ('visited','completed')
      and private.customer_visit_can_read(actor,i);
  do_write := coalesce(auth.jwt()->>'role','')<>'crm_marketing_readonly' and coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'true';
  return (case when actor.role='marketing'
    then to_jsonb(v)-'result'-'minutes'-'next_action'-'followup_on'-'expenses' else to_jsonb(v) end)
    || jsonb_build_object('company_name',(select name from public.companies where id=item.company_id),
      'country',coalesce(nullif(item.target_country,''),(select country from public.companies where id=item.company_id)),
      'source',coalesce(nullif(item.origin_channel,''),item.source::text),'title',item.title,'inquiry_no',item.inquiry_no,
      'owner_name',(select full_name from public.profiles where id=item.owner_id),
      'host_name',(select full_name from public.profiles where id=v.host_id),
      'gift_preparer_name',(select full_name from public.profiles where id=v.gift_preparer_id),
      'lodging_coordinator_name',(select full_name from public.profiles where id=v.lodging_coordinator_id),
      'first_contact_at',first_contact,'first_visit_at',first_visit,
      'can_edit',do_write and actor.role in ('owner','sales','sales_manager'),
      'can_coordinate',do_write and actor.role='marketing',
      'can_sync',do_write and actor.role='sales' and item.owner_id=actor.id
        and v.status='completed' and v.followup_id is null);
end
$$;

create or replace function public.save_customer_visit(visit_id uuid, expected_revision integer, fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.profiles:=private.sales_lead_actor(); v private.customer_visits; item public.inquiries;
  incoming private.customer_visits; existing boolean; staff_id uuid; expenses_changed boolean:=false;
begin
  if visit_id is null or expected_revision is null or fields is null or jsonb_typeof(fields)<>'object'
    or length(fields::text)>25000 then raise exception '来访资料无效或过长'; end if;
  perform pg_advisory_xact_lock(hashtextextended(visit_id::text,0));
  select * into v from private.customer_visits where id=visit_id for update;
  existing:=found;
  if existing then
    select * into item from public.inquiries where id=v.inquiry_id;
    if not coalesce(private.customer_visit_can_read(actor,item),false) then raise exception '来访记录不可修改'; end if;
    if expected_revision=0 and v.created_by=actor.id then return public.customer_visit_details(v.id); end if;
    if v.revision<>expected_revision then raise exception '来访记录已更新，请重新打开后再保存'; end if;
  else
    if expected_revision<>0 or actor.role='marketing' then raise exception '当前账号不可新建该来访'; end if;
    select * into item from public.inquiries where id=(fields->>'inquiry_id')::uuid;
    if item.owner_id is null or not coalesce(private.customer_visit_can_read(actor,item),false)
      then raise exception '请选择权限范围内已有负责人的客户商机'; end if;
    v.id:=visit_id; v.inquiry_id:=item.id; v.created_by:=actor.id;
    v.revision:=0; v.created_at:=clock_timestamp();
  end if;
  incoming:=jsonb_populate_record(null::private.customer_visits,fields);
  if actor.role<>'marketing' then
    if existing and incoming.inquiry_id is distinct from v.inquiry_id then raise exception '已登记来访不能更换关联商机'; end if;
    if v.followup_id is not null and (incoming.actual_at,incoming.status,coalesce(incoming.result,''),coalesce(incoming.minutes,''),coalesce(incoming.next_action,''),incoming.followup_on)
      is distinct from (v.actual_at,v.status,v.result,v.minutes,v.next_action,v.followup_on) then
      raise exception '来访结果已写入客户跟进，请在关联商机中补充更正';
    end if;
    v.planned_at:=incoming.planned_at; v.actual_at:=incoming.actual_at;
    v.status:=incoming.status; v.purpose:=incoming.purpose; v.purpose_note:=btrim(coalesce(incoming.purpose_note,''));
    v.contact_name:=btrim(coalesce(incoming.contact_name,'')); v.visitors:=coalesce(incoming.visitors,'[]');
    v.result:=btrim(coalesce(incoming.result,'')); v.minutes:=btrim(coalesce(incoming.minutes,''));
    v.next_action:=btrim(coalesce(incoming.next_action,'')); v.followup_on:=incoming.followup_on;
  end if;
  v.host_id:=incoming.host_id; v.gift_status:=incoming.gift_status; v.gift_name:=btrim(coalesce(incoming.gift_name,''));
  v.gift_quantity:=incoming.gift_quantity; v.gift_preparer_id:=incoming.gift_preparer_id;

  v.lodging_status:=coalesce(v.lodging_status,'unknown');
  v.lodging_hotel:=coalesce(v.lodging_hotel,'');
  v.expenses:=coalesce(v.expenses,'[]');
  -- A cached client that omits the new fields must preserve previously recorded details.
  if fields ? 'lodging_status' then
    if incoming.lodging_status is null or incoming.lodging_status not in ('unknown','not_needed','self_arranged','pending','arranged') then
      raise exception '请选择有效的住宿状态';
    end if;
    v.lodging_status:=incoming.lodging_status;
    v.lodging_hotel:=btrim(coalesce(incoming.lodging_hotel,''));
    v.lodging_check_in:=incoming.lodging_check_in;
    v.lodging_check_out:=incoming.lodging_check_out;
    v.lodging_rooms:=incoming.lodging_rooms;
    v.lodging_coordinator_id:=incoming.lodging_coordinator_id;
    if length(v.lodging_hotel)>200 or v.lodging_rooms not between 1 and 10000 then
      raise exception '请核对酒店名称和房间数';
    end if;
    if v.lodging_check_out<v.lodging_check_in then raise exception '退房日期不能早于入住日期'; end if;
  end if;
  if actor.role<>'marketing' and fields ? 'expenses' then
    if incoming.expenses is null or jsonb_typeof(incoming.expenses)<>'array' then
      raise exception '费用明细须逐项登记';
    end if;
    if jsonb_array_length(incoming.expenses)>30 then raise exception '每次来访最多登记 30 笔费用'; end if;
    if exists(
      select from jsonb_array_elements(incoming.expenses) as item(expense)
      where case when jsonb_typeof(expense)<>'object' then true else
        (expense-'category'-'amount'-'currency'-'note')<>'{}'::jsonb
        or coalesce(expense->>'category','') not in ('lodging','meal','transport','gift','other')
        or coalesce(expense->>'currency','') !~ '^[A-Z]{3}$'
        or (expense ? 'note' and (jsonb_typeof(expense->'note')<>'string' or length(expense->>'note')>180))
        or case when coalesce(expense->>'amount','') ~ '^(0|[1-9][0-9]{0,8})([.][0-9]{1,2})?$'
          then (expense->>'amount')::numeric<=0 else true end
      end
    ) then raise exception '请核对费用类别、金额、币种和备注'; end if;
    expenses_changed:=v.expenses is distinct from incoming.expenses;
    v.expenses:=incoming.expenses;
  end if;
  if v.status is null or v.status not in ('tentative','scheduled','visited','completed','cancelled')
    or v.purpose is null or v.purpose not in ('samples','factory','project','business','other')
    or v.gift_status is null or v.gift_status not in ('not_needed','pending','preparing','ready') then
    raise exception '请选择有效的来访状态、目的和礼物状态';
  end if;
  if v.status='scheduled' and v.planned_at is null then raise exception '已预约来访需要填写计划到访时间'; end if;
  if v.actual_at>clock_timestamp() or (v.status in ('visited','completed') and v.actual_at is null) then
    raise exception '请填写真实的实际到访时间';
  end if;
  if v.status='completed' and (v.result='' or v.minutes='') then raise exception '请填写来访结果和沟通纪要'; end if;
  if v.purpose='other' and v.purpose_note='' then raise exception '请说明其他来访目的'; end if;
  if v.gift_status='ready' and (v.gift_name='' or v.gift_quantity is null or v.gift_preparer_id is null) then
    raise exception '请填写已准备礼物的名称、数量和准备人';
  end if;
  if length(v.purpose_note)>2000 or length(v.contact_name)>160 or length(v.gift_name)>200 or length(v.result)>2000
    or length(v.minutes)>4000 or length(v.next_action)>2000 then raise exception '来访字段内容过长'; end if;
  if jsonb_typeof(v.visitors)<>'array' or jsonb_array_length(v.visitors)>30 then raise exception '来访人员最多登记30人'; end if;
  if exists(select from jsonb_array_elements(v.visitors) attendee
    where jsonb_typeof(attendee)<>'object' or length(btrim(coalesce(attendee->>'name',''))) not between 1 and 120
      or length(coalesce(attendee->>'title',''))>120 or (attendee-'name'-'title')<>'{}') then
    raise exception '来访人员需填写姓名，职务选填';
  end if;
  foreach staff_id in array array[v.host_id,v.gift_preparer_id,v.lodging_coordinator_id] loop
    if staff_id is not null and not exists (select from public.profiles p where p.id=staff_id
      and not coalesce(p.is_test_data,false) and p.data_environment='production') then raise exception '接待、礼物或住宿对接人员不可用'; end if;
  end loop;
  v.revision:=v.revision+1; v.updated_at:=clock_timestamp();
  insert into private.customer_visits select (v).* on conflict (id) do update set
    planned_at=excluded.planned_at,actual_at=excluded.actual_at,status=excluded.status,purpose=excluded.purpose,
    purpose_note=excluded.purpose_note,contact_name=excluded.contact_name,visitors=excluded.visitors,
    host_id=excluded.host_id,gift_status=excluded.gift_status,gift_name=excluded.gift_name,
    gift_quantity=excluded.gift_quantity,gift_preparer_id=excluded.gift_preparer_id,result=excluded.result,
    minutes=excluded.minutes,next_action=excluded.next_action,followup_on=excluded.followup_on,
    lodging_status=excluded.lodging_status,lodging_hotel=excluded.lodging_hotel,
    lodging_check_in=excluded.lodging_check_in,lodging_check_out=excluded.lodging_check_out,
    lodging_rooms=excluded.lodging_rooms,lodging_coordinator_id=excluded.lodging_coordinator_id,
    expenses=excluded.expenses,revision=excluded.revision,updated_at=excluded.updated_at;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
    values(actor.id,'customer_visit',v.id,case when existing then 'customer_visit_updated' else 'customer_visit_created' end,
      jsonb_build_object('inquiry_id',v.inquiry_id,'revision',v.revision,'status',v.status,'gift_status',v.gift_status,
        'lodging_status',v.lodging_status,'expenses_changed',expenses_changed),
      '客户来访登记或接待协同');
  return public.customer_visit_details(v.id);
end
$$;

commit;
