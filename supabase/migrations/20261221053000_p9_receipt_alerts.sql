begin;
-- Service worker only. A pending copy cannot identify a buyer or change ownership.
create or replace function public.wonly_p9_receipt_alerts() returns integer
language plpgsql security invoker set search_path='' set statement_timeout='4s' as $$
declare sent integer; standalone integer;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('p9_receipt_alerts',0)) then return 0; end if;
  with candidates as (
    select a.inquiry_id,a.event_key,a.received_at
    from public.website_intake_attempts a join public.inquiries i on i.id=a.inquiry_id
    where a.status='completed' and a.request_payload->>'delivery'='crm'
      and a.request_payload->>'form_version'='p7_1'
      and a.received_at between now()-interval '24 hours' and now()-interval '10 minutes'
      and i.source='website' and i.merged_into_id is null and i.validity<>'invalid'
      and a.request_payload::text !~* '(wonly_internal|P[0-9]+QA[0-9]+)'
      and not exists(select 1 from public.email_intake t where t.inquiry_id=a.inquiry_id
        and t.parsed_data->>'submission_id'=a.event_key and t.processing_status='converted')
  ), alerts as (
    select c.*,r.id as review_id,
      case when r.id is null then '官网询盘邮件回执待核查' else '官网询盘身份审核超时' end as title
    from candidates c left join lateral (
      select t.id from public.email_intake t where t.parsed_data->>'submission_id'=c.event_key
        and t.parsed_data->>'triage_reason'='website_identity_review'
        and t.processing_status='pending_review' and t.inquiry_id is null and t.trashed_at is null
        and lower(t.sender_email)='notify@web3forms.com' and lower(t.recipient_email)='inquiry@wonlyglobal.com'
      order by t.received_at,t.id limit 1
    ) r on true
  )
  insert into public.notifications(recipient_id,inquiry_id,type,title,body)
  select p.id,a.inquiry_id,'new_inquiry_email',a.title,
    case when a.review_id is null then 'CRM 已收件，请核查邮箱投递和同步，不要重复建单。'
    else '请在待分拣核对原件和提交编号，不能仅凭编号关联。待核记录 '||a.review_id::text end
  from alerts a cross join public.profiles p
  where p.active and p.role='marketing' and not exists(
    select 1 from public.notifications n where n.inquiry_id=a.inquiry_id
      and n.recipient_id=p.id and n.title=a.title)
  order by a.received_at limit 60;
  get diagnostics sent=row_count;
  -- An email-only submission can be held before an inquiry exists.
  with pending as (
    select t.id,t.received_at,'请核对待分拣原件，未找到已完成的官网收件。记录 '||t.id::text as note
    from public.email_intake t
    where t.processing_status='pending_review' and t.inquiry_id is null and t.trashed_at is null
      and t.received_at between now()-interval '24 hours' and now()-interval '10 minutes'
      and t.parsed_data->>'triage_reason'='website_identity_review'
      and lower(t.sender_email)='notify@web3forms.com' and lower(t.recipient_email)='inquiry@wonlyglobal.com'
      and coalesce(t.body_text,'') !~* '(wonly_internal|P[0-9]+QA[0-9]+)'
      and not exists(select 1 from public.website_intake_attempts a
        where a.event_key=t.parsed_data->>'submission_id' and a.status='completed')
  )
  insert into public.notifications(recipient_id,inquiry_id,type,title,body)
  select p.id,null,'new_inquiry_email','官网邮件待分拣超时',t.note
  from pending t cross join public.profiles p
  where p.active and p.role='marketing' and not exists(
    select 1 from public.notifications n where n.recipient_id=p.id
      and n.title='官网邮件待分拣超时' and n.body=t.note)
  order by t.received_at limit 60;
  get diagnostics standalone=row_count;
  return sent+standalone;
end $$;
revoke all on function public.wonly_p9_receipt_alerts() from public,anon,authenticated;
grant execute on function public.wonly_p9_receipt_alerts() to service_role;
commit;
