begin;

create table private.dec08_purged_customer_research (
  job_id uuid primary key,
  record jsonb not null,
  archived_at timestamptz not null default clock_timestamp()
);
alter table private.dec08_purged_customer_research enable row level security;
revoke all on private.dec08_purged_customer_research from public,anon,authenticated,service_role,crm_marketing_readonly;

create function public.purge_dec08_retained_customers(expected_preview text default null)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s'
as $$
declare
  actor uuid := auth.uid();
  batch constant uuid := '0e422b41-550d-4863-893a-48bb6326404b';
  companies uuid[];
  contacts uuid[];
  jobs uuid[];
  preview_hash text;
  blockers text[] := '{}';
  deleted integer;
  exporter uuid;
begin
  if actor is null or private.current_crm_role() is distinct from 'owner'
     or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')='true' then
    raise exception '只有启用的 CRM 老板账号可以处理永久删除';
  end if;

  if expected_preview is not null then
    -- Serialize with company_export_workspace before it generates the snapshot.
    lock table private.company_export_grants in share mode;
    for exporter in select requester_id from private.company_export_grants where active order by requester_id loop
      perform pg_advisory_xact_lock(hashtextextended('company-export:'||exporter::text,0));
    end loop;
    lock table public.companies,public.contacts,public.company_research_jobs,private.company_export_requests
      in share row exclusive mode;
  end if;

  select coalesce(array_agg(distinct c.id order by c.id),'{}') into companies
  from private.dec08_purged_opportunity_history h
  join public.audit_logs a on a.entity_id=h.inquiry_id
    and a.entity_type='inquiry' and a.action='multichannel_customer_opportunity_created'
  join private.customer_table_import_batches b on b.id=batch and b.actor_id=a.actor_id
  join public.companies c on a.after_data->>'company_id'=c.id::text and c.created_by=b.actor_id
  where c.created_at >= '2026-12-08 13:10:17+08'::timestamptz
    and c.created_at < '2026-12-08 13:10:18+08'::timestamptz
    and c.data_environment='production' and not coalesce(c.is_test_data,false);

  if expected_preview is not null then
    perform c.id from public.companies c where c.id=any(companies) order by c.id for update;
    perform c.id from public.contacts c where c.company_id=any(companies) order by c.id for update;
  end if;

  select coalesce(array_agg(c.id order by c.id),'{}') into contacts
  from public.contacts c where c.company_id=any(companies);
  select coalesce(array_agg(j.id order by j.id),'{}') into jobs
  from public.company_research_jobs j where j.company_id=any(companies);

  if exists(select 1 from public.contacts c join public.companies p on p.id=c.company_id where c.id=any(contacts)
    and (c.created_by is distinct from p.created_by or c.created_at < '2026-12-08 13:10:17+08'::timestamptz
      or c.created_at >= '2026-12-08 13:10:18+08'::timestamptz
      or c.data_environment is distinct from 'production' or coalesce(c.is_test_data,false))) then
    blockers:=array_append(blockers,'发现批次外联系人');
  end if;
  if exists(select 1 from public.company_research_jobs j where j.id=any(jobs) and (j.inquiry_id is not null or not exists(
    select 1 from private.dec08_purged_opportunity_history a where j.id=any(a.research_job_ids)))) then
    blockers:=array_append(blockers,'发现批次外背调任务');
  end if;
  if exists(select 1 from public.inquiries i where i.company_id=any(companies) or i.contact_id=any(contacts))
    or exists(select 1 from public.customer_documents d where d.company_id=any(companies))
    or exists(select 1 from public.risk_cases r where r.company_id=any(companies)) then
    blockers:=array_append(blockers,'发现关联商机、客户文档或风险记录');
  end if;
  if exists(select 1 from private.company_export_requests q
    where q.status in ('pending','approved') and q.expires_at>clock_timestamp()
    and (exists(select 1 from jsonb_array_elements(coalesce(q.snapshot->'customers','[]'::jsonb)) r
           where (r->>'id')::uuid=any(companies))
      or exists(select 1 from jsonb_array_elements(coalesce(q.snapshot->'contacts','[]'::jsonb)) r
           where (r->>'id')::uuid=any(contacts)))) then
    blockers:=array_append(blockers,'存在仍可领取的导出快照');
  end if;
  if exists(select 1 from pg_catalog.pg_constraint c where c.contype='f'
    and c.confrelid in ('public.companies'::regclass,'public.contacts'::regclass,'public.company_research_jobs'::regclass)
    and (c.conrelid,c.conname) not in (
      ('public.contacts'::regclass,'contacts_company_id_fkey'),
      ('public.company_research_jobs'::regclass,'company_research_jobs_company_id_fkey'),
      ('public.customer_documents'::regclass,'customer_documents_company_id_fkey'),
      ('public.inquiries'::regclass,'inquiries_company_id_fkey'),
      ('public.inquiries'::regclass,'inquiries_contact_id_fkey'),
      ('public.risk_cases'::regclass,'risk_cases_company_id_fkey'))) then
    blockers:=array_append(blockers,'发现需核对的外键约束');
  end if;
  if exists(select 1 from pg_catalog.pg_trigger t
    where not t.tgisinternal and t.tgenabled<>'D' and (t.tgtype::integer & 8)<>0
      and t.tgrelid in ('public.companies'::regclass,'public.contacts'::regclass,'public.company_research_jobs'::regclass)
      and not (t.tgrelid='public.contacts'::regclass
        and t.tgname='contacts_refresh_data_quality'
        and md5(pg_get_triggerdef(t.oid))='8e27b84c031876aff518b49d6df42fd9'
        and exists(select 1 from pg_catalog.pg_proc p where p.oid=t.tgfoid
          and md5(p.prosrc)='4b72e248ce72b4186407a281eb73a229'))) then
    blockers:=array_append(blockers,'发现需核对的删除触发器');
  end if;

  select encode(sha256(convert_to(jsonb_build_array(
    (select jsonb_agg(to_jsonb(c) order by c.id) from public.companies c where c.id=any(companies)),
    (select jsonb_agg(to_jsonb(c) order by c.id) from public.contacts c where c.id=any(contacts)),
    (select jsonb_agg(to_jsonb(j) order by j.id) from public.company_research_jobs j where j.id=any(jobs))
  )::text,'UTF8')),'hex') into preview_hash;

  if expected_preview is null then
    return jsonb_build_object('company_count',cardinality(companies),'contact_count',cardinality(contacts),
      'job_count',cardinality(jobs),'blocking_dependencies',blockers,'preview_hash',preview_hash);
  end if;
  if cardinality(companies)<>1203 or cardinality(contacts)<>1203 or cardinality(jobs)<>1203
    or cardinality(blockers)>0 or expected_preview is distinct from preview_hash then
    raise exception '批次范围、关联或数据已变化，请重新核对';
  end if;

  insert into private.dec08_purged_customer_research(job_id,record)
  select j.id,to_jsonb(j) from public.company_research_jobs j where j.id=any(jobs);
  delete from public.company_research_jobs where id=any(jobs);
  get diagnostics deleted=row_count;
  if deleted<>cardinality(jobs) then raise exception '背调任务归档数量不一致'; end if;
  delete from public.contacts c where c.id=any(contacts);
  get diagnostics deleted=row_count;
  if deleted<>cardinality(contacts) then raise exception '联系人删除数量不一致'; end if;
  delete from public.companies c where c.id=any(companies);
  get diagnostics deleted=row_count;
  if deleted<>cardinality(companies) then raise exception '公司删除数量不一致'; end if;

  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data)
  values(actor,'customer_import',batch,'approved_import_customers_purged','项目负责人批准清理12月8日批次留存的公司和联系人',
    jsonb_build_object('company_ids',companies,'contact_ids',contacts,'job_ids',jobs,'preview_hash',preview_hash),
    jsonb_build_object('companies_deleted',deleted,'contacts_deleted',cardinality(contacts),'research_jobs_archived',cardinality(jobs)));

  return jsonb_build_object('companies_deleted',deleted,'contacts_deleted',cardinality(contacts),'research_jobs_archived',cardinality(jobs));
end $$;

revoke all on function public.purge_dec08_retained_customers(text) from public,anon,service_role,crm_marketing_readonly;
grant execute on function public.purge_dec08_retained_customers(text) to authenticated;
commit;
