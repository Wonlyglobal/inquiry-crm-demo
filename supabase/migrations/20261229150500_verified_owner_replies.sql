-- Reconcile IMAP copies at ingestion, before reminders and sales evidence run.
-- Raw folder, UID, original timestamp, addresses and envelope are immutable here.
set local lock_timeout='4s';
create function private.reply_target(m public.email_messages)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare
 box public.mailbox_connections;
 customer text; refs text[]; linked uuid[]; candidates uuid[];
 event_at timestamptz; subject_key text; is_copy boolean;
begin
 if m.folder is null or nullif(trim(m.sender_email),'') is null then return null;end if;
 is_copy:=lower(m.folder)='inbox';
 event_at:=case when is_copy then m.received_at else m.sent_at end;
 if event_at is null or event_at>now() or nullif(trim(m.message_id,' <>'),'') is null
    or coalesce(m.association_status,'')='ignored'
    or coalesce(m.subject,'') ~* '^[[:space:]]*((re|回复|答复)[[:space:]]*[:：][[:space:]]*)*(fw|fwd|转发|转寄|auto.reply|自动回复|退信|out of office)([[:space:]]|[:：]|$)'
    or not (is_copy or (m.direction='outbound' and m.folder ~* '^(sent( items| messages)?|已发送(邮件)?)$'))
 then return null; end if;
 select b.* into box from public.mailbox_connections b join public.profiles p on p.id=b.user_id
 where b.id=m.mailbox_connection_id and b.mailbox_kind='personal' and b.status='connected' and b.sync_enabled
   and p.active and not p.is_test_data and p.data_environment='production';
 if not found or (lower(m.sender_email) is distinct from lower(box.email) and
   private.central_recipient_owner(array[m.sender_email]) is distinct from box.user_id) then return null; end if;
 if is_copy and (
    box.imap_host not in ('imap.qiye.aliyun.com','imap.mxhichina.com','imap.aliyun.com')
    or lower(m.sender_email) not like '%@wonlyglobal.com' or lower(box.email) not like '%@sales.wonlyglobal.com'
    or lower(trim(m.message_id,' <>')) not like '%@wonlyglobal.com'
    or not exists(select from unnest(m.recipient_emails||m.cc_emails) t where lower(trim(t))=lower(box.email))
 ) then return null; end if;
 -- A customer must be a direct recipient. A CC or an internal forward never suffices.
 select min(addr) into customer from (
   select distinct lower(trim(t)) addr from unnest(m.recipient_emails) t
   where t like '%@%' and trim(t) !~* '@([a-z0-9-]+[.])*(wonlyglobal[.]com|wonly[.]net|wangligroup[.]com|wonlygroup[.]com|web3forms[.]com|example[.]com)$'
   and not exists(select from public.profiles p where lower(p.email)=lower(trim(t)))
   and not exists(select from public.mailbox_connections b where lower(b.email)=lower(trim(t)))
 ) recipients having count(*)=1;
 if customer is null then return null; end if;
 refs:=array(select distinct r from unnest(m.reference_ids||array[m.in_reply_to]) t
   cross join lateral regexp_split_to_table(t,'[<>,[:space:]]+') r where length(r)>4);
 subject_key:=private.email_conversation_subject(m.subject);
 linked:=array(select distinct z.id from (
   select e.inquiry_id id from public.email_intake e where trim(e.message_id,' <>')=any(refs)
   union select h.inquiry_id from public.email_messages h where h.id<>m.id and
    (trim(h.message_id,' <>')=any(refs) or h.message_id=m.message_id)
 ) z where z.id is not null);
 if cardinality(linked)>1 then return null; end if;
 candidates:=array(select i.id from public.inquiries i left join public.contacts c on c.id=i.contact_id and c.company_id=i.company_id
 where i.owner_id=box.user_id and i.assigned_at<=event_at and i.archived_at is null and i.merged_into_id is null
 and not i.excluded_from_dashboard and not i.is_test_data and i.data_environment='production'
 and i.validity<>'invalid' and i.status not in ('won','lost')
 and (cardinality(linked)=0 or i.id=linked[1])
 and (lower(trim(c.email))=customer or exists(select from public.email_intake e where e.inquiry_id=i.id
    and e.trashed_at is null and e.received_at<=event_at and lower(trim(e.sender_email))=customer))
 and (i.id=linked[1] or (not is_copy and m.inquiry_id=i.id and m.association_method in ('manual_personal_mailbox','manual_link','outreach_message_id'))
    or (not is_copy and m.inquiry_id=i.id and lower(trim(c.email))=customer and not exists(
       select from public.inquiries another join public.contacts peer on peer.id=another.contact_id
       where another.id<>i.id and another.owner_id=i.owner_id and lower(trim(peer.email))=customer
       and another.archived_at is null and another.merged_into_id is null and another.validity<>'invalid'))
    or (length(subject_key)>=6 and exists(select from public.email_intake e where e.inquiry_id=i.id
      and e.trashed_at is null and e.received_at<=event_at and lower(trim(e.sender_email))=customer
      and private.email_conversation_subject(e.subject)=subject_key)))
 limit 2);
 if cardinality(candidates)<>1 or (m.inquiry_id is not null and m.inquiry_id<>candidates[1]) then return null; end if;
 return candidates[1];
end $$;
revoke all on function private.reply_target(public.email_messages) from public,anon,authenticated,service_role,crm_marketing_readonly;

-- A forged From or shared subject cannot establish contact. Require a reference to
-- a staff-only handoff, the matching Sent item, or independently approved evidence.
create function private.verified_copy_thread(m public.email_messages,target uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.email_messages e
   where e.inquiry_id=target and e.id<>m.id and e.association_status='matched'
   and e.direction='outbound' and e.folder ~* '^(sent( items| messages)?|已发送(邮件)?)$'
   and e.sent_at<=m.received_at+interval '5 minutes'
   and ((e.message_id=m.message_id and e.sender_email=m.sender_email and e.recipient_emails=m.recipient_emails)
    or (private.staff_delivery(e.sender_email,e.recipient_emails,e.cc_emails)
        and nullif(trim(e.message_id,' <>'),'')=any(array(select r from unnest(m.reference_ids||array[m.in_reply_to]) t
        cross join lateral regexp_split_to_table(t,'[<>,[:space:]]+') r where length(r)>4)))))
$$;
revoke all on function private.verified_copy_thread(public.email_messages,uuid) from public,anon,authenticated,service_role,crm_marketing_readonly;

create function private.classify_owner_reply() returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid; copied boolean:=lower(new.folder)='inbox';
begin
 if tg_op='UPDATE' then
   if old.association_method in ('verified_owner_copy','verified_owner_sent') and new.message_id=old.message_id
      and new.mailbox_connection_id=old.mailbox_connection_id and new.sender_email=old.sender_email
      and new.recipient_emails=old.recipient_emails then
     new.inquiry_id:=old.inquiry_id;new.association_status:=old.association_status;new.association_method:=old.association_method;
     new.sent_at:=old.sent_at;new.direction:=old.direction;
     return new;
   end if;
   if old.inquiry_id is not null or old.association_status='ignored' then return new; end if;
 end if;
 if coalesce(new.association_method,'') not in ('','thread_header','original_message_id','unique_contact_email','email_and_subject','internal_delivery_review','duplicate_message_id','contact_review')
    or (new.direction<>'outbound' and not (copied and lower(new.sender_email) like '%@wonlyglobal.com')) then return new; end if;
 target:=private.reply_target(new);
 if target is null then return new; end if;
 if copied then
   if not private.verified_copy_thread(new,target) then
      new.inquiry_id:=null;new.association_status:='pending';new.association_method:='owner_copy_review';
      return new;
   end if;
   new.sent_at:=new.received_at;new.direction:='outbound';new.association_method:='verified_owner_copy';
 else new.association_method:='verified_owner_sent';end if;
 new.inquiry_id:=target;new.association_status:='matched';
 return new;
end $$;
revoke all on function private.classify_owner_reply() from public,anon,authenticated,service_role,crm_marketing_readonly;
create trigger zz_resolve_owner_reply before insert or update of inquiry_id,association_method on public.email_messages
for each row execute function private.classify_owner_reply();
-- Keep the existing atomic follow-up, protected first-contact proof and audit.
-- Never promote a forwarded attachment, an unmatched recipient, or ingestion time.
do $patch$
declare d text; anchor text;
begin
 d:=pg_get_functiondef('public.record_synced_email_followup(uuid)'::regprocedure);
 anchor:='and inquiry_row.first_valid_contact_at is null';
 if position(anchor in d)=0 or position('private.staff_delivery' in d)=0 or position('message_row.sent_at,message_row.received_at,message_row.created_at' in d)=0 then
   raise exception 'unrecognized mail follow-up workflow';
 end if;
 d:=replace(d,anchor,anchor||$gate$
    and message_row.sent_at is not null
    and (lower(message_row.folder)<>'inbox' or message_row.association_method='verified_owner_copy')
    and private.reply_target(message_row)=inquiry_row.id
    and not exists(select from public.follow_ups f where f.email_message_id=message_row.id
      and (f.inquiry_id<>inquiry_row.id or f.author_id<>actor_id or f.is_task or f.attribution_correction_id is not null))
  $gate$);
 d:=replace(d,'已发送箱真实邮件同步为首次有效联系','已核对收件客户和负责人，按原邮件时间同步首次有效联系');
 execute d;
 -- A historical copy must never clear a newer customer response.
 d:=pg_get_functiondef('private.sync_email_reply_reminder()'::regprocedure);
 anchor:='and inbound.id=r.inbound_message_id';
 if position(anchor in d)=0 then raise exception 'unexpected reminder workflow'; end if;
 execute replace(d,anchor,anchor||' and r.received_at<=message_time');
end $patch$;

-- A later customer response can corroborate a copy without a staff-only header.
create function private.confirm_return_thread() returns trigger language plpgsql security definer set search_path='' as $$
declare candidate public.email_messages; target uuid;
begin
 if new.direction<>'inbound' or lower(new.folder)<>'inbox' or nullif(trim(new.in_reply_to,' <>'),'') is null
    or new.association_status='ignored' or new.received_at>now() then return new; end if;
 for candidate in select c.* from public.email_messages c
   where c.mailbox_connection_id=new.mailbox_connection_id and c.association_method='owner_copy_review'
    and c.inquiry_id is null and c.association_status='pending' and c.received_at<new.received_at
    and trim(c.message_id,' <>')=trim(new.in_reply_to,' <>')
    and lower(new.sender_email)=any(c.recipient_emails) for update
 loop
   target:=private.reply_target(candidate);
   if target is null or (new.inquiry_id is not null and new.inquiry_id<>target) then continue; end if;
   update public.email_messages set inquiry_id=target,association_status='matched',association_method='verified_owner_copy',
     direction='outbound',sent_at=received_at where id=candidate.id;
   perform public.record_synced_email_followup(candidate.id);
   if new.inquiry_id is null and new.association_status='pending' and coalesce(new.association_method,'') in ('','thread_header','contact_review') then
     update public.email_messages set inquiry_id=target,association_status='matched',association_method='thread_header' where id=new.id;
     perform public.record_synced_email_followup(new.id);
   end if;
 end loop;
 return new;
end $$;
revoke all on function private.confirm_return_thread() from public,anon,authenticated,service_role,crm_marketing_readonly;
create trigger verify_reply_return after insert on public.email_messages for each row
 when (new.direction='inbound' and new.in_reply_to is not null) execute function private.confirm_return_thread();

create function private.log_reply_match() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.association_method in ('verified_owner_sent','verified_owner_copy')
   and (tg_op='INSERT' or old.association_method is distinct from new.association_method) then
   insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
   values(null,'email_message',new.id,'owner_reply_verified',
     case when tg_op='UPDATE' then jsonb_build_object('inquiry_id',old.inquiry_id,'direction',old.direction,'method',old.association_method,'sent_at',old.sent_at) end,
     jsonb_build_object('inquiry_id',new.inquiry_id,'method',new.association_method,'sent_at',new.sent_at),
     '核对个人邮箱、外部收件人和询盘，保留原邮箱文件夹与信头');
 end if;
 return new;
end $$;
revoke all on function private.log_reply_match() from public,anon,authenticated,service_role,crm_marketing_readonly;
create trigger track_owner_reply after insert or update of association_method on public.email_messages for each row execute function private.log_reply_match();

-- One row per already-visible inquiry. No mailbox identifiers, addresses or bodies.
create function public.inquiry_response_signals(target_ids uuid[])
returns table(id uuid, response text, coverage text, needs_reassignment boolean)
language sql stable security definer set search_path='' as $$
 with visible as materialized (
    select i.id,i.owner_id,i.assigned_at,i.first_valid_contact_at,i.validity,i.status,
      p.active,actor.role audience from public.get_inquiry_channel_origins(target_ids) vis
    join public.inquiries i on i.id=vis.id left join public.profiles p on p.id=i.owner_id
    join public.profiles actor on actor.id=auth.uid() and actor.active and not actor.must_change_password
    where i.merged_into_id is null and coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')='false'
    and (coalesce(auth.jwt()->>'role','')='authenticated' or (auth.jwt()->>'role'='crm_marketing_readonly' and actor.role='marketing'))
 ), boxes as materialized (
    select b.user_id, count(*) filter(where b.status='connected' and b.sync_enabled) connected,
     bool_or(b.status<>'connected' or not b.sync_enabled or nullif(b.error_message,'') is not null or not exists(
      select from public.email_sync_cursors c where c.mailbox_connection_id=b.id and c.folder~* '^(sent( items| messages)?|已发送(邮件)?)$'
      and c.last_synced_at>now()-interval '1 hour' and nullif(c.last_error,'') is null)) fault,
     bool_or(b.email ilike '%@sales.wonlyglobal.com') sales_box, bool_or(b.email ilike '%@wonlyglobal.com') main_box
    from public.mailbox_connections b where b.mailbox_kind='personal' and b.status<>'disabled'
     and b.user_id in(select v.owner_id from visible v) group by b.user_id
 )
 select v.id,
 case when f.mail then 'replied' when f.other_channel then 'other' when v.first_valid_contact_at is not null then 'contacted'
      when f.notes then 'noted' else 'unverified' end,
 case when v.owner_id is null then 'unassigned' when b.user_id is null then 'offline'
      when b.fault or b.connected=0 then 'sync_error'
      when exists(select from private.inquiry_mail_history_jobs j where j.request_id=(
        select r.id from private.inquiry_mail_history_requests r where r.inquiry_id=v.id and r.owner_id=v.owner_id order by requested_at desc limit 1
       ) and j.status in ('failed','queued','running','partial')) or not (b.sales_box and b.main_box) then 'partial'
      else 'synced' end,
 coalesce(v.active=false and v.status not in ('won','lost') and v.validity<>'invalid' and v.audience in ('owner','sales_manager'),false)
 from visible v left join boxes b on b.user_id=v.owner_id
 left join lateral (
   select bool_or(n.source='email_sync' and n.direction='outbound' and n.created_at>=v.assigned_at and
         (n.is_first_valid_contact or m.association_method in ('verified_owner_copy','verified_owner_sent'))
         and m.direction='outbound' and m.inquiry_id=v.id and m.association_status='matched'
         and not private.staff_delivery(m.sender_email,m.recipient_emails,m.cc_emails)) mail,
      bool_or((n.method in ('whatsapp','phone','meeting') and (n.is_first_valid_contact or n.direction='outbound' or n.completed_at is not null or not n.is_task))
       or (n.method='other' and n.email_message_id is null and n.content ~* '(我方|本人|我们)?已(在|通过|用)[[:space:]]*(instagram|whatsapp|facebook|微信|电话)[[:space:]]*(回复|联系|发出)')) other_channel,
      bool_or(n.email_message_id is null and (not n.is_task or n.completed_at is not null or n.source='manual')) notes
    from public.follow_ups n left join public.email_messages m on m.id=n.email_message_id
    where n.inquiry_id=v.id and n.author_id=v.owner_id and n.attribution_correction_id is null
     and (n.created_at>=v.assigned_at or (n.method='other' and n.email_message_id is null and n.created_at>=v.assigned_at-interval '10 minutes'))
 ) f on true
$$;
revoke all on function public.inquiry_response_signals(uuid[]) from public,anon,authenticated,service_role,crm_marketing_readonly;
grant execute on function public.inquiry_response_signals(uuid[]) to authenticated,crm_marketing_readonly;
notify pgrst,'reload schema';
