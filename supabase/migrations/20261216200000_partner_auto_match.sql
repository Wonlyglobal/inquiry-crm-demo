begin;
create or replace function public.import_project_partners(
 import_rows jsonb, expected_plan_hash text default null, source_file text default null,
 file_sha256 text default null, original_file_base64 text default null
) returns jsonb language plpgsql security definer set search_path=''
set statement_timeout='60s' set lock_timeout='5s' as $$
declare
 a public.profiles:=private.customer_table_import_actor();
 writing boolean:=expected_plan_hash is not null;
 plan jsonb; visible_rows jsonb; signature text; rawfile bytea; digest_key text;
 receipt private.customer_table_import_batches; target jsonb; n integer:=0; batch uuid:=gen_random_uuid();
begin
 if jsonb_typeof(import_rows) is distinct from 'array' or jsonb_array_length(import_rows) not between 1 and 2000
    or octet_length(import_rows::text)>5242880 then raise exception '请提交 1 至 2000 行补录数据，最多 5 MB'; end if;
 if exists(select from jsonb_array_elements(import_rows) r where jsonb_typeof(r)<>'object'
   or not (r ?& array['row_number','no','title','company','sheet'])
   or (r ? 'country' and (jsonb_typeof(r->'country')<>'string' or length(r->>'country')>200))
   or (r-array['row_number','no','title','company','sheet','country'])<>'{}'::jsonb
   or not coalesce((r->>'row_number') ~ '^[1-9][0-9]{0,6}$',false)
   or jsonb_typeof(r->'no')<>'string' or length(r->>'no')>40
   or jsonb_typeof(r->'title')<>'string' or length(r->>'title')>500
   or jsonb_typeof(r->'sheet')<>'string' or length(r->>'sheet')>100
   or jsonb_typeof(r->'company')<>'string' or length(r->>'company')>500
   or (r->>'company') ~ '[[:cntrl:]]') then raise exception '补录字段或长度不符合要求'; end if;
 if writing then
  if source_file is null or source_file !~* '^[^/\\[:cntrl:]]{1,200}\.(xlsx|xls|csv)$'
    or coalesce(length(original_file_base64),0) not between 1 and 6990508 then raise exception '请重新选择有效的原文件'; end if;
  rawfile:=decode(original_file_base64,'base64');
  if octet_length(rawfile) not between 1 and 5242880 or encode(sha256(rawfile),'hex') is distinct from file_sha256
    then raise exception '文件校验失败'; end if;
  perform pg_advisory_xact_lock(hashtextextended('customer-table-import-v1',0));
  -- Do not lock arbitrary unverified customer numbers.
  if a.role='marketing' then
   perform 1 from private.customer_table_import_grants where profile_id=a.id and active for share;
   if not found then raise exception '补录授权已变化'; end if;
  end if;
  digest_key:=md5('partner-v1:'||import_rows::text||':'||expected_plan_hash);
  select * into receipt from private.customer_table_import_batches b where b.actor_id=a.id
    and b.file_sha256=import_project_partners.file_sha256 and b.rows_md5=digest_key;
  if found then return jsonb_build_object('batch_id',receipt.id,'rows',receipt.result_rows,'reused',true); end if;
 end if;

 with uploaded as (
  select r,pos, case when btrim(r->>'no') ~ '^#?0*[1-9][0-9]{0,17}$'
     then ltrim(btrim(r->>'no'),'#0')::bigint end supplied,
    btrim(regexp_replace(r->>'title','[[:space:]]+',' ','g')) project,
    btrim(regexp_replace(r->>'company','[[:space:]]+',' ','g')) partner
  from jsonb_array_elements(import_rows) with ordinality as t(r,pos)
 ), candidates as (
  -- Count all active matches before applying import evidence or blank-company filters.
  select u.pos,count(*) matches,min(i.inquiry_no) resolved
  from uploaded u join public.inquiries i
    on btrim(regexp_replace(coalesce(nullif(btrim(i.project_name),''),i.title),'[[:space:]]+',' ','g'))=u.project
  join public.companies c on c.id=i.company_id
  where btrim(u.r->>'no')='' and u.project<>''
    and i.archived_at is null and i.merged_into_id is null and not coalesce(i.excluded_from_dashboard,false)
    and not i.is_test_data and not c.is_test_data and i.data_environment='production' and c.data_environment='production'
    and (coalesce(btrim(u.r->>'country'),'')='' or
      lower(btrim(u.r->>'country'))=lower(btrim(coalesce(nullif(btrim(i.target_country),''),c.country))))
  group by u.pos
 ), input as (
  select u.*,m.matches,coalesce(u.supplied,case when m.matches=1 then m.resolved end) num
  from uploaded u left join candidates m using(pos)
 ), groupset as (
  select num,min(pos) filter(where partner<>'') first_pos,count(distinct project) projects,
    count(distinct nullif(partner,'')) partners from input group by num
 ), evidence as materialized (
  select distinct x->>'inquiry_id' iid,x->>'inquiry_no' ino,l.after_data->>'company_id' cid
  from private.customer_table_import_batches b
  cross join lateral jsonb_array_elements(b.result_rows) x
  join public.audit_logs l on l.entity_id::text=x->>'inquiry_id' and l.actor_id=b.actor_id
   and l.entity_type='inquiry' and l.action='multichannel_customer_opportunity_created'
   and l.after_data->>'source_sha256'=b.file_sha256 and l.after_data->>'row_number'=x->>'row_number'
  where x->>'status'='created'
 ), eligible as (
  select i.inquiry_no num,i.id iid,c.id cid,c.name old_name,c.updated_at stamp,
    btrim(regexp_replace(coalesce(nullif(btrim(i.project_name),''),i.title),'[[:space:]]+',' ','g')) actual,
    exists(select from public.inquiries other where other.company_id=c.id and other.id<>i.id)
    or exists(select from public.contacts t where t.company_id=c.id and t.id is distinct from i.contact_id) shared_record
  from public.inquiries i join public.companies c on i.company_id=c.id
  join evidence e on e.iid=i.id::text and e.ino=i.inquiry_no::text and e.cid=c.id::text
  where i.archived_at is null and i.merged_into_id is null and not coalesce(i.excluded_from_dashboard,false)
    and not i.is_test_data and not c.is_test_data and i.data_environment='production' and c.data_environment='production'
 ), checked as (
  select u.*,e.iid,e.cid,e.stamp,e.old_name,e.actual,
   case when u.matches>1 then 'multiple'
    when u.num is null or e.iid is null then 'missing'
    when g.projects>1 or g.partners>1 then 'ambiguous'
    when u.project='' or u.project is distinct from e.actual then 'project'
    when u.partner='' then 'empty'
    when u.partner ~ '^[=+@-]' or u.partner in ('待确认','待核实','未知','无','待补充') or u.partner=u.project then 'invalid'
    when u.pos<>g.first_pos then 'repeat'
    when btrim(e.old_name)=u.partner then 'same'
    when nullif(btrim(e.old_name),'') is not null then 'occupied'
    when e.shared_record then 'shared' else 'fill' end code
  from input u left join groupset g using(num) left join eligible e using(num)
 )
 select jsonb_agg(jsonb_build_object('kind','partner','row',r,'row_number',r->'row_number','inquiry_no',case when iid is not null or supplied is not null then num::text end,
   'company',partner,'previous',case when project=actual and project<>'' then old_name end,
   'status',case when code='fill' then 'fill' else 'skip' end,
   'bucket',case when code='fill' then 'fill' when code='missing' then 'missing'
       when code in ('repeat','same','empty') then 'skip' else 'conflict' end,
   'reason',case code when 'multiple' then '同名项目无法唯一区分，已跳过'
    when 'missing' then '未匹配到可补录商机，请核对项目名称和国家'
    when 'ambiguous' then '同一编号对应多个项目或合作方，整组待核对'
    when 'project' then '项目名称为空或与原商机不符'
    when 'empty' then '表格合作方为空' when 'invalid' then '请核实合作方全称'
    when 'repeat' then '文件内重复，仅处理首条有效记录'
    when 'same' then '与 CRM 一致' when 'occupied' then '已有其他合作方，不覆盖'
    when 'shared' then '档案关联多条商机或其他联系人，需人工核对'
    when 'fill' then case when supplied is null then '自动匹配唯一商机，原合作方为空' else '编号与项目一致，原合作方为空' end end,
   'internal',jsonb_build_object('iid',iid,'cid',cid,'stamp',stamp)) order by pos)
 into plan from checked;
 if jsonb_array_length(plan)<>jsonb_array_length(import_rows) then raise exception '商机编号不唯一，请人工复核'; end if;
 signature:=encode(sha256(convert_to(jsonb_build_array(a.id,plan)::text,'UTF8')),'hex');
 select jsonb_agg(x-'internal' order by pos) into visible_rows from jsonb_array_elements(plan) with ordinality t(x,pos);
 if not writing then return jsonb_build_object('rows',visible_rows,'plan_hash',signature); end if;
 if signature<>expected_plan_hash then raise exception '档案或表格已变化，请重新预览'; end if;
 for target in select x from jsonb_array_elements(plan) x where x->>'status'='fill' order by x#>>'{internal,cid}' loop
  perform 1 from public.inquiries i join public.companies c on i.company_id=c.id
   where i.id=(target#>>'{internal,iid}')::uuid and i.inquiry_no=(target->>'inquiry_no')::bigint
    and c.id=(target#>>'{internal,cid}')::uuid and c.updated_at is not distinct from (target#>>'{internal,stamp}')::timestamptz
    and nullif(btrim(c.name),'') is null and i.archived_at is null and i.merged_into_id is null
    and not coalesce(i.excluded_from_dashboard,false) and not i.is_test_data and not c.is_test_data
    and i.data_environment='production' and c.data_environment='production'
    and btrim(regexp_replace(coalesce(nullif(btrim(i.project_name),''),i.title),'[[:space:]]+',' ','g'))
      =btrim(regexp_replace(target#>>'{row,title}','[[:space:]]+',' ','g')) for update of i,c;
  if not found then raise exception '商机已变化，请重新预览'; end if;
  update public.companies c set name=target->>'company',updated_at=clock_timestamp()
   where c.id=(target#>>'{internal,cid}')::uuid and nullif(btrim(c.name),'') is null
   and not exists(select from public.inquiries i where i.company_id=c.id and i.id<>(target#>>'{internal,iid}')::uuid)
   and not exists(select from public.contacts t where t.company_id=c.id and t.id is distinct from
     (select contact_id from public.inquiries where id=(target#>>'{internal,iid}')::uuid));
  if not found then raise exception '公司关联已变化，请重新预览'; end if;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data)
  values(a.id,'inquiry',(target#>>'{internal,iid}')::uuid,'imported_partner_filled','表格补录导入商机的空白合作方',
   jsonb_build_object('name',target->'previous'),jsonb_build_object('company_id',target#>>'{internal,cid}',
    'name',target->>'company','batch_id',batch,'row_number',target->'row_number','sheet',target#>>'{row,sheet}','sha256',file_sha256));
  n:=n+1;
 end loop;
 if n=0 then raise exception '没有可补录行，请重新预览'; end if;
 select jsonb_agg(case when x->>'status'='fill' then x||'{"status":"filled","reason":"已补录空白合作方"}'::jsonb else x end order by pos)
 into visible_rows from jsonb_array_elements(visible_rows) with ordinality t(x,pos);
 insert into private.customer_table_import_batches(id,actor_id,source_file,file_sha256,rows_md5,original_file,original_rows,result_rows,created_count,skipped_count)
 values(batch,a.id,source_file,file_sha256,digest_key,rawfile,import_rows,visible_rows,0,jsonb_array_length(plan)-n);
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data)
 values(a.id,'customer_import',batch,'customer_partners_supplemented','按商机编号与项目名补录空白合作方',
 jsonb_build_object('filled',n,'skipped',jsonb_array_length(plan)-n,'sha256',file_sha256));
 return jsonb_build_object('batch_id',batch,'rows',visible_rows);
end $$;
revoke all on function public.import_project_partners(jsonb,text,text,text,text) from public,anon,service_role;
grant execute on function public.import_project_partners(jsonb,text,text,text,text) to authenticated,crm_marketing_readonly;
notify pgrst,'reload schema';
commit;
