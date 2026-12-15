begin;
-- No account receives this capability by default. Grant changes are audited by the existing trigger.
alter table private.customer_table_import_grants add column can_archive_imported boolean not null default false;
do $$
declare f text:=pg_get_functiondef('public.customer_table_import_workspace(integer)'::regprocedure);
begin
 if strpos(f,'''can_import'',true,''max_rows''')=0 then raise exception '导入工作台版本不符'; end if;
 execute replace(f,'''can_import'',true,''max_rows''',$patch$'can_import',true,
 'can_archive_imported',a.role='marketing' and exists(select 1 from private.customer_table_import_grants g where g.profile_id=a.id and g.active and g.can_archive_imported),'max_rows'$patch$);
end $$;

create function public.archive_imported_opportunity(target_id uuid,expected_number bigint,expected_update timestamptz,reason text)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare
 actor public.profiles:=private.customer_table_import_actor();
 item public.inquiries;
 batch_id uuid;
 at_time timestamptz:=clock_timestamp();
 why text:=nullif(btrim(reason),'');
 previous_archive text:=current_setting('app.inquiry_archive_rpc',true);
 previous_workflow text:=current_setting('app.inquiry_workflow_rpc',true);
begin
 perform 1 from private.customer_table_import_grants g where g.profile_id=actor.id
   and g.active and g.can_archive_imported and actor.role='marketing' for share;
 if not found then raise exception '未授权归档导入商机'; end if;
 if why is null or char_length(why) not between 8 and 1000 then raise exception '归档原因需填写 8 至 1000 个字'; end if;
 select * into item from public.inquiries i where i.id=target_id and i.inquiry_no=expected_number
   and i.updated_at=expected_update and i.archived_at is null and i.merged_into_id is null
   and not coalesce(i.excluded_from_dashboard,false) and not coalesce(i.is_test_data,false)
   and i.data_environment='production' for update;
 if not found then raise exception '记录不可用或已变化，请重新核对'; end if;
 select b.id into batch_id from public.audit_logs l
 join private.customer_table_import_batches b on b.actor_id=l.actor_id and b.file_sha256=l.after_data->>'source_sha256'
 cross join lateral jsonb_array_elements(b.result_rows) x
 where l.entity_type='inquiry' and l.entity_id=item.id and l.action='multichannel_customer_opportunity_created'
 and x->>'status'='created' and x->>'inquiry_id'=item.id::text and x->>'inquiry_no'=item.inquiry_no::text
 and x->>'row_number'=l.after_data->>'row_number' limit 1;
 if batch_id is null then raise exception '仅可处理有原始导入凭证的商机'; end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
 values(actor.id,'inquiry',item.id,'inquiry_archived',
 jsonb_build_object('archived_at',item.archived_at,'archived_by',item.archived_by,'owner_id',item.owner_id),
 jsonb_build_object('archived_at',at_time,'archived_by',actor.id,'import_batch_id',batch_id,'inquiry_no',item.inquiry_no),why);
 perform set_config('app.inquiry_archive_rpc','on',true);
 perform set_config('app.inquiry_workflow_rpc','on',true);
 update public.inquiries set archived_at=at_time,archived_by=actor.id,archive_reason=why,
 updated_by=actor.id,updated_at=at_time,last_change_reason='导入商机移入回收站：'||why where id=item.id;
 if not found then raise exception '归档未完成'; end if;
 perform set_config('app.inquiry_archive_rpc',coalesce(previous_archive,''),true);
 perform set_config('app.inquiry_workflow_rpc',coalesce(previous_workflow,''),true);
 return at_time;
end $$;
revoke all on function public.archive_imported_opportunity(uuid,bigint,timestamptz,text) from public,anon,service_role;
grant execute on function public.archive_imported_opportunity(uuid,bigint,timestamptz,text) to authenticated,crm_marketing_readonly;
notify pgrst,'reload schema';
commit;
