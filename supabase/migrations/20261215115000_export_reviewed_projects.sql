begin;
-- Narrow the authorized snapshot before hashing, persisting or returning it.
do $$
declare
 f text:=pg_get_functiondef('public.company_export_workspace(text,jsonb)'::regprocedure);
 marker text:='snap:=private.company_export_snapshot(kinds,d1,d2);';
begin
 if (select md5(prosrc) from pg_proc where oid='public.company_export_workspace(text,jsonb)'::regprocedure)
    is distinct from '39a8358b0910891dde97aff178970209' or strpos(f,marker)=0 then
   raise exception '导出函数版本已变化，停止迁移';
 end if;
 f:=replace(f,'''enabled'',true,''requester''',$flag$'enabled',true,'reviewed_projects',me.id=g.requester_id and me.role='owner' and g.direct_download,'requester'$flag$);
 f:=replace(f,marker,marker||$filter$
  if args->>'reviewed_projects'='true' then
    if me.role is distinct from 'owner' or g.direct_download is not true or d1 is not null or d2 is not null
      or not (kinds @> array['opportunities','followups'] and cardinality(kinds)=2) then
      raise exception '工程核对仅限已授权直接导出的老板账号，范围限商机及其跟进';
    end if;
    with selected as (
      select v from jsonb_array_elements(snap->'opportunities') v
      where exists(select 1 from public.audit_logs a where a.entity_type='inquiry'
        and a.action='crm_project_partner_correction_20261215' and a.entity_id=(v->>'id')::uuid)
    )
    select jsonb_build_object('opportunities',(select jsonb_agg(v order by v->>'id') from selected),
      'followups',coalesce((select jsonb_agg(h order by h->>'id') from jsonb_array_elements(snap->'followups') h
          where exists(select 1 from selected where v->>'id'=h->>'inquiry_id')),'[]'::jsonb))
    into snap;
    if jsonb_array_length(nullif(snap->'opportunities','null'::jsonb)) is distinct from 149 then
      raise exception '可导出的已核对工程数量已变化，请重新核对';
    end if;
    why:='工程字段核对（149 条） · '||left(why,950);
  end if;
$filter$);
 execute f;
end $$;
commit;
