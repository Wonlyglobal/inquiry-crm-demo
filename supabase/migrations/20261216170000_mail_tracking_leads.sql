begin;
alter table public.mail_engagement add column source_lead_id uuid;
-- The public entry point first filters IDs under mail_engagement RLS.
create function private.tracking_lead_candidates(ids uuid[])
returns table(tracking_id uuid, lead_id uuid, label text, recorded date, basis text)
language plpgsql stable security definer set search_path='' as $$
declare a public.profiles:=private.sales_lead_actor();
begin
 if cardinality(ids)>100 then raise exception '最多核对 100 封邮件'; end if;
 return query
 with matches as (
   select m.id mid,l.id lid,coalesce(nullif(trim(l.company),''),nullif(trim(l.contact),''),'客户线索') title,
          l.recorded_on day_recorded,m.source_lead_id is not null direct,m.inquiry_id is not null linked,
          count(*) over(partition by m.id) n
   from public.mail_engagement m
   join private.sales_leads l on (l.id=m.source_lead_id or
     (m.source_lead_id is null and lower(trim(l.email))=lower(trim(m.recipient))))
     and l.recorded_at<=m.sent_at and (m.inquiry_id is null or m.inquiry_id=l.inquiry_id)
   join public.profiles p on p.id=l.sales_id
   where m.id=any(ids) and m.sender=a.id and m.sent_at is not null
     and trim(m.recipient) ~ '^[^@,;<>[:space:]]+@[^@,;<>[:space:]]+$'
     and p.role='sales' and p.active and not p.is_test_data and p.data_environment='production'
     and (a.role in ('owner','marketing') or p.id=a.id or
          (a.role='sales_manager' and private.crm_manager_covers_user(a.id,p.id)))
 )
 select distinct mid,case when n=1 then lid end,case when n=1 then title end,
        case when n=1 then day_recorded end,
        case when n>1 then 'multiple' when direct then 'direct' when linked then 'inquiry' else 'email' end
 from matches;
end $$;
create function public.mail_tracking_leads(target_ids uuid[])
returns table(tracking_id uuid, lead_id uuid, label text, recorded date, basis text)
language sql stable security invoker set search_path=''
begin atomic
 select * from private.tracking_lead_candidates(
   array(select m.id from public.mail_engagement m where cardinality(target_ids)<=100 and m.id=any(target_ids)));
end;
revoke all on function private.tracking_lead_candidates(uuid[]), public.mail_tracking_leads(uuid[]) from public,anon,service_role;
grant execute on function private.tracking_lead_candidates(uuid[]), public.mail_tracking_leads(uuid[]) to authenticated;
-- Resolve the same candidates in reverse, then reapply both mail RLS policies.
create function private.personal_lead_tracking_ids(target_id uuid)
returns table(event_id uuid, match_basis text)
language plpgsql stable security definer set search_path='' as $$
declare a public.profiles:=private.sales_lead_actor();
begin
 if a.role<>'sales' then return; end if;
 return query
 select c.tracking_id,c.basis from private.tracking_lead_candidates(array(
   select m.id from public.mail_engagement m join private.sales_leads l
     on l.id=target_id and l.sales_id=a.id
   where m.sender=a.id and m.sent_at>=l.recorded_at
     and (m.source_lead_id=l.id or (m.source_lead_id is null and lower(trim(m.recipient))=lower(trim(l.email))))
   order by m.sent_at desc,m.id limit 100
 )) c where c.lead_id=target_id;
end $$;
create function public.personal_lead_mail(target_id uuid)
returns table(subject text,sent_at timestamptz,opens integer,clicks integer,last_open timestamptz,
 last_click timestamptz,last_reply timestamptz,basis text)
language sql stable security invoker set search_path=''
begin atomic
 select m.subject,m.sent_at,m.opens,m.clicks,m.last_open,m.last_click,
 (select max(r.received_at) from public.email_messages r
   where r.direction='inbound' and r.mailbox_connection_id=m.connection_id
     and r.received_at>=m.sent_at and lower(trim(r.sender_email))=lower(trim(m.recipient))
     and trim(both '<>' from trim(r.in_reply_to))=nullif(trim(both '<>' from trim(m.message_id)),'')),
 c.match_basis
 from private.personal_lead_tracking_ids(target_id) c join public.mail_engagement m on m.id=c.event_id
 order by m.sent_at desc,m.id limit 20;
end;
revoke all on function private.personal_lead_tracking_ids(uuid),public.personal_lead_mail(uuid) from public,anon,service_role;
grant execute on function private.personal_lead_tracking_ids(uuid),public.personal_lead_mail(uuid) to authenticated;
commit;
