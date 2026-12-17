begin;
set local lock_timeout='5s';

-- Optional opportunity data only. Earlier spreadsheets must be reconciled
-- against their original rows, never inferred from the expected purchase date.
alter table public.inquiries add column signing_term text
 check(signing_term in ('3个月','6个月','9个月','1年','2年'));

do $migration$
declare f text; a text; proc regprocedure;
begin
 f:=pg_get_functiondef('private.plan_customer_table_import(jsonb)'::regprocedure);
 a:=$s$'project_status','raw'$s$;
 if cardinality(string_to_array(f,a))<>2 then raise exception '导入字段版本不符';end if;
 f:=replace(f,a,$s$'signing_term','project_status','raw'$s$);
 a:=$s$if nullif(r->>'project_status','') not in$s$;
 if cardinality(string_to_array(f,a))<>2 then raise exception '导入校验版本不符';end if;
 execute replace(f,a,$s$if nullif(r->>'signing_term','') not in ('3个月','6个月','9个月','1年','2年') then
  why:=concat_ws('；',why,'签约期限不在五档选项内');
 end if;
 $s$||a);

 foreach proc in array array[
  'public.commit_customer_table_import(jsonb,text,text,text,text)'::regprocedure,
  'public.commit_sales_customer_import(jsonb,text,text,text,text,uuid)'::regprocedure
 ] loop
  f:=pg_get_functiondef(proc);
  a:='insert into public.inquiries(company_id,contact_id,project_status,';
  if cardinality(string_to_array(f,a))<>2 then raise exception '新增商机字段版本不符 %',proc;end if;
  f:=replace(f,a,a||'signing_term,');
  a:=$s$,contact_id,nullif(r->>'project_status',''),$s$;
  if cardinality(string_to_array(f,a))<>2 then raise exception '新增商机数据版本不符 %',proc;end if;
  execute replace(f,a,a||$s$nullif(r->>'signing_term',''),$s$);
 end loop;

 -- Use the same insert and dedup logic for self-service imports, without
 -- granting direct updates or editing existing records on duplicate matches.
 f:=pg_get_functiondef('public.create_customer_opportunity(text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean)'::regprocedure);
 a:='public.create_customer_opportunity(';
 if cardinality(string_to_array(f,a))<>2 then raise exception '自助导入版本不符';end if;
 f:=replace(f,a,'private.create_import_with_term(selected_term text, ');
 a:='insert into public.inquiries(';
 if cardinality(string_to_array(f,a))<>2 then raise exception '自助新增字段版本不符';end if;
 f:=replace(f,a,a||'signing_term,');
 a:='gen_random_uuid(),company_row.id,contact_row.id,created_title';
 if cardinality(string_to_array(f,a))<>2 then raise exception '自助新增数据版本不符';end if;
 execute replace(f,a,'selected_term,'||a);
 revoke all on function private.create_import_with_term(text,text,text,text,text,text,text,text,text,text,text,text,text,numeric,text,date,boolean)
  from public,anon,authenticated,crm_marketing_readonly,service_role;
 f:=pg_get_functiondef('public.import_customer_opportunities(jsonb,text)'::regprocedure);
 a:='select public.create_customer_opportunity(';
 if cardinality(string_to_array(f,a))<>2 then raise exception '自助导入调用版本不符';end if;
 execute replace(f,a,$s$select private.create_import_with_term(selected_term=>nullif(row_data->>'signing_term',''),$s$);

 -- Extend the exact, transaction-bound permit for blank fields only.
 f:=pg_get_functiondef('private.is_import_fill(public.inquiries,public.inquiries)'::regprocedure);
 a:=$s$'project_status','updated_at'$s$;
 if cardinality(string_to_array(f,a))<>2 then raise exception '补录许可版本不符';end if;
 execute replace(f,a,$s$'signing_term',$s$||a);
 f:=pg_get_functiondef('private.import_fill_fields(jsonb,jsonb,boolean,boolean)'::regprocedure);
 a:=$s$'project_status','product_category'$s$;
 if cardinality(string_to_array(f,a))<>2 then raise exception '补录字段版本不符';end if;
 f:=replace(f,a,$s$'signing_term',$s$||a);
 a:=$s$when k='project_status' and not val=any(codes)$s$;
 if cardinality(string_to_array(f,a))<>2 then raise exception '补录校验版本不符';end if;
 execute replace(f,a,$s$when k='signing_term' and val not in ('3个月','6个月','9个月','1年','2年') then '请使用模板中的签约期限'
   $s$||a);
 f:=pg_get_functiondef('public.supplement_imported_opportunities(jsonb,text,text,text,text)'::regprocedure);
 a:=$s$'project_status','product_category'$s$;
 if cardinality(string_to_array(f,a))<>2 then raise exception '补录请求版本不符';end if;
 f:=replace(f,a,$s$'signing_term',$s$||a);
 a:=$s$'project_status',i.project_status,'legacy'$s$;
 if cardinality(string_to_array(f,a))<>2 then raise exception '补录现值版本不符';end if;
 f:=replace(f,a,$s$'signing_term',i.signing_term,$s$||a);
 a:=$s$project_status=coalesce(delta->>'project_status',project_status),$s$;
 if cardinality(string_to_array(f,a))<>3 then raise exception '补录更新版本不符';end if;
 execute replace(f,a,a||$s$signing_term=coalesce(delta->>'signing_term',signing_term),$s$);

 f:=pg_get_functiondef('private.company_export_snapshot(text[],date,date)'::regprocedure);
 a:=$s$'project_status',to_jsonb(t)->'project_status',$s$;
 if cardinality(string_to_array(f,a))<>2 then raise exception '商机导出版本不符';end if;
 execute replace(f,a,a||$s$'signing_term',to_jsonb(t)->'signing_term',$s$);
end $migration$;

notify pgrst,'reload schema';
commit;
