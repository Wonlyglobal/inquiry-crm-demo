begin;
set local lock_timeout='5s';

-- Keep the existing insert, ownership, duplicate and notification paths intact.
-- Older clients still use the old RPCs. Never update a duplicate after creation.
do $migration$
declare
 f text:=pg_get_functiondef('public.create_project_opportunity(text,text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean)'::regprocedure);
 g text:=pg_get_functiondef('private.enforce_inquiry_update_scope()'::regprocedure);
 a text;
begin
 a:='public.create_project_opportunity(selected_node text, ';
 if cardinality(string_to_array(f,a))<>2 then raise exception '新增项目接口版本不符';end if;
 f:=replace(f,a,'public.create_project_with_term(selected_term text, selected_node text, ');
 a:='insert into public.inquiries(project_status,';
 if cardinality(string_to_array(f,a))<>2 then raise exception '新增项目字段版本不符';end if;
 f:=replace(f,a,a||'signing_term,');
 a:='selected_node,gen_random_uuid(),company_row.id,contact_row.id,created_title';
 if cardinality(string_to_array(f,a))<>2 then raise exception '新增项目参数版本不符';end if;
 execute replace(f,a,'selected_node,selected_term,gen_random_uuid(),company_row.id,contact_row.id,created_title');

 -- After existing role and ownership checks. Allow only the two descriptive
 -- fields here, including on pending opportunities. No workflow changes.
 a:=$a$if actor_role in ('owner','sales') and auth.uid() is not null
    and new.project_status is distinct from old.project_status
    and (to_jsonb(new)-'project_status')=(to_jsonb(old)-'project_status')$a$;
 if cardinality(string_to_array(g,a))<>2 or strpos(g,'只能修改本人负责的询盘')=0 then
  raise exception '项目编辑权限规则已变化';end if;
 execute replace(g,a,$a$if actor_role in ('owner','sales') and auth.uid() is not null
    and (new.project_status is distinct from old.project_status or new.signing_term is distinct from old.signing_term)
    and (to_jsonb(new)-array['project_status','signing_term'])=(to_jsonb(old)-array['project_status','signing_term'])$a$);
end $migration$;
revoke all on function public.create_project_with_term(text,text,text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean)
 from public,anon,crm_marketing_readonly,service_role;
grant execute on function public.create_project_with_term(text,text,text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean) to authenticated;

-- A failed follow-up must also roll back the term change. The caller needs
-- ordinary RLS update access and permission to use the existing follow-up RPC.
create function public.record_followup_with_term(
 target_inquiry_id uuid, previous_term text, selected_term text, follow_method text,
 follow_content text, customer_response text, next_follow_at timestamptz,
 mark_first_valid_contact boolean, task_priority text, reminder_at timestamptz
) returns uuid language plpgsql security invoker set search_path='' as $$
begin
 if selected_term is null or selected_term is not distinct from previous_term then
  raise exception '请选择新的签约期限';end if;
 update public.inquiries i set signing_term=selected_term
 where i.id=target_inquiry_id and i.signing_term is not distinct from previous_term
   and exists(select 1 from public.profiles p where p.id=auth.uid() and p.active
    and (p.role='owner' or (p.role='sales' and i.owner_id=p.id)));
 if not found then raise exception '签约期限已变化或无编辑权限，请重新打开核对';end if;
 return public.record_inquiry_followup_v2(target_inquiry_id,follow_method,follow_content,
  customer_response,next_follow_at,mark_first_valid_contact,task_priority,reminder_at);
end $$;
revoke all on function public.record_followup_with_term(uuid,text,text,text,text,text,timestamptz,boolean,text,timestamptz)
 from public,anon,crm_marketing_readonly,service_role;
grant execute on function public.record_followup_with_term(uuid,text,text,text,text,text,timestamptz,boolean,text,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
