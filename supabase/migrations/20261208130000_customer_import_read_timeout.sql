-- Preserve matching rules, avoid per-row nested full scans. No permission changes.
create or replace function private.plan_customer_table_import(import_rows jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;plan jsonb:='[]';seen text[]:='{}';key text;existing integer;why text;pos integer:=0;num numeric;candidate_email text;names text[];domains text[];emails text[];phones text[];whatsapps text[];begin
 if jsonb_typeof(import_rows) is distinct from 'array' or jsonb_array_length(import_rows) not between 1 and 2000 or octet_length(import_rows::text)>5242880 then raise exception '单次导入1至2000行，内容不超过5MB';end if;
 -- Read the same production matching universe once, never return it to callers.
 select coalesce(array_agg(distinct lower(btrim(c.name))),'{}'),coalesce(array_agg(distinct lower(c.domain)) filter(where c.domain is not null),'{}') into names,domains from public.companies c where not coalesce(c.is_test_data,false) and c.data_environment='production';
 select coalesce(array_agg(distinct lower(btrim(t.email))) filter(where t.email is not null),'{}'),coalesce(array_agg(distinct regexp_replace(coalesce(t.phone,''),'[^0-9+]','','g')),'{}'),coalesce(array_agg(distinct regexp_replace(coalesce(t.whatsapp,''),'[^0-9+]','','g')),'{}') into emails,phones,whatsapps from public.contacts t join public.companies c on c.id=t.company_id where not coalesce(c.is_test_data,false) and c.data_environment='production';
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
  existing:=case when key=any(names) or (candidate_email is not null and ((split_part(lower(candidate_email),'@',2)=any(domains) and split_part(lower(candidate_email),'@',2) not in('gmail.com','outlook.com','hotmail.com','qq.com','163.com','126.com','yahoo.com','icloud.com')) or lower(candidate_email)=any(emails))) or (nullif(r->>'phone','') is not null and length(regexp_replace(r->>'phone','[^0-9]','','g'))>=7 and regexp_replace(r->>'phone','[^0-9+]','','g')=any(phones)) or (nullif(r->>'whatsapp','') is not null and length(regexp_replace(r->>'whatsapp','[^0-9]','','g'))>=7 and regexp_replace(r->>'whatsapp','[^0-9+]','','g')=any(whatsapps)) then 1 else 0 end;
  if existing>0 then why:='已有客户匹配，仅跳过，不覆盖资料或负责人';elsif key=any(seen) then why:='文件内客户重复，仅保留首条新增';end if;
 end if;
 plan:=plan||jsonb_build_array(jsonb_build_object('index',pos,'row_number',coalesce(r->>'row_number',pos::text),'company',coalesce(nullif(r->>'company',''),r->>'contact'),'status',case when why is null then 'new' when why in('已有客户匹配，仅跳过，不覆盖资料或负责人','文件内客户重复，仅保留首条新增') then 'skip' else 'error' end,'reason',why,'row',r));
 if why is null then seen:=array_append(seen,key);end if;
 end loop;return plan;end $$;
alter function public.preview_customer_table_import(jsonb) set statement_timeout='60s';
alter function public.commit_customer_table_import(jsonb,text,text,text,text) set statement_timeout='110s';
alter function public.commit_customer_table_import(jsonb,text,text,text,text) set lock_timeout='10s';
notify pgrst,'reload schema';
