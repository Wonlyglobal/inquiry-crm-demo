-- Ordinary communication notes remain possible while qualification is reviewed.
-- No stage, owner, first-contact KPI, reminder or task mutation is permitted.
begin;
do $$ begin
 if md5(pg_get_functiondef('private.sales_lead_actor()'::regprocedure)) <> 'b395ab92c0d753653867f5ad69e5ce07' then raise exception '账号校验函数已变化，停止安装'; end if;
 if to_regprocedure('public.record_inquiry_note(uuid,text,text,text)') is not null then raise exception '纪要接口已存在，停止覆盖'; end if;
end $$;
create function public.record_inquiry_note(target_inquiry_id uuid,follow_method text,follow_content text,customer_response text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.sales_lead_actor(); item public.inquiries; saved uuid;
begin
 if a.role not in ('owner','sales') then raise exception '仅负责人或老板可记录沟通纪要'; end if;
 if follow_method is null or follow_method not in ('email','whatsapp','phone','meeting','other') then raise exception '请选择有效的跟进方式'; end if;
 if nullif(btrim(follow_content),'') is null or length(follow_content)>10000 or length(coalesce(customer_response,''))>10000 then raise exception '请填写1至10000字沟通内容'; end if;
 select * into item from public.inquiries where id=target_inquiry_id for update;
 if not found or item.archived_at is not null or item.merged_into_id is not null or coalesce(item.is_test_data,false) or coalesce(item.data_environment,'production')<>'production' then raise exception '询盘不可记录纪要'; end if;
 if a.role='sales' and item.owner_id is distinct from a.id then raise exception '只能记录本人负责的询盘'; end if;
 insert into public.follow_ups(inquiry_id,author_id,method,content,customer_feedback,source,is_first_valid_contact,is_task,priority)
 values(item.id,a.id,follow_method,btrim(follow_content),nullif(btrim(customer_response),''),'manual',false,false,'normal') returning id into saved;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
 values(a.id,'follow_up',saved,'note_created',jsonb_build_object('inquiry_id',item.id,'validity',item.validity,'invalid_review_status',item.invalid_review_status,'is_task',false),'记录普通沟通纪要，不改变有效性、阶段、归属或首次联系指标');
 return saved;
end $$;
revoke all on function public.record_inquiry_note(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.record_inquiry_note(uuid,text,text,text) to authenticated;
commit;
