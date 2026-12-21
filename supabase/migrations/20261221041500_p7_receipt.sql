begin;
set local lock_timeout='3s';

-- Both consumers call this service-only operation. Keep the existing intake,
-- notification, SLA and attribution transaction and its unique event_key.
create or replace function public.wonly_p7_receive(payload jsonb, envelope jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  sid text:=payload->>'submission_id';
  mail_id text:=nullif(envelope->>'message_id','');
  prior public.website_intake_attempts%rowtype;
  receipt public.email_intake%rowtype;
  result jsonb;
  lead uuid;
  customer text:=lower(btrim(payload->>'email'));
  conflict boolean:=false;
  details text;
begin
  if payload->>'form_version' is distinct from 'p7_1'
    or coalesce(sid,'') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or coalesce(payload->>'source','') not in ('homepage_contact_form','contact_page','quote_modal')
    or coalesce(customer,'') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or customer ~ '@(.+\.)?web3forms\.com$'
    or nullif(btrim(payload->>'name'),'') is null
    or nullif(btrim(payload->>'message'),'') is null
    or (envelope is not null and mail_id is null) then
    return jsonb_build_object('status','invalid');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('wonly_p7:'||sid,0));
  select * into prior from public.website_intake_attempts where event_key=sid for update;
  if found then
    conflict:=lower(btrim(prior.request_payload->>'email')) is distinct from customer
      or prior.request_payload->>'form_version' is distinct from 'p7_1'
      or prior.request_payload->>'source' is distinct from payload->>'source'
      or prior.request_payload->>'landing_page' is distinct from payload->>'landing_page'
      or btrim(prior.request_payload->>'name') is distinct from btrim(payload->>'name')
      or (prior.status='completed' and not exists(select 1 from public.inquiries i
          where i.id=prior.inquiry_id and i.source='website' and i.merged_into_id is null));
  end if;
  if mail_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('wonly_mail:'||mail_id,0));
    select * into receipt from public.email_intake where message_id=mail_id for update;
    if found then
      if not conflict and receipt.inquiry_id=prior.inquiry_id and prior.status='completed'
          and receipt.body_text=envelope->>'body_text' and lower(receipt.sender_email)=customer then
        return jsonb_build_object('status','duplicate','submission_id',sid,'inquiry_id',receipt.inquiry_id);
      end if;
      return jsonb_build_object('status','review');
    end if;
  end if;
  if conflict then return jsonb_build_object('status','review'); end if;

  -- Keep a contact address visible even if no company can be resolved.
  details:=concat_ws(E'\n','Email: '||customer,'Submission ID: '||sid,
      'Phone: '||nullif(payload->>'phone',''),'Timeline: '||nullif(payload->>'timeline',''),
      'Business: '||nullif(payload->>'business_type',''),payload->>'message');
  payload:=payload||jsonb_build_object('message',details,'customer_message',payload->>'message',
    'delivery',case when mail_id is null then 'crm' else 'email' end);
  if payload->>'entry_channel'='organic_search' and coalesce(payload->>'utm_medium','')='' then
    payload:=payload||jsonb_build_object('utm_medium','organic_search');
  end if;
  result:=public.ingest_website_inquiry(payload);
  if result->>'status' not in ('completed','duplicate') or result->>'inquiry_id' is null then
    return jsonb_build_object('status','failed');
  end if;
  lead:=(result->>'inquiry_id')::uuid;
  if not exists(select 1 from public.website_intake_attempts a join public.inquiries i on i.id=a.inquiry_id
     where a.event_key=sid and a.status='completed' and a.inquiry_id=lead and i.source='website'
       and i.merged_into_id is null and lower(a.request_payload->>'email')=customer
       and a.request_payload->>'form_version'='p7_1') then
    raise exception 'Receipt conflict';
  end if;
  if mail_id is not null then
    insert into public.email_intake(message_id,sender_email,sender_name,recipient_email,subject,body_text,
      received_at,parsed_data,processing_status,inquiry_id,created_by)
    values(mail_id,customer,payload->>'name',envelope->>'recipient',envelope->>'subject',envelope->>'body_text',
      (envelope->>'received_at')::timestamptz,coalesce(envelope->'fields','{}')||jsonb_build_object(
      'detected_source','website','transport_sender','notify@web3forms.com','submission_id',sid),
      'converted',lead,(envelope->>'creator')::uuid);
  end if;
  return jsonb_build_object('status',result->>'status','submission_id',sid,'inquiry_id',lead);
end $$;
revoke all on function public.wonly_p7_receive(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.wonly_p7_receive(jsonb,jsonb) to service_role;

-- Alert on the existing guard's review path. Never attach to a guessed buyer.
create or replace function private.p7_review_notice() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(recipient_id,inquiry_id,type,title,body)
  select id,null,'new_inquiry_email','官网询盘身份待复核',
    '请在询盘待分拣核对提交编号与发件信息。记录 '||new.id::text
  from public.profiles where active and role='marketing';
  return new;
end $$;
revoke all on function private.p7_review_notice() from public,anon,authenticated;
create trigger p7_review_notice after insert on public.email_intake for each row
when (new.inquiry_id is null and new.processing_status='pending_review'
  and new.parsed_data->>'triage_reason'='website_identity_review'
  and lower(new.recipient_email)='inquiry@wonlyglobal.com')
execute function private.p7_review_notice();
commit;
