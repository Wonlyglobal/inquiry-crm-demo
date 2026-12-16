begin;
create table public.mail_engagement (
 id uuid primary key default gen_random_uuid(),
 sender uuid not null references public.profiles(id),
 inquiry_id uuid references public.inquiries(id) on delete cascade,
 subject text not null, recipient text not null,
 pixel_hash text unique not null, links jsonb not null,
 sent_at timestamptz, opens integer not null default 0, clicks integer not null default 0,
 last_open timestamptz, last_click timestamptz, last_path text
);
create index mail_engagement_sender on public.mail_engagement(sender,sent_at desc);
create index mail_engagement_inquiry on public.mail_engagement(inquiry_id);
create index mail_engagement_links on public.mail_engagement using gin(links);
alter table public.mail_engagement enable row level security;
revoke all on public.mail_engagement from public,anon,authenticated;
grant select(id,inquiry_id,subject,recipient,sent_at,opens,clicks,last_open,last_click,last_path) on public.mail_engagement to authenticated;
grant select,insert,update on public.mail_engagement to service_role;
create policy own_mail on public.mail_engagement for select to authenticated using (
 sender=(select auth.uid()) and sent_at is not null
 and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('owner','sales_manager','sales','marketing'))
 and (inquiry_id is null or exists(select 1 from public.inquiries i where i.id=mail_engagement.inquiry_id))
);
create function public.record_mail_event(digest_key text, count_hit boolean)
returns text language plpgsql security invoker set search_path='' as $$
declare dest text;
begin
 if count_hit then
  update public.mail_engagement set opens=opens+1,last_open=now()
   where pixel_hash=digest_key and sent_at>now()-interval '90 days'
   and (last_open is null or last_open<now()-interval '30 seconds');
  if found then return null; end if;
 end if;
 select links->>digest_key into dest from public.mail_engagement where links ? digest_key;
 if dest is not null and count_hit then
  update public.mail_engagement set clicks=clicks+1,last_click=now(),last_path=split_part(split_part(dest,'?',1),'#',1)
   where links ? digest_key and sent_at>now()-interval '90 days'
   and (last_click is null or last_click<now()-interval '30 seconds' or last_path is distinct from split_part(split_part(dest,'?',1),'#',1));
 end if;
 return dest;
end $$;
revoke execute on function public.record_mail_event(text,boolean) from public,anon,authenticated;
grant execute on function public.record_mail_event(text,boolean) to service_role;
commit;
