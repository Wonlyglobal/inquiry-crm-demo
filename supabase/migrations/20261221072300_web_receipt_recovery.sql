begin;
set local lock_timeout='3s';
create table private.web_receipt_recovery (
  box_id uuid not null, uid_epoch text not null, mail_uid bigint not null,
  outcome text not null, checked_at timestamptz default now() not null,
  primary key(box_id,uid_epoch,mail_uid,outcome)
);
alter table private.web_receipt_recovery enable row level security;
revoke all on private.web_receipt_recovery from public,anon,authenticated;
grant insert,select on private.web_receipt_recovery to service_role;

-- No caller-supplied inquiry ID. Receipt, mirror and audit commit atomically.
create function public.recover_web_receipt(item jsonb, epoch text) returns text
language plpgsql security invoker set search_path='' as $$
declare
  box public.mailbox_connections%rowtype;
  a public.website_intake_attempts%rowtype;
  m public.email_messages%rowtype;
  fields jsonb; f jsonb; sid text; reason text; body text;
  msg text; customer text; unique_fields boolean; linked uuid;
begin
  m:=jsonb_populate_record(null::public.email_messages,item);
  body:=replace(m.body_text,chr(13),'');
  if m.folder is distinct from 'INBOX' or m.direction is distinct from 'inbound'
    or m.sender_email is distinct from 'notify@web3forms.com'
    or nullif(btrim(m.message_id),'') is null or m.attachment_count is distinct from 0
    or body is null or length(body)>100000 or m.uid is null or m.uid<1
    then return 'invalid_envelope'; end if;
  select b.* into box from public.mailbox_connections b join public.email_sync_cursors c
    on c.mailbox_connection_id=b.id and c.folder=m.folder
    where b.id=m.mailbox_connection_id and b.mailbox_kind='shared_inquiry'
      and lower(b.email)='inquiry@wonlyglobal.com' and b.sync_enabled and b.status='connected'
      and c.uid_validity::text=epoch and m.uid between c.last_uid-127 and c.last_uid for share of c;
  if not found then return 'stale_cursor'; end if;
  perform pg_advisory_xact_lock(hashtextextended('webgap:'||box.id||':'||m.uid,0));
  if exists(select 1 from public.email_messages e where e.mailbox_connection_id=box.id
    and e.folder=m.folder and e.uid=m.uid) then return 'duplicate'; end if;
  with pairs as (
    select lower(regexp_replace(btrim(v[1]),'[ _-]+','_','g')) k,btrim(v[2]) val
    from regexp_matches(body,'(?in)^[[:blank:]]*([a-z][a-z0-9_ -]{0,50})[[:blank:]]*:[[:blank:]]*([^\n]*)$','g') v
  )
  select jsonb_object_agg(k,val), count(*)=count(distinct k) into fields,unique_fields from pairs;
  sid:=fields->>'submission_id';
  if unique_fields is not true or fields ? 'session_ref' then reason:='ambiguous_fields';
  elsif coalesce(sid,'') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    then reason:='invalid_submission';
  elsif not coalesce(lower(box.email)=any(m.recipient_emails),false) or m.attachment_count<>0
    then reason:='envelope_conflict';
  else
    perform pg_advisory_xact_lock(hashtextextended('wonly_p7:'||sid,0));
    select * into a from public.website_intake_attempts where event_key=sid for update;
    perform pg_advisory_xact_lock(hashtextextended('wonly_mail:'||m.message_id,0));
    f:=a.request_payload;
    customer:=lower(btrim(f->>'email'));
    msg:=btrim(substring(body from '(?iw)^message[[:blank:]]*:[[:blank:]]*(.*?)\nsource[[:blank:]]*:'),E' \t\n');
    if a.status is distinct from 'completed' or f->>'delivery' is distinct from 'crm'
      or a.inquiry_id is null then reason:='missing_direct_receipt';
    elsif exists(select 1 from public.email_messages where message_id=m.message_id)
      or exists(select 1 from public.email_intake where message_id=m.message_id
          or parsed_data->>'submission_id'=sid)
      then reason:='existing_copy';
    elsif m.received_at is null or a.received_at is null
      or abs(extract(epoch from m.received_at-a.received_at))>900
      or abs(extract(epoch from now()-a.received_at))>604800 then reason:='outside_receipt_window';
    elsif f->>'form_version' is distinct from 'p7_1' or f->>'submission_id' is distinct from sid
      or fields->>'form_version' is distinct from 'p7_1'
      or coalesce(f->>'source','') not in ('quote_modal','homepage_contact_form','contact_page')
      or fields->>'source' is distinct from f->>'source'
      or coalesce(f->>'landing_page','') not like '/%' or fields->>'landing_page' is distinct from f->>'landing_page'
      or length(coalesce(f->>'session_ref',''))<16 or fields->>'journey_session' is distinct from f->>'session_ref'
      then reason:='attribution_conflict';
    elsif coalesce(customer,'')='' or lower(fields->>'email') is distinct from customer
      or coalesce(fields->>'name','')='' or fields->>'name' is distinct from btrim(f->>'name')
      or coalesce(msg,'')='' or msg is distinct from btrim(replace(f->>'customer_message',chr(13),''),E' \t\n')
      then reason:='identity_or_message_conflict';
    else
      perform 1 from public.inquiries where id=a.inquiry_id and source='website'
        and merged_into_id is null and (
          (validity<>'invalid' and coalesce(f->>'utm_source','')<>'wonly_internal')
          or (validity='invalid' and f->>'utm_source'='wonly_internal'
            and (inquiry_no,f->>'utm_campaign') in ((2297,'P12QA1221M2'),(2302,'P13QA1221D2'))
            and fields->>'utm_campaign'=f->>'utm_campaign' and fields->>'utm_source'='wonly_internal')
        ) for update;
      if not found then reason:='unavailable_inquiry'; end if;
    end if;
  end if;
  if reason is null then
    insert into public.email_intake(message_id,sender_email,sender_name,recipient_email,subject,body_text,
      received_at,parsed_data,processing_status,inquiry_id,created_by)
    values(m.message_id,customer,f->>'name',box.email,m.subject,m.body_text,m.received_at,
      jsonb_build_object('submission_id',sid,'transport_sender',m.sender_email,'detected_source','website',
        'receipt_proof','web_gap_exact','uid_validity',epoch,'uid',m.uid),'converted',a.inquiry_id,box.created_by);
    insert into public.email_messages(mailbox_connection_id,folder,uid,message_id,direction,sender_email,
      recipient_emails,cc_emails,subject,body_text,body_html,received_at,attachment_count,raw_headers,
      inquiry_id,association_status,association_method,reference_ids,in_reply_to)
    values(box.id,m.folder,m.uid,m.message_id,m.direction,m.sender_email,m.recipient_emails,m.cc_emails,
      m.subject,m.body_text,m.body_html,m.received_at,0,m.raw_headers,a.inquiry_id,'matched',
      'website_p7_receipt',m.reference_ids,m.in_reply_to) returning inquiry_id into linked;
    if linked is distinct from a.inquiry_id then raise exception 'mail guard rejected link'; end if;
    reason:='linked';
  end if;
  insert into private.web_receipt_recovery(box_id,uid_epoch,mail_uid,outcome)
    values(box.id,epoch,m.uid,reason) on conflict do nothing;
  return reason;
end $$;
revoke all on function public.recover_web_receipt(jsonb,text) from public,anon,authenticated;
grant execute on function public.recover_web_receipt(jsonb,text) to service_role;
notify pgrst,'reload schema';
commit;
