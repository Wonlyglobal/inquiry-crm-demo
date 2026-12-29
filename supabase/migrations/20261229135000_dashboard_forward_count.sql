begin;
set local lock_timeout='3s';
-- Preserve the mobile reporting overrides when the mobile service is installed.
do $setup$
begin
 if to_regclass('private.mail_reporting_class') is null then
 create table private.mail_reporting_class (
 inquiry_id uuid primary key references public.inquiries(id),
 kind text not null check(kind in ('verify','supplement','service','duplicate','project','new')),
 changed_at timestamptz not null default now()
);
alter table private.mail_reporting_class enable row level security;
revoke all on private.mail_reporting_class from public,authenticated,anon,service_role,crm_marketing_readonly;
 end if;
end $setup$;

-- Explicit links apply to reporting only. No client grant or edit endpoint.
create table private.dashboard_inquiry_pairs(
 duplicate_id uuid primary key references public.inquiries(id),
 primary_id uuid not null references public.inquiries(id),
 recorded_at timestamptz not null default now(),
 recorded_by text not null default current_user,
 reason text not null check(length(trim(reason))>=8),
 revoked_at timestamptz,
 check(primary_id<>duplicate_id)
);
alter table private.dashboard_inquiry_pairs enable row level security;
revoke all on private.dashboard_inquiry_pairs from public,authenticated,anon,service_role,crm_marketing_readonly;

-- Identity plus a specific project, destination and product. Do not match
-- on a company name alone. An explicit new/project decision takes precedence.
create function private.dashboard_need_key(i public.inquiries)
returns text language sql stable set search_path='' as $$
 select case when (i.company_id is not null or i.contact_id is not null)
   and length(project)>=8 and project not in ('product enquiry','product inquiry','wonly product enquiry','catalog request','request for quotation','产品目录及报价咨询')
   and country not in ('','unknown','未明确','待确认','未知','-')
   and product not in ('','unknown','未明确','待确认','未知','其他','-')
 then jsonb_build_array(i.company_id,case when i.company_id is null then i.contact_id end,
                        project,country,product,lower(btrim(coalesce(i.quantity::text,''))))::text end
 from (select lower(regexp_replace(btrim(coalesce(i.project_name,'')),'[[:space:]]+',' ','g')) project,
              lower(btrim(coalesce(i.target_country,''))) country,
              lower(btrim(coalesce(i.product_category::text,''))) product) x
$$;
revoke all on function private.dashboard_need_key(public.inquiries) from public,anon,authenticated,service_role,crm_marketing_readonly;

create function private.dashboard_screened_batch(target_ids uuid[])
returns table(id uuid,origin text)
language sql stable set search_path='' as $$
 with visible as materialized (
   select o.id,o.origin from public.get_inquiry_channel_origins(target_ids) o
 )
 select v.id,case
   when v.origin <> 'official' then v.origin
   when m.kind in ('verify','supplement','service','duplicate') then 'communication'
   when i.validity is null or i.validity not in ('valid','pending') then 'intake'
   -- Explicitly registered / reviewed by operations, including social inquiries.
   when exists(select from private.official_social_corrections c
     where c.inquiry_id=v.id and c.revoked_at is null) then 'official'
   when exists(select from public.email_intake e join public.audit_logs a
     on a.entity_type='email_intake' and a.entity_id=e.id and a.actor_id is null
     and a.action='auto_screen_mail' and a.after_data->>'inquiry_id'=v.id::text
     and a.after_data->>'mechanism'='shared_inbox_v1' and a.after_data->>'label'='明确采购'
     where e.inquiry_id=v.id and e.trashed_at is null and e.triage_label='real'
       and e.auto_intent->>'converted'='true' and e.triaged_at is not null
       and e.processing_status in ('converted','researching','researched','registered','forwarded')) then 'official'
   -- Require successful central routing AND a matching system audit. Assignment
   -- by itself, generic forwarding and messages with a routing conflict do not qualify.
   when i.validity='valid' and exists(
     select from private.central_forward_route_events r
     join public.audit_logs a on a.entity_type='inquiry' and a.entity_id=r.inquiry_id
       and a.action='central_forward_route' and a.actor_id is null
       and a.after_data->>'email_message_id'=r.message_id::text
       and a.after_data->>'rule'=r.evidence->>'rule'
       and a.after_data->>'outcome'=r.outcome
       and a.after_data#>>'{state,validity}'='valid'
     where r.inquiry_id=v.id and r.evidence->>'actor'='mail_sync'
       and r.evidence->>'rule' in ('central-forward-v1','central-forward-v2')
       and ((r.evidence->>'kind'='central_received' and r.outcome='validity_confirmed')
         or (r.evidence->>'kind'='assignment_forward' and r.outcome in ('assigned','assignment_already_matches')))
   ) then 'official'
   -- A link or a "real" flag alone is not a conversion.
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
 left join private.mail_reporting_class m on m.inquiry_id=i.id
 where i.merged_into_id is null and i.archived_at is null and not i.excluded_from_dashboard
$$;
revoke all on function private.dashboard_screened_batch(uuid[]) from public,anon,authenticated,service_role,crm_marketing_readonly;

create or replace function public.get_dashboard_inquiry_origins(target_ids uuid[])
returns table(id uuid, origin text)
language sql stable security definer set search_path='' as $$
 with requested as materialized (
   -- The original authorization, team scope and 200-ID limit also apply to peers.
   select b.id,b.origin from private.dashboard_screened_batch(target_ids) b
 ), seeds as materialized (
   select i.id,i.company_id,i.contact_id,private.dashboard_need_key(i) k
   from requested b join public.inquiries i on i.id=b.id where b.origin='official'
 ), other_ids as (
   select p.primary_id id from seeds s join private.dashboard_inquiry_pairs p
     on p.duplicate_id=s.id and p.revoked_at is null
   union
   select i.id from seeds s join public.inquiries i on i.company_id=s.company_id
     where s.k is not null and s.k=private.dashboard_need_key(i)
   union
   select i.id from seeds s join public.inquiries i on i.contact_id=s.contact_id
     where s.company_id is null and s.k is not null and s.k=private.dashboard_need_key(i)
 ), batches as (
   select array_agg(t.id) ids from (
     select o.id,(row_number() over(order by o.id)-1)/200 batch from other_ids o
     where not exists(select from requested r where r.id=o.id)
   ) t group by t.batch
 ), qualified as materialized (
   select r.id from requested r where r.origin='official'
   union all
   select p.id from batches b cross join lateral private.dashboard_screened_batch(b.ids) p where p.origin='official'
 ), marked as materialized (
   select q.id,i.source,i.validity,i.created_at,m.kind,
    case when m.kind is null and not exists(select from private.dashboard_inquiry_pairs p
       where p.revoked_at is null and q.id in (p.primary_id,p.duplicate_id))
       then private.dashboard_need_key(i) end k
   from qualified q join public.inquiries i on i.id=q.id
   left join private.mail_reporting_class m on m.inquiry_id=q.id
 ), matches as (
   -- Avoid ambiguous clusters, unrelated repeat purchases and same-channel repeats.
   select k,(array_agg(id order by (validity='valid') desc,created_at,id))[1] winner
   from marked where k is not null group by k
   having count(*)>1 and count(*)=count(distinct source)
     and max(created_at)-min(created_at)<=interval '7 days'
 )
 select r.id,case when r.origin='official' and (
    (g.winner is not null and g.winner<>r.id)
    or exists(select from private.dashboard_inquiry_pairs p join marked main on main.id=p.primary_id
       where p.duplicate_id=r.id and x.kind is null and p.revoked_at is null and main.source<>x.source
         and (main.validity='valid' or x.validity='pending'))
 ) then 'communication' else r.origin end
 from requested r left join marked x on x.id=r.id left join matches g on g.k=x.k
$$;
revoke all on function public.get_dashboard_inquiry_origins(uuid[]) from public,anon,service_role;
grant execute on function public.get_dashboard_inquiry_origins(uuid[]) to authenticated,crm_marketing_readonly;
commit;
