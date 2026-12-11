begin;

create table private.customer_visits (
  id uuid primary key,
  inquiry_id uuid not null references public.inquiries(id),
  created_by uuid not null references public.profiles(id),
  planned_at timestamptz,
  actual_at timestamptz,
  status text not null check (status in ('tentative','scheduled','visited','completed','cancelled')),
  purpose text not null check (purpose in ('samples','factory','project','business','other')),
  purpose_note text not null default '',
  contact_name text not null default '',
  visitors jsonb not null default '[]' check (jsonb_typeof(visitors)='array'),
  host_id uuid references public.profiles(id),
  gift_status text not null check (gift_status in ('not_needed','pending','preparing','ready')),
  gift_name text not null default '',
  gift_quantity integer check (gift_quantity between 1 and 10000),
  gift_preparer_id uuid references public.profiles(id),
  result text not null default '',
  minutes text not null default '',
  next_action text not null default '',
  followup_on date,
  followup_id uuid references public.follow_ups(id),
  revision integer not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index customer_visits_inquiry_idx on private.customer_visits(inquiry_id);
create index customer_visits_planned_idx on private.customer_visits(coalesce(planned_at,actual_at),id);
alter table private.customer_visits enable row level security;
revoke all on private.customer_visits from public,anon,authenticated,service_role;

create function private.customer_visit_actor() returns public.profiles
language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles;
begin
  select * into actor from public.profiles where id=auth.uid() and active and not coalesce(is_test_data,false)
    and data_environment='production' and role in ('owner','sales_manager','sales','marketing');
  if actor.id is null then raise exception '当前账号不可查看客户来访'; end if;
  return actor;
end
$$;

create function private.customer_visit_can_read(actor public.profiles, item public.inquiries)
returns boolean language sql stable security definer set search_path='' as $$
  select item.id is not null and item.company_id is not null and item.archived_at is null and item.merged_into_id is null
    and not coalesce(item.is_test_data,false) and item.data_environment='production'
    and not coalesce(item.excluded_from_dashboard,false)
    and exists(select 1 from public.companies c where c.id=item.company_id
      and not coalesce(c.is_test_data,false) and c.data_environment='production')
    and (
      actor.role in ('owner','marketing')
      or (actor.role='sales' and item.owner_id=actor.id)
      or (actor.role='sales_manager' and private.crm_manager_covers_inquiry(actor.id,item.id))
    )
$$;

create function public.customer_visit_workspace(from_day date, to_day date, page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles:=private.customer_visit_actor(); items jsonb; people jsonb;
begin
  if from_day is null or to_day is null or to_day<from_day or to_day-from_day>=366
    or page_offset is null or page_offset<0 then raise exception '请选择有效日期范围（最多一年）'; end if;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.planned_at nulls last,r.id),'[]') into items
  from (
    select v.id,v.revision,v.planned_at,v.actual_at,v.status,v.gift_status, v.inquiry_id,
      c.name as company_name,coalesce(nullif(i.target_country,''),c.country) as country,
      coalesce(nullif(i.origin_channel,''),i.source::text) as source,p.id as owner_id,p.full_name as owner_name
    from private.customer_visits v
    join public.inquiries i on i.id=v.inquiry_id
    join public.companies c on c.id=i.company_id
    left join public.profiles p on p.id=i.owner_id
    where private.customer_visit_can_read(actor,i)
      and (coalesce(v.planned_at,v.actual_at) is null or (
        coalesce(v.planned_at,v.actual_at)>=(from_day::timestamp at time zone 'Asia/Shanghai')
        and coalesce(v.planned_at,v.actual_at)<((to_day+1)::timestamp at time zone 'Asia/Shanghai')
      ))
    order by v.planned_at nulls last,v.id offset page_offset limit 100
  ) r;
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name) order by p.full_name,p.id),'[]') into people
    from public.profiles p where p.active and not coalesce(p.is_test_data,false) and p.data_environment='production'
    and (actor.role in ('owner','marketing') or p.id=actor.id or p.role in ('marketing','owner')
      or (actor.role='sales_manager' and private.crm_manager_covers_user(actor.id,p.id)));
  return jsonb_build_object('items',items,'people',people);
end
$$;

create function public.customer_visit_targets(search_text text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles:=private.sales_lead_actor(); term text:=lower(btrim(coalesce(search_text,'')));
begin
  if actor.role='marketing' or length(term) not between 1 and 120 then return '[]'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.company_name,r.inquiry_no desc) from (
    select i.id,i.title,i.inquiry_no,c.name as company_name,c.country,
      t.full_name as contact_name,p.full_name as owner_name
    from public.inquiries i
    join public.companies c on c.id=i.company_id
    join public.profiles p on p.id=i.owner_id and p.active and p.data_environment='production' and not coalesce(p.is_test_data,false)
    left join public.contacts t on t.id=i.contact_id and t.company_id=c.id
      and t.data_environment='production' and not coalesce(t.is_test_data,false)
    where private.customer_visit_can_read(actor,i)
      and (strpos(lower(c.name),term)>0 or strpos(lower(i.title),term)>0
        or ltrim(i.inquiry_no::text,'0')=ltrim(ltrim(term,'#'),'0'))
    order by c.name,i.inquiry_no desc limit 30
  ) r),'[]');
end
$$;

create function public.customer_visit_details(visit_id uuid)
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
    then to_jsonb(v)-'result'-'minutes'-'next_action'-'followup_on' else to_jsonb(v) end)
    || jsonb_build_object('company_name',(select name from public.companies where id=item.company_id),
      'country',coalesce(nullif(item.target_country,''),(select country from public.companies where id=item.company_id)),
      'source',coalesce(nullif(item.origin_channel,''),item.source::text),'title',item.title,'inquiry_no',item.inquiry_no,
      'owner_name',(select full_name from public.profiles where id=item.owner_id),
      'host_name',(select full_name from public.profiles where id=v.host_id),
      'gift_preparer_name',(select full_name from public.profiles where id=v.gift_preparer_id),
      'first_contact_at',first_contact,'first_visit_at',first_visit,
      'can_edit',do_write and actor.role in ('owner','sales','sales_manager'),
      'can_coordinate',do_write and actor.role='marketing',
      'can_sync',do_write and actor.role='sales' and item.owner_id=actor.id
        and v.status='completed' and v.followup_id is null);
end
$$;

create function public.save_customer_visit(visit_id uuid, expected_revision integer, fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.profiles:=private.sales_lead_actor(); v private.customer_visits; item public.inquiries;
  incoming private.customer_visits; existing boolean; staff_id uuid;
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
  foreach staff_id in array array[v.host_id,v.gift_preparer_id] loop
    if staff_id is not null and not exists (select from public.profiles p where p.id=staff_id
      and not coalesce(p.is_test_data,false) and p.data_environment='production') then raise exception '接待或礼物准备人员不可用'; end if;
  end loop;
  v.revision:=v.revision+1; v.updated_at:=clock_timestamp();
  insert into private.customer_visits select (v).* on conflict (id) do update set
    planned_at=excluded.planned_at,actual_at=excluded.actual_at,status=excluded.status,purpose=excluded.purpose,
    purpose_note=excluded.purpose_note,contact_name=excluded.contact_name,visitors=excluded.visitors,
    host_id=excluded.host_id,gift_status=excluded.gift_status,gift_name=excluded.gift_name,
    gift_quantity=excluded.gift_quantity,gift_preparer_id=excluded.gift_preparer_id,result=excluded.result,
    minutes=excluded.minutes,next_action=excluded.next_action,followup_on=excluded.followup_on,
    revision=excluded.revision,updated_at=excluded.updated_at;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
    values(actor.id,'customer_visit',v.id,case when existing then 'customer_visit_updated' else 'customer_visit_created' end,
      jsonb_build_object('inquiry_id',v.inquiry_id,'revision',v.revision,'status',v.status,'gift_status',v.gift_status),
      '客户来访登记或接待协同');
  return public.customer_visit_details(v.id);
end
$$;

create function public.sync_customer_visit_followup(visit_id uuid, expected_revision integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor public.profiles:=private.sales_lead_actor(); v private.customer_visits; item public.inquiries; note_id uuid;
begin
  select * into v from private.customer_visits where id=visit_id for update;
  if not found or actor.role<>'sales' then raise exception '仅来访负责人可同步跟进'; end if;
  select * into item from public.inquiries where id=v.inquiry_id;
  if not coalesce(private.customer_visit_can_read(actor,item),false) then raise exception '关联商机不可记录跟进'; end if;
  if v.followup_id is not null then return v.followup_id; end if;
  if v.revision is distinct from expected_revision or v.status<>'completed' or v.minutes='' then
    raise exception '请先保存已完成的来访结果再同步';
  end if;
  note_id:=public.record_inquiry_note(v.inquiry_id,'meeting',
    concat_ws(E'\n','实际到访：'||to_char(v.actual_at at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI')||'（北京时间）',
      '来访结果：'||v.result,'沟通纪要：'||v.minutes,
      case when v.next_action<>'' then '下一步：'||v.next_action end,
      case when v.followup_on is not null then '计划跟进日期：'||v.followup_on::text end));
  update private.customer_visits set followup_id=note_id,revision=revision+1,updated_at=clock_timestamp() where id=v.id;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
    values(actor.id,'customer_visit',v.id,'customer_visit_followup_synced',
      jsonb_build_object('inquiry_id',v.inquiry_id,'followup_id',note_id),'负责人确认同步来访结果');
  return note_id;
end
$$;

revoke all on function private.customer_visit_actor(), private.customer_visit_can_read(public.profiles,public.inquiries)
  from public,anon,authenticated,service_role;
revoke all on function public.customer_visit_workspace(date,date,integer), public.customer_visit_details(uuid),
  public.customer_visit_targets(text),public.save_customer_visit(uuid,integer,jsonb),public.sync_customer_visit_followup(uuid,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.customer_visit_workspace(date,date,integer),public.customer_visit_details(uuid)
  to authenticated,crm_marketing_readonly;
grant execute on function public.customer_visit_targets(text),public.save_customer_visit(uuid,integer,jsonb),public.sync_customer_visit_followup(uuid,integer)
  to authenticated;

commit;
