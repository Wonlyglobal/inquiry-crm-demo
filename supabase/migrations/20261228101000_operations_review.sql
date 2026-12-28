begin;
set local lock_timeout='4s';
-- Minimal internal acknowledgement. The source records, salesperson, deadlines
-- and performance score cannot be changed by this endpoint.
create table private.ops_checks(
 reviewer uuid not null, ticket text not null, checked_at timestamptz not null,
 outcome text not null check(outcome in ('reviewed','follow','resolved','reopen')),
 primary key(reviewer,ticket)
);
alter table private.ops_checks enable row level security;
revoke all on private.ops_checks from public,anon,authenticated,service_role,crm_marketing_readonly;

create function public.operations_review(target_key text default null,decision text default null)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='20s' as $$
declare
 today date:=(now() at time zone 'Asia/Shanghai')::date;
 reviewer_id uuid:=auth.uid(); stamp timestamptz:=now(); usage_data jsonb; entries jsonb; chosen jsonb;
begin
 -- The original single-reviewer gate includes current login, profile, JWT, risk and audit checks.
 usage_data:=public.sales_usage_review(today-7,today-1);
 if jsonb_typeof(usage_data->'people') is distinct from 'array' then raise exception '未获得核验人员范围';end if;
 if (target_key is null)<>(decision is null) or decision not in ('reviewed','follow','resolved','reopen')
 then raise exception '请选择有效的督办操作';end if;
 if decision is not null then perform pg_advisory_xact_lock(hashtext('ops-check:'||reviewer_id::text));end if;

 with people as materialized (
  select p.id uid,p.full_name staff,p.created_at joined
  from public.profiles p where exists(select from jsonb_array_elements(usage_data->'people') a where a->>'id'=p.id::text) and p.role='sales' and p.active and p.data_environment='production' and not p.is_test_data
 ), accounts as (
  select p.*,m.connected,m.synced,m.problem from people p cross join lateral (
   select count(*) filter(where b.status='connected') connected,
    max(b.last_synced_at) filter(where b.status='connected') synced,
    bool_or(b.status='error' or (b.status='connected' and (b.last_synced_at is null or b.last_synced_at<stamp-interval '24 hours'))) problem
   from public.mailbox_connections b where b.user_id=p.uid and b.mailbox_kind='personal'
    and lower(trim(b.email)) like '%@sales.wonlyglobal.com'
  ) m
 ), live as materialized (
  select i.id,i.inquiry_no::text num,i.owner_id uid,i.assigned_at,i.first_contact_due_at,i.first_valid_contact_at,
   i.expected_close_date,i.next_follow_up_at,i.company_id,i.created_at,
   coalesce(i.assigned_at,i.created_at) start_at
  from public.inquiries i join people p on p.uid=i.owner_id
  where not i.is_test_data and i.data_environment='production' and not i.excluded_from_dashboard
    and i.archived_at is null and i.merged_into_id is null and i.external_owner_name is null
    and i.status::text not in ('won','lost') and i.validity is distinct from 'invalid'
 ), origins as materialized (
  select o.id,o.origin from (
   select array_agg(id) ids from (select id,row_number() over(order by id) n from live
    where first_valid_contact_at is null and assigned_at is not null) b group by (n-1)/200
  ) x cross join lateral public.get_inquiry_channel_origins(x.ids) o
 ), last_quote as (
  select v.inquiry_id id,max(v.sent_at) at_time from public.quotation_versions v join live l on l.id=v.inquiry_id
   where v.status='sent' and v.sent_at<=stamp group by v.inquiry_id
 ), signals as (
  select l.id,max(t.last_open) at_time from live l join public.mail_engagement t
   on t.sender=l.uid and t.inquiry_id=l.id and t.sent_at>=l.start_at and t.opens>=2 and not t.has_cc
   and t.last_open between stamp-interval '7 days' and stamp group by l.id
 ), activity as (
  select distinct (r->>'p')::uuid uid from jsonb_array_elements(usage_data->'rows') r
  where (r->>'n')::int>0 and r->>'k' in (
   'lead_contact_updated','lead_profile_corrected','lead_recorded','lead_progress_updated','lead_converted','lead_grade_updated','lead_no_new_declared',
   'candidate_claimed','candidate_promoted','manual_follow','manual_task','report_submitted','quotation_created',
   'customer_visit_created','customer_visit_updated','multichannel_customer_opportunity_created','customer_csv_imported','research_update',
   'outreach_finalized','outreach_email_sent','inquiry_reply_email_sent','mailbox_message_sent','mailbox_message_scheduled')
 ), touches as (
  select f.inquiry_id id,f.created_at at_time from public.follow_ups f join live l on f.inquiry_id=l.id and f.author_id=l.uid
   where f.source='manual' and not f.is_task and f.created_at<=stamp
  union all
  select e.inquiry_id,e.sent_at from public.email_messages e join live l on e.inquiry_id=l.id
   join public.mailbox_connections b on b.id=e.mailbox_connection_id and b.user_id=l.uid
   where e.direction='outbound' and e.sent_at<=stamp
 ), recent as (
  select id,max(at_time) last_touch from touches group by id
 ), flags(kind,uid,project,num,due,anchor) as (
  select 'connect',uid,null::uuid,null::text,joined,joined from accounts where connected=0 and not coalesce(problem,false)
  union all select 'sync',uid,null,null,least(stamp,coalesce(synced,joined)+interval '24 hours'),coalesce(synced,joined)
   from accounts where problem
  union all select 'idle',p.uid,null,null,today::timestamp at time zone 'Asia/Shanghai',today::timestamp at time zone 'Asia/Shanghai'
   from people p where p.joined<=(today-7)::timestamp at time zone 'Asia/Shanghai'
    and (usage_data->>'start')::timestamp<=(today-7)::timestamp and not exists(select from activity x where x.uid=p.uid)
  union all select 'contact',l.uid,l.id,l.num,coalesce(l.first_contact_due_at,l.assigned_at+interval '24 hours'),l.assigned_at
   from live l join origins o on o.id=l.id and o.origin='official'
   where coalesce(l.first_contact_due_at,l.assigned_at+interval '24 hours')<stamp
  union all select 'reply',l.uid,l.id,l.num,min(r.received_at),max(r.received_at)
   from live l join public.email_reply_reminders r on r.inquiry_id=l.id and r.owner_id=l.uid
   where r.status='open' and r.received_at<=stamp group by l.uid,l.id,l.num
  union all select 'quote',l.uid,l.id,l.num,d.due,q.at_time
   from live l join last_quote q using(id) left join recent t using(id)
   cross join lateral (select case when l.next_follow_up_at>q.at_time then l.next_follow_up_at else q.at_time+interval '7 days' end due) d
   where d.due<stamp and (t.last_touch is null or t.last_touch<=q.at_time+interval '1 minute')
  union all select 'opens',l.uid,l.id,l.num,s.at_time,s.at_time
   from live l join signals s using(id) left join recent t using(id) where t.last_touch is null or t.last_touch<s.at_time
  union all select 'research',l.uid,l.id,l.num,l.start_at+interval '24 hours',l.start_at
   from live l left join public.companies c on c.id=l.company_id
   where l.start_at<stamp-interval '24 hours' and
   (c.id is null or c.research_status='company_match_required' or c.research_sales_brief#>>'{public_research,status}'='company_match_required' or nullif(trim(c.ai_summary),'') is null
    or nullif(trim(coalesce(c.research_sales_brief#>>'{public_research,summary}',c.research_sales_brief->>'decision_summary')),'') is null)
  union all select 'purchase',l.uid,l.id,l.num,(l.expected_close_date+1)::timestamp at time zone 'Asia/Shanghai',
    l.expected_close_date::timestamp at time zone 'Asia/Shanghai'
   from live l where l.expected_close_date<today
 ), keyed as (
  select f.*,p.staff,md5(concat_ws('|',f.kind,f.uid,f.project,extract(epoch from f.anchor),case when f.kind<>'sync' then extract(epoch from f.due) end)) ticket
  from flags f join people p using(uid)
 )
 select coalesce(jsonb_agg(jsonb_build_object('key',k.ticket,'kind',k.kind,'uid',k.uid,'name',k.staff,
  'project',k.project,'number',k.num,'due',k.due,'checked',o.checked_at,'state',
  case when o.outcome is null or o.outcome='reopen' or o.checked_at<stamp-interval '24 hours' then 'new' else o.outcome end)
  order by k.due,k.ticket),'[]') into entries from keyed k left join private.ops_checks o on o.ticket=k.ticket and o.reviewer=reviewer_id;

 if decision is not null then
  select j into chosen from jsonb_array_elements(entries) j where j->>'key'=target_key;
  if chosen is null then raise exception '该提醒已变化，请重新查询';end if;
  if decision='resolved' and chosen->>'kind' not in ('opens','idle') then raise exception '请先处理实际业务，刷新后自动解除';end if;
  insert into private.ops_checks(reviewer,ticket,checked_at,outcome) values(reviewer_id,target_key,stamp,decision)
   on conflict(reviewer,ticket) do update set checked_at=excluded.checked_at,outcome=excluded.outcome;
  delete from private.ops_checks where reviewer=reviewer_id and checked_at<stamp-interval '90 days';
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data)
   values(reviewer_id,'profile',(chosen->>'uid')::uuid,'ops_ticket_checked','运营督办核对',
    jsonb_build_object('ticket',target_key,'number',chosen->>'number','kind',chosen->>'kind','outcome',decision,'previous',chosen->>'state'));
  return jsonb_build_object('key',target_key,'state',case when decision='reopen' then 'new' else decision end,'checked',stamp);
 end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data)
  values(reviewer_id,'profile',reviewer_id,'ops_queue_read','读取运营督办清单',jsonb_build_object('count',jsonb_array_length(entries)));
 return jsonb_build_object('items',entries,'people',(select coalesce(jsonb_agg(jsonb_build_object('uid',id,'name',full_name) order by full_name,id),'[]')
   from public.profiles where id in (select (a->>'id')::uuid from jsonb_array_elements(usage_data->'people') a)),
  'at',stamp,'usageStart',usage_data->>'start','usage',usage_data,'from',today-7,'to',today-1,
  'outcomes',(select coalesce(jsonb_agg(row_to_json(z)),'[]') from (
    select owner_id uid,count(*) filter(where status='won' and won_at<today::timestamp at time zone 'Asia/Shanghai' and won_at>=((today-7)::timestamp at time zone 'Asia/Shanghai')) won,
     count(*) filter(where first_valid_contact_at>=((today-7)::timestamp at time zone 'Asia/Shanghai') and first_valid_contact_at<today::timestamp at time zone 'Asia/Shanghai') contacted
    from public.inquiries where not excluded_from_dashboard and not is_test_data and data_environment='production'
     and archived_at is null and merged_into_id is null and external_owner_name is null
     and owner_id in (select (a->>'id')::uuid from jsonb_array_elements(usage_data->'people') a)
    group by owner_id
  ) z),
  'history',(select coalesce(jsonb_agg(z order by z.at desc),'[]') from (
    select a.created_at as at,a.entity_id uid,a.after_data->>'kind' kind,a.after_data->>'outcome' outcome,a.after_data->>'number' as num
    from public.audit_logs a where a.actor_id=reviewer_id and a.action='ops_ticket_checked' and a.created_at>stamp-interval '7 days'
    order by a.created_at desc limit 100
  ) z));
end $$;
revoke all on function public.operations_review(text,text) from public,anon,service_role,crm_marketing_readonly;
grant execute on function public.operations_review(text,text) to authenticated;
commit;
