-- Automatic mail reconciliation keeps CRM notifications/audit but never emits an external group message.
do $notice_guard$ declare definition text;begin
 definition:=pg_get_functiondef('private.capture_pipeline_feishu()'::regprocedure);
 if position(E'\nbegin\n' in definition)=0 then raise exception 'Unexpected pipeline trigger source';end if;
 definition:=regexp_replace(definition,E'\nbegin\n',E'\nbegin\n if current_setting(\'app.central_forward_route\',true)=\'on\' then return new;end if;\n');
 execute definition;
end $notice_guard$;
-- Exact approved aliases only; no login/role changes or cross-person guessing.
create table private.central_forward_aliases(email text primary key,profile_id uuid not null references public.profiles(id),evidence text not null,created_at timestamptz not null default clock_timestamp());
alter table private.central_forward_aliases enable row level security;
revoke all on private.central_forward_aliases from public,anon,authenticated,service_role;
create function private.central_recipient_owner(addresses text[]) returns uuid language sql stable set search_path='' as $$
 with resolved as (
 select lower(trim(addr)) addr,array_agg(distinct p.id) filter(where p.id is not null) ids
 from unnest(addresses) addr left join public.profiles p on p.active and p.role='sales' and not coalesce(p.is_test_data,false) and p.data_environment='production' and (
 lower(trim(p.email))=lower(trim(addr))
 or (lower(trim(addr)) ~ '@(sales\.)?wonlyglobal\.com$' and lower(trim(p.email)) ~ '@(sales\.)?wonlyglobal\.com$' and regexp_replace(lower(trim(addr)),'@sales\.wonlyglobal\.com$','@wonlyglobal.com')=regexp_replace(lower(trim(p.email)),'@sales\.wonlyglobal\.com$','@wonlyglobal.com'))
 or exists(select 1 from public.mailbox_connections b where b.user_id=p.id and b.mailbox_kind='personal' and b.status='connected' and lower(trim(b.email))=lower(trim(addr)))
 or exists(select 1 from private.central_forward_aliases a where a.profile_id=p.id and a.email=lower(trim(addr))))
 group by lower(trim(addr))
 ),owners as(select distinct ids[1] id from resolved)
 select case when cardinality(addresses)>0 and not exists(select 1 from resolved where cardinality(ids) is distinct from 1) and (select count(*) from owners)=1 then (select id from owners limit 1) end
$$;
revoke all on function private.central_recipient_owner(text[]) from public,anon,authenticated,service_role;
create function private.central_original_intakes(m public.email_messages) returns uuid[] language plpgsql stable set search_path='' as $$
declare found_ids uuid[];begin
 -- Split combined References values such as <a>,<b>; stronger header evidence wins.
 select array_agg(e.id) into found_ids from public.email_intake e where e.triage_label is distinct from 'warmup' and e.processing_status is distinct from 'rejected' and nullif(trim(e.message_id,'<>'),'') is not null and exists(
 select 1 from unnest(coalesce(m.reference_ids,'{}')||array[coalesce(m.in_reply_to,'')]) h cross join lateral regexp_split_to_table(h,'[<>,[:space:]]+') token where token=trim(e.message_id,'<>'))
 and lower(trim(e.sender_email)) !~ '@(wonlyglobal\.com|wonly\.net)$';
 if cardinality(found_ids)>0 then return found_ids;end if;
 select array_agg(e.id) into found_ids from public.email_intake e where e.triage_label is distinct from 'warmup' and e.processing_status is distinct from 'rejected' and length(regexp_replace(coalesce(e.body_text,''),'\s+',' ','g'))>=120 and position(regexp_replace(e.body_text,'\s+',' ','g') in regexp_replace(coalesce(m.body_text,''),'\s+',' ','g'))>0 and lower(trim(e.sender_email)) !~ '@(wonlyglobal\.com|wonly\.net)$';
 if cardinality(found_ids)>0 then return found_ids;end if;
 select array_agg(e.id) into found_ids from public.email_intake e where e.triage_label is distinct from 'warmup' and e.processing_status is distinct from 'rejected' and lower(regexp_replace(coalesce(e.subject,''),'^\s*((re|fw|fwd|回复|答复|转发)\s*[:：]\s*)+','','i'))=lower(regexp_replace(coalesce(m.subject,''),'^\s*((re|fw|fwd|回复|答复|转发)\s*[:：]\s*)+','','i')) and length(trim(coalesce(e.sender_email,'')))>5 and position(lower(e.sender_email) in lower(coalesce(m.body_text,'')))>0 and lower(trim(e.sender_email)) !~ '@(wonlyglobal\.com|wonly\.net|web3forms\.com)$';
 return coalesce(found_ids,'{}');end;$$;
revoke all on function private.central_original_intakes(public.email_messages) from public,anon,authenticated,service_role;

-- Central forwarding copies must reuse original inquiries, not create new form submissions.
create or replace function public.apply_central_forward_route(target_message uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.email_messages; c public.mailbox_connections; q public.inquiries;
 targets uuid[]; people uuid[]; recipient uuid; result jsonb; sent boolean; changed boolean:=false;
 action_kind text; outcome text; original_owner uuid; before_validity text; route_at timestamptz; original_ids uuid[]; intake public.email_intake; needs jsonb; contact_key uuid; company_key uuid; created_key uuid;
begin
 select * into m from public.email_messages where id=target_message for update;
 if not found then return jsonb_build_object('ignored',true);end if;
 select * into c from public.mailbox_connections where id=m.mailbox_connection_id;
 if lower(trim(c.email)) is distinct from 'wonlyglobal@wonly.net' or c.mailbox_kind is distinct from 'shared_inquiry'
 or c.status is distinct from 'connected' or not coalesce(c.sync_enabled,false)
 or m.folder ~* '(junk|spam|垃圾|draft|草稿|outbox|发件箱)' or m.association_status='ignored'
 then return jsonb_build_object('ignored',true);end if;
 sent:=m.direction='outbound' and m.folder ~* '(sent|已发送)' and lower(trim(m.sender_email))='wonlyglobal@wonly.net';
 if sent then
  if not (m.subject ~* '^\s*(fw|fwd|转发)\s*[:：]' or m.body_text ~* '(forwarded message|begin forwarded|转发邮件|原始邮件|original message)')
  then return jsonb_build_object('ignored',true);end if;
  action_kind:='assignment_forward';
 elsif m.direction='inbound' and m.folder ~* '(^|[./])inbox$' then
  action_kind:='central_received';
 else return jsonb_build_object('ignored',true);end if;
 select jsonb_build_object('outcome',e.outcome,'kind',e.evidence->>'kind','inquiry_id',e.inquiry_id,'unchanged',true) into result
 from private.central_forward_route_events e where e.message_id=m.id and e.outcome not in ('pending_original','recipient_not_unique');
 if not found and sent and private.central_recipient_owner(m.recipient_emails) is null then
  select jsonb_build_object('outcome',e.outcome,'kind',e.evidence->>'kind','inquiry_id',e.inquiry_id,'unchanged',true) into result from private.central_forward_route_events e where e.message_id=m.id and e.outcome='recipient_not_unique';
 end if;
 if found then return result;end if;
 -- A routing decision requires an unambiguous original inquiry. Never use the
 -- broad unique-contact fallback for internal forwards.
 if action_kind='central_received' and not (m.subject ~* '^\s*(fw|fwd|转发)\s*[:：]' or m.body_text ~* '(forwarded message|begin forwarded|转发邮件|原始邮件|original message)') then
  if m.inquiry_id is not null and m.association_method in ('shared_mailbox_created','website_submission_message_id','shared_mailbox_existing_intake','original_message_id','thread_header','manual_personal_mailbox','central_forward_original_evidence') then targets:=array[m.inquiry_id];
  else select array_agg(distinct e.inquiry_id) into targets from public.email_intake e where e.inquiry_id is not null and lower(trim(e.sender_email))=lower(trim(m.sender_email)) and lower(trim(e.subject))=lower(trim(m.subject));
   if coalesce(cardinality(targets),0)<>1 or targets[1] is distinct from m.inquiry_id then targets:='{}'::uuid[];end if;
  end if;
 else
  original_ids:=private.central_original_intakes(m);
  select array_agg(distinct e.inquiry_id) into targets from public.email_intake e where e.id=any(original_ids) and e.inquiry_id is not null;
  -- Trusted handoff of one original waiting in triage: create exactly once under its row lock.
  if coalesce(cardinality(targets),0)=0 and cardinality(original_ids)=1 and action_kind='central_received' and lower(trim(m.sender_email))='inquiry@wonlyglobal.com' then
   select * into intake from public.email_intake where id=original_ids[1] for update;
   if intake.inquiry_id is not null then targets:=array[intake.inquiry_id];
   elsif intake.triage_label is distinct from 'warmup' and intake.processing_status<>'rejected' then
    perform set_config('app.central_forward_route','on',true);
    needs:=private.parse_email_needs(intake.subject,intake.body_text);
    select x.id,x.company_id into contact_key,company_key from public.contacts x where lower(x.email)=lower(intake.sender_email) and not x.is_test_data and x.data_environment='production' order by x.id limit 1;
    if contact_key is null then
     insert into public.contacts(full_name,email,created_by) values(intake.sender_name,intake.sender_email,intake.created_by) returning id into contact_key;
    end if;
    perform set_config('app.inquiry_workflow_rpc','on',true);
    insert into public.inquiries(company_id,contact_id,title,source,original_message,status,validity,product_category,target_country,quantity,demand_summary,created_by,updated_by,created_at,first_contact_due_at,last_change_reason)
    values(company_key,contact_key,coalesce(nullif(trim(intake.subject),''),'客户邮件询盘'),'email',intake.body_text,'pending_assignment','valid',needs->'fields'->>'product_category',needs->'fields'->>'target_country',needs->'fields'->>'quantity',needs->'fields'->>'demand_summary',intake.created_by,null,coalesce(intake.received_at,intake.created_at),coalesce(intake.received_at,intake.created_at)+interval '10 minutes','统一邮箱收到指定询盘邮箱转发，按批准规则自动确认真实原邮件') returning id into created_key;
    targets:=array[created_key];
    update public.email_intake set inquiry_id=targets[1],triage_label='real',triaged_by=null,triaged_at=clock_timestamp(),processing_status='converted',updated_at=clock_timestamp() where id=intake.id;
    perform private.link_email_intake_messages(intake.id,targets[1]);
    insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason) values(null,'email_intake',intake.id,'central_forward_original_converted',jsonb_build_object('inquiry_id',null),jsonb_build_object('inquiry_id',targets[1],'message_id',m.id,'rule','central-forward-v2'),'项目负责人批准：指定询盘邮箱转入统一邮箱确认有效；系统转换原邮件，非人工操作');
   end if;
  end if;
 end if;
 if coalesce(cardinality(targets),0)<>1 then
  -- Unmatched messages can be reconsidered after original intake is linked.
  insert into private.central_forward_route_events(message_id,inquiry_id,outcome,evidence) values(m.id,null,'pending_original',jsonb_build_object('kind',action_kind,'reason','original_inquiry_not_unique')) on conflict(message_id) do update set processed_at=clock_timestamp();
  return jsonb_build_object('pending',true,'kind',action_kind,'reason','original_inquiry_not_unique');
 end if;
 select * into q from public.inquiries where id=targets[1] for update;
 if not found or coalesce(q.is_test_data,false) or q.data_environment is distinct from 'production' or q.archived_at is not null
 or q.merged_into_id is not null or coalesce(q.excluded_from_dashboard,false)
 then
  insert into private.central_forward_route_events(message_id,inquiry_id,outcome,evidence) values(m.id,null,'ignored_ineligible',jsonb_build_object('kind',action_kind)) on conflict(message_id) do update set outcome='ignored_ineligible',processed_at=clock_timestamp();
  return jsonb_build_object('ignored',true);end if;
 perform set_config('app.central_forward_route','on',true);
 original_owner:=q.owner_id;before_validity:=q.validity::text;route_at:=coalesce(m.sent_at,m.received_at);
 outcome:='validity_confirmed';
 if q.validity='invalid' or q.invalid_review_status='pending' then outcome:='manual_validity_conflict';
 else
  if sent then
   recipient:=private.central_recipient_owner(m.recipient_emails);
   if recipient is null then outcome:='recipient_not_unique';   elsif q.owner_id is not null and q.owner_id<>recipient then recipient:=null;outcome:='owner_conflict';
   else outcome:=case when q.owner_id=recipient then 'assignment_already_matches' else 'assigned' end;end if;
  end if;
  perform set_config('app.inquiry_workflow_rpc','on',true);
  if q.validity is distinct from 'valid' then
   update public.inquiries set validity='valid',status=case when owner_id is null then 'pending_assignment'::public.inquiry_status else status end,
    last_change_reason='统一邮箱收转询盘，按已批准规则自动确认有效',updated_at=clock_timestamp(),updated_by=null where id=q.id;
   changed:=true;
  end if;
  if recipient is not null and q.owner_id is null then
   update public.inquiries set owner_id=recipient,status='received',assigned_at=coalesce(route_at,clock_timestamp()),
    first_contact_due_at=coalesce(route_at,clock_timestamp())+interval '30 minutes',updated_at=clock_timestamp(),updated_by=null,
    last_change_reason='按统一邮箱已发送转发记录自动确认业务员' where id=q.id;
   changed:=true;
   insert into public.notifications(recipient_id,inquiry_id,type,title,body)
    values(recipient,q.id,'inquiry_assigned','已按邮件转发确认负责人','统一邮箱已将该询盘转发给你');
  end if;
 end if;
 -- No assignment integration event: it would send an unnecessary second email.
 insert into private.central_forward_route_events(message_id,inquiry_id,outcome,evidence)
 values(m.id,q.id,outcome,jsonb_build_object('kind',action_kind,'rule','central-forward-v2','mailbox_connection_id',c.id,
 'assigned_owner_id',recipient,'original_owner_id',original_owner,'mail_event_at',route_at,'actor','mail_sync')) on conflict(message_id) do update set inquiry_id=excluded.inquiry_id,outcome=excluded.outcome,evidence=excluded.evidence,processed_at=clock_timestamp();
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
 values(null,'inquiry',q.id,'central_forward_route',jsonb_build_object('owner_id',original_owner,'validity',before_validity,'status',q.status),
 jsonb_build_object('outcome',outcome,'changed',changed,'email_message_id',m.id,'owner_id',coalesce(recipient,original_owner),'rule','central-forward-v2','state',(select jsonb_build_object('owner_id',i.owner_id,'validity',i.validity,'status',i.status,'assigned_at',i.assigned_at,'first_contact_due_at',i.first_contact_due_at) from public.inquiries i where i.id=q.id)),
 '项目负责人授权：统一邮箱收转确认有效，已发送转发确认业务员；系统执行，非人工操作');
 if m.inquiry_id is distinct from q.id then
  update public.email_messages set inquiry_id=q.id,association_status='matched',association_method='central_forward_original_evidence' where id=m.id;
 end if;
 if action_kind='central_received' then update public.email_intake set inquiry_id=q.id,triage_label='real',triaged_by=null,triaged_at=coalesce(triaged_at,clock_timestamp()),processing_status='converted',updated_at=clock_timestamp() where message_id=m.message_id and lower(trim(recipient_email))=lower(trim(c.email)) and inquiry_id is null;end if;
 return jsonb_build_object('outcome',outcome,'kind',action_kind,'inquiry_id',q.id,'changed',changed);
end;$$;
revoke all on function public.apply_central_forward_route(uuid) from public,anon,authenticated;
grant execute on function public.apply_central_forward_route(uuid) to service_role;
notify pgrst,'reload schema';

create or replace function public.process_central_forward_routes(target_connection uuid,batch_size integer default 25)
returns jsonb language plpgsql security definer set search_path='' as $$
declare message_row record; results jsonb:='[]';begin
 if batch_size not between 1 and 50 then raise exception 'invalid_batch_size';end if;
 for message_row in select m.id from public.email_messages m join public.mailbox_connections c on c.id=m.mailbox_connection_id
 left join private.central_forward_route_events e on e.message_id=m.id
 where c.id=target_connection and lower(trim(c.email))='wonlyglobal@wonly.net' and c.mailbox_kind='shared_inquiry'
 and c.status='connected' and c.sync_enabled and m.association_status<>'ignored'
 and (e.message_id is null or e.outcome='pending_original' and e.processed_at<clock_timestamp()-interval '10 minutes' or e.outcome='recipient_not_unique' and private.central_recipient_owner(m.recipient_emails) is not null)
 and m.folder !~* '(junk|spam|垃圾|draft|草稿|outbox|发件箱)'
 and (m.direction='inbound' and (m.inquiry_id is not null or m.subject~*'^\s*(fw|fwd|转发)\s*[:：]' or m.body_text~*'(forwarded message|begin forwarded|转发邮件|原始邮件|original message)') and m.folder~*'(^|[./])inbox$' or m.direction='outbound' and lower(trim(m.sender_email))='wonlyglobal@wonly.net' and m.folder~*'(sent|已发送)' and (m.subject~*'^\s*(fw|fwd|转发)\s*[:：]' or m.body_text~*'(forwarded message|begin forwarded|转发邮件|原始邮件|original message)'))
 order by coalesce(m.sent_at,m.received_at,m.created_at),m.id limit batch_size
 loop results:=results||jsonb_build_array(public.apply_central_forward_route(message_row.id));end loop;
 return jsonb_build_object('processed',jsonb_array_length(results),'results',results);end;$$;
revoke all on function public.process_central_forward_routes(uuid,integer) from public,anon,authenticated;
grant execute on function public.process_central_forward_routes(uuid,integer) to service_role;
notify pgrst,'reload schema';
