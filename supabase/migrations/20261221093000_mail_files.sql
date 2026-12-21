begin;
set local lock_timeout='5s';
-- Private, immutable objects. A mail contains random capabilities, never object keys.
insert into storage.buckets(id,name,public,file_size_limit)
 values('mail-files','mail-files',false,52428800);
create table private.mail_bundles(
 id uuid primary key default gen_random_uuid(), sender uuid not null references public.profiles,
 created_at timestamptz not null default now(), days integer not null check(days in(7,30,90)),
 job uuid unique, attempt uuid unique, engagement uuid, sent_at timestamptz, expires_at timestamptz,
 revoked_at timestamptz, removed_at timestamptz, subject text, recipient text, inquiry uuid
);
create index mail_bundle_owner on private.mail_bundles(sender,created_at desc);
create table private.mail_files(
 id uuid primary key default gen_random_uuid(), bundle uuid not null references private.mail_bundles,
 ordinal bigint generated always as identity, filename text not null, bytes bigint not null check(bytes between 1 and 4294967296), material text, verified_version text, member_email text,
 digest bytea unique, requests bigint not null default 0, last_request timestamptz
);
create index mail_files_by_bundle on private.mail_files(bundle);
alter table private.mail_bundles enable row level security;
alter table private.mail_files enable row level security;
revoke all on private.mail_bundles,private.mail_files from public,anon,authenticated,crm_marketing_readonly,service_role;
alter table public.mail_outbox add column mail_bundle_id uuid unique;

create function private.mail_files_allowed(actor uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles p where p.id=actor and p.active and p.role in ('sales','sales_manager','marketing','owner')
  and not p.is_test_data and p.data_environment='production')
 and not exists(select from public.risk_user_controls where user_id=actor and
 (download_suspended or export_suspended or sensitive_reveal_suspended))
$$;
create function private.mail_file_actor() returns uuid language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or auth.jwt()->>'role' is distinct from 'authenticated'
 or coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'false'
 or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')<>'false'
 or not private.mail_files_allowed(auth.uid()) then raise exception '当前账号不可外发文件';end if;
 return auth.uid();
end $$;

create function public.start_mail_files(items jsonb,valid_days integer) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.mail_file_actor(); b uuid; f jsonb; n text; m text; total bigint:=0; local_bytes bigint:=0;
begin
 if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 100
 or valid_days is null or valid_days not in(7,30,90) then raise exception '请核对附件数量和有效期';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,104));
 if (select count(*) from private.mail_bundles where sender=actor and created_at>now()-interval '1 hour')>=100
 then raise exception '附件上传过于频繁，请稍后再试';end if;
 insert into private.mail_bundles(sender,days) values(actor,valid_days) returning id into b;
 for f in select * from jsonb_array_elements(items) loop
  n:=btrim(f->>'name');m:=nullif(f->>'material','');
  if coalesce(length(n),0) not between 1 and 180 or n~'[[:cntrl:]/\\<>]' or n~'[‪-‮⁦-⁩]'
   or n!~*'[.](pdf|docx?|xlsx?|pptx?|txt|csv|jpe?g|png|webp|zip|gz|mp4|mov|webm|dwg|dxf|step|stp|rar|7z)$'
   or coalesce(f->>'size','')!~'^[1-9][0-9]{0,9}$' or (m is not null and m!~'^[a-zA-Z0-9_-]{1,100}$')
  then raise exception '文件名、格式或大小不支持';end if;
  total:=total+(f->>'size')::bigint;
  if m is null then
   local_bytes:=local_bytes+(f->>'size')::bigint;
   if local_bytes>52428800 then raise exception '本地文件合计不能超过 50 MB，请从物料库选择';end if;
  elsif valid_days>30 then raise exception '物料分享最多 30 天';end if;
  if total>4294967296 then raise exception '附件合计不能超过 4 GB';end if;
  insert into private.mail_files(bundle,filename,bytes,material) values(b,n,(f->>'size')::bigint,m);
 end loop;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data)
 values(actor,'profile',actor,'mail_files_staged','准备邮件限时附件',jsonb_build_object('bundle',b,'bytes',total,'days',valid_days,'count',jsonb_array_length(items)));
 -- Preserve the input order even for identical filenames.
 return jsonb_build_object('bundle',b,'files',(select jsonb_agg(jsonb_build_object('id',id,'material',material) order by ordinal) from private.mail_files where bundle=b));
end $$;

create function private.mail_upload_allowed(object_name text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.mail_files f join private.mail_bundles b on f.bundle=b.id
 where b.sender=private.mail_file_actor() and f.material is null and object_name=b.id::text||'/'||f.id::text
 and b.attempt is null and b.job is null and b.revoked_at is null and b.created_at>now()-interval '2 hours')
$$;
create policy mail_upload_insert on storage.objects for insert to authenticated
 with check(bucket_id='mail-files');
-- Existing broad policies cannot authorize overwrites or reads from this bucket.
create policy mail_files_only_members on storage.objects as restrictive for insert to public
 with check(bucket_id<>'mail-files' or current_user='authenticated');
create policy mail_files_only_reserved on storage.objects as restrictive for insert to authenticated
 with check(case when bucket_id='mail-files' then private.mail_upload_allowed(name) else true end);
create policy mail_files_no_read on storage.objects as restrictive for select to public using(bucket_id<>'mail-files');
create policy mail_files_no_change on storage.objects as restrictive for update to public using(bucket_id<>'mail-files') with check(bucket_id<>'mail-files');
create policy mail_files_no_delete on storage.objects as restrictive for delete to public using(bucket_id<>'mail-files');

create function public.mail_material_target(file_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('bundle',b.id,'asset',f.material,'bytes',f.bytes,'name',f.filename) from private.mail_files f
 join private.mail_bundles b on f.bundle=b.id where f.id=file_id and f.material is not null
 and b.sender=private.mail_file_actor() and b.created_at>now()-interval '2 hours' and b.revoked_at is null and b.job is null and b.attempt is null
$$;
create function public.confirm_mail_material(file_id uuid,actor uuid,version_hash text,account text) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if version_hash is null or version_hash!~'^[a-f0-9]{64}$' or not private.mail_files_allowed(actor)
  or not exists(select from auth.users u where u.id=actor and u.email_confirmed_at is not null and lower(btrim(u.email))=account)
 then return false;end if;
 update private.mail_files f set verified_version=version_hash,member_email=account
 from private.mail_bundles b where f.id=file_id and f.material is not null and f.verified_version is null
 and f.bundle=b.id and b.sender=actor and b.attempt is null and b.job is null and b.revoked_at is null and b.created_at>now()-interval '2 hours';
 return found;
end $$;
create function private.check_mail_objects(bid uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from private.mail_files where bundle=bid) or exists(
 select from private.mail_files f left join storage.objects o on o.bucket_id='mail-files' and o.name=bid::text||'/'||f.id::text
 where f.bundle=bid and (
 (f.material is null and (o.metadata->>'size')::bigint is distinct from f.bytes)
 or (f.material is not null and (f.verified_version is null or not exists(
   select from auth.users u join private.mail_bundles parent on parent.sender=u.id where parent.id=f.bundle
    and u.email_confirmed_at is not null and lower(btrim(u.email))=f.member_email)))))
 then raise exception '附件上传不完整，请重新选择后重试';end if;
end $$;
create function private.bind_mail_bundle(job_id uuid,bid uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.mail_file_actor();
begin
 update private.mail_bundles set job=job_id where id=bid and sender=actor and job is null and attempt is null
 and revoked_at is null and created_at>now()-interval '2 hours';
 if not found then raise exception '附件已失效或已被使用';end if;
 perform private.check_mail_objects(bid);
 update public.mail_outbox set mail_bundle_id=bid where id=job_id and sender_user_id=actor and mail_bundle_id is null
 and created_at>=transaction_timestamp() and status='pending' and delivery_mode='scheduled' and edge_scheduled;
 if not found then raise exception '定时邮件与附件不匹配';end if;
end $$;
create function public.schedule_mail_with_files(
 target_connection_id uuid,target_inquiry_id uuid,recipient_email text,cc_list text[],mail_subject text,
 mail_body text,reply_message_id text,scheduled_for timestamptz,target_quotation_id uuid,enabled boolean,
 lead_id uuid,signature_text text,bundle_id uuid)
returns uuid language sql security invoker set search_path=''
begin atomic
 with scheduled as materialized(select public.schedule_mailbox_message_from_signed(target_connection_id,target_inquiry_id,
  recipient_email,cc_list,mail_subject,mail_body,reply_message_id,scheduled_for,target_quotation_id,enabled,lead_id,signature_text) job)
 select job from scheduled cross join lateral private.bind_mail_bundle(job,bundle_id);
end;

-- Only trusted delivery workers can mint a capability. A retry rotates it.
create function public.prepare_mail_files(bid uuid,actor uuid,job_id uuid,tracking_id uuid,mail_subject text,mail_to text,ref_id uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare b private.mail_bundles; f private.mail_files; key text; links jsonb:='[]'; a uuid:=gen_random_uuid();
begin
 select * into b from private.mail_bundles where id=bid and sender=actor and job is not distinct from job_id
  and sent_at is null and revoked_at is null and removed_at is null for update;
 if not found or not private.mail_files_allowed(actor) or
 (job_id is null and (b.attempt is not null or b.created_at<=now()-interval '2 hours')) or
 (job_id is not null and not exists(select from public.mail_outbox o where o.id=job_id and o.sender_user_id=actor and o.mail_bundle_id=bid and o.status='sending' and o.edge_scheduled))
 then raise exception '附件已使用、过期或不可发送';end if;
 perform private.check_mail_objects(bid);
 update private.mail_bundles set attempt=a,engagement=tracking_id,subject=left(mail_subject,300),recipient=left(mail_to,320),inquiry=ref_id where id=bid;
 for f in select * from private.mail_files where bundle=bid order by ordinal loop
  key:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  update private.mail_files set digest=sha256(convert_to(key,'UTF8')) where id=f.id;
  links:=links||jsonb_build_array(jsonb_build_object('name',f.filename,'key',key,'size',f.bytes));
 end loop;
 return jsonb_build_object('attempt',a,'files',links,'days',b.days);
end $$;
create function public.activate_mail_files(delivery uuid) returns void language plpgsql security definer set search_path='' as $$
declare b private.mail_bundles;
begin
 update private.mail_bundles set sent_at=now(),expires_at=now()+days*interval '1 day'
 where attempt=delivery and revoked_at is null and sent_at is null returning * into b;
 if not found then
  if exists(select from private.mail_bundles where attempt=delivery and sent_at is not null) then return;end if;
  raise exception '附件未激活';
 end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data)
 values(b.sender,'profile',b.sender,'mail_files_sent','邮件限时附件已激活',jsonb_build_object('bundle',b.id,'expires',b.expires_at,'job',b.job,'tracking',b.engagement));
end $$;

create function public.mail_download_target(secret text,record_request boolean) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare x record;
begin
 if secret is null or secret!~'^[0-9a-f]{64}$' then return null;end if;
 select b.id bundle,b.expires_at,b.engagement,f.id,f.filename,f.material,f.member_email,f.bytes,f.verified_version into x from private.mail_files f
 join private.mail_bundles b on b.id=f.bundle where f.digest=sha256(convert_to(secret,'UTF8'))
 and b.sent_at is not null and b.revoked_at is null and b.removed_at is null and b.expires_at>clock_timestamp()+interval '2 seconds'
 and private.mail_files_allowed(b.sender) and (f.material is null or exists(select from auth.users u
   where u.id=b.sender and u.email_confirmed_at is not null and lower(btrim(u.email))=f.member_email)) for share of b;
 if not found then return null;end if;
 if record_request and x.engagement is not null then
  update private.mail_files set requests=requests+1,last_request=clock_timestamp() where id=x.id;
 end if;
 return jsonb_build_object('path',x.bundle::text||'/'||x.id::text,'name',x.filename,'material',x.material,'version',x.verified_version,'email',x.member_email,'bytes',x.bytes,
  'ttl',least(60,floor(extract(epoch from x.expires_at-clock_timestamp()))::integer-1));
end $$;

create function public.my_mail_files(ref_id uuid default null) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(entry) order by entry.sent_at desc),'[]'::jsonb) from (
  select b.id,b.subject,b.recipient,b.engagement,b.sent_at,b.expires_at,b.revoked_at,
   (select jsonb_agg(jsonb_build_object('name',f.filename,'requests',f.requests,'last',f.last_request) order by f.ordinal) from private.mail_files f where f.bundle=b.id) files
  from private.mail_bundles b where b.sender=private.mail_file_actor() and b.sent_at is not null
   and (ref_id is null or b.inquiry=ref_id) order by b.sent_at desc limit 100
 ) entry
$$;
create function public.revoke_mail_files(bid uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.mail_file_actor();
begin
 update private.mail_bundles set revoked_at=now() where id=bid and sender=actor and sent_at is not null and revoked_at is null;
 if not found then raise exception '无权撤回或已经撤回';end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data)
 values(actor,'profile',actor,'mail_files_revoked','发件人撤回附件下载链接',jsonb_build_object('bundle',bid));
end $$;
-- Purge via the Storage API, never by deleting storage metadata. Keep audits.
create function public.expired_mail_files() returns table(bid uuid,paths text[]) language sql security definer set search_path='' as $$
 with stale as (select b.id,b.sender from private.mail_bundles b where b.removed_at is null and (
  b.revoked_at is not null or b.expires_at<=now() or
  (b.sent_at is null and b.created_at<now()-interval '1 day' and (b.job is null or
   not exists(select from public.mail_outbox o where o.id=b.job and o.status in('pending','sending')))))
  order by b.created_at limit 5)
 select s.id,coalesce(array_agg(s.id::text||'/'||f.id::text) filter(where f.material is null),'{}'::text[]) from stale s join private.mail_files f on f.bundle=s.id group by s.id
$$;
create function public.mark_mail_files_removed(bid uuid) returns void language sql security definer set search_path='' as $$
 update private.mail_bundles set removed_at=now() where id=bid and removed_at is null
$$;

do $permissions$
declare f regprocedure; name text;
begin
 for f,name in select p.oid::regprocedure,p.proname from pg_proc p where
 (p.pronamespace='private'::regnamespace and p.proname in('mail_file_actor','mail_files_allowed','mail_upload_allowed','check_mail_objects','bind_mail_bundle'))
 or (p.pronamespace='public'::regnamespace and p.proname in('start_mail_files','mail_material_target','schedule_mail_with_files','confirm_mail_material','prepare_mail_files','activate_mail_files','mail_download_target','my_mail_files','revoke_mail_files','expired_mail_files','mark_mail_files_removed'))
 loop
  execute format('revoke all on function %s from public,anon,authenticated,crm_marketing_readonly,service_role',f);
  if name in ('start_mail_files','mail_upload_allowed','mail_material_target','schedule_mail_with_files','bind_mail_bundle','my_mail_files','revoke_mail_files') then
   execute format('grant execute on function %s to authenticated',f);
  elsif name in ('confirm_mail_material','prepare_mail_files','activate_mail_files','mail_download_target','expired_mail_files','mark_mail_files_removed') then
   execute format('grant execute on function %s to service_role',f);
  end if;
 end loop;
end $permissions$;
notify pgrst,'reload schema';
commit;
