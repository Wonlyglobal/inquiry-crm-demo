begin;
set local lock_timeout='5s';
-- This is an independent, revocable exception on the existing audited grant.
alter table private.customer_table_import_grants
 add column can_supplement_imported boolean not null default false;
update private.customer_table_import_grants g set can_supplement_imported=true
 where g.profile_id='5636aeeb-5250-4eb8-b22a-b0d52f8c98b2' and g.active
 and exists(select from public.profiles p where p.id=g.profile_id and p.role='marketing'
    and p.active and not p.is_test_data and p.data_environment='production');

create function private.can_supplement_imported(a public.profiles)
returns boolean language sql stable set search_path='' as $$
 select a.id=auth.uid() and (a.role='owner' or
  (a.role='marketing' and a.id='5636aeeb-5250-4eb8-b22a-b0d52f8c98b2' and exists(
   select from private.customer_table_import_grants g where g.profile_id=a.id and g.active and g.can_supplement_imported)))
$$;
revoke all on function private.can_supplement_imported(public.profiles) from public,anon,authenticated,service_role,crm_marketing_readonly;

-- Scope the two existing BEFORE triggers to a single precomputed update.
create table private.import_fill_permits(
 tx bigint,actor uuid,iid uuid,delta jsonb not null,primary key(tx,actor,iid)
);
alter table private.import_fill_permits enable row level security;
revoke all on private.import_fill_permits from public,anon,authenticated,service_role,crm_marketing_readonly;
create function private.is_import_fill(prior public.inquiries,proposed public.inquiries)
returns boolean language sql stable set search_path='' as $$
 select exists(select from private.import_fill_permits v where
  v.tx=txid_current_if_assigned() and v.actor=auth.uid() and v.iid=prior.id
  and (v.delta-array['contact_id','estimated_amount','currency','quantity','project_status','updated_at','updated_by'])='{}'::jsonb
  and (to_jsonb(prior)||v.delta)=to_jsonb(proposed)
  and not exists(select from jsonb_object_keys(v.delta) k where k not in ('updated_at','updated_by')
    and nullif(btrim(to_jsonb(prior)->>k),'') is not null))
$$;
revoke all on function private.is_import_fill(public.inquiries,public.inquiries) from public,anon,authenticated,service_role,crm_marketing_readonly;
do $migration$
declare w text:=pg_get_functiondef('public.customer_table_import_workspace(integer)'::regprocedure);
 g text:=pg_get_functiondef('private.enforce_inquiry_update_scope()'::regprocedure);
 h text:=pg_get_functiondef('private.enforce_role_overlap_scope()'::regprocedure);
 anchor text;
begin
 anchor:=$a$'can_return_project_status',a.role='owner'$a$;
 if cardinality(string_to_array(w,anchor))<>2 then raise exception '工作台版本不符';end if;
 execute replace(w,anchor,$a$'can_supplement_imported',private.can_supplement_imported(a),$a$||anchor);
 anchor:=$a$if actor_role='marketing' and private.is_delegated_status_return(old,new)$a$;
 if cardinality(string_to_array(g,anchor))<>2 then raise exception '阶段保护版本不符';end if;
 execute replace(g,anchor,$a$if actor_role in ('owner','marketing') and private.is_import_fill(old,new) then return new;end if;
  $a$||anchor);
 anchor:='and not private.is_delegated_status_return(old,new)';
 if cardinality(string_to_array(h,anchor))<>2 then raise exception '角色保护版本不符';end if;
 execute replace(h,anchor,anchor||' and not private.is_import_fill(old,new)');
end $migration$;

-- Never return existing contact values. Only the submitted values, allowed
-- changes and reasons for keeping individual fields go into the receipt.
create function private.import_fill_fields(r jsonb, current_values jsonb, shared_company boolean, protected_contact boolean)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
 k text; val text; problem text; changes jsonb:='{}'; notes jsonb:='{}';
 codes text[]:=array['立项/设计','总包中标','分包中标','已出量单未报价','已出量单已报价','已送样','已招标','已中标','未中标','已签合同','已受订','已收尾款','已发货','已收货','质保金全收'];
 curr text:=nullif(upper(btrim(current_values->>'currency')),'');
 incoming text:=nullif(upper(btrim(r->>'currency')),'');
begin
 foreach k in array array['company','city','contact','phone','whatsapp','email','quantity','estimated_amount','project_status'] loop
  val:=nullif(btrim(r->>k),'');
  if val is null then continue;end if;
  problem:=case
   when nullif(btrim(current_values->>k),'') is not null then '已有内容，保留'
   when k in ('company','city') and shared_company then '共享公司，需人工核对'
   when k in ('contact','phone','whatsapp','email') and protected_contact then '联系人不符或共享，需人工核对'
   when val in ('待确认','待核实','未知','无','待补充','—','-','/') then '占位符，跳过'
   when k in ('company','city','contact') and (val ~ '^[=+@-]' or val='0' or (k='company' and val=btrim(r->>'title'))) then '请核实名称'
   when k='email' and (length(val)>254 or val!~'^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$' or val ~ '^[=+@-]') then '邮箱格式有误'
   when k in ('phone','whatsapp') and (val!~'^[+]?[0-9 (][0-9 ()-]{4,48}$' or length(regexp_replace(val,'[^0-9]','','g'))<5) then '号码格式有误'
   when k='quantity' and (val!~'^[0-9]+([.][0-9]+)?([ ]*[[:alpha:]一-龥]+)?$' or length(val)>60) then '数量格式有误'
   when k='estimated_amount' and val!~'^[0-9]{1,16}([.][0-9]{1,2})?$' then '金额须为非负数，最多两位小数'
   when k='estimated_amount' and (coalesce(incoming,curr,'')!~'^[A-Z]{3}$' or (curr is not null and incoming is not null and incoming<>curr)) then '币种缺失或不一致'
   when k='project_status' and not val=any(codes) then '请使用模板中的项目状态'
   when k='project_status' and (current_values->>'legacy')::boolean then '原表已有项目状态，保留'
  end;
  if problem is null then
   changes:=changes||jsonb_build_object(k,val);
   if k='estimated_amount' and curr is null then changes:=changes||jsonb_build_object('currency',incoming);end if;
  else notes:=notes||jsonb_build_object(k,problem);end if;
 end loop;
 if incoming is not null and not changes?'currency' then
  notes:=notes||jsonb_build_object('currency',case when curr is null then '仅随空白金额一起补录' else '已有币种，保留' end);
 end if;
 return jsonb_build_object('changes',changes,'notes',notes);
end $$;
revoke all on function private.import_fill_fields(jsonb,jsonb,boolean,boolean) from public,anon,authenticated,service_role,crm_marketing_readonly;
create function public.supplement_imported_opportunities(
 import_rows jsonb, expected_plan_hash text default null, source_file text default null,
 file_sha256 text default null, original_file_base64 text default null
) returns jsonb language plpgsql security definer set search_path=''
set statement_timeout='60s' set lock_timeout='5s' as $$
declare
 a public.profiles:=private.customer_table_import_actor();
 writing boolean:=expected_plan_hash is not null;
 plan jsonb; visible_rows jsonb; signature text; rawfile bytea; digest_key text;
 receipt private.customer_table_import_batches; target jsonb; n integer:=0; batch uuid:=gen_random_uuid();
 old_route text:=current_setting('app.central_forward_route',true);
 changes jsonb; delta jsonb; new_contact uuid; prior public.inquiries; comp public.companies; person public.contacts;
begin
 if private.can_supplement_imported(a) is not true then raise exception '未开通已有商机补录';end if;
 if jsonb_typeof(import_rows) is distinct from 'array' or jsonb_array_length(import_rows) not between 1 and 2000
    or octet_length(import_rows::text)>5242880 then raise exception '请提交 1 至 2000 行补录数据，最多 5 MB'; end if;
 if exists(select from jsonb_array_elements(import_rows) r where jsonb_typeof(r)<>'object'
   or not (r ?& array['row_number','no','title','company','sheet'])
   or (r ? 'country' and (jsonb_typeof(r->'country')<>'string' or length(r->>'country')>200))
   or exists(select from jsonb_each(r) f where f.key<>'row_number' and (jsonb_typeof(f.value)<>'string'
    or length(r->>f.key)>500 or (r->>f.key) ~ '[[:cntrl:]]'))
   or (r-array['row_number','no','title','company','sheet','country','contact','city','email','phone','whatsapp','estimated_amount','currency','quantity','project_status'])<>'{}'::jsonb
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
   perform 1 from private.customer_table_import_grants where profile_id=a.id and active and can_supplement_imported for share;
   if not found then raise exception '补录授权已变化'; end if;
  end if;
  digest_key:=md5('fill-v1:'||import_rows::text||':'||expected_plan_hash);
  select * into receipt from private.customer_table_import_batches b where b.actor_id=a.id
    and b.file_sha256=supplement_imported_opportunities.file_sha256 and b.rows_md5=digest_key;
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
  select num,min(pos) first_pos,count(distinct (r-array['row_number','no','sheet'])) versions from input group by num
 ), receipts as materialized (
  select x->>'inquiry_id' iid,x->>'inquiry_no' ino,x->>'row_number' rn,b.actor_id,b.file_sha256
  from private.customer_table_import_batches b
  cross join lateral jsonb_array_elements(b.result_rows) x
  where x->>'status'='created' and x->>'inquiry_no' in (select num::text from input)
 ), evidence as materialized (
  select distinct b.iid,b.ino,l.after_data->>'company_id' cid
  from receipts b join public.audit_logs l on l.entity_id::text=b.iid and l.actor_id=b.actor_id
   and l.entity_type='inquiry' and l.action='multichannel_customer_opportunity_created'
   and l.after_data->>'source_sha256'=b.file_sha256 and l.after_data->>'row_number'=b.rn
 ), eligible as materialized (
  select i.inquiry_no num,i.id iid,c.id cid,t.id tid,
   btrim(regexp_replace(coalesce(nullif(btrim(i.project_name),''),i.title),'[[:space:]]+',' ','g')) actual,
   lower(btrim(coalesce(nullif(btrim(i.target_country),''),c.country))) country,
   exists(select from public.inquiries other where other.company_id=c.id and other.id<>i.id)
     or exists(select from public.contacts other where other.company_id=c.id and other.id is distinct from i.contact_id) shared_company,
   (i.contact_id is null and exists(select from public.inquiries other where other.company_id=c.id and other.id<>i.id))
     or (i.contact_id is not null and t.id is null)
     or exists(select from public.inquiries other where other.contact_id=t.id and other.id<>i.id)
     or (i.contact_id is null and exists(select from public.contacts other where other.company_id=c.id)) shared_contact,
   jsonb_build_object('company',c.name,'city',c.city,'contact',t.full_name,'email',t.email,'phone',t.phone,
    'whatsapp',t.whatsapp,'quantity',i.quantity,'estimated_amount',i.estimated_amount,'currency',i.currency,
    'project_status',i.project_status,'legacy',coalesce(i.demand_summary,'') ~ '^【类型：(田里|锅里|碗里)；项目状态：' or
      coalesce(btrim(i.title),'') in ('立项/设计','总包中标','分包中标','已出量单未报价','已出量单已报价','已送样','已招标','已中标','未中标','已签合同','已受订','已收尾款','已发货','已收货','质保金全收','项目已立项或设计阶段','项目已立项','总包已中标','分包已中标')) vals,
   jsonb_build_object('iid',i.id,'cid',c.id,'tid',t.id,'iv',i.xmin::text,'cv',c.xmin::text,'tv',t.xmin::text) versions
  from public.inquiries i join public.companies c on i.company_id=c.id
  join evidence e on e.iid=i.id::text and e.ino=i.inquiry_no::text and e.cid=c.id::text
  left join public.contacts t on t.id=i.contact_id and t.company_id=c.id and not t.is_test_data and t.data_environment='production'
  where i.archived_at is null and i.merged_into_id is null and not coalesce(i.excluded_from_dashboard,false)
    and not i.is_test_data and not c.is_test_data and i.data_environment='production' and c.data_environment='production'
 ), checked as (
  select u.*,e.iid,e.versions internal,e.vals,e.shared_company,e.shared_contact,
   case when u.matches>1 then '同名项目无法唯一区分，请填写商机编号'
    when u.num is null or e.iid is null then '未匹配到有导入凭证的在用商机'
    when g.versions>1 then '同一商机多行内容不一致，整组跳过'
    when u.project='' or u.project is distinct from e.actual then '项目名称为空或不符'
    when coalesce(btrim(u.r->>'country'),'')<>'' and e.country is not null and lower(btrim(u.r->>'country'))<>e.country then '国家不符'
    when u.pos<>g.first_pos then '文件内重复'
    when u.partner<>'' and nullif(btrim(e.vals->>'company'),'') is not null and lower(u.partner)<>lower(btrim(e.vals->>'company')) then '合作方与原档案不符'
   end problem
  from input u left join groupset g using(num) left join eligible e using(num)
 ), calculated as materialized (
  select *,case when problem is null then private.import_fill_fields(r,vals,shared_company,shared_contact or
    exists(select from unnest(array['contact','email','phone','whatsapp']) k
     where nullif(btrim(vals->>k),'') is not null and nullif(btrim(r->>k),'') is not null
      and lower(btrim(vals->>k))<>lower(btrim(r->>k))))
   else '{"changes":{},"notes":{}}'::jsonb end fields
  from checked
 ), final as (
  select *,fields->'changes'<>'{}'::jsonb ready from calculated
 )
 select jsonb_agg(fields||jsonb_build_object('kind','partner','multi',true,'row',r,'row_number',r->'row_number',
  'inquiry_no',case when problem is null then num::text else supplied::text end,
  'status',case when ready then 'fill' else 'skip' end,
  'bucket',case when ready then 'fill' when matches>1 then 'conflict' when iid is null then 'missing'
   when problem is null or problem='文件内重复' then 'skip' else 'conflict' end,
  'reason',coalesce(problem,case when ready then '仅补所列空白字段' else '没有可补录的空白字段' end),
  'internal',internal) order by pos) into plan from final;
 if jsonb_array_length(plan)<>jsonb_array_length(import_rows) then raise exception '商机编号不唯一，请人工复核'; end if;
 signature:=encode(sha256(convert_to(jsonb_build_array(a.id,plan)::text,'UTF8')),'hex');
 select jsonb_agg(x-'internal' order by pos) into visible_rows from jsonb_array_elements(plan) with ordinality t(x,pos);
 if not writing then return jsonb_build_object('rows',visible_rows,'plan_hash',signature); end if;
 if signature<>expected_plan_hash then raise exception '档案或表格已变化，请重新预览'; end if;
 perform set_config('app.central_forward_route','on',true);
 for target in select x from jsonb_array_elements(plan) x where x->>'status'='fill' order by x#>>'{internal,cid}' loop

  changes:=target->'changes';
  select * into prior from public.inquiries i where i.id=(target#>>'{internal,iid}')::uuid
    and i.xmin::text=target#>>'{internal,iv}' for update;
  if not found then raise exception '商机已变化，请重新预览';end if;
  select * into comp from public.companies c where c.id=prior.company_id and c.xmin::text=target#>>'{internal,cv}' for update;
  if not found then raise exception '公司已变化，请重新预览';end if;
  if changes ?| array['company','city'] then
   if exists(select from public.inquiries i where i.company_id=comp.id and i.id<>prior.id)
    or exists(select from public.contacts t where t.company_id=comp.id and t.id is distinct from prior.contact_id)
    then raise exception '公司关联已变化，请重新预览';end if;
   update public.companies set name=coalesce(changes->>'company',name),city=coalesce(changes->>'city',city),
    updated_at=clock_timestamp() where id=comp.id;
  end if;
  new_contact:=null;
  if changes ?| array['contact','email','phone','whatsapp'] then
   if prior.contact_id is null then
    if exists(select from public.contacts t where t.company_id=comp.id) then raise exception '联系人已变化，请重新预览';end if;
    insert into public.contacts(company_id,full_name,email,phone,whatsapp,created_by,is_test_data,data_environment)
     values(comp.id,changes->>'contact',changes->>'email',changes->>'phone',changes->>'whatsapp',a.id,false,'production')
     returning id into new_contact;
   else
    select * into person from public.contacts t where t.company_id=comp.id and t.id=prior.contact_id
      and t.xmin::text=target#>>'{internal,tv}' for update;
    if not found or exists(select from public.inquiries i where i.contact_id=prior.contact_id and i.id<>prior.id)
      then raise exception '联系人已变化，请重新预览';end if;
    update public.contacts set full_name=coalesce(changes->>'contact',full_name),email=coalesce(changes->>'email',email),
     phone=coalesce(changes->>'phone',phone),whatsapp=coalesce(changes->>'whatsapp',whatsapp),updated_at=clock_timestamp()
     where id=person.id;
   end if;
  end if;
  delta:=changes-array['company','city','contact','email','phone','whatsapp'];
  if new_contact is not null then delta:=delta||jsonb_build_object('contact_id',new_contact);end if;
  if delta?'estimated_amount' then delta:=delta||jsonb_build_object('estimated_amount',(delta->>'estimated_amount')::numeric);end if;
  if delta<>'{}'::jsonb then
   delta:=delta||jsonb_build_object('updated_by',a.id,'updated_at',clock_timestamp());
   insert into private.import_fill_permits values(txid_current(),a.id,prior.id,delta);
   if new_contact is not null then
    update public.inquiries set contact_id=new_contact,
     quantity=coalesce(delta->>'quantity',quantity),estimated_amount=coalesce((delta->>'estimated_amount')::numeric,estimated_amount),
     currency=coalesce(delta->>'currency',currency),project_status=coalesce(delta->>'project_status',project_status),
     updated_by=a.id,updated_at=(delta->>'updated_at')::timestamptz where id=prior.id;
   else
    update public.inquiries set quantity=coalesce(delta->>'quantity',quantity),
     estimated_amount=coalesce((delta->>'estimated_amount')::numeric,estimated_amount),
     currency=coalesce(delta->>'currency',currency),project_status=coalesce(delta->>'project_status',project_status),
     updated_by=a.id,updated_at=(delta->>'updated_at')::timestamptz where id=prior.id;
   end if;
   if not found then raise exception '商机更新失败，请重新预览';end if;
   delete from private.import_fill_permits where tx=txid_current() and actor=a.id and iid=prior.id;
  end if;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,before_data,after_data)
  values(a.id,'inquiry',prior.id,'imported_opportunity_supplemented','按已核对的导入表补录空白字段',
   (select jsonb_object_agg(k,null::text) from jsonb_object_keys(changes) k),
   jsonb_build_object('fields',(select jsonb_agg(k order by k) from jsonb_object_keys(changes) k),
    'batch_id',batch,'row_number',target->'row_number','sheet',target#>>'{row,sheet}','sha256',file_sha256,
    'company_id',comp.id,'new_contact_id',new_contact));
  n:=n+1;
 end loop;
 perform set_config('app.central_forward_route',coalesce(old_route,''),true);
 if n=0 then raise exception '没有可补录行，请重新预览'; end if;
 select jsonb_agg(case when x->>'status'='fill' then x||'{"status":"filled","reason":"已补录所列字段"}'::jsonb else x end order by pos)
 into visible_rows from jsonb_array_elements(visible_rows) with ordinality t(x,pos);
 insert into private.customer_table_import_batches(id,actor_id,source_file,file_sha256,rows_md5,original_file,original_rows,result_rows,created_count,skipped_count)
 values(batch,a.id,source_file,file_sha256,digest_key,rawfile,import_rows,visible_rows,0,jsonb_array_length(plan)-n);
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,reason,after_data)
 values(a.id,'customer_import',batch,'customer_opportunities_supplemented','已有商机空白字段补录',
 jsonb_build_object('filled',n,'skipped',jsonb_array_length(plan)-n,'sha256',file_sha256));
 return jsonb_build_object('batch_id',batch,'rows',visible_rows);
end $$;
revoke all on function public.supplement_imported_opportunities(jsonb,text,text,text,text) from public,anon,service_role;
grant execute on function public.supplement_imported_opportunities(jsonb,text,text,text,text) to authenticated,crm_marketing_readonly;
notify pgrst,'reload schema';
commit;
