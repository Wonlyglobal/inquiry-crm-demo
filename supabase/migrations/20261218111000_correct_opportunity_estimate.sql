begin;
set local lock_timeout='5s';

-- One private, transaction-local permit for exactly one server-computed delta.
-- Neither general workflow switches nor the blank-only import permits are reused.
create table private.estimate_correction_permits(
 tx bigint, actor uuid, iid uuid, delta jsonb not null, primary key(tx,actor,iid)
);
alter table private.estimate_correction_permits enable row level security;
revoke all on private.estimate_correction_permits from public,anon,authenticated,crm_marketing_readonly,service_role;
create function private.is_estimate_correction(prior public.inquiries, proposed public.inquiries)
returns boolean language sql stable set search_path='' as $$
 select prior.estimated_amount is not null and proposed.estimated_amount is not null
 and exists(select from private.estimate_correction_permits v
  where v.tx=txid_current_if_assigned() and v.actor=auth.uid() and v.iid=prior.id
   and (v.delta-array['estimated_amount','currency','updated_at','updated_by','last_change_reason'])='{}'::jsonb
   -- grade is generated from score after BEFORE triggers; compare it again in RETURNING.
   and ((to_jsonb(prior)||v.delta)-'grade')=(to_jsonb(proposed)-'grade'))
$$;
revoke all on function private.is_estimate_correction(public.inquiries,public.inquiries)
 from public,anon,authenticated,crm_marketing_readonly,service_role;

do $migration$
declare
 g text:=pg_get_functiondef('private.enforce_inquiry_update_scope()'::regprocedure);
 h text:=pg_get_functiondef('private.enforce_role_overlap_scope()'::regprocedure);
 ga text:=$a$if actor_role in ('owner','marketing') and private.is_import_fill(old,new) then return new;end if;$a$;
 ha text:='and not private.is_import_fill(old,new)';
begin
 if cardinality(string_to_array(g,ga))<>2 or cardinality(string_to_array(h,ha))<>2
 or strpos(g,'只能修改本人负责的询盘')=0 then raise exception '商机权限规则已变化，停止安装';end if;
 execute replace(g,ga,ga||$a$
  if actor_role in ('owner','sales','marketing') and private.is_estimate_correction(old,new) then return new;end if;$a$);
 execute replace(h,ha,ha||' and not private.is_estimate_correction(old,new)');
end $migration$;

-- Same revocable named delegate and same immutable receipt + audit proof as import.
create function public.can_correct_imported_estimate(target_inquiry_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare a public.profiles;
begin
 select * into a from public.profiles where id=auth.uid() and active and role='marketing'
  and not is_test_data and data_environment='production';
 if not found or private.can_supplement_imported(a) is not true then return false;end if;
 perform private.customer_table_import_actor();
 return exists(
  select from public.inquiries i join public.companies c on c.id=i.company_id
  join public.audit_logs l on l.entity_id=i.id and l.entity_type='inquiry'
   and l.action='multichannel_customer_opportunity_created' and l.after_data->>'company_id'=c.id::text
  join private.customer_table_import_batches b on b.actor_id=l.actor_id and b.file_sha256=l.after_data->>'source_sha256'
  cross join lateral jsonb_array_elements(b.result_rows) x
  where i.id=target_inquiry_id and i.archived_at is null and i.merged_into_id is null
   and not coalesce(i.excluded_from_dashboard,false) and not i.is_test_data and not c.is_test_data
   and i.data_environment='production' and c.data_environment='production'
   and x->>'status'='created' and x->>'inquiry_id'=i.id::text and x->>'inquiry_no'=i.inquiry_no::text
   and x->>'row_number'=l.after_data->>'row_number');
end $$;
revoke all on function public.can_correct_imported_estimate(uuid) from public,anon,service_role;
grant execute on function public.can_correct_imported_estimate(uuid) to authenticated,crm_marketing_readonly;

create function public.correct_inquiry_estimate(target_inquiry_id uuid, previous_updated_at timestamptz,
 previous_amount numeric, previous_currency text, new_amount text, new_currency text, change_reason text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='4s' as $$
declare
 a public.profiles; item public.inquiries; saved public.inquiries;
 why text:=btrim(change_reason); stamp timestamptz; changes jsonb;
begin
 if coalesce(new_amount,'')!~'^[0-9]{1,16}([.][0-9]{1,2})?$' or coalesce(new_currency,'')!~'^[A-Z]{3}$'
  or coalesce(length(why),0) not between 1 and 200 or why ~ '[[:cntrl:]]' or why !~ '[^[:space:]　]'
 then raise exception '请核对预计金额、币种和修改原因';end if;
 select * into a from public.profiles where id=auth.uid() and active and not is_test_data
   and data_environment='production' and role in ('owner','sales','marketing') for share;
 if not found or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')='true'
  or coalesce(auth.jwt()->>'role','') not in ('authenticated','crm_marketing_readonly')
  or (a.role<>'marketing' and (auth.jwt()->>'role'<>'authenticated'
    or coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'false'))
 then raise exception '无预计金额修改权限';end if;
 if a.role='marketing' then
  perform 1 from private.customer_table_import_grants where profile_id=a.id and active and can_supplement_imported for share;
  if not found or private.can_supplement_imported(a) is not true then raise exception '无预计金额修改权限';end if;
 end if;
 select * into item from public.inquiries i where i.id=target_inquiry_id
  and (a.role='owner' or (a.role='sales' and i.owner_id=a.id) or
    (a.role='marketing' and public.can_correct_imported_estimate(i.id)))
  and i.archived_at is null and i.merged_into_id is null and not coalesce(i.excluded_from_dashboard,false)
  and not i.is_test_data and i.data_environment='production' and i.invalid_review_status is distinct from 'pending'
  and ((i.status='received' and i.validity='pending') or
    (i.validity='valid' and i.owner_id is not null and i.status in ('received','qualified','contacted','quoted','sample_sent','negotiating')
     and (i.status<>'contacted' or i.first_valid_contact_at is not null)))
  and i.estimated_amount is not null and i.estimated_amount=previous_amount
  and i.currency is not distinct from previous_currency and i.updated_at=previous_updated_at
  for update;
 if not found then raise exception '商机已变化或无编辑权限，请重新打开核对';end if;
 if item.status in ('quoted','sample_sent','negotiating') and new_amount::numeric<=0 then
  raise exception '报价及后续阶段预计金额须大于零';end if;
 if item.estimated_amount=new_amount::numeric and item.currency is not distinct from new_currency
 then raise exception '预计金额和币种未变化';end if;
 stamp:=clock_timestamp();
 changes:=jsonb_build_object('estimated_amount',new_amount::numeric,'currency',new_currency,
   'updated_by',a.id,'updated_at',stamp,'last_change_reason',why);
 insert into private.estimate_correction_permits values(txid_current(),a.id,item.id,changes);
 update public.inquiries set estimated_amount=new_amount::numeric,currency=new_currency,
  updated_by=a.id,updated_at=stamp,last_change_reason=why where id=item.id returning * into saved;
 if not found or (to_jsonb(item)||changes) is distinct from to_jsonb(saved) then raise exception '金额修改未通过核对';end if;
 delete from private.estimate_correction_permits where tx=txid_current() and actor=a.id and iid=item.id;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data)
 values(a.id,'inquiry',item.id,'inquiry_estimate_corrected',why,
   jsonb_build_object('estimated_amount',item.estimated_amount,'currency',item.currency),
   jsonb_build_object('estimated_amount',saved.estimated_amount,'currency',saved.currency));
 return jsonb_build_object('id',saved.id,'estimated_amount',saved.estimated_amount::text,
  'currency',saved.currency,'updated_at',saved.updated_at);
end $$;
revoke all on function public.correct_inquiry_estimate(uuid,timestamptz,numeric,text,text,text,text) from public,anon,service_role;
grant execute on function public.correct_inquiry_estimate(uuid,timestamptz,numeric,text,text,text,text) to authenticated,crm_marketing_readonly;
notify pgrst,'reload schema';
commit;
