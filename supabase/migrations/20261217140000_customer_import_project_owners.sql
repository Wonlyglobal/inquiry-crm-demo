begin;
-- Preserve existing RPC signatures, execution grants and immutable import receipts.
create or replace function private.plan_sales_customer_import(import_rows jsonb,target_sales_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare entry jsonb; row_data jsonb; company_ids uuid[]; selected_company uuid; project_title text; seen text[]:='{}'; fingerprint text; result jsonb:='[]';
 targets jsonb; base_rows jsonb; input_row jsonb; idx integer:=0;
 sheet_name text; chosen text; matched uuid[]; resolved uuid; problem text;
begin
 -- A null batch target explicitly requests per-row matching. Use the same restricted
 -- directory for automatic matches, manual choices and single-sales imports.
 select jsonb_object_agg(t.id,btrim(t.full_name)) into targets from private.sales_customer_import_targets() t;
 if targets is null or (target_sales_id is not null and not (targets ? target_sales_id::text)) then
  raise exception '请选择启用的正式业务员';
 end if;
 base_rows:=import_rows;
 if target_sales_id is null then
  if jsonb_typeof(import_rows) is distinct from 'array' or jsonb_array_length(import_rows) not between 1 and 2000
     or octet_length(import_rows::text)>5242880 then raise exception '单次导入1至2000行，内容不超过5MB';end if;
  if exists(select 1 from jsonb_array_elements(import_rows) r
    where jsonb_typeof(r->'project_owner') is distinct from 'string' or octet_length(r::text)>50000
       or (r ? 'owner_choice' and jsonb_typeof(r->'owner_choice') is distinct from 'string'))
  then raise exception '请核对项目负责人列及每行内容';end if;
  select jsonb_agg(r-'project_owner'-'owner_choice' order by n) into base_rows
    from jsonb_array_elements(import_rows) with ordinality as a(r,n);
 end if;
 -- Keep one ordered, cross-owner deduplication pass. Row labels need not be unique.
 for entry in select value from jsonb_array_elements(private.plan_customer_table_import(base_rows)) loop
  input_row:=import_rows->idx;
  idx:=idx+1;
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
  if target_sales_id is not null then
   entry:=entry||jsonb_build_object('owner_id',target_sales_id);
  else
   sheet_name:=btrim(input_row->>'project_owner');
   chosen:=input_row->>'owner_choice';
   resolved:=null;
   problem:=null;
   if entry->>'status'='new' then
    if chosen is not null then
     if nullif(targets->>chosen,'') is null then
      problem:='所选业务员已不可用，请重新选择';
     else
      resolved:=chosen::uuid;
     end if;
    elsif sheet_name='' then
     problem:='项目负责人为空';
    else
     select array_agg(key::uuid) into matched from jsonb_each_text(targets) where value=sheet_name;
     if matched is null then problem:='未找到启用的同名业务员';
     elsif cardinality(matched)>1 then problem:='项目负责人重名';
     else resolved:=matched[1];end if;
    end if;
    if problem is not null then
     entry:=entry||jsonb_build_object('status','error','reason',problem,'owner_error',true);
    end if;
   end if;
   entry:=entry||jsonb_build_object('owner_id',resolved,'owner_name',targets->>(resolved::text),
     'sheet_owner',sheet_name,'manual_owner',chosen is not null);
  end if;
  result:=result||jsonb_build_array(entry);
 end loop;
 return result;
end $$;

create or replace function public.commit_sales_customer_import(import_rows jsonb,source_file text,file_sha256 text,original_file_base64 text,expected_plan_hash text,target_sales_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.customer_table_import_actor();plan jsonb;entry jsonb;r jsonb;results jsonb:='[]';saved private.customer_table_import_batches;rawfile bytea;selected_company uuid;contact_id uuid;inquiry_id uuid;inqno bigint;created integer:=0;skipped integer:=0;old_route text:=current_setting('app.central_forward_route',true);begin
 if source_file is null or length(source_file)>255 or source_file!~*'\.(csv|xlsx|xls)$' or file_sha256!~'^[0-9a-f]{64}$' or octet_length(coalesce(original_file_base64,''))>6991000 then raise exception '文件格式、名称或大小不受支持';end if;
 rawfile:=decode(original_file_base64,'base64');if octet_length(rawfile) not between 1 and 5242880 or encode(sha256(rawfile),'hex') is distinct from file_sha256 then raise exception '原文件校验失败，请重新选择';end if;
 if not exists(select 1 from private.sales_customer_import_targets() t where target_sales_id is null or t.id=target_sales_id) then raise exception '请选择启用的正式业务员';end if;
 perform pg_advisory_xact_lock(hashtextextended('customer-table-import-v1',0));
 select * into saved from private.customer_table_import_batches b where b.actor_id=a.id and b.file_sha256=commit_sales_customer_import.file_sha256 and b.rows_md5=md5(jsonb_build_array(target_sales_id,import_rows)::text);
 if found then return jsonb_build_object('batch_id',saved.id,'created_count',saved.created_count,'skipped_count',saved.skipped_count,'reused',true,'rows',saved.result_rows);end if;
 -- Serialize legacy/manual customer writes while validating and inserting, never update an existing customer.
 lock table public.companies,public.contacts in share row exclusive mode;
 -- Stabilize eligible accounts while rechecking the preview and inserting.
 perform p.id from public.profiles p join private.sales_customer_import_targets() t on t.id=p.id order by p.id for share of p;
 plan:=private.plan_sales_customer_import(import_rows,target_sales_id);
 if expected_plan_hash is null or md5(plan::text)<>expected_plan_hash then raise exception '客户数据或预览内容已变化，请重新预览后确认';end if;
 if exists(select 1 from jsonb_array_elements(plan) e where e->>'status'='error') then raise exception '预览仍有错误行，请修正后整批导入';end if;
 perform set_config('app.central_forward_route','on',true);
 for entry in select value from jsonb_array_elements(plan) loop
  r:=entry->'row';
  if entry->>'status'='skip' then skipped:=skipped+1;results:=results||jsonb_build_array(entry);continue;end if;
  if entry->>'owner_id' is null then raise exception '请核对项目负责人后重新预览';end if;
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
  insert into public.inquiries(company_id,contact_id,project_status,title,source,origin_channel,source_detail,original_message,demand_summary,product_category,quantity,target_country,status,validity,owner_id,created_by,updated_by,estimated_amount,currency,expected_close_date,is_test_data,data_environment,last_change_reason)
  values(selected_company,contact_id,nullif(r->>'project_status',''),left(coalesce(nullif(r->>'title',''),entry->>'company'),500),r->>'source',r->>'source',r->>'source_detail',r->>'demand',r->>'demand',nullif(r->>'product',''),nullif(r->>'quantity',''),r->>'country','received','pending',(entry->>'owner_id')::uuid,a.id,a.id,nullif(r->>'estimated_value','')::numeric,nullif(r->>'currency',''),nullif(r->>'expected_purchase_date','')::date,false,'production','客户表格导入，已指定业务员，等待有效性确认') returning id,inquiry_no into inquiry_id,inqno;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data) values(a.id,'inquiry',inquiry_id,'multichannel_customer_opportunity_created',case when target_sales_id is null then '按表内项目负责人导入' else '客户表格导入，按操作人指定的业务员归属' end,jsonb_build_object('company_id',selected_company,'source_file',source_file,'source_sha256',file_sha256,'row_number',entry->>'row_number','owner_id',entry->'owner_id','manual_owner',entry->'manual_owner','validity','pending'));
  results:=results||jsonb_build_array(entry||jsonb_build_object('status','created','inquiry_id',inquiry_id,'inquiry_no',inqno));created:=created+1;
 end loop;
 insert into private.customer_table_import_batches(actor_id,source_file,file_sha256,rows_md5,original_file,original_rows,result_rows,created_count,skipped_count) values(a.id,source_file,file_sha256,md5(jsonb_build_array(target_sales_id,import_rows)::text),rawfile,import_rows,results,created,skipped) returning * into saved;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data) values(a.id,'customer_import',saved.id,'customer_table_imported',case when target_sales_id is null then '确认预览后按项目负责人逐行导入' else '确认预览后按指定业务员整批导入' end,jsonb_build_object('file_name',source_file,'sha256',file_sha256,'row_count',jsonb_array_length(import_rows),'created',created,'skipped',skipped,'owner_id',target_sales_id));
 perform set_config('app.central_forward_route',coalesce(old_route,''),true);
 return jsonb_build_object('batch_id',saved.id,'created_count',created,'skipped_count',skipped,'rows',results);end $$;

commit;
