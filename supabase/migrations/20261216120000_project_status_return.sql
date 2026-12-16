begin;
set local lock_timeout='5s';
-- Add the optional node in the original INSERT. Keep the existing signature and
-- all existing callers, attribution checks and duplicate handling unchanged.
do $migration$
declare
 f text:=pg_get_functiondef('public.create_customer_opportunity(text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean)'::regprocedure);
 g text:=pg_get_functiondef('private.enforce_inquiry_update_scope()'::regprocedure);
 anchor text;
begin
 anchor:='public.create_customer_opportunity(';
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '商机接口版本有变化';end if;
 f:=replace(f,anchor,'public.create_project_opportunity(selected_node text, ');
 anchor:='insert into public.inquiries(';
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '商机新增入口不匹配';end if;
 f:=replace(f,anchor,anchor||'project_status,');
 anchor:='gen_random_uuid(),company_row.id,contact_row.id,created_title';
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '商机插入参数不匹配';end if;
 execute replace(f,anchor,'selected_node,'||anchor);
 -- This branch runs AFTER ordinary role checks and only for a single changed
 -- field. No workflow flags, mixed updates or changes to sales outcomes.
 anchor:=$a$if new.validity = 'invalid' and new.status is distinct from old.status then$a$;
 if cardinality(string_to_array(g,anchor))<>2 or position('只能修改本人负责的询盘' in g)=0
    or position('new.project_status' in g)>0 then raise exception '阶段保护版本不匹配';end if;
 execute replace(g,anchor,$a$if actor_role in ('owner','sales') and auth.uid() is not null
    and new.project_status is distinct from old.project_status
    and (to_jsonb(new)-'project_status')=(to_jsonb(old)-'project_status')
  then return new; end if;
  $a$||anchor);
end $migration$;
revoke all on function public.create_project_opportunity(text,text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean) from public,anon,crm_marketing_readonly,service_role;
grant execute on function public.create_project_opportunity(text,text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean) to authenticated;

-- A trusted operator registers the original export once, outside the browser client.
-- Never accept an inquiry id, salesperson or permission from a returned sheet.
create table private.project_status_returns(
 row_digest text primary key check(row_digest ~ '^[a-f0-9]{64}$'),
 inquiry_id uuid not null unique, original_no bigint not null unique,
 original_owner uuid, external_owner text, original_project text, original_title text,
 original_company uuid, original_contact uuid, registered_at timestamptz not null default now()
);
alter table private.project_status_returns enable row level security;
revoke all on private.project_status_returns from public,authenticated,anon,crm_marketing_readonly,service_role;

create function public.return_project_statuses(items jsonb, file_digest text, confirmed_plan text default null)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' set statement_timeout='20s' as $$
declare
 a public.profiles:=private.customer_table_import_actor();
 result jsonb; signature text; affected int:=0; ready int; changes jsonb; batch uuid:=gen_random_uuid();
begin
 if a.role is distinct from 'owner' or a.id is distinct from auth.uid() or a.id is null then
  raise exception '仅允许有导入权限的老板账号汇总补填';end if;
 if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 498
    or octet_length(items::text)>150000 or coalesce(file_digest,'')!~'^[a-f0-9]{64}$' then raise exception '请选择原导出表或对应分表';end if;
 if exists(select from jsonb_array_elements(items) j where jsonb_typeof(j)<>'object'
  or not (j ?& array['line','digest','node']) or (j-array['line','digest','node'])<>'{}'::jsonb
  or coalesce(j->>'line','')!~'^[1-9][0-9]{0,4}$' or coalesce(j->>'digest','')!~'^[a-f0-9]{64}$'
  or coalesce(j->>'node','') not in ('立项/设计','总包中标','分包中标','已出量单未报价','已出量单已报价','已送样','已招标','已中标','未中标','已签合同','已受订','已收尾款','已发货','已收货','质保金全收'))
  or (select count(distinct j->>'line') from jsonb_array_elements(items) j)<>jsonb_array_length(items)
  then raise exception '行号、状态或核对字段不符合要求';end if;
 if confirmed_plan is not null then
  perform 1 from public.inquiries t join private.project_status_returns m on m.inquiry_id=t.id
    join jsonb_array_elements(items) j on j->>'digest'=m.row_digest order by t.id for update of t;
 end if;
 with input as (
   select (j->>'line')::int ln,j->>'digest' d,j->>'node' node,count(*) over(partition by j->>'digest') copies
   from jsonb_array_elements(items) j
 ), checked as (
  select x.*,m.original_no num,t.id,case
   when x.copies>1 then '表内重复，请核对'
   when m.inquiry_id is null then '不在待补清单或原列有变动'
   when t.id is null or t.inquiry_no is distinct from m.original_no or t.archived_at is not null
     or t.merged_into_id is not null or t.excluded_from_dashboard is not false or t.is_test_data is not false
     or t.data_environment is distinct from 'production' then '商机不可用'
   when t.project_status is not null then '已有项目状态'
   when t.owner_id is distinct from m.original_owner or t.external_owner_name is distinct from m.external_owner
     or t.project_name is distinct from m.original_project or t.title is distinct from m.original_title
     or t.company_id is distinct from m.original_company or t.contact_id is distinct from m.original_contact
     then '负责人或商机资料已变化'
   else '待补填' end reason
  from input x left join private.project_status_returns m on m.row_digest=x.d
  left join public.inquiries t on t.id=m.inquiry_id
 )
 select jsonb_agg(jsonb_build_object('line',ln,'no',num,'reason',reason) order by ln),
  jsonb_agg(jsonb_build_object('iid',id,'node',node,'ln',ln) order by ln) filter(where reason='待补填'),
  count(*) filter(where reason='待补填') into result,changes,ready from checked;
 signature:=encode(sha256(convert_to(jsonb_build_array(a.id,file_digest,items,result,changes)::text,'UTF8')),'hex');
 if confirmed_plan is not null then
  if confirmed_plan<>signature or ready=0 then raise exception '数据已变化或没有可补填项，请重新预览';end if;
  with todo as (select * from jsonb_to_recordset(changes) as b(iid uuid,node text,ln int)),
  updated as (
   update public.inquiries t set project_status=b.node from todo b
   where t.id=b.iid and t.project_status is null returning t.id,t.project_status,b.ln
  )
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data)
   select a.id,'inquiry',id,'project_status_returned','原表回收，仅补空白项目状态',
    jsonb_build_object('project_status',null),jsonb_build_object('project_status',project_status,
    'batch',batch,'line',ln,'sha256',file_digest) from updated;
  get diagnostics affected=row_count;
  if affected<>ready then raise exception '写入数量不匹配，操作已回滚';end if;
 end if;
 return jsonb_build_object('rows',result,'plan',signature,'ready',ready,'updated',affected);
end $$;
revoke all on function public.return_project_statuses(jsonb,text,text) from public,anon,service_role,crm_marketing_readonly;
grant execute on function public.return_project_statuses(jsonb,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
