-- Freeze display names only within the existing authorized opportunity snapshot.
begin;
do $migration$
declare
 f text:=pg_get_functiondef('private.company_export_snapshot(text[],date,date)'::regprocedure);
 marker text:=$s$'project_status',to_jsonb(t)->'project_status',$s$;
begin
 if cardinality(string_to_array(f,marker))<>2 then raise exception '商机导出字段版本不符'; end if;
 execute replace(f,marker,marker||$s$
 '修改人姓名',(select p.full_name from public.profiles p where p.id=t.updated_by),
 '外部负责人姓名',case when t.owner_id is null then t.external_owner_name end,
 $s$);
end $migration$;
commit;
