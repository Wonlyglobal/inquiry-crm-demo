begin;
set local lock_timeout='3s';
set local statement_timeout='12s';

-- All review producers, including the original database guard and old clients.
create or replace function private.p10_review_reason() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if nullif(btrim(new.parsed_data->>'review_code'),'') is null then
    new.parsed_data:=new.parsed_data||jsonb_build_object(
      'review_code',case when nullif(new.parsed_data->>'submission_id','') is null then 'missing_submission'
        when pg_trigger_depth()>1 then 'unverified_database_match' else 'unspecified_client_review' end,
      'review_origin',case when pg_trigger_depth()>1 then 'database' else 'client' end);
  end if;
  return new;
end $$;
revoke all on function private.p10_review_reason() from public,anon,authenticated;
create trigger p10_review_reason before insert on public.email_intake for each row
when (new.processing_status='pending_review' and new.parsed_data->>'triage_reason'='website_identity_review')
execute function private.p10_review_reason();

-- A legacy sync may propose a lead based on headers. Never use that proposal as
-- evidence. Only an independent, already completed direct submission can qualify.
-- The existing zz_guard runs afterwards and remains installed unchanged.
create or replace function private.p10_direct_receipt() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  box public.mailbox_connections%rowtype;
  a public.website_intake_attempts%rowtype;
  fields jsonb; f jsonb; sid text; reason text;
  body text:=replace(new.body_text,chr(13),'');
  msg text; customer text; unique_fields boolean;
begin
  if current_user<>'service_role' or new.folder is distinct from 'INBOX' or new.message_id is null
     or btrim(new.message_id)='' or body is null or length(body)>100000
     or new.association_method in ('manual_intake_conversion','manual_assignment','manual_link','system_notice_correction_v1')
     or body !~* '(?n)^form_version[[:blank:]]*:[[:blank:]]*p7_1[[:blank:]]*$'
     then return new; end if;
  select * into box from public.mailbox_connections where id=new.mailbox_connection_id
    and mailbox_kind='shared_inquiry' and lower(email)='inquiry@wonlyglobal.com';
  if not found then return new; end if;
  if exists(select 1 from public.email_messages m where m.mailbox_connection_id=box.id
      and m.folder=new.folder and m.uid=new.uid) then return new; end if;
  -- Let the existing guard handle the normal P7 worker's prior intake.
  if exists(select 1 from public.email_intake where message_id=new.message_id) then return new; end if;

  with pairs as (
    select lower(regexp_replace(btrim(v[1]),'[ _-]+','_','g')) k,btrim(v[2]) val
    from regexp_matches(body,'(?in)^[[:blank:]]*([a-z][a-z0-9_ -]{0,50})[[:blank:]]*:[[:blank:]]*([^\n]*)$','g') v
  )
  select jsonb_object_agg(k,val), count(*)=count(distinct k) into fields,unique_fields from pairs;
  sid:=fields->>'submission_id';
  if unique_fields is not true or fields ? 'session_ref' then reason:='ambiguous_fields';
  elsif coalesce(sid,'') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    then reason:='invalid_submission';
  elsif not coalesce(lower(box.email)=any(new.recipient_emails),false) or new.attachment_count<>0
    then reason:='envelope_conflict';
  else
    perform pg_advisory_xact_lock(hashtextextended('wonly_p7:'||sid,0));
    select * into a from public.website_intake_attempts where event_key=sid for update;
    perform pg_advisory_xact_lock(hashtextextended('wonly_mail:'||new.message_id,0));
    f:=a.request_payload;
    customer:=lower(btrim(f->>'email'));
    msg:=btrim(substring(body from '(?iw)^message[[:blank:]]*:[[:blank:]]*(.*?)\nsource[[:blank:]]*:'),E' \t\n');
    if a.status='completed' and f->>'delivery'='email' and a.inquiry_id=new.inquiry_id then
      return new;
    end if;
    if a.status is distinct from 'completed' or f->>'delivery' is distinct from 'crm'
      or a.inquiry_id is null then reason:='missing_direct_receipt';
    elsif exists(select 1 from public.email_messages where message_id=new.message_id)
      or exists(select 1 from public.email_intake where message_id=new.message_id
          or parsed_data->>'submission_id'=sid)
      then reason:='existing_copy';
    elsif new.received_at is null or a.received_at is null
      or abs(extract(epoch from new.received_at-a.received_at))>900
      or abs(extract(epoch from now()-a.received_at))>1800 then reason:='outside_receipt_window';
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
        and merged_into_id is null and validity<>'invalid' for update;
      if not found then reason:='unavailable_inquiry'; end if;
    end if;
  end if;
  if reason is null then
    insert into public.email_intake(message_id,sender_email,sender_name,recipient_email,subject,body_text,
      received_at,parsed_data,processing_status,inquiry_id,created_by)
    values(new.message_id,customer,f->>'name',box.email,new.subject,new.body_text,new.received_at,
      jsonb_build_object('submission_id',sid,'transport_sender',new.sender_email,'detected_source','website',
        'receipt_proof','p10_direct_exact'),'converted',a.inquiry_id,box.created_by)
    on conflict(message_id) do nothing;
    if found then
      new.inquiry_id:=a.inquiry_id; new.association_method:='website_p7_receipt';
      return new;
    end if;
    reason:='concurrent_receipt';
  end if;
  new.inquiry_id:=null;new.association_status:='pending';new.association_method:='website_identity_review';
  insert into public.email_intake(message_id,sender_email,recipient_email,subject,body_text,received_at,
      parsed_data,processing_status,created_by)
  values(new.message_id,new.sender_email,box.email,new.subject,new.body_text,coalesce(new.received_at,now()),
    jsonb_build_object('detected_source','website','triage_reason','website_identity_review','submission_id',
      case when unique_fields and length(sid)=36 then sid end,'review_code',reason,'review_origin','database'),
    'pending_review',box.created_by) on conflict(message_id) do nothing;
  return new;
end $$;
revoke all on function private.p10_direct_receipt() from public,anon,authenticated;
-- A receipt lookup is also used by the periodic missing-mail check.
create index if not exists email_intake_submission_p10
  on public.email_intake ((parsed_data->>'submission_id')) where parsed_data->>'submission_id' is not null;
create trigger zy_p10_direct_receipt before insert on public.email_messages for each row
when (new.direction='inbound' and lower(new.sender_email)='notify@web3forms.com'
   and new.inquiry_id is not null and new.association_status='matched')
execute function private.p10_direct_receipt();
commit;
