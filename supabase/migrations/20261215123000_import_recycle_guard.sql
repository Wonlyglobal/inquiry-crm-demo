begin;
-- Keep the assigned-record edit ban. Only the just-audited archive transition may pass.
do $$
declare
 f text:=pg_get_functiondef('private.enforce_role_overlap_scope()'::regprocedure);
 marker text:='then raise exception ''已分配询盘由销售负责人维护，市场部仅保留归因与结果查看''';
begin
 if (select md5(prosrc) from pg_proc where oid='private.enforce_role_overlap_scope()'::regprocedure)
   is distinct from 'ba2d42b139fcb328bd27bb9e33a5b128' or strpos(f,marker)=0 then
   raise exception '已分配商机规则已变化，停止迁移';
 end if;
 execute replace(f,marker,$gate$
  and not coalesce((
    current_setting('app.inquiry_archive_rpc',true)='on'
    and old.archived_at is null and new.archived_at is not null
    and new.archived_by=auth.uid() and new.updated_by=auth.uid() and new.updated_at=new.archived_at
    and new.last_change_reason='导入商机移入回收站：'||new.archive_reason
    and (to_jsonb(new)-array['archived_at','archived_by','archive_reason','updated_by','updated_at','last_change_reason'])
      = (to_jsonb(old)-array['archived_at','archived_by','archive_reason','updated_by','updated_at','last_change_reason'])
    and exists(select 1 from private.customer_table_import_grants g
      where g.profile_id=auth.uid() and g.active and g.can_archive_imported)
    and exists(select 1 from public.audit_logs a
      where a.actor_id=auth.uid() and a.entity_type='inquiry' and a.entity_id=old.id and a.action='inquiry_archived'
       and a.reason=new.archive_reason and a.after_data->>'import_batch_id' is not null
       and (a.after_data->>'archived_at')::timestamptz=new.archived_at)
  ),false)
  $gate$||marker);
end $$;
commit;
