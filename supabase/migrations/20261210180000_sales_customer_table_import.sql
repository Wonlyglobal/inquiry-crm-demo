begin;

create function private.sales_customer_import_targets()
returns table(id uuid, full_name text)
language plpgsql stable security definer set search_path=''
as $$
declare actor public.profiles:=private.customer_table_import_actor();
begin
 if actor.id not in ('c43bd3c2-6e3a-4228-99c7-dc95f33643f2','5636aeeb-5250-4eb8-b22a-b0d52f8c98b2') then
  raise exception '当前账号未开通按业务员导入';
 end if;
 return query select p.id,p.full_name from public.profiles p
 where p.active and p.role='sales' and not coalesce(p.is_test_data,false)
 and p.data_environment='production' order by p.full_name,p.id;
end $$;

create function public.list_sales_customer_import_targets()
returns jsonb language sql stable security definer set search_path=''
as $$ select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) from private.sales_customer_import_targets() t $$;

create function private.plan_sales_customer_import(import_rows jsonb,target_sales_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare entry jsonb; row_data jsonb; company_ids uuid[]; selected_company uuid; project_title text; seen text[]:='{}'; fingerprint text; result jsonb:='[]';
begin
 if not exists(select 1 from private.sales_customer_import_targets() t where t.id=target_sales_id) then
  raise exception '请选择启用的正式业务员';
 end if;
 for entry in select value from jsonb_array_elements(private.plan_customer_table_import(import_rows)) loop
  row_data:=entry->'row';
  project_title:=left(coalesce(nullif(row_data->>'title',''),entry->>'company'),500);
  fingerprint:=md5(jsonb_build_array(lower(btrim(entry->>'company')),lower(btrim(row_data->>'country')),lower(btrim(project_title)))::text);
  selected_company:=null;
  if entry->>'status'='new' or (entry->>'status'='skip' and entry->>'reason' like '已有客户匹配%') then
   select array_agg(c.id) into company_ids from public.companies c
   where lower(btrim(c.name))=lower(btrim(entry->>'company'))
     and lower(btrim(c.country))=lower(btrim(row_data->>'country'))
     and not coalesce(c.is_test_data,false) and c.data_environment='production';
   if cardinality(company_ids)=1 then
    selected_company:=company_ids[1];
    if fingerprint=any(seen) or exists (
     select 1 from public.inquiries i where i.company_id=selected_company and i.archived_at is null
      and i.merged_into_id is null and lower(btrim(i.title))=lower(btrim(project_title))
      and not coalesce(i.is_test_data,false) and i.data_environment='production'
    ) then
     entry:=entry||jsonb_build_object('status','skip','reason','同公司已有同名商机或文件内重复');
    else
     entry:=entry||jsonb_build_object('status','new','reason','复用已有公司，新增商机','company_id',selected_company);
    end if;
   elsif cardinality(company_ids)>1 then
    entry:=entry||jsonb_build_object('status','skip','reason','同名同国家公司有多条，请人工核对');
   end if;
  end if;
  if entry->>'status'='new' then seen:=array_append(seen,fingerprint);end if;
  result:=result||jsonb_build_array(entry||jsonb_build_object('owner_id',target_sales_id));
 end loop;
 return result;
end $$;

create function public.preview_sales_customer_import(import_rows jsonb,target_sales_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare plan jsonb:=private.plan_sales_customer_import(import_rows,target_sales_id);
begin
 return jsonb_build_object('plan_hash',md5(plan::text),'rows',plan);
end $$;
create function public.commit_sales_customer_import(import_rows jsonb,source_file text,file_sha256 text,original_file_base64 text,expected_plan_hash text,target_sales_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.customer_table_import_actor();plan jsonb;entry jsonb;r jsonb;results jsonb:='[]';saved private.customer_table_import_batches;rawfile bytea;selected_company uuid;contact_id uuid;inquiry_id uuid;inqno bigint;created integer:=0;skipped integer:=0;old_route text:=current_setting('app.central_forward_route',true);begin
 if source_file is null or length(source_file)>255 or source_file!~*'\.(csv|xlsx|xls)$' or file_sha256!~'^[0-9a-f]{64}$' or octet_length(coalesce(original_file_base64,''))>6991000 then raise exception '文件格式、名称或大小不受支持';end if;
 rawfile:=decode(original_file_base64,'base64');if octet_length(rawfile) not between 1 and 5242880 or encode(sha256(rawfile),'hex') is distinct from file_sha256 then raise exception '原文件校验失败，请重新选择';end if;
 if not exists(select 1 from private.sales_customer_import_targets() t where t.id=target_sales_id) then raise exception '请选择启用的正式业务员';end if;
 perform pg_advisory_xact_lock(hashtextextended('customer-table-import-v1',0));
 select * into saved from private.customer_table_import_batches b where b.actor_id=a.id and b.file_sha256=commit_sales_customer_import.file_sha256 and b.rows_md5=md5(jsonb_build_array(target_sales_id,import_rows)::text);
 if found then return jsonb_build_object('batch_id',saved.id,'created_count',saved.created_count,'skipped_count',saved.skipped_count,'reused',true,'rows',saved.result_rows);end if;
 -- Serialize legacy/manual customer writes while validating and inserting, never update an existing customer.
 lock table public.companies,public.contacts in share row exclusive mode;
 plan:=private.plan_sales_customer_import(import_rows,target_sales_id);
 if expected_plan_hash is null or md5(plan::text)<>expected_plan_hash then raise exception '客户数据或预览内容已变化，请重新预览后确认';end if;
 if exists(select 1 from jsonb_array_elements(plan) e where e->>'status'='error') then raise exception '预览仍有错误行，请修正后整批导入';end if;
 perform set_config('app.central_forward_route','on',true);
 for entry in select value from jsonb_array_elements(plan) loop
  r:=entry->'row';
  if entry->>'status'='skip' then skipped:=skipped+1;results:=results||jsonb_build_array(entry);continue;end if;
  selected_company:=nullif(entry->>'company_id','')::uuid;
  if selected_company is null then
  insert into public.companies(name,country,created_by,is_test_data,data_environment) values(entry->>'company',r->>'country',a.id,false,'production') returning id into selected_company;
  end if;
  contact_id:=null;
  select t.id into contact_id from public.contacts t
  where t.company_id=selected_company and not coalesce(t.is_test_data,false) and t.data_environment='production'
    and nullif(btrim(r->>'contact'),'') is not null and lower(btrim(t.full_name))=lower(btrim(r->>'contact'))
    and (nullif(r->>'email','') is null or lower(btrim(t.email))=lower(btrim(r->>'email')))
    and (nullif(r->>'phone','') is null or t.phone=r->>'phone')
    and (nullif(r->>'whatsapp','') is null or t.whatsapp=r->>'whatsapp')
  order by t.id limit 1;

  if contact_id is null and coalesce(nullif(r->>'contact',''),nullif(r->>'email',''),nullif(r->>'phone',''),nullif(r->>'whatsapp','')) is not null then
   insert into public.contacts(company_id,full_name,email,phone,whatsapp,created_by,is_test_data,data_environment) values(selected_company,nullif(r->>'contact',''),nullif(r->>'email',''),nullif(r->>'phone',''),nullif(r->>'whatsapp',''),a.id,false,'production') returning id into contact_id;
  end if;
  insert into public.inquiries(company_id,contact_id,title,source,origin_channel,source_detail,original_message,demand_summary,product_category,quantity,target_country,status,validity,owner_id,created_by,updated_by,estimated_amount,currency,expected_close_date,is_test_data,data_environment,last_change_reason)
  values(selected_company,contact_id,left(coalesce(nullif(r->>'title',''),entry->>'company'),500),r->>'source',r->>'source',r->>'source_detail',r->>'demand',r->>'demand',nullif(r->>'product',''),nullif(r->>'quantity',''),r->>'country','received','pending',target_sales_id,a.id,a.id,nullif(r->>'estimated_value','')::numeric,nullif(r->>'currency',''),nullif(r->>'expected_purchase_date','')::date,false,'production','客户表格导入，已指定业务员，等待有效性确认') returning id,inquiry_no into inquiry_id,inqno;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data) values(a.id,'inquiry',inquiry_id,'multichannel_customer_opportunity_created','客户表格导入，按操作人指定的业务员归属',jsonb_build_object('company_id',selected_company,'source_file',source_file,'source_sha256',file_sha256,'row_number',entry->>'row_number','owner_id',target_sales_id,'validity','pending'));
  results:=results||jsonb_build_array(entry||jsonb_build_object('status','created','inquiry_id',inquiry_id,'inquiry_no',inqno));created:=created+1;
 end loop;
 insert into private.customer_table_import_batches(actor_id,source_file,file_sha256,rows_md5,original_file,original_rows,result_rows,created_count,skipped_count) values(a.id,source_file,file_sha256,md5(jsonb_build_array(target_sales_id,import_rows)::text),rawfile,import_rows,results,created,skipped) returning * into saved;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data) values(a.id,'customer_import',saved.id,'customer_table_imported','确认预览后按指定业务员整批导入',jsonb_build_object('file_name',source_file,'sha256',file_sha256,'row_count',jsonb_array_length(import_rows),'created',created,'skipped',skipped,'owner_id',target_sales_id));
 perform set_config('app.central_forward_route',coalesce(old_route,''),true);
 return jsonb_build_object('batch_id',saved.id,'created_count',created,'skipped_count',skipped,'rows',results);end $$;

revoke all on function private.sales_customer_import_targets(),private.plan_sales_customer_import(jsonb,uuid) from public,anon,authenticated,crm_marketing_readonly,service_role;
revoke all on function public.list_sales_customer_import_targets(),public.preview_sales_customer_import(jsonb,uuid),public.commit_sales_customer_import(jsonb,text,text,text,text,uuid) from public,anon,service_role;
grant execute on function public.list_sales_customer_import_targets(),public.preview_sales_customer_import(jsonb,uuid),public.commit_sales_customer_import(jsonb,text,text,text,text,uuid) to authenticated,crm_marketing_readonly;
commit;
