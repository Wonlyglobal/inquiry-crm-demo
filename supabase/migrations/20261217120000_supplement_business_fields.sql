begin;
set local lock_timeout='5s';

-- Preserve the existing authorization, import evidence, immutable receipts and workflow guards.
-- Abort if the deployed functions are not the reviewed version.
do $migration$
declare
 guard_id regprocedure:='private.is_import_fill(public.inquiries,public.inquiries)'::regprocedure;
 fields_id regprocedure:='private.import_fill_fields(jsonb,jsonb,boolean,boolean)'::regprocedure;
 rpc_id regprocedure:='public.supplement_imported_opportunities(jsonb,text,text,text,text)'::regprocedure;
 g text:=pg_get_functiondef(guard_id);
 f text:=pg_get_functiondef(fields_id);
 p text:=pg_get_functiondef(rpc_id);
 columns_sql text:=$a$'product_category','expected_close_date','source','source_detail','demand_summary'$a$;
begin
 if (select md5(prosrc) from pg_proc where oid=guard_id)<>'7464c90b727f31c596a86c073f0ec21c'
 or (select md5(prosrc) from pg_proc where oid=fields_id)<>'e86d0f8563c0cb4884124705c2908b47'
 or (select md5(prosrc) from pg_proc where oid=rpc_id)<>'dc34b8dc15b09108855b45e47b477c5a'
 then raise exception '商机补录版本已变化，请核对后重新部署';end if;

 -- A transaction-local permit still binds the exact resulting row. Only the RPC below
 -- can issue it after verifying an empty source cell in the original import receipt.
 g:=replace(g,$a$'contact_id','estimated_amount'$a$,columns_sql||$a$,'origin_channel','contact_id','estimated_amount'$a$);
 g:=replace(g,$a$and nullif(btrim(to_jsonb(prior)->>k),'') is not null$a$,
 $a$and nullif(btrim(to_jsonb(prior)->>k),'') is not null
    and not (k in ('source','origin_channel') and to_jsonb(prior)->>k='other' and v.delta?'source'
             and v.delta->>'source'=v.delta->>'origin_channel')
    and not (k='demand_summary' and prior.demand_summary='需求待确认')$a$);
 execute g;

 f:=replace(f,$a$'project_status'] loop$a$,$a$'project_status',$a$||columns_sql||'] loop');
 f:=replace(f,$a$when nullif(btrim(current_values->>k),'') is not null then '已有内容，保留'$a$,
 $a$when k='source' and (
       (nullif(btrim(current_values->>'source'),'') is not null and
        not (current_values->>'source'='other' and coalesce((current_values->>'source_default')::boolean,false)))
       or nullif(btrim(current_values->>'primary_source'),'') is not null
       or (nullif(btrim(current_values->>'origin_channel'),'') is not null and
         not (current_values->>'origin_channel'='other' and coalesce((current_values->>'source_default')::boolean,false))))
     then '已有渠道或归因，保留'
   when k<>'source' and nullif(btrim(current_values->>k),'') is not null and
     not (k='demand_summary' and current_values->>k='需求待确认' and coalesce((current_values->>'demand_default')::boolean,false))
     then '已有内容，保留'
   when k='source' and val not in ('whatsapp','wechat','phone','exhibition','website','email','social_media',
      'offline_visit','dealer_referral','customer_referral','internal_referral','outbound','other') then '渠道未识别，请核对来源'
   when k='source' and val='other' and current_values->>k='other' then '仍为其他，保留'
   when k='source_detail' and nullif(btrim(r->>'source'),'') is not null and not (changes?'source')
      and btrim(r->>'source') is distinct from current_values->>'source' then '渠道不符，明细未写入'
   when k='demand_summary' and (val='需求待确认' or val ~ '^【类型：') then '请填写实际需求，项目状态请单独填写'
   when k in ('demand_summary','source_detail','product_category') and val ~ '^[=+@-]' then '请核对文本格式'
   when k='expected_close_date' and val !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then '请使用年-月-日'
   $a$);
 f:=replace(f,'  if problem is null then',$a$  if problem is null and k='expected_close_date' then
   begin
    perform val::date;
   exception when datetime_field_overflow or invalid_datetime_format then problem:='采购日期无效';end;
  end if;
  if problem is null then$a$);
 execute f;

 p:=replace(p,$a$'quantity','project_status'])<>'{}'$a$,$a$'quantity','project_status',$a$||columns_sql||$a$])<>'{}'$a$);
 p:=replace(p,$a$or length(r->>f.key)>500 or (r->>f.key) ~ '[[:cntrl:]]'$a$,
 $a$or case when f.key in ('source_detail','demand_summary') then
       length(r->>f.key)>10000 or translate(r->>f.key,E'\n\r\t','') ~ '[[:cntrl:]]'
      else length(r->>f.key)>500 or (r->>f.key) ~ '[[:cntrl:]]' end$a$);

 -- The original row is stored by the create RPC, never taken from the returning file.
 -- A user-selected "other", unrecognized channel, or manually entered pending demand is occupied.
 p:=replace(p,$a$x->>'row_number' rn,b.actor_id$a$,
 $a$x->>'row_number' rn,
     (x#>>'{row,source}'='other' and x#>>'{row,raw,来源渠道}'='' and
       coalesce(x#>>'{row,raw,来源}','')='' and coalesce(x#>>'{row,raw,source}','')='') as source_default,
     (x#>>'{row,demand}'='需求待确认' and x#>>'{row,raw,需求摘要}'='' and
       coalesce(x#>>'{row,raw,需求}','')='' and coalesce(x#>>'{row,raw,需求简述}','')='' and
       coalesce(x#>>'{row,raw,demand}','')='') as demand_default,b.actor_id$a$);
 p:=replace(p,'select distinct b.iid,b.ino,','select distinct b.iid,b.ino,b.source_default,b.demand_default,');
 p:=replace(p,$a$'project_status',i.project_status,'legacy'$a$,
 $a$'product_category',i.product_category,'expected_close_date',i.expected_close_date,
    'source',i.source,'origin_channel',i.origin_channel,'primary_source',i.primary_source,
    'source_detail',i.source_detail,'demand_summary',i.demand_summary,
    'source_default',e.source_default,'demand_default',e.demand_default,
    'project_status',i.project_status,'legacy'$a$);
 p:=replace(p,$a$if new_contact is not null then delta:=$a$,
 $a$if delta?'source' then delta:=delta||jsonb_build_object('origin_channel',delta->>'source');end if;
  if new_contact is not null then delta:=$a$);
 p:=replace(p,$a$updated_by=a.id,updated_at=(delta->>'updated_at')$a$,
 $a$product_category=coalesce(delta->>'product_category',product_category),
     expected_close_date=coalesce((delta->>'expected_close_date')::date,expected_close_date),
     source=coalesce(delta->>'source',source),origin_channel=coalesce(delta->>'origin_channel',origin_channel),
     source_detail=coalesce(delta->>'source_detail',source_detail),
     demand_summary=coalesce(delta->>'demand_summary',demand_summary),
     updated_by=a.id,updated_at=(delta->>'updated_at')$a$);
 p:=replace(p,'jsonb_object_agg(k,null::text) from jsonb_object_keys(changes) k',
 $a$jsonb_object_agg(k,case when k in ('source','demand_summary') then to_jsonb(prior)->k end) from jsonb_object_keys(changes) k$a$);
 if cardinality(string_to_array(p,'product_category=coalesce('))<>3 or strpos(p,'e.source_default')=0 or
    strpos(f,'采购日期无效')=0 or strpos(g,'origin_channel')=0 then raise exception '补录字段映射不完整';end if;
 execute p;
end $migration$;
notify pgrst,'reload schema';
commit;
