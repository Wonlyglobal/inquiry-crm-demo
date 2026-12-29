-- Link a staff handoff only to one already converted original. This operation
-- has no authority to convert, qualify, assign or notify.
create function public.resolve_mail_handoff(p_subject text,p_body text,p_refs text[],p_at timestamptz)
returns uuid language sql stable security definer set search_path='' as $$
 with input as (
 select private.email_conversation_subject(p_subject) s,regexp_replace(p_body,'[>[:space:]]+','','g') b
 ), candidates as (
 select e.inquiry_id, e.processing_status, e.triage_label,
 private.email_conversation_subject(e.subject)=x.s and length(x.s)>=5 and length(t.body)>=100
 and position(t.body in x.b)>0 as quoted
 from public.email_intake e cross join input x
 cross join lateral (select regexp_replace(e.body_text,'[>[:space:]]+','','g') body) t
 where (nullif(trim(e.message_id,'<>'),'')=any(p_refs)
 or (coalesce(e.received_at,e.created_at)<=p_at and private.email_conversation_subject(e.subject)=x.s
 and length(t.body)>=100 and position(t.body in x.b)>0))
 )
 select i.id from public.inquiries i where i.id=(
 select (array_agg(inquiry_id))[1] from candidates
 having count(distinct inquiry_id)=1 and bool_or(quoted)
 and bool_and(inquiry_id is not null and processing_status is not distinct from 'converted' and triage_label is distinct from 'warmup'))
 and not i.is_test_data and i.data_environment='production' and i.archived_at is null
 and i.merged_into_id is null and not i.excluded_from_dashboard and i.validity<>'invalid'
$$;
revoke all on function public.resolve_mail_handoff(text,text,text[],timestamptz) from public,anon,authenticated,crm_marketing_readonly;
grant execute on function public.resolve_mail_handoff(text,text,text[],timestamptz) to service_role;

create function private.staff_delivery(sender text,recipients text[],cc text[]) returns boolean
language sql immutable set search_path='' as $$
 select cardinality(recipients)>0 and not exists (
 select from unnest(array[sender]||recipients||coalesce(cc,'{}')) a
 where coalesce(trim(a),'') !~* '@([a-z0-9-]+[.])*(wonlyglobal[.]com|wonly[.]net|wangligroup[.]com|wonlygroup[.]com)$')
$$;
revoke all on function private.staff_delivery(text,text[],text[]) from public,anon,authenticated,crm_marketing_readonly,service_role;

-- Cover other writers as well as IMAP. Keep existing workflow and privileges.
do $guards$
declare d text; anchor text;
begin
 d:=pg_get_functiondef('private.sync_email_reply_reminder()'::regprocedure);
 anchor:='if new.inquiry_id is null then return new; end if;';
 if position(anchor in d)=0 then raise exception 'Unexpected reminder definition'; end if;
 execute replace(d,anchor,anchor||$guard$
  if private.staff_delivery(new.sender_email,new.recipient_emails,new.cc_emails)
     or new.association_method='verified_staff_forward' then return new; end if;
 $guard$);
 d:=pg_get_functiondef('public.record_synced_email_followup(uuid)'::regprocedure);
 anchor:='select * into inquiry_row';
 if position(anchor in d)=0 then raise exception 'Unexpected follow-up definition'; end if;
 execute replace(d,anchor,$guard$
  if private.staff_delivery(message_row.sender_email,message_row.recipient_emails,message_row.cc_emails)
    or message_row.association_method='verified_staff_forward' then
    return jsonb_build_object('skipped','staff_delivery','first_valid_contact',false);
  end if;
  $guard$||anchor);
end $guards$;

-- A correction to an internal handoff is distinct from a transport notice.
alter table private.mail_attribution_correction_entries drop constraint mail_attribution_correction_entries_notice_kind_check,
 add constraint mail_attribution_correction_entries_notice_kind_check check(notice_kind in ('junk_digest','bounce','login_notice','provider_notice','staff_forward'));

create or replace function private.preserve_corrected_mail_attribution()
returns trigger language plpgsql security definer set search_path='' as $$
declare receipt record;
begin
 select e.notice_kind,e.after_association into receipt from private.mail_attribution_correction_entries e
 join private.mail_attribution_correction_batches b on b.id=e.batch_id where e.message_id=new.id order by b.created_at desc limit 1;
 if found and receipt.notice_kind<>'staff_forward' then
   new.inquiry_id:=null;new.association_status:='ignored';new.association_method:='system_notice_correction_v1';
 elsif (found or old.association_method in ('manual_link','manual_intake_conversion','manual_personal_mailbox','central_forward_original_evidence','verified_staff_forward'))
   and (new.association_method is null or new.association_method in ('unique_contact_email','email_and_subject','duplicate_message_id','thread_header','internal_delivery_review','shared_mailbox_pending_triage','shared_mailbox_existing_intake','mail_handoff_quote','thread_review','contact_review','original_message_id')) then
   new.inquiry_id:=old.inquiry_id;new.association_status:=old.association_status;new.association_method:=old.association_method;
 end if;
 return new;
end $$;
revoke all on function private.preserve_corrected_mail_attribution() from public,anon,authenticated,crm_marketing_readonly,service_role;

-- The pending personal copy retains the same mailbox restrictions as a notice.
create policy email_messages_unresolved_forward_scope on public.email_messages as restrictive for select to public
 using(association_method is distinct from 'staff_forward_pending' or private.can_read_system_notice(mailbox_connection_id,'system_notice_filter'));

create function private.current_mail_need(product text,qty text,country text,project text)
returns text language sql immutable set search_path='' as $$
 select '产品：'||coalesce(nullif(trim(product),''),'待确认')||'；数量：'||coalesce(nullif(trim(qty),''),'待确认')
 ||'；国家或地区：'||coalesce(nullif(trim(country),''),'待确认')
 ||case when nullif(project,'') is null then '' else '；项目类型：'||case project when 'Residential' then '住宅' else project end end||'。'
$$;
revoke all on function private.current_mail_need(text,text,text,text) from public,anon,authenticated,crm_marketing_readonly,service_role;

create function private.sync_generated_mail_need() returns trigger language plpgsql security definer set search_path='' as $$
declare p jsonb;
begin
 if old.source<>'email' or new.source is distinct from old.source or old.demand_summary is null
 or new.demand_summary is distinct from old.demand_summary or new.original_message is distinct from old.original_message
 or new.title is distinct from old.title or old.demand_summary not like 'Product: %' and old.demand_summary not like '产品：%'
 or (new.product_category,new.quantity,new.target_country) is not distinct from (old.product_category,old.quantity,old.target_country)
 then return new; end if;
 p:=private.parse_email_needs(old.title,old.original_message);
 if p#>>'{fields,demand_summary}' is not null and old.demand_summary in
 (p#>>'{fields,demand_summary}',private.current_mail_need(old.product_category,old.quantity,old.target_country,p->>'project_type')) then
   new.demand_summary:=private.current_mail_need(new.product_category,new.quantity,new.target_country,p->>'project_type');
 end if;
 return new;
end $$;
revoke all on function private.sync_generated_mail_need() from public,anon,authenticated,crm_marketing_readonly,service_role;
create trigger maintain_generated_mail_need before update of product_category,quantity,target_country on public.inquiries
for each row execute function private.sync_generated_mail_need();

-- Legacy sync clients can still replay an address-only decision. Reject that
-- association at the storage boundary before it creates tasks or reminders.
create function private.reject_weak_mail_fallback() returns trigger language plpgsql set search_path='' as $$
declare party text;
begin
 if new.association_method not in ('unique_contact_email','email_and_subject') or new.association_method is null then return new;end if;
 party:=lower(trim(case when new.direction='inbound' then new.sender_email else new.recipient_emails[1] end));
 if party ~ '@([a-z0-9-]+[.])*(wonlyglobal[.]com|wonly[.]net|wangligroup[.]com|wonlygroup[.]com)$' then
   new.inquiry_id:=null;new.association_status:='pending';new.association_method:='internal_delivery_review';
 elsif party='no-reply@mailsupport.aliyun.com' and new.direction='inbound' and new.subject ~ '垃圾.*提醒|退信|登录.*提醒|提醒.*登录' then
   new.inquiry_id:=null;new.association_status:='ignored';new.association_method:='system_notice_filter';
 end if;
 return new;
end $$;
revoke all on function private.reject_weak_mail_fallback() from public,anon,authenticated,crm_marketing_readonly,service_role;
create trigger prevent_weak_mail_fallback before insert or update of inquiry_id,association_method on public.email_messages
for each row execute function private.reject_weak_mail_fallback();
