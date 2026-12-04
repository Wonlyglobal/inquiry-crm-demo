begin;
-- Narrow invoker: original company RLS/UPDATE controls, no new table or visibility.
create or replace function public.save_partial_company_research(target_company uuid, expected_updated_at timestamptz, report jsonb, request_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor public.profiles; before_row public.companies; saved public.companies; item jsonb; official jsonb; working jsonb; clean_facts jsonb; summary text; business text; kind text; result jsonb;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'role','')='crm_marketing_readonly' or coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')='true' then raise exception '当前账号不可保存背调';end if;
 select * into actor from public.profiles where id=auth.uid() and active and not coalesce(is_test_data,false) and data_environment='production';
 if actor.id is null or actor.role not in ('owner','marketing','sales') then raise exception '当前角色不可保存背调';end if;
 select * into before_row from public.companies where id=target_company for update;
 if before_row.id is null then raise exception '公司不可见';end if;
 if before_row.research_sales_brief->'public_research'->>'request_id'=request_id::text then return jsonb_build_object('saved',true,'unchanged',true,'company_id',target_company,'report',before_row.research_sales_brief->'public_research');end if;
 if before_row.updated_at is distinct from expected_updated_at then raise exception '公司资料已更新，请重新读取后补空';end if;
 if report->>'schema' is distinct from 'partial-research-v1' or request_id is null or octet_length(report::text)>40000 or report->'company_registered'->>'name' is distinct from before_row.name or coalesce(report->'company_registered'->>'domain','') is distinct from coalesce(before_row.domain,'') or coalesce(report->'company_registered'->>'country','') is distinct from coalesce(before_row.country,'') then raise exception '背调主体或格式不符';end if;
 if exists(select 1 from jsonb_object_keys(report) k where k not in ('schema','request_id','researched_at','status','company_registered','facts','independently_verified_facts','source_checks','candidates','gaps','summary')) then raise exception '不允许额外字段';end if;
 if jsonb_typeof(report->'facts') is distinct from 'array' or jsonb_typeof(report->'gaps') is distinct from 'array' or jsonb_typeof(report->'source_checks') is distinct from 'array' or jsonb_typeof(report->'independently_verified_facts') is distinct from 'array' or report->'independently_verified_facts'<>'[]'::jsonb or jsonb_array_length(report->'facts')>12 then raise exception '只允许公开来源分项资料，不自动认定独立核验';end if;
 for item in select value from jsonb_array_elements(report->'facts') loop
  if item->>'verification' not in('official_self_report','public_candidate') or item->>'verification' is null or item->>'field' not in('profile','products','company_type','employee_count','employee_range') or item->>'field' is null or coalesce(length(item->>'fact'),0) not between 10 and 1200 or coalesce(item->>'source_url','')!~'^https://[a-zA-Z0-9.-]+(/[^[:space:]]*)?$' or coalesce(item->>'accessed_at','')!~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}T' then raise exception '事实缺少来源或核验类型';end if;
 end loop;
 select coalesce(jsonb_agg(f),'[]'::jsonb) into official from jsonb_array_elements(report->'facts') f where f->>'verification'='official_self_report';
 summary:=nullif(trim(report->>'summary'),'');if summary is null or length(summary)>6000 then raise exception '缺少限界摘要';end if;
 working:=case when jsonb_array_length(official)>0 then official else report->'facts' end;
 select case when f->>'verification'='public_candidate' then '候选资料：'||(f->>'fact') else f->>'fact' end into business from jsonb_array_elements(working) f where f->>'field'='profile' limit 1;
 select case when f->>'verification'='public_candidate' then '候选资料：'||(f->>'value') else f->>'value' end into kind from jsonb_array_elements(working) f where f->>'field'='company_type' limit 1;
 -- Correct only code-contaminated auto-facts from the exact previous generated report.
 -- Manual facts and the previous report remain in the append-only before/after audit.
 select coalesce(jsonb_agg(old),'[]'::jsonb) into clean_facts from jsonb_array_elements(coalesce(before_row.confirmed_facts,'[]'::jsonb)) old
 where not(coalesce(old->>'verification','')='official_self_report' and coalesce(old->>'relation','')='registered_domain_name_match'
  and coalesce(old->>'fact','')~'(__proto__|=>|\m(let|const|var)[[:space:]]+[a-zA-Z]+[[:space:]]*=)'
  and exists(select 1 from jsonb_array_elements(coalesce(before_row.research_sales_brief->'public_research'->'facts','[]'::jsonb)) generated where generated=old));
 report:=jsonb_set(report,'{request_id}',to_jsonb(request_id::text));
 update public.companies c set
  company_type=case when nullif(trim(c.company_type),'') is null then left(kind,300) else c.company_type end,
  main_business=case when nullif(trim(c.main_business),'') is null then business else c.main_business end,
  ai_summary=case when nullif(trim(c.ai_summary),'') is null or (before_row.research_sales_brief->'public_research'->>'schema'='partial-research-v1' and c.ai_summary=before_row.research_sales_brief->'public_research'->>'summary') then summary else c.ai_summary end,
  research_sales_brief=coalesce(c.research_sales_brief,'{}'::jsonb)||jsonb_build_object('public_research',report),
  confirmed_facts=clean_facts||(select coalesce(jsonb_agg(f),'[]'::jsonb) from jsonb_array_elements(official) f where not exists(select 1 from jsonb_array_elements(clean_facts) old where old->>'fact'=f->>'fact' and old->>'source_url'=f->>'source_url')),
  updated_at=clock_timestamp()
 where c.id=target_company returning * into saved;
 if saved.id is null then raise exception '无权编辑公司背调';end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason) values(actor.id,'company',target_company,'partial_company_research_saved',jsonb_build_object('company_type',before_row.company_type,'main_business',before_row.main_business,'ai_summary',before_row.ai_summary,'confirmed_facts',before_row.confirmed_facts,'public_research',before_row.research_sales_brief->'public_research'),jsonb_build_object('company_type',saved.company_type,'main_business',saved.main_business,'ai_summary',saved.ai_summary,'confirmed_facts',saved.confirmed_facts,'public_research',report),'用户授权按最可能匹配候选先填背调；候选字段明确标注，不自动变成核实身份或确认需求；保留人工值、客户身份、归属、阶段、风险、地址和原审计；官网披露与独立核验分开，不公开发布或发信');
 return jsonb_build_object('saved',true,'company_id',target_company,'updated_at',saved.updated_at,'report',report);
end $$;
revoke all on function public.save_partial_company_research(uuid,timestamptz,jsonb,uuid) from public,anon,service_role;
grant execute on function public.save_partial_company_research(uuid,timestamptz,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
