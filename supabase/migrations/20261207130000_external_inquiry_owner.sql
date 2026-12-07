begin;
-- External responsibility is a label, never an auth identity or permission grant.
alter table public.inquiries add column external_owner_name text, add column external_assigned_at timestamptz;
alter table public.inquiries add constraint inquiry_external_owner_consistent check (
 external_owner_name is null or (char_length(btrim(external_owner_name)) between 2 and 100
 and external_owner_name=btrim(external_owner_name) and owner_id is null
 and status<>'pending_assignment' and public_pool_entered_at is null));
alter table public.inquiries add constraint inquiry_external_owner_time check ((external_owner_name is null)=(external_assigned_at is null));
create function private.guard_external_inquiry_owner() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (tg_op='INSERT' and (new.external_owner_name is not null or new.external_assigned_at is not null))
 or (tg_op='UPDATE' and (new.external_owner_name,new.external_assigned_at) is distinct from (old.external_owner_name,old.external_assigned_at)) then
  if current_setting('app.external_owner_rpc',true) is distinct from 'on' then raise exception '外部负责人必须通过专用登记入口修改';end if;
 end if;
 if new.external_owner_name is not null and (new.owner_id is not null or new.public_pool_entered_at is not null or new.status='pending_assignment') then raise exception '已有外部负责人，不能自动改派或进入待分配池、公海';end if;
 return new;
end $$;
revoke all on function private.guard_external_inquiry_owner() from public,anon,authenticated,service_role;
create trigger inquiries_external_owner_guard before insert or update on public.inquiries for each row execute function private.guard_external_inquiry_owner();
create function public.record_external_inquiry_owner(target_inquiry_id uuid,owner_name text,change_reason text,expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.profiles; item public.inquiries; clean_name text:=nullif(btrim(owner_name),''); occurred timestamptz:=clock_timestamp(); old_rpc text:=current_setting('app.external_owner_rpc',true); old_workflow text:=current_setting('app.inquiry_workflow_rpc',true); old_route text:=current_setting('app.central_forward_route',true);
begin
 actor:=private.sales_lead_actor();
 if actor.role is distinct from 'owner' then raise exception '仅老板可登记外部负责人';end if;
 if clean_name is null or char_length(clean_name) not between 2 and 100 then raise exception '请填写2至100字外部负责人名称';end if;
 if char_length(btrim(coalesce(change_reason,''))) not between 8 and 1000 then raise exception '请填写登记依据';end if;
 select * into item from public.inquiries where id=target_inquiry_id for update;
 if not found or item.is_test_data or item.data_environment is distinct from 'production' or item.archived_at is not null or item.merged_into_id is not null or item.excluded_from_dashboard then raise exception '询盘不可登记';end if;
 if expected_updated_at is null or item.updated_at is distinct from expected_updated_at then raise exception '询盘已更新，请刷新后重试';end if;
 if item.validity is distinct from 'valid' or item.invalid_review_status='pending' or item.status in('won','lost') or item.owner_id is not null or item.public_pool_entered_at is not null then raise exception '仅已确认有效、未分配内部账号且不在公海的进行中询盘可登记';end if;
 perform set_config('app.external_owner_rpc','on',true);
 perform set_config('app.inquiry_workflow_rpc','on',true);
 -- Existing approved no-external-notification context; never queue a second email.
 perform set_config('app.central_forward_route','on',true);
 update public.inquiries set external_owner_name=clean_name,external_assigned_at=coalesce(item.external_assigned_at,occurred),status=case when status='pending_assignment' then 'received'::public.inquiry_status else status end,updated_at=occurred,updated_by=actor.id,last_change_reason=btrim(change_reason) where id=item.id;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data) values(actor.id,'inquiry',item.id,'external_owner_recorded',btrim(change_reason),jsonb_build_object('owner_id',item.owner_id,'external_owner_name',item.external_owner_name,'external_assigned_at',item.external_assigned_at,'status',item.status),jsonb_build_object('owner_id',null,'external_owner_name',clean_name,'external_assigned_at',coalesce(item.external_assigned_at,occurred),'status',case when item.status='pending_assignment' then 'received' else item.status::text end));
 perform set_config('app.external_owner_rpc',coalesce(old_rpc,''),true);perform set_config('app.inquiry_workflow_rpc',coalesce(old_workflow,''),true);perform set_config('app.central_forward_route',coalesce(old_route,''),true);
 return jsonb_build_object('id',item.id,'external_owner_name',clean_name);
end $$;
revoke all on function public.record_external_inquiry_owner(uuid,text,text,timestamptz) from public,anon,service_role;
grant execute on function public.record_external_inquiry_owner(uuid,text,text,timestamptz) to authenticated;
-- Do not let automatic mail routing replace an explicitly registered external owner.
do $route_guard$ declare definition text;begin
 definition:=pg_get_functiondef('public.apply_central_forward_route(uuid)'::regprocedure);
 if md5(definition) <> 'ae0db34fbcd1f8616d0d2f1f7a94d6c2' then raise exception 'Central route source drift';end if;
 definition:=replace(definition,'or q.merged_into_id is not null or coalesce(q.excluded_from_dashboard,false)','or q.merged_into_id is not null or coalesce(q.excluded_from_dashboard,false) or q.external_owner_name is not null');
 if definition=pg_get_functiondef('public.apply_central_forward_route(uuid)'::regprocedure) then raise exception 'Central route guard not installed';end if;
 execute definition;
end $route_guard$;
notify pgrst,'reload schema';

commit;
