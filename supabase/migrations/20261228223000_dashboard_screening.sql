begin;
-- Reporting only. Keep the intake queue, manual corrections and original audit intact.
create function public.get_dashboard_inquiry_origins(target_ids uuid[])
returns table(id uuid, origin text)
language sql stable security definer set search_path=''
as $$
 with visible as materialized (
   -- Existing active-account, team/owner, production and 200-ID checks.
   select o.id,o.origin from public.get_inquiry_channel_origins(target_ids) o
 )
 select v.id,case
   when v.origin <> 'official' then v.origin
   when i.validity is null or i.validity not in ('valid','pending') then 'intake'
   -- Explicitly registered / reviewed by operations, including social inquiries.
   when exists(select from private.official_social_corrections c
     where c.inquiry_id=v.id and c.revoked_at is null) then 'official'
   -- A link, auto-forward or "real" flag alone is not a conversion.
   when exists(select from public.email_intake e join public.audit_logs a
     on a.entity_type='email_intake' and a.entity_id=e.id
     and a.action='convert_email_to_inquiry' and a.actor_id is not null
     and a.after_data->>'inquiry_id'=v.id::text
     where e.inquiry_id=v.id and e.trashed_at is null and e.triage_label='real'
       and e.triaged_by is not null and e.triaged_at is not null
       and e.processing_status in ('converted','researching','researched','registered','forwarded')) then 'official'
   -- Website forms can be screened directly via decide_inquiry_validity.
   when i.validity='valid' and exists(select from public.audit_logs a
     where a.entity_type='inquiry' and a.entity_id=v.id and a.action='update'
       and a.actor_id is not null and a.reason='确认询盘有效'
       and a.after_data->>'validity'='valid') then 'official'
   else 'intake' end
 from visible v join public.inquiries i on i.id=v.id
 where i.merged_into_id is null and i.archived_at is null and not i.excluded_from_dashboard
$$;
revoke all on function public.get_dashboard_inquiry_origins(uuid[]) from public,anon,service_role;
grant execute on function public.get_dashboard_inquiry_origins(uuid[]) to authenticated,crm_marketing_readonly;
commit;
