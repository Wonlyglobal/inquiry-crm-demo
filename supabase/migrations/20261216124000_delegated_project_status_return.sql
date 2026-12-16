begin;
set local lock_timeout='5s';

-- No implicit access for importers or accounts allowed to archive. Grant changes
-- are recorded by customer_table_import_grant_audit, independently of releases.
alter table private.customer_table_import_grants
 add column can_return_project_status boolean not null default false;

-- The import RPC already rechecks the current, active import actor and risk
-- controls. Only allow the exact blank -> node change inside that RPC.
create function private.is_delegated_status_return(prior public.inquiries, proposed public.inquiries)
returns boolean language plpgsql stable set search_path='' as $$
begin
 if current_setting('app.project_status_return',true) is distinct from 'on'
    or prior.project_status is not null or proposed.project_status is null
    or (to_jsonb(prior)-'project_status') is distinct from (to_jsonb(proposed)-'project_status')
 then return false; end if;
 return exists(
  select from private.customer_table_import_grants g
  join private.project_status_returns r on r.inquiry_id=prior.id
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
 execute replace(f,anchor,$a$if a.id is null or a.id is distinct from auth.uid() then raise exception '当前账号不可用';end if;
 if a.role='marketing' then
  if confirmed_plan is null then
   perform 1 from private.customer_table_import_grants g where g.profile_id=a.id and g.active and g.can_return_project_status;
  else
   perform 1 from private.customer_table_import_grants g where g.profile_id=a.id and g.active and g.can_return_project_status for share;
  end if;
  if not found then raise exception '未开通项目状态补填权限';end if;
 elsif a.role is distinct from 'owner' then raise exception '未开通项目状态补填权限';end if;$a$);

 anchor:=$a$if actor_role in ('owner','sales') and auth.uid() is not null
    and new.project_status is distinct from old.project_status$a$;
 if cardinality(string_to_array(g,anchor))<>2 then raise exception '阶段保护规则已变化';end if;
 execute replace(g,anchor,$a$if actor_role='marketing' and private.is_delegated_status_return(old,new) then return new;end if;
  $a$||anchor);

 anchor:=$a$then raise exception '已分配询盘由销售负责人维护，市场部仅保留归因与结果查看'$a$;
 if cardinality(string_to_array(h,anchor))<>2 or strpos(h,'g.can_archive_imported')=0 then raise exception '已分配商机规则已变化';end if;
 execute replace(h,anchor,'and not private.is_delegated_status_return(old,new) '||anchor);
end $migration$;
-- Function-local setting restores automatically on success and exception.
alter function public.return_project_statuses(jsonb,text,text) set app.project_status_return='on';
grant execute on function public.return_project_statuses(jsonb,text,text) to crm_marketing_readonly;
notify pgrst,'reload schema';
commit;
