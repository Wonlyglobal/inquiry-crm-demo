begin;
set local lock_timeout='5s';
-- The existing guarded collector remains authoritative for the actor, clock and 90-day retention.
alter table private.sales_usage_start add column login_since timestamptz not null default now();
do $install$
declare src text:=pg_get_functiondef('public.record_sales_usage(text,uuid)'::regprocedure);
begin
 if strpos(src,'''workspace_seen''')=0 or strpos(src,'''login_success''')>0 then raise exception 'unexpected event list';end if;
 execute replace(src,'''workspace_seen''','''workspace_seen'',''login_success''');
end $install$;

-- Only counts, hours and account keys leave this function. No message content or customer identifiers.
create function public.sales_behavior_review(from_day date,to_day date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare base jsonb; metrics jsonb;
 lo timestamptz:=from_day::timestamp at time zone 'Asia/Shanghai';
 hi timestamptz:=least((to_day+1)::timestamp at time zone 'Asia/Shanghai',now());
begin
 -- Same single-account gate, account risk controls, window limit and transactional access audit.
 base:=public.sales_usage_review(from_day,to_day);
 if base->'people' is null then raise exception 'missing review scope'; end if;
 with people as materialized (
   select (x->>'id')::uuid p,greatest(lo,pr.created_at) since
   from jsonb_array_elements(base->'people') x join public.profiles pr on pr.id=(x->>'id')::uuid
 ), projects as materialized (
   select i.id,i.owner_id p,i.company_id,i.source::text channel,i.created_at,i.assigned_at,i.first_valid_contact_at,i.first_contact_due_at,
     i.next_follow_up_at,i.status::text stage,i.won_at,i.deal_type,i.lead_priority,
     i.status::text not in ('won','lost') and i.validity is distinct from 'invalid' as live
   from public.inquiries i join people a on a.p=i.owner_id
   where i.data_environment='production' and not i.is_test_data and not i.excluded_from_dashboard
    and i.archived_at is null and i.merged_into_id is null and i.external_owner_name is null
 ), searches as (
   select a.actor_id p,count(*) searches,count(*)-count(distinct i.id) repeat_searches
   from public.audit_logs a join projects i on i.id=a.entity_id and i.p=a.actor_id
   join people u on u.p=a.actor_id
   where a.entity_type='inquiry' and a.action='company_identity_search_requested' and a.created_at>=u.since and a.created_at<hi group by 1
 ), key_leads as (
   select l.sales_id p,count(*) as grade_a,count(*) filter(where l.progress_at>=now()-interval '14 days' and l.progress_at<=now()) grade_a_recent,
    count(*) filter(where l.next_due_at<now() and (l.next_done_at is null or l.next_done_at<l.next_due_at)) grade_a_due
   from private.sales_leads l join people u on u.p=l.sales_id
   where l.customer_grade='A' and l.inquiry_id is null group by 1
 ), evidence as materialized (
   select a.actor_id p,a.entity_id company_id,a.created_at t,
    (nullif(btrim(a.after_data->>'main_business'),'') is not null and
     nullif(btrim(a.after_data->>'company_type'),'') is not null) complete
   from public.audit_logs a join people u on u.p=a.actor_id
   where a.entity_id is not null and a.entity_type='company' and a.action in ('research_update','partial_company_research_saved')
     and coalesce(a.reason,'') not like '%自动检索%' and a.created_at>=u.since and a.created_at<hi
 ), outreach as materialized (
   select a.actor_id p,a.entity_id project,a.created_at t,
    (select min(r.received_at) from public.email_messages r
      where r.direction='inbound' and r.received_at>=a.created_at and r.received_at<hi
       and r.mailbox_connection_id::text=a.after_data->>'mailbox_connection_id'
       and lower(btrim(r.sender_email))=nullif(lower(btrim(a.after_data->>'recipient')),'')
       and btrim(r.in_reply_to,' <>')=nullif(btrim(a.after_data->>'message_id',' <>'),'')) reply
   from public.audit_logs a join projects i on i.id=a.entity_id and i.p=a.actor_id
   join people u on u.p=i.p
   where a.action='outreach_email_sent' and a.entity_type='inquiry' and a.created_at>=u.since and a.created_at<hi
 ), touches as materialized (
   select f.author_id p,f.inquiry_id project,f.created_at t from public.follow_ups f
   join projects i on i.id=f.inquiry_id and i.p=f.author_id
   where f.source='manual' and not f.is_task and f.created_at<now()
   union all
   select b.user_id,e.inquiry_id,e.sent_at from public.email_messages e
   join public.mailbox_connections b on b.id=e.mailbox_connection_id and b.mailbox_kind='personal'
   join projects i on i.p=b.user_id and i.id=e.inquiry_id
   where e.direction='outbound' and e.sent_at<now()
   union all
   select a.actor_id,a.entity_id,a.created_at from public.audit_logs a join projects i on i.id=a.entity_id and i.p=a.actor_id
   where a.action in ('outreach_email_sent','inquiry_reply_email_sent') and a.entity_type='inquiry' and a.created_at<now()
 ), quotes as materialized (
   select q.created_by p,q.inquiry_id project,min(q.sent_at) first_sent,max(q.sent_at) last_sent
   from public.quotation_versions q join projects i on i.id=q.inquiry_id and i.p=q.created_by
   join people u on u.p=i.p where q.sent_at>=u.since and q.sent_at<hi group by 1,2
 ), leads as materialized (
   select l.sales_id p,l.id,l.recorded_at,l.acquired_on,l.inquiry_id,i.won_at,
    (nullif(btrim(l.company),'') is null or nullif(btrim(l.country),'') is null or
      (nullif(btrim(l.email),'') is null and nullif(btrim(l.phone),'') is null)) missing,
    row_number() over(partition by l.sales_id,coalesce(nullif(lower(btrim(l.email)),''),l.id::text) order by l.recorded_at,l.id)>1 repeated,
    i.id is not null and l.converted_at>=l.recorded_at and l.converted_at<hi converted,
    (select min(t) from evidence e where e.p=l.sales_id and e.company_id=i.company_id and t>=l.recorded_at) researched,
    (exists(select from public.mail_engagement m where m.sender=l.sales_id and m.source_lead_id=l.id and m.sent_at>=l.recorded_at and m.sent_at<hi)
     or exists(select from public.mail_outbox m where m.sender_user_id=l.sales_id and m.source_lead_id=l.id and m.status='sent' and m.sent_at>=l.recorded_at and m.sent_at<hi)
     or exists(select from public.email_messages e join public.mailbox_connections b on b.id=e.mailbox_connection_id
      where b.user_id=l.sales_id and b.mailbox_kind='personal' and e.direction='outbound'
        and e.sent_at>=l.recorded_at and e.sent_at<hi and lower(btrim(e.sender_email))=lower(btrim(b.email))
        and cardinality(e.recipient_emails)=1 and lower(btrim(e.recipient_emails[1]))=nullif(lower(btrim(l.email)),'')
        and (e.inquiry_id is null or e.inquiry_id=l.inquiry_id) and nullif(btrim(e.message_id,' <>'),'') is not null
        and not exists(select from private.sales_leads x where x.sales_id=l.sales_id and x.id<>l.id
          and lower(btrim(x.email))=lower(btrim(l.email)) and x.recorded_at<=e.sent_at))
     or exists(select from touches t where t.p=l.sales_id and t.project=i.id and t.t>=l.recorded_at and t.t<hi)) contacted
   from private.sales_leads l join people u on u.p=l.sales_id
   left join projects i on i.id=l.inquiry_id and i.p=l.sales_id
   where l.recorded_at>=u.since and l.recorded_at<hi and (l.inquiry_id is null or exists(select from public.inquiries ix where ix.id=l.inquiry_id and not ix.is_test_data and ix.data_environment='production' and not ix.excluded_from_dashboard and ix.archived_at is null and ix.merged_into_id is null))
 ), path as (
   select l.*,s.sent,s.replied,q.quoted from leads l
   left join lateral(select min(o.t) sent,min(o.reply) replied from outreach o where o.p=l.p and o.project=l.inquiry_id and o.t>=l.researched) s on true
   left join lateral(select min(v.sent_at) quoted from public.quotation_versions v where v.inquiry_id=l.inquiry_id and v.created_by=l.p and v.sent_at>=s.replied and v.sent_at<hi) q on true
 ),
 lead_totals as (
   select p,count(*) leads,count(*) filter(where converted) converted,count(*) filter(where contacted) contacted,
    count(distinct (recorded_at at time zone 'Asia/Shanghai')::date) lead_days,count(*) filter(where missing) missing,count(*) filter(where repeated) repeats,
    count(*) filter(where recorded_at at time zone 'Asia/Shanghai'>=date_trunc('month',recorded_at at time zone 'Asia/Shanghai')+interval '1 month - 3 days'
       and acquired_on<(recorded_at at time zone 'Asia/Shanghai')::date) late_batch,
    count(*) filter(where researched is not null) researched,count(sent) sent,count(replied) replied,count(quoted) quoted,
    count(*) filter(where won_at>=quoted and won_at<hi) won
   from path group by p
 ), transitions as (
   select i.p,entered_at,changed_by,from_status,to_status,
    lag(entered_at,1,i.created_at) over(partition by i.id order by entered_at,h.id) prior
   from public.inquiry_stage_history h join projects i on i.id=h.inquiry_id
 ), velocity as (
   select x.p,count(*) steps,sum(extract(epoch from x.entered_at-x.prior)/86400) step_days
   from transitions x join people u on u.p=x.p where x.entered_at>=u.since and x.entered_at<hi and x.entered_at>=x.prior and x.changed_by=x.p and
    array_position(array['received','qualified','contacted','quoted','sample_sent','negotiating','won'],to_status::text)>
    array_position(array['received','qualified','contacted','quoted','sample_sent','negotiating','won'],from_status::text)
   group by x.p
 ), project_detail as (
   select i.*,a.since,h.entered,h.moves,t.last_touch,t.period_touch,t.previous_touch,q.first_sent,q.last_sent,
    exists(select from touches z where z.project=i.id and z.t>q.last_sent+interval '1 minute' and z.t<hi) after_quote,
    (select max(v.sent_at) from public.quotation_versions v where v.inquiry_id=i.id and v.created_by=i.p and v.sent_at<now()) recent_quote
   from projects i join people a on a.p=i.p
   left join quotes q on q.project=i.id
   left join lateral (
    select max(entered_at) filter(where to_status::text=i.stage) entered,
     count(*) filter(where entered_at>=a.since and entered_at<hi and changed_by=i.p and
      array_position(array['received','qualified','contacted','quoted','sample_sent','negotiating','won'],to_status::text)>
      array_position(array['received','qualified','contacted','quoted','sample_sent','negotiating','won'],from_status::text)) moves
    from public.inquiry_stage_history where inquiry_id=i.id
   ) h on true
   left join lateral (
    select max(t) last_touch,min(t) filter(where t>=a.since and t<hi) period_touch,max(t) filter(where t<a.since) previous_touch
    from touches where project=i.id
   ) t on true
 ), project_totals as (
   select p,count(*) filter(where live) ongoing,
    count(*) filter(where live and lead_priority in ('P0','P1') and last_touch>=now()-interval '14 days') important_cared,
    count(*) filter(where live and deal_type='repeat_order') repeat_live,
    count(*) filter(where live and deal_type='repeat_order' and last_touch>=now()-interval '14 days') repeat_cared,
    count(*) filter(where assigned_at>=since and assigned_at<hi and channel in ('website','organic_search','email','whatsapp','feishu','social_media','google_ads','meta_ads','linkedin','exhibition')
      and not exists(select from public.audit_logs a where a.entity_type='inquiry' and a.entity_id=project_detail.id and a.action='multichannel_customer_opportunity_created')
      and not exists(select from private.sales_leads l where l.inquiry_id=project_detail.id)) official,
    count(*) filter(where live and coalesce(last_touch,assigned_at,created_at)<=now()-interval '14 days' and lead_priority in ('P0','P1')) priority_idle,
    count(*) filter(where live and lead_priority in ('P0','P1')) important,
    count(*) filter(where live and lead_priority in ('P0','P1') and coalesce(entered,created_at)<=now()-interval '30 days') stuck,
    count(*) filter(where live and coalesce(last_touch,assigned_at,created_at)<now()-interval '30 days') quiet,
    count(*) filter(where live and next_follow_up_at<now() and (last_touch is null or last_touch<next_follow_up_at)) overdue,
    count(*) filter(where live and recent_quote<=now()-interval '7 days' and (last_touch is null or last_touch<=recent_quote+interval '1 minute')) quote_idle,
    count(*) filter(where live and coalesce(entered,created_at)<=now()-interval '30 days') stalled,
    count(*) filter(where live and last_touch>=now()-interval '7 days') recent,
    sum(extract(epoch from now()-coalesce(entered,created_at))/86400) filter(where live) stage_days,
    count(*) filter(where moves>0) advanced,
    count(*) filter(where period_touch is not null) touched,
    count(*) filter(where live and coalesce(entered,created_at)<=now()-interval '30 days' and last_touch>=now()-interval '7 days') stalled_active,
    count(distinct company_id) filter(where period_touch>=previous_touch+interval '30 days') revived,
    count(*) filter(where deal_type='repeat_order' and period_touch is not null) repeat_follow,
    count(*) filter(where first_sent is not null) quotes,
    count(*) filter(where first_sent is not null and after_quote) followed,
    count(*) filter(where won_at>=first_sent and won_at<hi) quote_won,
    count(*) filter(where first_sent>=coalesce(assigned_at,created_at) and not exists(
     select from public.quotation_versions prior where prior.inquiry_id=project_detail.id and prior.sent_at<first_sent)) first_quotes,
    sum(extract(epoch from first_sent-coalesce(assigned_at,created_at))/3600) filter(where first_sent>=coalesce(assigned_at,created_at) and not exists(
     select from public.quotation_versions prior where prior.inquiry_id=project_detail.id and prior.sent_at<first_sent)) quote_hours,
    count(*) filter(where assigned_at>=since and assigned_at<hi and first_contact_due_at<hi) due,
    count(*) filter(where assigned_at>=since and assigned_at<hi and first_contact_due_at<hi and first_valid_contact_at between assigned_at and first_contact_due_at) on_time
   from project_detail group by p
 ), tasks as (
   select i.p,count(*) due_tasks,count(*) filter(where f.completed_at<=coalesce(f.original_due_at,f.next_follow_up_at)) finished_on_time,
    count(*) filter(where f.completed_at>coalesce(f.original_due_at,f.next_follow_up_at) or f.completed_at is null) late_tasks
   from public.follow_ups f join projects i on i.id=f.inquiry_id and i.p=f.author_id join people u on u.p=i.p
   where f.is_task and coalesce(f.original_due_at,f.next_follow_up_at)>=u.since and coalesce(f.original_due_at,f.next_follow_up_at)<hi group by i.p
 ), reminders as (
   select r.owner_id p,count(*) filter(where r.received_at>=a.since and r.received_at<hi) incoming,
    count(*) filter(where r.received_at>=a.since and r.replied_at>=r.received_at and r.replied_at<hi) answered,
    sum(extract(epoch from r.replied_at-r.received_at)/3600) filter(where r.received_at>=a.since and r.replied_at>=r.received_at and r.replied_at<hi) response_hours,
    count(*) filter(where r.status='open' and r.received_at<=now()-interval '48 hours') unanswered,
    count(*) filter(where r.status='open') pending
   from public.email_reply_reminders r join projects i on i.id=r.inquiry_id and i.p=r.owner_id
    join people a on a.p=i.p where r.status in ('open','replied') group by 1
 ), research as (
   select p,count(distinct company_id) studied,count(distinct company_id) filter(where complete) filled,
    count(*)-count(distinct company_id) revisits from evidence group by p
 ), direct as (
   select p,count(*) mailed,count(reply) responded,
    count(*) filter(where exists(select from touches t where t.project=o.project and t.t>o.reply and t.t<hi)) second_follow
   from outreach o group by p
 ), generation as (
   select a.actor_id p,a.entity_id project,min(a.created_at) generated from public.audit_logs a join projects i on i.id=a.entity_id and i.p=a.actor_id
    join people u on u.p=i.p where a.action='outreach_public_evidence_generated' and a.entity_type='inquiry' and a.created_at>=u.since and a.created_at<hi group by 1,2
 ), adoption as (
   select p,count(*) generated_projects,count(*) filter(where exists(select from public.outreach_final_copies c
     where c.inquiry_id=g.project and c.finalized_by=g.p and c.finalized_at>=g.generated and c.finalized_at<hi)) finalized_projects,
    count(*) filter(where exists(select from outreach o where o.project=g.project and o.t>=g.generated)) mailed_projects
   from generation g group by p
 )
 select jsonb_build_object('snapshot',to_char(now() at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI'),
  'loginSince',(select to_char(min(login_since) at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI') from private.sales_usage_start),
  'people',coalesce(jsonb_object_agg(a.p::text,coalesce(to_jsonb(l)-'p','{}')||coalesce(to_jsonb(j)-'p','{}')||
   coalesce(to_jsonb(r)-'p','{}')||coalesce(to_jsonb(b)-'p','{}')||coalesce(to_jsonb(d)-'p','{}')||coalesce(to_jsonb(g)-'p','{}')||coalesce(to_jsonb(v)-'p','{}')||coalesce(to_jsonb(s)-'p','{}')||coalesce(to_jsonb(k)-'p','{}')||coalesce(to_jsonb(y)-'p','{}')),'{}'))
 into metrics from people a left join lead_totals l on l.p=a.p left join project_totals j on j.p=a.p
  left join reminders r on r.p=a.p left join research b on b.p=a.p left join direct d on d.p=a.p left join adoption g on g.p=a.p left join velocity v on v.p=a.p left join searches s on s.p=a.p left join tasks k on k.p=a.p left join key_leads y on y.p=a.p;
 return base||jsonb_build_object('business',metrics);
end $$;
revoke all on function public.sales_behavior_review(date,date) from public,anon,service_role,authenticated;
grant execute on function public.sales_behavior_review(date,date) to authenticated;
notify pgrst,'reload schema';
commit;
