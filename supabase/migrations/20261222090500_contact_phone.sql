begin;

-- Keep full numbers and the free-text reason out of the general audit feed.
create table private.contact_phone_changes (
 id uuid primary key default gen_random_uuid(),
 changed_at timestamptz not null default clock_timestamp(),
 actor_id uuid not null, company_id uuid not null, contact_id uuid not null,
 previous_phone text, new_phone text not null, reason text not null
);
alter table private.contact_phone_changes enable row level security;
revoke all on private.contact_phone_changes from public, anon, authenticated, crm_marketing_readonly, service_role;

-- Check the whole company, including inquiries hidden by sales RLS.
create function public.can_correct_customer_phone(target_company_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.profiles p join public.companies c on c.id=target_company_id
  where p.id=auth.uid() and p.active and p.role='sales'
   and auth.jwt()->>'role'='authenticated'
   and coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')='false'
   and coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')='false'
   and not p.is_test_data and p.data_environment='production'
   and not c.is_test_data and c.data_environment='production'
   and not exists(select from public.risk_user_controls r where r.user_id=p.id
     and r.sensitive_reveal_suspended)
   and exists(select from public.inquiries i where i.company_id=c.id and i.owner_id=p.id
     and i.archived_at is null and i.merged_into_id is null and not coalesce(i.excluded_from_dashboard,false))
   and not exists(select from public.inquiries i where i.company_id=c.id and i.archived_at is null
     and (i.owner_id is distinct from p.id or i.public_pool_entered_at is not null
       or i.is_test_data is not false or i.data_environment is distinct from 'production'))
 );
$$;

create function public.correct_customer_phone(target_company_id uuid, target_contact_id uuid,
 previous_phone text, previous_updated_at timestamptz, new_phone text, change_reason text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' as $$
declare
 actor uuid:=auth.uid(); item public.contacts; saved public.contacts;
 number_text text:=btrim(new_phone); why text:=btrim(change_reason); change_id uuid;
begin
 if not public.can_correct_customer_phone(target_company_id) then
  raise exception '仅可修改本人独立负责客户的电话' using errcode='42501';
 end if;
 if coalesce(length(number_text),0) not between 5 and 48
   or number_text !~ '^[+]?[0-9(][0-9 ().-]*([ ]*(x|ext[.]?|转)[ ]*[0-9]{1,8})?$'
   or length(regexp_replace(regexp_replace(number_text,'(x|ext|转).*',''),'[^0-9]','','g')) not between 5 and 20
 then raise exception '请填写有效的新电话号码'; end if;
 if coalesce(length(why),0) not between 1 and 200 or why ~ '[[:cntrl:]]' or why !~ '[^[:space:]　]'
 then raise exception '请填写修改原因（最多 200 字）'; end if;

 -- Serialize against ownership changes and new inquiry foreign keys.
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
 if item.phone is distinct from previous_phone or item.updated_at is distinct from previous_updated_at
 then raise exception '联系人资料已更新，请重新打开客户资料' using errcode='P4090'; end if;
 if btrim(item.phone)=number_text then raise exception '新号码与原号码相同'; end if;

 update public.contacts set phone=number_text, updated_at=clock_timestamp()
  where id=item.id and company_id=target_company_id returning * into strict saved;
 insert into private.contact_phone_changes(actor_id,company_id,contact_id,previous_phone,new_phone,reason)
 values(actor,item.company_id,item.id,item.phone,saved.phone,why) returning id into change_id;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
 values(actor,'contact',item.id,'contact_phone_corrected',
  jsonb_build_object('company_id',item.company_id,'had_phone',item.phone is not null),
  jsonb_build_object('company_id',item.company_id,'change_id',change_id),'联系人电话更正，详见受限变更记录');
 return jsonb_build_object('id',saved.id,'phone',saved.phone,'updated_at',saved.updated_at);
end $$;

revoke all on function public.can_correct_customer_phone(uuid),
 public.correct_customer_phone(uuid,uuid,text,timestamptz,text,text)
 from public, anon, authenticated, crm_marketing_readonly, service_role;
grant execute on function public.can_correct_customer_phone(uuid),
 public.correct_customer_phone(uuid,uuid,text,timestamptz,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
