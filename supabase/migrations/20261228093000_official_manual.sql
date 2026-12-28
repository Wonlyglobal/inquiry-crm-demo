begin;
set local lock_timeout='4s';
-- Keep previously reviewed social overrides. Never rewrite the original creation event.
create table if not exists private.official_social_corrections(
 inquiry_id uuid primary key, reason text not null, recorded_at timestamptz not null default now(),
 recorded_by text not null default current_user, revoked_at timestamptz
);
alter table private.official_social_corrections enable row level security;
revoke all on private.official_social_corrections from public,anon,authenticated,service_role,crm_marketing_readonly;

-- Accept the original and the already corrected production definitions only.
do $patch$
declare r record; ddl text; src text; previous text;
 marker constant text:=$a$a.action='multichannel_customer_opportunity_created'$a$;
 suffix constant text:=$s$ and not exists (select from private.official_social_corrections osc where osc.inquiry_id=a.entity_id and osc.revoked_at is null and SOURCE_EXPR='social_media')$s$;
begin
 for r in select * from (values
 ('public.get_inquiry_channel_origins(uuid[])'::regprocedure,'i.source::text','47cde96ca6a5cc07bf5f4909724acb37'),
 ('public.sales_behavior_review(date,date)'::regprocedure,'project_detail.channel','2fac6b582e2eccf6727aa08b05323eec')
 ) x(fn,expr,revision) loop
  select pg_get_functiondef(oid),prosrc into strict ddl,src from pg_proc where oid=r.fn and prosecdef and proowner=current_user::regrole;
  previous:=replace(suffix,'SOURCE_EXPR',r.expr);
  if md5(replace(src,previous,''))<>r.revision or cardinality(string_to_array(src,marker))<>2 then
   raise exception '来源或统计函数版本不符 %',r.fn;end if;
  execute replace(replace(ddl,previous,''),marker,marker||replace(previous,'=''social_media''',' in (''social_media'',''whatsapp'',''email'',''website'',''exhibition'')'));
 end loop;
end $patch$;

create function private.mark_official_manual(target uuid, official boolean, explanation text, creating boolean, expected timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare actor public.profiles; item public.inquiries; prior text; result text;
begin
 select * into actor from public.profiles where id=auth.uid() and active and not must_change_password
  and not is_test_data and data_environment='production' and (role='owner' or (creating and role='marketing')) for share;
 if actor.id is null or auth.jwt()->>'role' is distinct from 'authenticated'
    or coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'false'
    or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')<>'false' then raise exception '当前账号不可更正来源';end if;
 if official is null or coalesce(length(trim(explanation)),0) not between 8 and 300 then raise exception '请填写 8 到 300 字归类依据';end if;
 select * into item from public.inquiries i where i.id=target and i.archived_at is null and i.merged_into_id is null
  and not i.is_test_data and i.data_environment='production' and not i.excluded_from_dashboard
  and i.source::text in ('social_media','whatsapp','email','website','exhibition') for update;
 if item.id is null or (not creating and (expected is null or expected is distinct from item.updated_at))
  or (item.source::text='social_media' and official and nullif(trim(item.source_detail),'') is null)
  or not exists(select from public.audit_logs a join public.profiles p on p.id=a.actor_id
    where a.entity_type='inquiry' and a.entity_id=target and a.action='multichannel_customer_opportunity_created'
    and p.role in ('owner','marketing') and (not creating or actor.id=p.id)
    and a.after_data->>'source'=item.source::text and not (a.after_data ? 'source_file'))
  or exists(select from private.sales_leads l where l.inquiry_id=target)
  then raise exception '仅允许运营手工登记的来询。请检查来源明细、版本或线索归属';end if;
 select o.origin into prior from public.get_inquiry_channel_origins(array[target]) o where o.id=target;
 if prior is null or prior=(case when official then 'official' else 'personal' end) then raise exception '归类已变更，请刷新';end if;
 if official then
  insert into private.official_social_corrections(inquiry_id,reason,recorded_by) values(target,trim(explanation),actor.id::text)
   on conflict(inquiry_id) do update set reason=excluded.reason,recorded_by=excluded.recorded_by,recorded_at=now(),revoked_at=null;
 else
  update private.official_social_corrections set revoked_at=now() where inquiry_id=target and revoked_at is null;
 end if;
 select o.origin into result from public.get_inquiry_channel_origins(array[target]) o where o.id=target;
 if result is distinct from (case when official then 'official' else 'personal' end) then raise exception '来源校验失败';end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
 values(actor.id,'inquiry',target,'manual_origin_reviewed',jsonb_build_object('origin',prior),
  jsonb_build_object('origin',result,'source',item.source,'on_create',creating),trim(explanation));
 return result;
end $$;
revoke all on function private.mark_official_manual(uuid,boolean,text,boolean,timestamptz) from public,anon,authenticated,service_role,crm_marketing_readonly;

create function public.review_manual_origin(target uuid,official boolean,explanation text,expected timestamptz)
returns text language sql security definer set search_path='' as $$
 select private.mark_official_manual(target,official,explanation,false,expected)
$$;
create function public.register_official_inquiry(payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare created jsonb;
begin
 if not exists(select from public.profiles p where p.id=auth.uid() and p.active and p.role in ('owner','marketing')
  and not p.must_change_password and not p.is_test_data and p.data_environment='production')
  or auth.jwt()->>'role' is distinct from 'authenticated'
  or coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'false'
  or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')<>'false' then raise exception '当前账号无权登记官方询盘';end if;
 created:=public.create_project_with_term(payload->>'selected_term',payload->>'selected_node',
  payload->>'company_name',payload->>'contact_name',payload->>'contact_email',payload->>'contact_phone',
  payload->>'contact_whatsapp',payload->>'country_name',payload->>'source_channel',payload->>'source_detail_text',
  payload->>'demand_text',payload->>'product_text',payload->>'quantity_text',payload->>'opportunity_title',
  (payload->>'estimated_value')::numeric,payload->>'estimated_currency',(payload->>'expected_purchase_date')::date,
  coalesce((payload->>'notify_manager')::boolean,false));
 if created->>'deduplicated'='false' then
  perform private.mark_official_manual((created->>'inquiry_id')::uuid,true,'运营确认来自官方渠道的主动询盘',true,null);
 elsif created->>'deduplicated' is distinct from 'true' then raise exception '创建结果异常';end if;
 return created;
end $$;
revoke all on function public.register_official_inquiry(jsonb),public.review_manual_origin(uuid,boolean,text,timestamptz)
 from public,anon,service_role,crm_marketing_readonly;
grant execute on function public.register_official_inquiry(jsonb),public.review_manual_origin(uuid,boolean,text,timestamptz) to authenticated;
commit;
