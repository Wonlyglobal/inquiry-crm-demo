begin;

create function public.purge_dec08_imported_opportunities(expected_preview text default null)
returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  actor uuid := auth.uid();
  batch constant uuid := '0e422b41-550d-4863-893a-48bb6326404b';
  targets uuid[];
  preview_hash text;
  dependencies jsonb := '[]';
  dependency record;
  linked bigint;
  deleted integer;
begin
  if actor is null or private.current_crm_role() is distinct from 'owner'
     or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')='true' then
    raise exception '只有启用的 CRM 老板账号可以处理永久删除';
  end if;

  if expected_preview is not null then
    perform i.id from private.customer_table_import_batches b
    cross join lateral jsonb_array_elements(b.result_rows) r
    join public.inquiries i on i.id=(r->>'inquiry_id')::uuid
    where b.id=batch and r->>'status'='created'
    order by i.id for update of i;
  end if;

  select coalesce(array_agg(i.id order by i.id),'{}'::uuid[]),
    encode(sha256(convert_to(coalesce(string_agg(to_jsonb(i)::text,E'\n' order by i.id),''),'UTF8')),'hex')
  into targets,preview_hash
  from private.customer_table_import_batches b
  cross join lateral jsonb_array_elements(b.result_rows) r
  join public.inquiries i on i.id=(r->>'inquiry_id')::uuid
  where b.id=batch and r->>'status'='created'
    and i.data_environment='production' and not coalesce(i.is_test_data,false);

  for dependency in
    select c.conrelid::regclass as relation,c.conname,
      string_agg(format('child.%I = parent.%I',child.attname,parent.attname),' and ' order by k.position) as join_keys
    from pg_catalog.pg_constraint c
    cross join lateral unnest(c.conkey,c.confkey) with ordinality k(child_num,parent_num,position)
    join pg_catalog.pg_attribute child on child.attrelid=c.conrelid and child.attnum=k.child_num
    join pg_catalog.pg_attribute parent on parent.attrelid=c.confrelid and parent.attnum=k.parent_num
    where c.contype='f' and c.confrelid='public.inquiries'::regclass
    group by c.conrelid,c.conname
    order by c.conrelid,c.conname
  loop
    execute format('select count(*) from %s child join public.inquiries parent on %s where parent.id=any($1)',
      dependency.relation,dependency.join_keys)
      into linked using targets;
    if linked>0 then
      dependencies:=dependencies||jsonb_build_array(jsonb_build_object(
        'relation',dependency.relation::text,'constraint',dependency.conname,'rows',linked));
    end if;
  end loop;

  if expected_preview is null then
    return jsonb_build_object('batch_id',batch,'count',cardinality(targets),
      'preview_hash',preview_hash,'dependencies',dependencies,'deleted',0);
  end if;
  if cardinality(targets)<>1203 or expected_preview is distinct from preview_hash then
    raise exception '批次范围或商机数据与预览不一致，请重新核对';
  end if;
  if jsonb_array_length(dependencies)>0 then
    raise exception '商机仍有外键关联记录，永久删除已停止';
  end if;
  -- Fail closed if non-internal delete triggers could perform additional work.
  if exists(select 1 from pg_catalog.pg_trigger t where t.tgrelid='public.inquiries'::regclass
      and not t.tgisinternal and t.tgenabled<>'D' and (t.tgtype::integer & 8)<>0) then
    raise exception '商机表存在需审查的删除触发器，永久删除已停止';
  end if;

  delete from public.inquiries where id=any(targets);
  get diagnostics deleted=row_count;
  if deleted<>cardinality(targets) then raise exception '实际删除数量与预览不一致'; end if;

  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data)
  values(actor,'customer_import',batch,'approved_import_opportunities_purged',
    '项目负责人批准永久删除12月8日指定批次新增的商机',
    jsonb_build_object('count',cardinality(targets),'inquiry_ids',targets,'preview_hash',preview_hash),
    jsonb_build_object('deleted',deleted));
  return jsonb_build_object('batch_id',batch,'deleted',deleted);
end $$;

revoke all on function public.purge_dec08_imported_opportunities(text) from public,anon,service_role,crm_marketing_readonly;
grant execute on function public.purge_dec08_imported_opportunities(text) to authenticated;

commit;
