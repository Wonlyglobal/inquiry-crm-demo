begin;
-- Limit disclosure to the requesting owner, their supplied keys and verified matches.
-- No before-values in stored results, downloads or delegated previews.
do $block$
declare
 f text:=pg_get_functiondef('public.supplement_imported_opportunities(jsonb,text,text,text,text)'::regprocedure);
 anchor text:=$a$select jsonb_agg(fields||jsonb_build_object('kind','partner','multi',true,$a$;
begin
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '补录计划版本不匹配';end if;
 execute replace(f,anchor,$b$select jsonb_agg(fields||
   case when not writing and a.role='owner' and problem is null then jsonb_build_object('before',(
     select coalesce(jsonb_object_agg(k,vals->k),'{}'::jsonb) from unnest(array[
       'company','city','quantity','estimated_amount','currency','project_status','signing_term',
       'product_category','expected_close_date','source'
     ]) t(k) where nullif(trim(r->>k),'') is not null and vals?k
   )) else '{}'::jsonb end||jsonb_build_object('kind','partner','multi',true,$b$);
end $block$;
-- Keep the preview hash independent of presentation data. Versions still bind all writes.
do $block$
declare
 f text:=pg_get_functiondef('public.supplement_imported_opportunities(jsonb,text,text,text,text)'::regprocedure);
 anchor text:=$a$jsonb_build_array(a.id,plan)::text$a$;
begin
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '补录核对版本不匹配';end if;
 execute replace(f,anchor,$b$jsonb_build_array(a.id,(select jsonb_agg(j-'before' order by seq)
    from jsonb_array_elements(plan) with ordinality x(j,seq)))::text$b$);
end $block$;

create function public.review_import_impact(target_batch uuid)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='15s' as $$
declare a public.profiles:=private.customer_table_import_actor(); result jsonb;
begin
 if not (a.role='owner' or (a.role='marketing' and exists(select from private.customer_table_import_grants g
     where g.profile_id=a.id and g.active and g.can_archive_imported))) then raise exception '无误录核对权限';end if;
 if not exists(select from private.customer_table_import_batches b where b.id=target_batch and b.actor_id=a.id)
 then raise exception '仅可核对本人导入批次';end if;
 with receipts as (
  select x->>'inquiry_no' num,x->>'inquiry_id' iid,x->>'row_number' rn,b.file_sha256
  from private.customer_table_import_batches b cross join lateral jsonb_array_elements(b.result_rows) x
  where b.id=target_batch and b.actor_id=a.id and x->>'status'='created'
 ), items as (
  select r.num,r.rn,case
   when i.id is null or not exists(select from public.audit_logs l where l.entity_type='inquiry' and l.entity_id=i.id
     and l.actor_id=a.id and l.action='multichannel_customer_opportunity_created' and l.after_data->>'source_sha256'=r.file_sha256
     and l.after_data->>'row_number'=r.rn) then 'unknown'
   when i.archived_at is not null or i.merged_into_id is not null or i.excluded_from_dashboard then 'removed'
   when i.status in ('won','lost') then 'closed'
   when i.quoted_at is not null or exists(select from public.quotation_versions q where q.inquiry_id=i.id) then 'quote'
   when i.first_valid_contact_at is not null or coalesce(i.status::text,'') not in ('received','pending_assignment')
     or exists(select from public.follow_ups u where u.inquiry_id=i.id and (u.source='manual' or u.is_task))
     or exists(select from public.email_messages m where m.inquiry_id=i.id)
     or exists(select from public.mail_outbox o where o.inquiry_id=i.id)
     then 'activity'
   else 'review' end state
  from receipts r left join public.inquiries i on i.id::text=r.iid and i.inquiry_no::text=r.num
   and i.data_environment='production' and not i.is_test_data
 )
 select coalesce(jsonb_agg(jsonb_build_object('number',num,'row',rn,'state',state) order by rn::int),'[]') into result from items;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
 values(a.id,'customer_import',target_batch,'import_impact_checked',jsonb_build_object('rows',jsonb_array_length(result)),'核对本人误录批次影响');
 return result;
end $$;
revoke all on function public.review_import_impact(uuid) from public,anon,service_role;
grant execute on function public.review_import_impact(uuid) to authenticated,crm_marketing_readonly;

-- Account state only. No session identifier, message content, recipient, or credential leaves this function.
create function public.review_disabled_member(target_member uuid)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='15s' as $$
declare a public.profiles:=private.customer_table_import_actor(); result jsonb; has_session boolean; banned boolean;
begin
 if a.role is distinct from 'owner' or a.id=target_member then raise exception '仅老板可核对离职交接';end if;
 perform 1 from public.profiles p where p.id=target_member and p.active=false and p.role='sales'
   and not p.is_test_data and p.data_environment='production' for share;
 if not found then raise exception '仅限已禁用的正式销售账号'; end if;
 begin
  select banned_until>now() into banned from auth.users where id=target_member;
  select exists(select from auth.sessions where user_id=target_member) into has_session;
 exception when insufficient_privilege or undefined_table or undefined_column then has_session:=null;
 end;
 with tasks as (
  select i.id,i.inquiry_no,i.company_id,i.updated_at,i.title,i.validity,i.invalid_review_status from public.inquiries i
  where i.owner_id=target_member and i.status not in ('won','lost') and i.archived_at is null and i.merged_into_id is null
   and not coalesce(i.excluded_from_dashboard,false) and i.data_environment='production' and not i.is_test_data
   and i.external_owner_name is null and i.validity is distinct from 'invalid'
 )
 select jsonb_build_object('member',target_member,'sessions',has_session,'banned',banned,
  'mailboxes',(select count(*) from public.mailbox_connections where user_id=target_member and status is distinct from 'disabled'),
  'pending',(select count(*) from public.email_reply_reminders where owner_id=target_member and status='open'),
  'scheduled',(select count(*) from public.mail_outbox where sender_user_id=target_member and delivery_mode='scheduled' and status in ('pending','sending')),
  'leads',(select count(*) from private.sales_leads where sales_id=target_member and inquiry_id is null),
  'companies',count(distinct company_id),
  'items',coalesce(jsonb_agg(jsonb_build_object('id',id,'number',inquiry_no,'title',title,'version',updated_at,'ready',
    coalesce(validity='valid' and invalid_review_status is distinct from 'pending',false)) order by inquiry_no),'[]'))
 into result from tasks;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
 values(a.id,'profile',target_member,'disabled_member_reviewed',result-'items'||jsonb_build_object('projects',jsonb_array_length(result->'items')),'禁用账号交接核对');
 return result;
end $$;
revoke all on function public.review_disabled_member(uuid) from public,anon,service_role,crm_marketing_readonly;
grant execute on function public.review_disabled_member(uuid) to authenticated;
-- Reuse the existing assignment workflow and history. Never forward the departing person's mailbox.
create function public.confirm_member_handover(target_member uuid,project_id uuid,expected_update timestamptz,successor uuid,why text)
returns uuid language plpgsql security definer set search_path='' set statement_timeout='15s' set lock_timeout='4s' as $$
declare a public.profiles:=private.customer_table_import_actor();
begin
 if a.role is distinct from 'owner' or a.id=target_member or successor=target_member or
  coalesce(length(trim(why)),0) not between 4 and 300 then raise exception '请核对交接权限、接手人和原因';end if;
 perform 1 from public.profiles where id=target_member and not active and role='sales' and not is_test_data and data_environment='production' for share;
 if not found then raise exception '原账号状态已变化';end if;
 perform 1 from public.profiles where id=successor and active and role='sales' and not is_test_data and data_environment='production' for share;
 if not found then raise exception '接手人不可用';end if;
 perform 1 from public.inquiries where id=project_id and updated_at=expected_update and owner_id=target_member
  and status not in ('won','lost') and validity='valid' and invalid_review_status is distinct from 'pending'
  and archived_at is null and merged_into_id is null and external_owner_name is null and not coalesce(excluded_from_dashboard,false)
  and not is_test_data and data_environment='production' for update;
 if not found then raise exception '项目或归属已变动，请刷新后核对';end if;
 perform public.assign_inquiry_to_sales(project_id,successor,'禁用账号交接 · '||trim(why));
 if not exists(select from public.inquiries where id=project_id and owner_id=successor) then raise exception '交接回读失败';end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
 values(a.id,'inquiry',project_id,'disabled_member_handover',jsonb_build_object('owner_id',target_member),jsonb_build_object('owner_id',successor),trim(why));
 return project_id;
end $$;
revoke all on function public.confirm_member_handover(uuid,uuid,timestamptz,uuid,text) from public,anon,service_role,crm_marketing_readonly;
grant execute on function public.confirm_member_handover(uuid,uuid,timestamptz,uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
