begin;
set local lock_timeout='5s';
-- Files live under a service-only prefix in the existing private mail-files bucket.
-- Drafts and queued messages never share an object. A save only changes a pointer.
create table private.mail_picture_sets(
 id uuid primary key default gen_random_uuid(), actor uuid not null, box uuid not null,
 address text not null, slot text, job uuid unique, n smallint not null check(n between 1 and 10),
 created_at timestamptz not null default now(), bound_at timestamptz not null default now(), retired boolean not null default false,
 check(slot is null or job is null)
);
create index mail_picture_actor on private.mail_picture_sets(actor,created_at);
alter table private.mail_picture_sets enable row level security;
revoke all on private.mail_picture_sets from public,anon,authenticated,service_role,crm_marketing_readonly;

create function public.mail_picture_access(box_id uuid,note_key text,picture_id uuid,picture_count integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid:=private.mail_file_actor(); addr text; d jsonb; result uuid;
begin
 select lower(btrim(email)) into addr from public.mailbox_connections
 where id=box_id and user_id=a and mailbox_kind='personal' and status='connected';
 if addr is null or note_key='signature' then raise exception '邮箱不可用';end if;
 if note_key is not null then
  d:=public.personal_mail_note(box_id,note_key,'read',null);
 end if;
 if picture_id is not null then
  select id into result from private.mail_picture_sets p where p.id=picture_id and p.actor=a and p.box=box_id
    and p.address=addr and p.slot=note_key and not p.retired and p.job is null and d->>'picture_set'=p.id::text;
  if result is null then raise exception '草稿图片不可用';end if;
 else
  perform pg_advisory_xact_lock(hashtextextended(a::text,105));
  if (select count(*) from private.mail_picture_sets where actor=a and created_at>now()-interval '1 hour')>=100
   then raise exception '请稍后再试';end if;
  insert into private.mail_picture_sets(actor,box,address,slot,n)
   values(a,box_id,addr,note_key,picture_count) returning id into result;
 end if;
 return result;
end $$;

create function private.check_picture_note() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.note ? 'picture_set' then
  update private.mail_picture_sets p set bound_at=clock_timestamp() where p.id=(new.note->>'picture_set')::uuid and not p.retired
    and p.actor=new.actor and p.box=new.box and p.address=new.address and p.slot=new.slot and p.job is null
    and p.n=cardinality(string_to_array(new.note->>'body','【正文插图】'))-1
    and exists(select from storage.objects where bucket_id='mail-files' and name='inline/'||p.id::text)
    ;
  if not found then raise exception '草稿图片与正文不匹配';end if;
 end if;
 return new;
end $$;
create trigger check_picture_note before insert or update on private.personal_mail_notes
 for each row execute function private.check_picture_note();

create function private.bind_mail_pictures(job_id uuid,picture_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a uuid:=private.mail_file_actor();
begin
 update private.mail_picture_sets p set job=job_id,bound_at=clock_timestamp() from public.mail_outbox o
 join public.mailbox_connections c on c.id=o.mailbox_connection_id
 where o.id=job_id and o.sender_user_id=a and o.status='pending' and o.edge_scheduled
 and o.delivery_mode='scheduled' and o.created_at>=transaction_timestamp()
 and p.actor=a and p.id=picture_id and p.box=c.id and p.address=lower(btrim(c.email))
 and p.slot is null and p.job is null and not p.retired and p.created_at>now()-interval '2 hours'
 and p.n=cardinality(string_to_array(o.body_text,'【正文插图】'))-1
 and p.n+(select count(*) from private.mail_files where bundle=o.mail_bundle_id)<=100
 and exists(select from storage.objects where bucket_id='mail-files' and name='inline/'||p.id::text);
 if not found then raise exception '定时图片与邮件不匹配，请重新安排';end if;
end $$;

create function public.schedule_mail_with_pictures(
 target_connection_id uuid,target_inquiry_id uuid,recipient_email text,cc_list text[],mail_subject text,
 mail_body text,reply_message_id text,scheduled_for timestamptz,target_quotation_id uuid,enabled boolean,
 lead_id uuid,signature_text text,bundle_id uuid,picture_id uuid)
returns uuid language sql security invoker set search_path=''
begin atomic
 with scheduled as materialized (
  select case when bundle_id is null then
   public.schedule_mailbox_message_from_signed(target_connection_id,target_inquiry_id,recipient_email,cc_list,
    mail_subject,mail_body,reply_message_id,scheduled_for,target_quotation_id,enabled,lead_id,signature_text)
  else public.schedule_mail_with_files(target_connection_id,target_inquiry_id,recipient_email,cc_list,
    mail_subject,mail_body,reply_message_id,scheduled_for,target_quotation_id,enabled,lead_id,signature_text,bundle_id)
  end as job
 )
 select job from scheduled cross join lateral private.bind_mail_pictures(job,
    case when strpos(coalesce(signature_text,''),'【正文插图】')>0 then null else picture_id end);
end;

create function public.sending_picture_set(job_id uuid) returns uuid language sql stable security definer set search_path='' as $$
 select p.id from private.mail_picture_sets p join public.mail_outbox o on p.job=o.id
 join public.mailbox_connections c on c.id=p.box and c.user_id=p.actor
 where p.job=job_id and o.sender_user_id=p.actor and o.mailbox_connection_id=p.box and p.address=lower(btrim(c.email))
 and c.mailbox_kind='personal' and c.status='connected' and private.mail_files_allowed(p.actor)
 and o.status='sending' and o.edge_scheduled and o.delivery_mode='scheduled' and not p.retired
$$;

-- Retire before deleting storage objects. Never collect live drafts or retryable jobs.
create function public.retire_mail_pictures() returns setof uuid language sql security definer set search_path='' as $$
 update private.mail_picture_sets set retired=true where id in (
  select p.id from private.mail_picture_sets p where p.retired or
   (p.bound_at<now()-interval '2 hours'
    and not exists(select from private.personal_mail_notes d where d.actor=p.actor and d.box=p.box
     and d.address=p.address and d.slot=p.slot and d.note->>'picture_set'=p.id::text)
    and not exists(select from public.mail_outbox o where o.id=p.job and o.status not in ('sent','cancelled','failed')))
   order by created_at limit 50 for update skip locked
 ) returning id
$$;
create function public.finish_mail_picture_cleanup(removed uuid[]) returns void language sql security definer set search_path='' as $$
 delete from private.mail_picture_sets where retired and id=any(removed)
$$;
revoke all on function private.check_picture_note(),private.bind_mail_pictures(uuid,uuid),
 public.mail_picture_access(uuid,text,uuid,integer),public.sending_picture_set(uuid),
 public.retire_mail_pictures(),public.finish_mail_picture_cleanup(uuid[]),
 public.schedule_mail_with_pictures(uuid,uuid,text,text[],text,text,text,timestamptz,uuid,boolean,uuid,text,uuid,uuid)
 from public,anon,authenticated,service_role,crm_marketing_readonly;
grant execute on function public.mail_picture_access(uuid,text,uuid,integer),private.bind_mail_pictures(uuid,uuid),
 public.schedule_mail_with_pictures(uuid,uuid,text,text[],text,text,text,timestamptz,uuid,boolean,uuid,text,uuid,uuid)
 to authenticated;
grant execute on function public.sending_picture_set(uuid),public.retire_mail_pictures(),
 public.finish_mail_picture_cleanup(uuid[]) to service_role;
notify pgrst,'reload schema';
commit;
