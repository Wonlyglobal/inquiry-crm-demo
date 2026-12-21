begin;
set local lock_timeout='5s';
-- Aggregate only, server clock and account. No form values, customer keys, IPs or text.
create table private.sales_usage_days(
 actor uuid not null, day_cn date not null, code text not null,
 hits integer not null check(hits between 1 and 86400), last_at timestamptz not null,
 primary key(actor,day_cn,code)
);
alter table private.sales_usage_days enable row level security;
create table private.sales_usage_start(started_at timestamptz not null default now());
insert into private.sales_usage_start default values;
alter table private.sales_usage_start enable row level security;
revoke all on private.sales_usage_days,private.sales_usage_start from public,anon,authenticated,service_role;

-- This schedule touches only derived UI counters. Never remove business history or access audits.
do $setup$
begin
 if exists(select from cron.job where jobname='crm-sales-usage-retention-v1') then
   raise exception 'Usage cleanup already scheduled';
 end if;
 perform cron.schedule('crm-sales-usage-retention-v1','5 16 * * *',$job$
   delete from private.sales_usage_days where day_cn < (now() at time zone 'Asia/Shanghai')::date - 89
 $job$);
end $setup$;

create function public.record_sales_usage(event_code text,expected_actor uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid(); stamp timestamptz:=clock_timestamp();
begin
 if actor_id is null or actor_id is distinct from expected_actor or auth.jwt()->>'role' is distinct from 'authenticated'
  or coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'false'
  or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')<>'false'
  or not exists(select from public.profiles p where p.id=actor_id and p.role='sales' and p.active
   and not p.must_change_password and not p.is_test_data and p.data_environment='production')
 then raise exception '账号无权记录'; end if;
 if event_code is null or event_code not in (
    'open:research',
    'open:outreach',
    'open:mailbox',
    'open:customers',
    'open:inquiries',
    'open:sales-leads',
    'open:sales-lead-entry',
    'open:sales-lead-details',
    'open:weekly-customers',
    'open:company-candidates',
    'open:sales-today',
    'open:follow-calendar',
    'open:exhibition-calendar',
    'open:visits',
    'open:whatsapp',
    'open:templates',
    'open:knowledge',
    'open:quotes',
    'open:fulfillment',
    'open:public-pool',
    'open:daily',
    'open:performance-360',
    'open:ai-advisor',
    'open:agent-world',
    'open:dashboard',
    'open:sop',
    'open:summary',
    'open:followup',
    'open:validity',
    'open:attribution',
    'open:journey',
    'open:events',
    'open:audit',
    'research_run',
    'research_save',
    'research_score',
    'research_verify',
    'research_auto',
    'research_auto_failed',
    'research_auto_gap',
    'research_missing',
    'research_domain',
    'research_failed',
    'research_save_failed',
    'research_wrong',
    'research_thin',
    'research_helpful',
    'outreach_generate',
    'outreach_update',
    'outreach_save',
    'outreach_copy',
    'outreach_send',
    'outreach_edited',
    'outreach_translate',
    'outreach_review',
    'outreach_auto_gap',
    'outreach_auto_address',
    'outreach_auto',
    'outreach_evidence',
    'outreach_address',
    'outreach_error',
    'outreach_save_failed',
    'outreach_send_failed',
    'outreach_copy_failed',
    'outreach_cancel',
    'outreach_send_cancel',
    'outreach_generic',
    'outreach_product',
    'outreach_helpful',
    'mail_write',
    'mail_material',
    'mail_preview',
    'mail_submit',
    'daily_draft',
    'daily_submit',
    'workspace_seen',
    'outreach_saved',
    'outreach_translate_error'
 ) then raise exception '无效操作类型';end if;
 insert into private.sales_usage_days as s(actor,day_cn,code,hits,last_at)
 values(actor_id,(stamp at time zone 'Asia/Shanghai')::date,event_code,1,stamp)
 on conflict(actor,day_cn,code) do update set hits=s.hits+1,last_at=excluded.last_at
 where s.last_at<=excluded.last_at-interval '1 second' and s.hits<86400;
 return found;
end $$;

create function public.sales_usage_review(from_day date,to_day date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); payload jsonb;
begin
 if viewer is distinct from 'c43bd3c2-6e3a-4228-99c7-dc95f33643f2'::uuid
  or auth.jwt()->>'role' is distinct from 'authenticated'
  or coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'false'
  or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')<>'false'
  or not exists(select from public.profiles p join auth.users u on u.id=p.id where p.id=viewer and p.role='owner'
   and p.active and not p.must_change_password and not p.is_test_data and p.data_environment='production'
   and lower(p.email)='chloelee@wonlyglobal.com' and lower(u.email)=lower(p.email))
  or exists(select from public.risk_user_controls where user_id=viewer and (sensitive_reveal_suspended or export_suspended or download_suspended))
 then raise exception '当前账号无权查看使用记录';end if;
 if from_day is null or to_day is null or to_day-from_day not between 0 and 30 or to_day>(now() at time zone 'Asia/Shanghai')::date
 then raise exception '请选择不超过31天的有效日期';end if;
 with bounds as (select from_day::timestamp at time zone 'Asia/Shanghai' lo,(to_day+1)::timestamp at time zone 'Asia/Shanghai' hi),
 people as (
  select p.id,p.full_name as name,(p.created_at at time zone 'Asia/Shanghai')::date as since_day,
   u.id is not null as account,(u.last_sign_in_at at time zone 'Asia/Shanghai')::date as last_login
  from public.profiles p left join auth.users u on u.id=p.id cross join bounds b
  where p.active and p.role='sales' and not p.is_test_data and p.data_environment='production' and p.created_at<b.hi
 ), history(actor,code,stamp) as (
  select a.actor_id,case when a.action='research_update' and a.reason like '%自动检索%' then 'research_auto_saved'
   when a.action='update' then 'inquiry_updated' else a.action end,a.created_at from public.audit_logs a,bounds b where a.created_at>=b.lo and a.created_at<b.hi
  and ((a.action='update' and a.entity_type='inquiry') or a.action in ('company_partial_research_requested','partial_company_research_saved','research_update','company_identity_search_requested',
    'outreach_public_evidence_compose','outreach_public_evidence_generated','outreach_final_copy_translation_saved','outreach_email_sent',
    'email_message_read','mailbox_message_sent','mailbox_message_scheduled','mailbox_scheduled_message_sent','inquiry_reply_email_sent',
    'multichannel_customer_opportunity_created','customer_csv_imported','customer_visit_created','customer_visit_updated',
    'mailbox_connected','inquiry_mail_history_viewed'))
  union all select a.actor_id,'identity_'||a.status,a.created_at from public.inquiry_research_attempts a,bounds b where a.created_at>=b.lo and a.created_at<b.hi
  union all select a.finalized_by,'outreach_finalized',a.finalized_at from public.outreach_final_copies a,bounds b where a.finalized_at>=b.lo and a.finalized_at<b.hi
  union all select a.actor_id,'lead_'||a.action,a.at from private.sales_lead_events a,bounds b where a.at>=b.lo and a.at<b.hi
   and a.action in ('recorded','contact_updated','profile_corrected','progress_updated','converted','grade_updated','no_new_declared','personal_detail_read','personal_list_read','workspace_read')
  union all select a.actor_id,'candidate_'||a.action,a.at from private.company_candidate_events a,bounds b where a.at>=b.lo and a.at<b.hi
   and a.action in ('claimed','promoted','workspace_read')
  union all select a.author_id,case when a.is_task then 'manual_task' else 'manual_follow' end,a.created_at
    from public.follow_ups a join public.inquiries i on a.inquiry_id=i.id cross join bounds b
    where a.created_at>=b.lo and a.created_at<b.hi and a.source='manual' and not i.is_test_data and not i.excluded_from_dashboard
  union all select a.sales_id,'report_submitted',a.submitted_at from public.daily_sales_reports a,bounds b
   where a.submitted_at>=b.lo and a.submitted_at<b.hi and a.status='submitted' and not a.is_simulated
  union all select a.created_by,'quotation_created',a.created_at from public.quotation_versions a join public.inquiries i on i.id=a.inquiry_id cross join bounds b
   where a.created_at>=b.lo and a.created_at<b.hi and not i.is_test_data and not i.excluded_from_dashboard
 ), daily as (
  select actor,code,(stamp at time zone 'Asia/Shanghai')::date as d,count(*) as n,max(stamp) as latest from history group by 1,2,3
  union all select actor,code,day_cn,hits,last_at from private.sales_usage_days where day_cn between greatest(from_day,(now() at time zone 'Asia/Shanghai')::date-89) and to_day
 )
 select jsonb_build_object('people',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'since',since_day,'account',account,'login',last_login) order by name,id) from people),'[]'),
 'rows',coalesce((select jsonb_agg(jsonb_build_object('p',actor,'k',code,'d',d,'n',n,'last',to_char(latest at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS')))
  from daily join people on people.id=actor where d>=since_day),'[]'),
 'start',(select to_char(greatest(min(started_at) at time zone 'Asia/Shanghai',date_trunc('day',now() at time zone 'Asia/Shanghai')-interval '89 days'),'YYYY-MM-DD HH24:MI') from private.sales_usage_start)) into payload;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data)
 values(viewer,'profile',viewer,'sales_usage_reviewed','查看业务员功能使用汇总',jsonb_build_object('from',from_day,'to',to_day));
 return payload;
end $$;
revoke all on function public.sales_usage_review(date,date),public.record_sales_usage(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.sales_usage_review(date,date),public.record_sales_usage(text,uuid) to authenticated;
commit;
