-- One stable number per lead. Duplicate imports reuse the existing lead, including its number.
begin;
set local lock_timeout='5s';
alter table private.sales_leads add column lead_no bigint generated always as identity unique;
create function private.sales_lead_number(n bigint) returns text
language sql immutable strict set search_path='' as $$
 select 'L'||lpad(n::text,greatest(6,length(n::text)),'0')
$$;
revoke all on function private.sales_lead_number(bigint) from public,anon,authenticated,service_role;

-- Retain the existing actors, visibility filters, snapshot dates and grants.
do $migration$
declare
 f text;
 marker text;
begin
 f:=pg_get_functiondef('private.personal_lead_json(private.sales_leads)'::regprocedure);
 marker:=$m$'customer_grade',l.customer_grade,$m$;
 if cardinality(string_to_array(f,marker))<>2 then raise exception '线索详情版本变化'; end if;
 execute replace(f,marker,marker||$m$'lead_no',private.sales_lead_number(l.lead_no),'inquiry_no',i.inquiry_no,$m$);

 f:=pg_get_functiondef('public.sales_lead_workspace(date,date)'::regprocedure);
 marker:=$m$'id',l.id,'sales_id',l.sales_id,$m$;
 if cardinality(string_to_array(f,marker))<>2 then raise exception '线索列表版本变化'; end if;
 execute replace(f,marker,marker||$m$'lead_no',private.sales_lead_number(l.lead_no),'inquiry_no',i.inquiry_no,$m$);

 f:=pg_get_functiondef('public.personal_sales_lead_grade_list(text,text,integer,text,text,text)'::regprocedure);
 marker:=$m$concat_ws(' ',l.company,l.contact,l.country,l.email,l.phone,l.demand)$m$;
 if cardinality(string_to_array(f,marker))<>3 then raise exception '线索搜索版本变化'; end if;
 execute replace(f,marker,$m$concat_ws(' ',private.sales_lead_number(l.lead_no),l.company,l.contact,l.country,l.email,l.phone,l.demand)$m$);

 -- Never fetch unselected leads for an opportunity-only export. No edits to prior receipts.
 f:=pg_get_functiondef('private.company_export_snapshot(text[],date,date)'::regprocedure);
 marker:=$m$'sales_id',to_jsonb(t)->'sales_id','acquired_on',$m$;
 if cardinality(string_to_array(f,marker))<>2 then raise exception '导出快照版本变化'; end if;
 execute replace(f,marker,$m$'lead_no',private.sales_lead_number(t.lead_no),$m$||marker);
end $migration$;
commit;
