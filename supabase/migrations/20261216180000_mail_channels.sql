begin;
alter table public.mail_engagement add column has_cc boolean not null default false;
grant select(has_cc) on public.mail_engagement to authenticated;
alter table public.mail_outbox add column edge_scheduled boolean not null default false, add column track_interactions boolean not null default false, add column source_lead_id uuid;
create function private.configure_mail_tracking(job_id uuid,enabled boolean,lead_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.sales_lead_actor();
begin
 update public.mail_outbox o set edge_scheduled=true,track_interactions=enabled,source_lead_id=lead_id
 where o.id=job_id and o.created_at>=transaction_timestamp() and o.sender_user_id=a.id and o.status='pending' and o.delivery_mode='scheduled'
 and (lead_id is null or exists(select from private.sales_leads l where l.id=lead_id and l.sales_id=a.id
 and lower(trim(l.email))=lower(trim(o.recipient_email)) and l.inquiry_id is not distinct from o.inquiry_id));
 if not found then raise exception '定时发件或线索信息已变化，请核对';end if;
end $$;
create function public.schedule_mailbox_message_from_tracked(target_connection_id uuid,target_inquiry_id uuid,recipient_email text,cc_list text[],mail_subject text,mail_body text,reply_message_id text,scheduled_for timestamptz,target_quotation_id uuid,enabled boolean,lead_id uuid)
returns uuid language sql security invoker set search_path=''
begin atomic
 with scheduled as materialized (select public.schedule_mailbox_message_from(target_connection_id,target_inquiry_id,recipient_email,cc_list,mail_subject,mail_body,reply_message_id,scheduled_for,target_quotation_id) as job)
 select job from scheduled cross join lateral private.configure_mail_tracking(job,enabled,lead_id);
end;
create function public.scheduled_lead_valid(job_id uuid) returns boolean language sql security definer set search_path='' as $$
 select exists(select from public.mail_outbox o join private.sales_leads l on l.id=o.source_lead_id
 where o.id=job_id and o.status='sending' and l.sales_id=o.sender_user_id and lower(trim(l.email))=lower(trim(o.recipient_email))
 and l.inquiry_id is not distinct from o.inquiry_id)
$$;
revoke all on function public.scheduled_lead_valid(uuid) from public,anon,authenticated;
grant execute on function public.scheduled_lead_valid(uuid) to service_role;

-- Return only the actor's own unique lead address for matching under email_messages RLS.
create function private.lead_mail_address(target_id uuid)
returns table(addr text,since_at timestamptz,linked uuid,ambiguous_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare a public.profiles:=private.sales_lead_actor();
begin
 if a.role<>'sales' then return;end if;
 return query select lower(trim(l.email)),l.recorded_at,l.inquiry_id,
 (select min(x.recorded_at) from private.sales_leads x where x.sales_id=a.id and x.id<>l.id and lower(trim(x.email))=lower(trim(l.email)))
 from private.sales_leads l where l.id=target_id and l.sales_id=a.id and trim(l.email)<>'';
end $$;
create function public.personal_lead_mail_channels(target_id uuid)
returns table(subject text,sent_at timestamptz,opens integer,clicks integer,last_open timestamptz,
 last_click timestamptz,last_reply timestamptz,basis text,has_cc boolean)
language sql stable security invoker set search_path=''
begin atomic
 with messages as (
 select m.subject,m.sent_at,m.opens,m.clicks,m.last_open,m.last_click,c.match_basis,m.has_cc,
 m.connection_id,m.message_id,m.recipient
 from private.personal_lead_tracking_ids(target_id) c join public.mail_engagement m on m.id=c.event_id
 union all
 select distinct on (e.mailbox_connection_id,trim(both '<>' from trim(e.message_id)))
 e.subject,e.sent_at,null::integer,null::integer,null::timestamptz,null::timestamptz,'sync',coalesce(cardinality(e.cc_emails),0)>0,
 e.mailbox_connection_id,e.message_id,l.addr
 from private.lead_mail_address(target_id) l join public.email_messages e on e.direction='outbound' and e.sent_at>=l.since_at and (l.ambiguous_at is null or e.sent_at<l.ambiguous_at)
 and cardinality(e.recipient_emails)=1 and lower(trim(e.recipient_emails[1]))=l.addr and (e.inquiry_id is null or e.inquiry_id=l.linked)
 join public.mailbox_connections b on b.id=e.mailbox_connection_id and b.user_id=auth.uid() and b.mailbox_kind='personal'
 and lower(trim(e.sender_email))=lower(trim(b.email))
 where nullif(trim(both '<>' from trim(e.message_id)),'') is not null
 and not exists(select from public.mail_engagement t where t.connection_id=e.mailbox_connection_id
 and trim(both '<>' from trim(t.message_id))=trim(both '<>' from trim(e.message_id)))
 ), recent as (select * from messages order by sent_at desc limit 20)
 select m.subject,m.sent_at,m.opens,m.clicks,m.last_open,m.last_click,
 (select max(r.received_at) from public.email_messages r where r.direction='inbound' and r.mailbox_connection_id=m.connection_id
 and r.received_at>=m.sent_at and lower(trim(r.sender_email))=lower(trim(m.recipient))
 and trim(both '<>' from trim(r.in_reply_to))=nullif(trim(both '<>' from trim(m.message_id)),'')),
 m.match_basis,m.has_cc from recent m order by m.sent_at desc;
end;
revoke all on function private.configure_mail_tracking(uuid,boolean,uuid),private.lead_mail_address(uuid),public.personal_lead_mail_channels(uuid),public.schedule_mailbox_message_from_tracked(uuid,uuid,text,text[],text,text,text,timestamptz,uuid,boolean,uuid) from public,anon,service_role;
grant execute on function private.configure_mail_tracking(uuid,boolean,uuid),private.lead_mail_address(uuid),public.personal_lead_mail_channels(uuid),public.schedule_mailbox_message_from_tracked(uuid,uuid,text,text[],text,text,text,timestamptz,uuid,boolean,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
