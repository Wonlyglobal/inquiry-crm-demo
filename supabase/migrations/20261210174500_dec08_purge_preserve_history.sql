begin;

create table private.dec08_purged_opportunity_history (
  inquiry_id uuid primary key,
  inquiry_no text not null,
  stage_history jsonb not null,
  research_job_ids uuid[] not null,
  archived_at timestamptz not null default clock_timestamp()
);
alter table private.dec08_purged_opportunity_history enable row level security;
revoke all on private.dec08_purged_opportunity_history from public,anon,authenticated,service_role,crm_marketing_readonly;

create or replace function public.purge_dec08_imported_opportunities(expected_preview text default null)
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
  archived integer;
  stage_count integer;
  job_count integer;
  moved integer;
begin
  if actor is null or private.current_crm_role() is distinct from 'owner'
     or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')='true' then
    raise exception '只有启用的 CRM 老板账号可以处理永久删除';
  end if;

  if expected_preview is not null then
    -- Stabilize the three tables across the preview checks and transfer.
    lock table public.inquiries, public.inquiry_stage_history, public.company_research_jobs
      in share row exclusive mode;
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

  select count(*) into stage_count
  from public.inquiry_stage_history where inquiry_id=any(targets);
  select count(*) into job_count
  from public.company_research_jobs where inquiry_id=any(targets);

  select encode(sha256(convert_to(jsonb_build_array(
    preview_hash,
    (select jsonb_agg(to_jsonb(h) order by h.id) from public.inquiry_stage_history h where h.inquiry_id=any(targets)),
    (select jsonb_agg(to_jsonb(j) order by j.id) from public.company_research_jobs j where j.inquiry_id=any(targets))
  )::text,'UTF8')),'hex') into preview_hash;

  for dependency in
    select c.conrelid::regclass as relation,c.conname,
      string_agg(format('child.%I = parent.%I',child.attname,parent.attname),' and ' order by k.position) as join_keys
    from pg_catalog.pg_constraint c
    cross join lateral unnest(c.conkey,c.confkey) with ordinality k(child_num,parent_num,position)
    join pg_catalog.pg_attribute child on child.attrelid=c.conrelid and child.attnum=k.child_num
    join pg_catalog.pg_attribute parent on parent.attrelid=c.confrelid and parent.attnum=k.parent_num
    where c.contype='f' and c.confrelid='public.inquiries'::regclass
      and not (
        (c.conrelid='public.inquiry_stage_history'::regclass and c.conname='inquiry_stage_history_inquiry_id_fkey')
        or (c.conrelid='public.company_research_jobs'::regclass and c.conname='company_research_jobs_inquiry_id_fkey')
      )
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
      'preview_hash',preview_hash,'blocking_dependencies',dependencies,'stage_history_count',stage_count,
      'research_job_count',job_count,'deleted',0);
  end if;
  if cardinality(targets)<>1203 or expected_preview is distinct from preview_hash then
    raise exception '批次范围或商机数据与预览不一致，请重新核对';
  end if;
  if jsonb_array_length(dependencies)>0 then
    raise exception '商机仍有外键关联记录，永久删除已停止';
  end if;
  -- Reject automatic side effects on any table this operation changes.
  if exists(select 1 from pg_catalog.pg_trigger t
    where not t.tgisinternal and t.tgenabled<>'D'
      and ((t.tgrelid in ('public.inquiries'::regclass,'public.inquiry_stage_history'::regclass)
          and (t.tgtype::integer & 8)<>0)
        or (t.tgrelid='public.company_research_jobs'::regclass and (t.tgtype::integer & 16)<>0))) then
    raise exception '存在需审查的触发器，永久删除已停止';
  end if;
  if exists(select 1 from pg_catalog.pg_constraint
    where contype='f' and confrelid='public.inquiry_stage_history'::regclass) then
    raise exception '阶段历史存在下游外键，永久删除已停止';
  end if;

  insert into private.dec08_purged_opportunity_history(inquiry_id,inquiry_no,stage_history,research_job_ids)
  select i.id,i.inquiry_no::text,
    coalesce((select jsonb_agg(to_jsonb(h) order by h.id)
      from public.inquiry_stage_history h where h.inquiry_id=i.id),'[]'::jsonb),
    array(select j.id from public.company_research_jobs j where j.inquiry_id=i.id order by j.id)
  from public.inquiries i where i.id=any(targets);
  get diagnostics archived=row_count;
  if archived<>cardinality(targets) then raise exception '商机编号归档数量不一致'; end if;

  delete from public.inquiry_stage_history where inquiry_id=any(targets);
  get diagnostics moved=row_count;
  if moved<>stage_count then raise exception '阶段历史归档数量不一致'; end if;

  update public.company_research_jobs set inquiry_id=null where inquiry_id=any(targets);
  get diagnostics moved=row_count;
  if moved<>job_count then raise exception '背调任务解除关联数量不一致'; end if;

  delete from public.inquiries where id=any(targets);
  get diagnostics deleted=row_count;
  if deleted<>cardinality(targets) then raise exception '实际删除数量与预览不一致'; end if;

  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data)
  values(actor,'customer_import',batch,'approved_import_opportunities_purged',
    '项目负责人批准永久删除12月8日指定批次新增的商机',
    jsonb_build_object('count',cardinality(targets),'inquiry_ids',targets,'preview_hash',preview_hash),
    jsonb_build_object('deleted',deleted,'archived_stage_history',stage_count,'retained_research_jobs',job_count));
  return jsonb_build_object('batch_id',batch,'deleted',deleted,
    'archived_stage_history',stage_count,'retained_research_jobs',job_count);
end $$;

revoke all on function public.purge_dec08_imported_opportunities(text) from public,anon,service_role,crm_marketing_readonly;
grant execute on function public.purge_dec08_imported_opportunities(text) to authenticated;

commit;
