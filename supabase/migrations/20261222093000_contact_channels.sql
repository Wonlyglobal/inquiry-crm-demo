begin;

-- Like phone changes, retain old/new values and reasons only in a private history.
create table private.contact_channel_changes (
 id uuid primary key default gen_random_uuid(),
 changed_at timestamptz not null default clock_timestamp(),
 actor_id uuid not null, company_id uuid not null, contact_id uuid not null,
 channel text not null check (channel in ('email','whatsapp')),
 previous_value text, new_value text not null, reason text not null
);
alter table private.contact_channel_changes enable row level security;
revoke all on private.contact_channel_changes from public, anon, authenticated, crm_marketing_readonly, service_role;

create function public.correct_customer_channel(target_company_id uuid, target_contact_id uuid,
 channel_name text, previous_value text, previous_updated_at timestamptz, new_value text, change_reason text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' as $$
declare
 actor uuid:=auth.uid(); item public.contacts; saved public.contacts;
 prior text; replacement text:=btrim(new_value); why text:=btrim(change_reason); change_id uuid;
begin
 if not public.can_correct_customer_phone(target_company_id) then
  raise exception '仅可修改本人独立负责客户的联系方式' using errcode='42501';
 end if;
 if coalesce(length(why),0) not between 1 and 200 or why ~ '[[:cntrl:]]' or why !~ '[^[:space:]　]'
 then raise exception '请填写修改原因（最多 200 字）'; end if;
 if channel_name='email' then
  replacement:=lower(replacement);
  if coalesce(length(replacement),0) not between 5 and 254
    or length(split_part(replacement,'@',1))>64
    or replacement !~ '^[a-z0-9.!#$%&''*+/=?^_{|}~-]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
    or replacement ~ '(^[.]|[.][.]|[.]@)'
  then raise exception '请填写有效的邮箱' using errcode='22023'; end if;
 elsif channel_name='whatsapp' then
  if coalesce(length(replacement),0) not between 8 and 48 or replacement !~ '^[+]?[0-9() .-]+$'
  then raise exception '请填写带国家区号的 WhatsApp 号码' using errcode='22023'; end if;
  replacement:='+'||regexp_replace(replacement,'[^0-9]','','g');
  if replacement !~ '^[+][1-9][0-9]{7,14}$'
  then raise exception '请填写带国家区号的 WhatsApp 号码' using errcode='22023'; end if;
 else
  raise exception '不支持的联系方式' using errcode='22023';
 end if;

 perform 1 from public.profiles where id=actor for share;
 perform 1 from public.risk_user_controls where user_id=actor for share;
 perform 1 from public.companies where id=target_company_id for update;
 select * into item from public.contacts where id=target_contact_id and company_id=target_company_id
  and not is_test_data and data_environment='production' for update;
 if not found then raise exception '联系人不可修改' using errcode='42501'; end if;
 perform 1 from public.inquiries where company_id=target_company_id or contact_id=item.id order by id for share;
 if not public.can_correct_customer_phone(target_company_id)
    or exists(select from public.inquiries where contact_id=item.id and company_id is distinct from target_company_id)
 then raise exception '联系人不可修改' using errcode='42501'; end if;
 prior:=case channel_name when 'email' then item.email else item.whatsapp end;
 if prior is distinct from previous_value or item.updated_at is distinct from previous_updated_at
 then raise exception '联系人资料已更新，请重新打开客户资料' using errcode='P4090'; end if;
 if (channel_name='email' and lower(btrim(prior))=replacement)
    or (channel_name='whatsapp' and '+'||regexp_replace(prior,'[^0-9]','','g')=replacement)
 then raise exception '新旧联系方式相同' using errcode='22023'; end if;

 -- Separate branches avoid firing the email data-quality trigger for WhatsApp.
 if channel_name='email' then
  begin
   update public.contacts set email=replacement,updated_at=clock_timestamp()
    where id=item.id and company_id=target_company_id returning * into strict saved;
  exception when unique_violation then
   raise exception '该邮箱无法使用，请核对是否重复' using errcode='P4091';
  end;
 else
  update public.contacts set whatsapp=replacement,updated_at=clock_timestamp()
   where id=item.id and company_id=target_company_id returning * into strict saved;
 end if;
 insert into private.contact_channel_changes(actor_id,company_id,contact_id,channel,previous_value,new_value,reason)
 values(actor,item.company_id,item.id,channel_name,prior,replacement,why) returning id into change_id;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
 values(actor,'contact',item.id,'contact_'||channel_name||'_corrected',
  jsonb_build_object('company_id',item.company_id,'had_value',prior is not null),
  jsonb_build_object('company_id',item.company_id,'change_id',change_id),'联系人联系方式更正，详见受限变更记录');
 return jsonb_build_object('id',saved.id,'channel',channel_name,'value',replacement,'updated_at',saved.updated_at);
end $$;

revoke all on function public.correct_customer_channel(uuid,uuid,text,text,timestamptz,text,text)
 from public, anon, authenticated, crm_marketing_readonly, service_role;
grant execute on function public.correct_customer_channel(uuid,uuid,text,text,timestamptz,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
