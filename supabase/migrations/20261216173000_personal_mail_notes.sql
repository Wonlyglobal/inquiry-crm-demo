begin;
create table private.personal_mail_notes(
 actor uuid not null references public.profiles(id) on delete cascade,
 box uuid not null references public.mailbox_connections(id) on delete cascade,
 address text not null, slot text not null, note jsonb not null,
 saved_at timestamptz not null default now(),primary key(actor,box,address,slot)
);
alter table private.personal_mail_notes enable row level security;
revoke all on private.personal_mail_notes from public,anon,authenticated,service_role;
create function public.personal_mail_note(box_id uuid, note_key text, operation text default 'read', payload jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.sales_lead_actor(); addr text; result jsonb;
begin
 select lower(btrim(email)) into addr from public.mailbox_connections where id=box_id and user_id=a.id and mailbox_kind='personal' and status='connected';
 if addr is null or note_key is null or note_key !~ '^(signature|new|lead:[a-f0-9-]{36}|reply:[a-f0-9-]{36})$' then raise exception '邮箱或草稿不可用'; end if;
 if note_key like 'lead:%' and not exists(select 1 from private.sales_leads where id=substr(note_key,6)::uuid and sales_id=a.id) then raise exception '线索不可用'; end if;
 if note_key like 'reply:%' and not exists(select 1 from public.email_messages where id=substr(note_key,7)::uuid and mailbox_connection_id=box_id and (inquiry_id is null or exists(select 1 from public.inquiries where id=email_messages.inquiry_id and owner_id=a.id))) then raise exception '回复不可用'; end if;
 if operation='read' then
  select note into result from private.personal_mail_notes where actor=a.id and box=box_id and address=addr and slot=note_key;
  return result;
 elsif operation='delete' then
  delete from private.personal_mail_notes where actor=a.id and box=box_id and address=addr and slot=note_key;
 elsif operation='save' and jsonb_typeof(payload)='object' and octet_length(payload::text)<=220000 then
  insert into private.personal_mail_notes values(a.id,box_id,addr,note_key,payload,now())
  on conflict(actor,box,address,slot) do update set note=excluded.note,saved_at=now();
 else raise exception '无法保存';end if;
 return 'true'::jsonb;
end $$;
revoke all on function public.personal_mail_note(uuid,text,text,jsonb) from public,anon,service_role;
grant execute on function public.personal_mail_note(uuid,text,text,jsonb) to authenticated;
commit;
