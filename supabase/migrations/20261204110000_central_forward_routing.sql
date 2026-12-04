-- Project owner explicitly authorized deterministic routing from this connected mailbox.
-- No AI, outgoing messages, broad role grants, or fabricated human actor.
create table if not exists private.central_forward_route_events(
 message_id uuid primary key,
 inquiry_id uuid references public.inquiries(id),
 outcome text not null, evidence jsonb not null,
 processed_at timestamptz not null default clock_timestamp()
);
alter table private.central_forward_route_events enable row level security;
revoke all on private.central_forward_route_events from public,anon,authenticated,service_role;
create or replace function public.apply_central_forward_route(target_message uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.email_messages; c public.mailbox_connections; q public.inquiries;
 targets uuid[]; people uuid[]; recipient uuid; result jsonb; sent boolean; changed boolean:=false;
 action_kind text; outcome text; original_owner uuid; before_validity text; route_at timestamptz;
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
 from private.central_forward_route_events e where e.message_id=m.id and e.outcome<>'pending_original';
 if found then return result;end if;
 -- A routing decision requires an unambiguous original inquiry. Never use the
 -- broad unique-contact fallback for internal forwards.
 if action_kind='central_received' then
  if m.inquiry_id is not null and m.association_method in ('shared_mailbox_created','website_submission_message_id','shared_mailbox_existing_intake','original_message_id','thread_header','manual_personal_mailbox','central_forward_original_evidence') then targets:=array[m.inquiry_id];
  else select array_agg(distinct e.inquiry_id) into targets from public.email_intake e where e.inquiry_id is not null and lower(trim(e.sender_email))=lower(trim(m.sender_email)) and lower(trim(e.subject))=lower(trim(m.subject));
   if coalesce(cardinality(targets),0)<>1 or targets[1] is distinct from m.inquiry_id then targets:='{}'::uuid[];end if;
  end if;
 else
  select array_agg(distinct e.inquiry_id) into targets from public.email_intake e
   where e.inquiry_id is not null and (
    (nullif(e.message_id,'') is not null and (trim(e.message_id,'<>')=trim(coalesce(m.in_reply_to,''),'<>')
      or exists(select 1 from unnest(coalesce(m.reference_ids,'{}')) ref where trim(ref,'<>')=trim(e.message_id,'<>'))))
    or (lower(regexp_replace(coalesce(e.subject,''),'^\s*((re|fw|fwd|回复|答复|转发)\s*[:：]\s*)+','','i'))=
        lower(regexp_replace(coalesce(m.subject,''),'^\s*((re|fw|fwd|回复|答复|转发)\s*[:：]\s*)+','','i'))
      and length(trim(coalesce(e.sender_email,'')))>5 and position(lower(e.sender_email) in lower(coalesce(m.body_text,'')))>0)
    or (length(regexp_replace(coalesce(e.body_text,''),'\s+',' ','g'))>=120
      and position(regexp_replace(e.body_text,'\s+',' ','g') in regexp_replace(coalesce(m.body_text,''),'\s+',' ','g'))>0));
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
 original_owner:=q.owner_id;before_validity:=q.validity::text;route_at:=coalesce(m.sent_at,m.received_at);
 outcome:='validity_confirmed';
 if q.validity='invalid' or q.invalid_review_status='pending' then outcome:='manual_validity_conflict';
 else
  if sent then
   select array_agg(distinct p.id) into people from public.profiles p
    where p.active and p.role='sales' and not coalesce(p.is_test_data,false) and p.data_environment='production'
     and exists(select 1 from unnest(coalesce(m.recipient_emails,'{}')) addr where lower(trim(addr))=lower(trim(p.email)) or exists(select 1 from public.mailbox_connections personal where personal.user_id=p.id and personal.mailbox_kind='personal' and personal.status='connected' and lower(trim(personal.email))=lower(trim(addr))));
   -- A second To recipient is ambiguous, including unknown or disabled users.
   if cardinality(m.recipient_emails) is distinct from 1 or coalesce(cardinality(people),0)<>1 then outcome:='recipient_not_unique';
   elsif q.owner_id is not null and q.owner_id<>people[1] then outcome:='owner_conflict';
   else recipient:=people[1];outcome:=case when q.owner_id=recipient then 'assignment_already_matches' else 'assigned' end;end if;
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
 values(m.id,q.id,outcome,jsonb_build_object('kind',action_kind,'rule','central-forward-v1','mailbox_connection_id',c.id,
 'assigned_owner_id',recipient,'original_owner_id',original_owner,'mail_event_at',route_at,'actor','mail_sync')) on conflict(message_id) do update set inquiry_id=excluded.inquiry_id,outcome=excluded.outcome,evidence=excluded.evidence,processed_at=clock_timestamp();
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
 values(null,'inquiry',q.id,'central_forward_route',jsonb_build_object('owner_id',original_owner,'validity',before_validity,'status',q.status),
 jsonb_build_object('outcome',outcome,'changed',changed,'email_message_id',m.id,'owner_id',coalesce(recipient,original_owner),'rule','central-forward-v1','state',(select jsonb_build_object('owner_id',i.owner_id,'validity',i.validity,'status',i.status,'assigned_at',i.assigned_at,'first_contact_due_at',i.first_contact_due_at) from public.inquiries i where i.id=q.id)),
 '项目负责人授权：统一邮箱收转确认有效，已发送转发确认业务员；系统执行，非人工操作');
 if sent and m.inquiry_id is distinct from q.id then
  update public.email_messages set inquiry_id=q.id,association_status='matched',association_method='central_forward_original_evidence' where id=m.id;
 end if;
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
 and (e.message_id is null or e.outcome='pending_original' and e.processed_at<clock_timestamp()-interval '10 minutes')
 and m.folder !~* '(junk|spam|垃圾|draft|草稿|outbox|发件箱)'
 and (m.direction='inbound' and m.inquiry_id is not null and m.folder~*'(^|[./])inbox$' or m.direction='outbound' and lower(trim(m.sender_email))='wonlyglobal@wonly.net' and m.folder~*'(sent|已发送)' and (m.subject~*'^\s*(fw|fwd|转发)\s*[:：]' or m.body_text~*'(forwarded message|begin forwarded|转发邮件|原始邮件|original message)'))
 order by coalesce(m.sent_at,m.received_at,m.created_at),m.id limit batch_size
 loop results:=results||jsonb_build_array(public.apply_central_forward_route(message_row.id));end loop;
 return jsonb_build_object('processed',jsonb_array_length(results),'results',results);end;$$;
revoke all on function public.process_central_forward_routes(uuid,integer) from public,anon,authenticated;
grant execute on function public.process_central_forward_routes(uuid,integer) to service_role;
notify pgrst,'reload schema';
