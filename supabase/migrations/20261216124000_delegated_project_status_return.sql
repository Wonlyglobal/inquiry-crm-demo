begin;
set local lock_timeout='5s';

-- No implicit access for importers or accounts allowed to archive. Grant changes
-- are recorded by customer_table_import_grant_audit, independently of releases.
alter table private.customer_table_import_grants
 add column can_return_project_status boolean not null default false;

-- Transient permits exist only between the confirmed plan check and the audit.
-- Neither browser roles nor ordinary profile owners can insert them.
create table private.status_return_permits(
 transaction_no bigint not null, actor_id uuid not null, inquiry_id uuid not null,
 node text not null, primary key(transaction_no,actor_id,inquiry_id)
);
alter table private.status_return_permits enable row level security;
revoke all on private.status_return_permits from public,anon,authenticated,crm_marketing_readonly,service_role;

-- The import RPC already rechecks the current, active import actor and risk
-- controls. Only allow the exact blank -> node change inside that RPC.
create function private.is_delegated_status_return(prior public.inquiries, proposed public.inquiries)
returns boolean language plpgsql stable set search_path='' as $$
begin
 if prior.project_status is not null or proposed.project_status is null
    or (to_jsonb(prior)-'project_status') is distinct from (to_jsonb(proposed)-'project_status')
 then return false; end if;
 return exists(
  select from private.customer_table_import_grants g
  join private.project_status_returns r on r.inquiry_id=prior.id
  join private.status_return_permits v on v.actor_id=g.profile_id and v.inquiry_id=r.inquiry_id
   and v.transaction_no=txid_current_if_assigned() and v.node=proposed.project_status
  where g.profile_id=auth.uid() and g.active and g.can_return_project_status
   and prior.inquiry_no=r.original_no and prior.owner_id is not distinct from r.original_owner
   and prior.archived_at is null and prior.merged_into_id is null
   and prior.is_test_data is false and prior.excluded_from_dashboard is false
   and prior.data_environment='production'
 );
end $$;
revoke all on function private.is_delegated_status_return(public.inquiries,public.inquiries)
 from public,anon,authenticated,crm_marketing_readonly,service_role;

do $migration$
declare
 w text:=pg_get_functiondef('public.customer_table_import_workspace(integer)'::regprocedure);
 f text:=pg_get_functiondef('public.return_project_statuses(jsonb,text,text)'::regprocedure);
 g text:=pg_get_functiondef('private.enforce_inquiry_update_scope()'::regprocedure);
 h text:=pg_get_functiondef('private.enforce_role_overlap_scope()'::regprocedure);
 anchor text;
begin
 anchor:=$a$'can_archive_imported',a.role='marketing'$a$;
 if cardinality(string_to_array(w,anchor))<>2 then raise exception '导入工作台版本不符';end if;
 execute replace(w,anchor,$a$'can_return_project_status',a.role='owner' or (a.role='marketing' and
   exists(select from private.customer_table_import_grants g where g.profile_id=a.id and g.active and g.can_return_project_status)),
   $a$||anchor);

 anchor:=$a$if a.role is distinct from 'owner' or a.id is distinct from auth.uid() or a.id is null then
  raise exception '仅允许有导入权限的老板账号汇总补填';end if;$a$;
 if cardinality(string_to_array(f,anchor))<>2 or strpos(f,'private.customer_table_import_actor()')=0
  or strpos(f,'set project_status=b.node')=0 then raise exception '项目状态接口版本不符';end if;
 f:=replace(f,anchor,$a$if a.id is null or a.id is distinct from auth.uid() then raise exception '当前账号不可用';end if;
 if a.role='marketing' then
  if confirmed_plan is null then
   perform 1 from private.customer_table_import_grants g where g.profile_id=a.id and g.active and g.can_return_project_status;
  else
   perform 1 from private.customer_table_import_grants g where g.profile_id=a.id and g.active and g.can_return_project_status for share;
  end if;
  if not found then raise exception '未开通项目状态补填权限';end if;
 elsif a.role is distinct from 'owner' then raise exception '未开通项目状态补填权限';end if;$a$);

 anchor:='with todo as (select * from jsonb_to_recordset(changes)';
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '待补清单规则已变化';end if;
 f:=replace(f,anchor,$a$if a.role='marketing' then
   insert into private.status_return_permits(transaction_no,actor_id,inquiry_id,node)
    select txid_current(),a.id,b.iid,b.node from jsonb_to_recordset(changes) as b(iid uuid,node text);
  end if;
  $a$||anchor);
 anchor:='get diagnostics affected=row_count;';
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '审计数量校验已变化';end if;
 execute replace(f,anchor,anchor||$a$
  if a.role='marketing' then
   delete from private.status_return_permits v where v.transaction_no=txid_current() and v.actor_id=a.id;
  end if;$a$);

 anchor:=$a$if actor_role in ('owner','sales') and auth.uid() is not null
    and new.project_status is distinct from old.project_status$a$;
 if cardinality(string_to_array(g,anchor))<>2 then raise exception '阶段保护规则已变化';end if;
 execute replace(g,anchor,$a$if actor_role='marketing' and private.is_delegated_status_return(old,new) then return new;end if;
  $a$||anchor);

 anchor:=$a$then raise exception '已分配询盘由销售负责人维护，市场部仅保留归因与结果查看'$a$;
 if cardinality(string_to_array(h,anchor))<>2 or strpos(h,'g.can_archive_imported')=0 then raise exception '已分配商机规则已变化';end if;
 execute replace(h,anchor,'and not private.is_delegated_status_return(old,new) '||anchor);
end $migration$;
grant execute on function public.return_project_statuses(jsonb,text,text) to crm_marketing_readonly;
notify pgrst,'reload schema';
commit;
