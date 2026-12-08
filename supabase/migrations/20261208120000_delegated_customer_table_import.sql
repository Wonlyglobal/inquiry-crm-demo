begin;
create table private.customer_table_import_grants(profile_id uuid primary key references public.profiles(id),active boolean not null default true,reason text not null check(length(btrim(reason)) between 8 and 1000),created_at timestamptz not null default clock_timestamp());
create table private.customer_table_import_batches(id uuid primary key default gen_random_uuid(),actor_id uuid not null references public.profiles(id),source_file text not null,file_sha256 text not null,rows_md5 text not null,original_file bytea not null,original_rows jsonb not null,result_rows jsonb not null,created_count integer not null,skipped_count integer not null,created_at timestamptz not null default clock_timestamp(),unique(actor_id,file_sha256,rows_md5));
alter table private.customer_table_import_grants enable row level security;
alter table private.customer_table_import_batches enable row level security;
revoke all on private.customer_table_import_grants,private.customer_table_import_batches from public,anon,authenticated,crm_marketing_readonly,service_role;
create trigger customer_table_import_batches_immutable before update or delete on private.customer_table_import_batches for each row execute function private.reject_risk_event_mutation();
create trigger customer_table_import_grants_no_delete before delete on private.customer_table_import_grants for each row execute function private.reject_risk_event_mutation();
create function private.audit_customer_table_import_grant() returns trigger language plpgsql security definer set search_path='' as $$begin
 if tg_op='UPDATE' and new.profile_id<>old.profile_id then raise exception '授权对象不可改绑';end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data) values(auth.uid(),'profile',new.profile_id,'customer_table_import_grant_changed',new.reason,case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new)||jsonb_build_object('executor',current_user,'session_user',session_user));return new;end $$;
revoke all on function private.audit_customer_table_import_grant() from public,anon,authenticated,crm_marketing_readonly,service_role;
create trigger customer_table_import_grant_audit after insert or update on private.customer_table_import_grants for each row execute function private.audit_customer_table_import_grant();
create function private.customer_table_import_actor() returns public.profiles language plpgsql stable security definer set search_path='' as $$
declare a public.profiles;ro boolean:=coalesce((auth.jwt()->'app_metadata'->>'crm_read_only')::boolean,false) or coalesce(auth.jwt()->>'role','')='crm_marketing_readonly';begin
 select * into a from public.profiles where id=auth.uid() and active and not coalesce(is_test_data,false) and data_environment='production';
 if coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')='true' or a.id is null or not ((a.role='owner' and not ro) or (a.role='marketing' and exists(select 1 from private.customer_table_import_grants g where g.profile_id=a.id and g.active))) then raise exception '当前账号未开通客户表格导入';end if;
 if exists(select 1 from public.risk_user_controls where user_id=a.id and (sensitive_reveal_suspended or download_suspended or export_suspended)) then raise exception '账号受风险限制，暂不能导入或下载';end if;return a;end $$;
revoke all on function private.customer_table_import_actor() from public,anon,authenticated,crm_marketing_readonly,service_role;
create function public.customer_table_import_workspace(history_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a public.profiles;begin
 begin a:=private.customer_table_import_actor();exception when others then return jsonb_build_object('actor_id',auth.uid(),'can_import',false,'batches','[]'::jsonb);end;
 return jsonb_build_object('actor_id',a.id,'can_import',true,'max_rows',2000,'max_bytes',5242880,'history_total',(select count(*) from private.customer_table_import_batches where actor_id=a.id),'batches',(select coalesce(jsonb_agg(x order by x.created_at desc),'[]') from (select id,source_file,created_count,skipped_count,created_at,a.full_name as actor_name,jsonb_array_length(result_rows) row_count from private.customer_table_import_batches where actor_id=a.id order by created_at desc,id desc limit 30 offset greatest(0,least(coalesce(history_offset,0),1000000)))x));end $$;
create function private.plan_customer_table_import(import_rows jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;plan jsonb:='[]';seen text[]:='{}';key text;existing integer;why text;pos integer:=0;num numeric;candidate_email text;begin
 if jsonb_typeof(import_rows) is distinct from 'array' or jsonb_array_length(import_rows) not between 1 and 2000 or octet_length(import_rows::text)>5242880 then raise exception '单次导入1至2000行，内容不超过5MB';end if;
 for r in select value from jsonb_array_elements(import_rows) loop
 pos:=pos+1;why:=null;
 if jsonb_typeof(r) is distinct from 'object' or exists(select 1 from jsonb_object_keys(r) k where k not in('row_number','company','contact','email','phone','whatsapp','country','source','source_detail','demand','product','quantity','title','estimated_value','currency','expected_purchase_date','raw')) then raise exception '第%条包含不支持的字段，不能设置归属、阶段或权限',pos;end if;
 if nullif(btrim(r->>'company'),'') is null and nullif(btrim(r->>'contact'),'') is null then why:='公司名称或联系人至少填写一项';end if;
 if nullif(btrim(r->>'country'),'') is null or length(r->>'country')>200 then why:=concat_ws('；',why,'国家/地区未填写');end if;
 if coalesce(r->>'source','') not in('whatsapp','wechat','phone','exhibition','website','email','social_media','offline_visit','dealer_referral','customer_referral','internal_referral','outbound','other') then why:=concat_ws('；',why,'来源渠道不受支持');end if;
 if length(coalesce(r->>'demand','')) not between 4 and 10000 or length(coalesce(r->>'source_detail',''))>10000 or length(coalesce(r->>'company',''))>500 or length(coalesce(r->>'contact',''))>300 or octet_length(r::text)>50000 then why:=concat_ws('；',why,'记录内容为空或超过长度限制');end if;
 candidate_email:=nullif(btrim(r->>'email'),'');if candidate_email is not null and candidate_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then why:=concat_ws('；',why,'客户邮箱格式不正确');end if;
 if nullif(r->>'currency','') is not null and r->>'currency'!~'^[A-Z]{3}$' then why:=concat_ws('；',why,'币种请用USD/CNY/EUR等三字母代码');end if;
 if nullif(r->>'estimated_value','') is not null then
  begin num:=(r->>'estimated_value')::numeric;if num<0 or num::text in('NaN','Infinity','-Infinity') or nullif(btrim(r->>'currency'),'') is null then why:=concat_ws('；',why,'金额或币种不完整');end if;exception when others then why:=concat_ws('；',why,'预计金额不是有效数字');end;
 end if;
 if nullif(r->>'expected_purchase_date','') is not null then begin perform (r->>'expected_purchase_date')::date;exception when others then why:=concat_ws('；',why,'预计采购日期格式不正确');end;end if;
 key:=lower(btrim(coalesce(nullif(r->>'company',''),r->>'contact','')));
 if why is null then
  select count(*) into existing from public.companies c where not coalesce(c.is_test_data,false) and c.data_environment='production' and (lower(btrim(c.name))=key or (candidate_email is not null and lower(c.domain)=split_part(lower(candidate_email),'@',2) and split_part(lower(candidate_email),'@',2) not in('gmail.com','outlook.com','hotmail.com','qq.com','163.com','126.com','yahoo.com','icloud.com')) or exists(select 1 from public.contacts t where t.company_id=c.id and ((candidate_email is not null and lower(btrim(t.email))=lower(candidate_email)) or (nullif(r->>'phone','') is not null and regexp_replace(coalesce(t.phone,''),'[^0-9+]','','g')=regexp_replace(r->>'phone','[^0-9+]','','g') and length(regexp_replace(r->>'phone','[^0-9]','','g'))>=7) or (nullif(r->>'whatsapp','') is not null and regexp_replace(coalesce(t.whatsapp,''),'[^0-9+]','','g')=regexp_replace(r->>'whatsapp','[^0-9+]','','g') and length(regexp_replace(r->>'whatsapp','[^0-9]','','g'))>=7))));
  if existing>0 then why:='已有客户匹配，仅跳过，不覆盖资料或负责人';elsif key=any(seen) then why:='文件内客户重复，仅保留首条新增';end if;
 end if;
 plan:=plan||jsonb_build_array(jsonb_build_object('index',pos,'row_number',coalesce(r->>'row_number',pos::text),'company',coalesce(nullif(r->>'company',''),r->>'contact'),'status',case when why is null then 'new' when why in('已有客户匹配，仅跳过，不覆盖资料或负责人','文件内客户重复，仅保留首条新增') then 'skip' else 'error' end,'reason',why,'row',r));
 if why is null then seen:=array_append(seen,key);end if;
 end loop;return plan;end $$;
revoke all on function private.plan_customer_table_import(jsonb) from public,anon,authenticated,crm_marketing_readonly,service_role;
create function public.preview_customer_table_import(import_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.customer_table_import_actor();p jsonb;begin p:=private.plan_customer_table_import(import_rows);return jsonb_build_object('plan_hash',md5(p::text),'rows',p);end $$;
create function public.commit_customer_table_import(import_rows jsonb,source_file text,file_sha256 text,original_file_base64 text,expected_plan_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.customer_table_import_actor();plan jsonb;entry jsonb;r jsonb;results jsonb:='[]';saved private.customer_table_import_batches;rawfile bytea;company_id uuid;contact_id uuid;inquiry_id uuid;inqno bigint;created integer:=0;skipped integer:=0;old_route text:=current_setting('app.central_forward_route',true);begin
 if source_file is null or length(source_file)>255 or source_file!~*'\.(csv|xlsx|xls)$' or file_sha256!~'^[0-9a-f]{64}$' or octet_length(coalesce(original_file_base64,''))>6991000 then raise exception '文件格式、名称或大小不受支持';end if;
 rawfile:=decode(original_file_base64,'base64');if octet_length(rawfile) not between 1 and 5242880 or encode(sha256(rawfile),'hex') is distinct from file_sha256 then raise exception '原文件校验失败，请重新选择';end if;
 perform pg_advisory_xact_lock(hashtextextended('customer-table-import-v1',0));
 select * into saved from private.customer_table_import_batches b where b.actor_id=a.id and b.file_sha256=commit_customer_table_import.file_sha256 and b.rows_md5=md5(import_rows::text);
 if found then return jsonb_build_object('batch_id',saved.id,'created_count',saved.created_count,'skipped_count',saved.skipped_count,'reused',true,'rows',saved.result_rows);end if;
 -- Serialize legacy/manual customer writes while validating and inserting, never update an existing customer.
 lock table public.companies,public.contacts in share row exclusive mode;
 plan:=private.plan_customer_table_import(import_rows);
 if expected_plan_hash is null or md5(plan::text)<>expected_plan_hash then raise exception '客户数据或预览内容已变化，请重新预览后确认';end if;
 if exists(select 1 from jsonb_array_elements(plan) e where e->>'status'='error') then raise exception '预览仍有错误行，请修正后整批导入';end if;
 perform set_config('app.central_forward_route','on',true);
 for entry in select value from jsonb_array_elements(plan) loop
  r:=entry->'row';
  if entry->>'status'='skip' then skipped:=skipped+1;results:=results||jsonb_build_array(entry);continue;end if;
  insert into public.companies(name,country,created_by,is_test_data,data_environment) values(entry->>'company',r->>'country',a.id,false,'production') returning id into company_id;
  contact_id:=null;
  if nullif(r->>'contact','') is not null or nullif(r->>'email','') is not null or nullif(r->>'phone','') is not null or nullif(r->>'whatsapp','') is not null then
   insert into public.contacts(company_id,full_name,email,phone,whatsapp,created_by,is_test_data,data_environment) values(company_id,nullif(r->>'contact',''),nullif(r->>'email',''),nullif(r->>'phone',''),nullif(r->>'whatsapp',''),a.id,false,'production') returning id into contact_id;
  end if;
  insert into public.inquiries(company_id,contact_id,title,source,origin_channel,source_detail,original_message,demand_summary,product_category,quantity,target_country,status,validity,owner_id,created_by,updated_by,estimated_amount,currency,expected_close_date,is_test_data,data_environment,last_change_reason)
  values(company_id,contact_id,left(coalesce(nullif(r->>'title',''),entry->>'company'),500),r->>'source',r->>'source',r->>'source_detail',r->>'demand',r->>'demand',nullif(r->>'product',''),nullif(r->>'quantity',''),r->>'country','pending_assignment','pending',null,a.id,a.id,nullif(r->>'estimated_value','')::numeric,nullif(r->>'currency',''),nullif(r->>'expected_purchase_date','')::date,false,'production','客户表格导入新增档案，等待有效性与负责人确认') returning id,inquiry_no into inquiry_id,inqno;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data) values(a.id,'inquiry',inquiry_id,'multichannel_customer_opportunity_created','客户表格导入新增，不确认有效或自动分配',jsonb_build_object('company_id',company_id,'source_file',source_file,'source_sha256',file_sha256,'row_number',entry->>'row_number','owner_id',null,'validity','pending'));
  results:=results||jsonb_build_array(entry||jsonb_build_object('status','created','inquiry_id',inquiry_id,'inquiry_no',inqno));created:=created+1;
 end loop;
 insert into private.customer_table_import_batches(actor_id,source_file,file_sha256,rows_md5,original_file,original_rows,result_rows,created_count,skipped_count) values(a.id,source_file,file_sha256,md5(import_rows::text),rawfile,import_rows,results,created,skipped) returning * into saved;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data) values(a.id,'customer_import',saved.id,'customer_table_imported','确认预览后整批导入客户；不覆盖、不分配、不发送',jsonb_build_object('file_name',source_file,'sha256',file_sha256,'row_count',jsonb_array_length(import_rows),'created',created,'skipped',skipped));
 perform set_config('app.central_forward_route',coalesce(old_route,''),true);
 return jsonb_build_object('batch_id',saved.id,'created_count',created,'skipped_count',skipped,'rows',results);end $$;
create function public.download_customer_table_import(batch_id uuid,download_kind text,row_index integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.customer_table_import_actor();b private.customer_table_import_batches;payload jsonb;begin
 select * into b from private.customer_table_import_batches where id=batch_id and actor_id=a.id;
 if not found then raise exception '导入记录不存在或无权下载';end if;
 if download_kind='original' then payload:=jsonb_build_object('file_name',b.source_file,'base64',encode(b.original_file,'base64'));
 elsif download_kind in('results','view') then payload:=jsonb_build_object('file_name',regexp_replace(b.source_file,'\.[^.]+$','')||'-导入结果.csv','rows',b.result_rows);
 elsif download_kind='row' and row_index between 1 and jsonb_array_length(b.result_rows) then payload:=jsonb_build_object('file_name','导入记录-'||row_index||'.csv','rows',jsonb_build_array(b.result_rows->(row_index-1)));
 else raise exception '下载类型或行号不正确';end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data) values(a.id,'customer_import',b.id,case when download_kind='view' then 'customer_table_import_viewed' else 'customer_table_import_downloaded' end,case when download_kind='view' then '查看本人逐条导入结果' else '下载本人导入原件或结果，不包含其他客户导出' end,jsonb_build_object('kind',download_kind,'row_index',row_index,'file_sha256',b.file_sha256));return payload;end $$;
revoke all on function public.customer_table_import_workspace(integer),public.preview_customer_table_import(jsonb),public.commit_customer_table_import(jsonb,text,text,text,text),public.download_customer_table_import(uuid,text,integer) from public,anon,authenticated,crm_marketing_readonly,service_role;
grant execute on function public.customer_table_import_workspace(integer),public.preview_customer_table_import(jsonb),public.commit_customer_table_import(jsonb,text,text,text,text),public.download_customer_table_import(uuid,text,integer) to authenticated,crm_marketing_readonly;
notify pgrst,'reload schema';
commit;
