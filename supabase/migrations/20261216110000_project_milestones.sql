begin;
-- No changes to status, ownership, history or existing rows. Type is derived from this node.
alter table public.inquiries add column project_status text
 check (project_status in ('立项/设计','总包中标','分包中标','已出量单未报价','已出量单已报价','已送样','已招标','已中标','未中标','已签合同','已受订','已收尾款','已发货','已收货','质保金全收'));
comment on column public.inquiries.project_status is '工程项目节点，可空。独立于商机阶段及有效性。';

-- Preserve the installed RPC definitions, signatures, grants, duplicate rules and audit paths.
-- Each splice must match exactly once. Any mismatch rolls back the entire migration.
do $migration$
declare
 f text;
 proc regprocedure;
 anchor text;
begin
 f:=pg_get_functiondef('private.plan_customer_table_import(jsonb)'::regprocedure);
 anchor:=$a$'expected_purchase_date','raw'$a$;
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '导入白名单版本不匹配'; end if;
 f:=replace(f,anchor,$a$'expected_purchase_date','project_status','raw'$a$);
 anchor:=$a$if nullif(r->>'expected_purchase_date','') is not null then$a$;
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '导入校验版本不匹配'; end if;
 execute replace(f,anchor,$a$if nullif(r->>'project_status','') not in ('立项/设计','总包中标','分包中标','已出量单未报价','已出量单已报价','已送样','已招标','已中标','未中标','已签合同','已受订','已收尾款','已发货','已收货','质保金全收') then
  why:=concat_ws('；',why,'项目状态不在 15 个节点内');
 end if;
 $a$||anchor);

 foreach proc in array array[
  'public.commit_customer_table_import(jsonb,text,text,text,text)'::regprocedure,
  'public.commit_sales_customer_import(jsonb,text,text,text,text,uuid)'::regprocedure
 ] loop
  f:=pg_get_functiondef(proc);
  anchor:='insert into public.inquiries(company_id,contact_id,title,source';
  if cardinality(string_to_array(f,anchor))<>2 then raise exception '导入字段版本不匹配 %',proc; end if;
  f:=replace(f,anchor,'insert into public.inquiries(company_id,contact_id,project_status,title,source');
  anchor:=$a$,contact_id,left(coalesce(nullif(r->>'title'$a$;
  if cardinality(string_to_array(f,anchor))<>2 then raise exception '导入数据版本不匹配 %',proc; end if;
  execute replace(f,anchor,$a$,contact_id,nullif(r->>'project_status',''),left(coalesce(nullif(r->>'title'$a$);
 end loop;

 -- The self-service importer receives parsed JSON and a file name.
 -- Restrict the write to the ID returned for a newly created record, never a duplicate.
 f:=pg_get_functiondef('public.import_customer_opportunities(jsonb,text)'::regprocedure);
 anchor:=$a$clean_file!~*'\.csv$' then raise exception '仅支持标准 CSV 客户模板'$a$;
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '自助导入文件校验版本不匹配'; end if;
 f:=replace(f,anchor,$a$clean_file!~*'\.(csv|xlsx)$' then raise exception '仅支持标准 CSV 或 XLSX 客户模板'$a$);
 anchor:=$a$) into result;$a$;
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '自助导入保存版本不匹配'; end if;
 execute replace(f,anchor,anchor||$a$
      if result->>'deduplicated'='false' and nullif(row_data->>'project_status','') is not null then
        update public.inquiries set project_status=row_data->>'project_status'
        where id=(result->>'inquiry_id')::uuid and created_by=actor.id and project_status is null;
        if not found then raise exception '项目状态写入失败'; end if;
      end if;$a$);

 f:=pg_get_functiondef('private.company_export_snapshot(text[],date,date)'::regprocedure);
 anchor:=$a$'project_name',to_jsonb(t)->'project_name','estimated_amount'$a$;
 if cardinality(string_to_array(f,anchor))<>2 then raise exception '导出快照版本不匹配'; end if;
 execute replace(f,anchor,$a$'project_name',to_jsonb(t)->'project_name','project_status',to_jsonb(t)->'project_status','estimated_amount'$a$);
end $migration$;
notify pgrst, 'reload schema';
commit;
