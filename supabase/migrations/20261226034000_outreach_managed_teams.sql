begin;
set local lock_timeout='4s';
-- Keep the display label separate from the exact team set used for authorization.
alter table private.outreach_print_requests add column required_teams text[], add column split_group uuid;
update private.outreach_print_requests set required_teams=array[scope_team];
alter table private.outreach_print_requests alter column required_teams set not null;
alter table private.outreach_print_requests add constraint outreach_known_teams
 check(cardinality(required_teams)>0 and array_position(required_teams,null) is null);

create function private.outreach_covers_all(manager uuid,teams text[]) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(cardinality(teams)>0 and not exists (
  select from unnest(teams) as t(team)
  where nullif(btrim(t.team),'') is null or private.crm_manager_covers(manager,t.team) is not true
 ),false)
$$;
revoke all on function private.outreach_covers_all(uuid,text[]) from public,anon,authenticated,service_role;

create or replace function private.outreach_roster(actor uuid, historical boolean)
returns table(uid uuid,label text,group_name text,sync_at timestamptz,sales_connected boolean,sales_sync timestamptz,has_mail boolean,other_connected boolean)
language sql stable security definer set search_path='' as $$
 select s.id,s.full_name,s.team::text,
 b.latest,coalesce(b.linked,false),b.sales_sync,b.has_mail,coalesce(b.other_connected,false)
 from public.profiles s join public.profiles a on a.id=actor
 cross join lateral (
  select max(m.last_synced_at) filter(where m.status='connected') latest,
    bool_or(m.status='connected' and lower(trim(m.email)) like '%@sales.wonlyglobal.com') linked,
    max(m.last_synced_at) filter(where m.status='connected' and lower(trim(m.email)) like '%@sales.wonlyglobal.com') sales_sync,
    count(*)>0 has_mail,bool_or(m.status='connected' and lower(trim(m.email)) not like '%@sales.wonlyglobal.com') other_connected
  from public.mailbox_connections m where m.user_id=s.id and m.mailbox_kind='personal'
 ) b
 where (s.active or historical) and s.role='sales' and not s.is_test_data and s.data_environment='production'
 and (a.role in ('owner','marketing') or (a.role='sales_manager' and private.crm_manager_covers(a.id,s.team::text)))
$$;

create or replace function private.outreach_rows(actor uuid, lo date, hi date, who uuid, historical boolean)
returns table(uid uuid,label text,group_name text,mail uuid,stamp timestamptz,
 subject text,body text,basis text,channel text,opens integer,clicks integer,sales_sender boolean,repeated boolean)
language sql stable security definer set search_path='' as $$
 with base as (
  select s.*,m.id as mail, m.recipient_emails,
   coalesce(substring(lower(m.sender_email) from '[a-z0-9._%+-]+@[a-z0-9.-]+') like '%@sales.wonlyglobal.com',false) as from_sales,m.subject,m.body_text as body,m.inquiry_id,
   coalesce(m.sent_at,m.received_at) as stamp,nullif(btrim(m.message_id,' <>'),'') as mid,
   private.sales_mail_type_hash(m) as fingerprint,m.mailbox_connection_id as box
  from private.outreach_roster(actor,historical) s join public.mailbox_connections b on b.user_id=s.uid and b.mailbox_kind='personal'
  join public.email_messages m on m.mailbox_connection_id=b.id
  where (who is null or s.uid=who) and m.direction='outbound'
   and coalesce(m.sent_at,m.received_at)>=lo::timestamp at time zone 'Asia/Shanghai'
   and coalesce(m.sent_at,m.received_at)<(hi+1)::timestamp at time zone 'Asia/Shanghai'
   and coalesce(m.sent_at,m.received_at)<=now()
   and (private.sales_mail_participation(m)='sender' or
        substring(lower(m.sender_email) from '[a-z0-9._%+-]+@[a-z0-9.-]+')=lower(b.email))
   and exists(select from unnest(m.recipient_emails) addr where addr like '%@%' and addr !~* '@([a-z0-9.-]+[.])?wonlyglobal[.]com(>|$)')
   and nullif(trim(m.in_reply_to),'') is null and coalesce(m.subject,'') !~* '^\s*(re|fw|fwd|回复|转发|答复|aw|rv)\s*[:：]'
   and not exists(select from public.inquiries i where i.id=m.inquiry_id and (i.is_test_data or i.data_environment<>'production'))
   and (m.inquiry_id is null or not exists(select from public.profiles p where p.id=actor and p.role='sales_manager')
        or private.crm_manager_covers_inquiry(actor,m.inquiry_id))
 ), dedup as (
  select distinct on (b.uid,coalesce(b.mid,b.mail::text)) b.*,t.category
  from base b left join lateral (
   select ev.category,ev.method,ev.created_at from public.sales_mail_type_events ev
   where ev.message_id=b.mail and ev.source_hash=b.fingerprint
   order by (ev.method='human') desc,ev.created_at desc,ev.id desc limit 1
  ) t on true
  order by b.uid,coalesce(b.mid,b.mail::text),(t.method='human') desc nulls last,t.created_at desc nulls last,b.stamp,b.mail
 ), tagged as (
  select d.*,a.action,e.opens,e.clicks,e.links,e.id as tracking,
   case when d.category='outreach' then '邮件分类'
    when d.category is not null and d.category<>'uncertain' then null
    when a.action='outreach_email_sent' then '开发信发送'
    when concat_ws(' ',d.subject,d.body) ~* '(your inquiry|your enquiry|your order|your quotation|su consulta|confirmación de pedido|verification of information|en relación con los puntos|documentación técnica y certificaciones|confirmation des commandes|订单确认|询盘回复|验证码|内部测试)' then null
    when concat_ws(' ',d.subject,d.body) ~* '(smart lock|smart door|security door|fire.rated door|entrance door|door & lock|puertas?|cerraduras?|porte[s]? de sécurité|智能锁|防盗门|入户门)'
     and concat_ws(' ',d.subject,d.body) ~* '(partnership|propos|potential|manufacturer|we make|we offer|your range|your project|your website|your solution|product line|company introduction|fabricante|colaboraci|complementar|proveedor|ampliar su gama|importación|distribuidor|合作|拓展|供应商|产品介绍)'
    then '内容识别' end as basis
  from dedup d
  left join lateral (select l.action from public.audit_logs l where l.actor_id=d.uid
    and l.action in ('outreach_email_sent','mailbox_message_sent','mailbox_scheduled_message_sent')
    and btrim(l.after_data->>'message_id',' <>')=d.mid and abs(extract(epoch from l.created_at-d.stamp))<86400
    order by (l.action='outreach_email_sent') desc,l.created_at desc limit 1) a on true
  left join lateral (select t.id,t.opens,t.clicks,t.links from public.mail_engagement t
    where t.sender=d.uid and t.sent_at is not null and btrim(t.message_id,' <>')=d.mid
    and (t.connection_id is null or t.connection_id=d.box)
    order by t.sent_at,t.id limit 1) e on true
 )
 select t.uid,t.label,t.group_name,t.mail,t.stamp,t.subject,regexp_replace(t.body,'(https?://[^[:space:]?<>]+)[?][^[:space:]<>]+','\1?[链接参数已隐藏]','gi'),t.basis,
 case when action='mailbox_scheduled_message_sent' then 'CRM 定时'
      when action is not null then 'CRM 即时' when tracking is not null then 'CRM 追踪' else '仅邮箱同步' end,
 t.opens,case when t.links not in ('{}'::jsonb,'[]'::jsonb,'null'::jsonb) or t.clicks>0 then t.clicks end,
 t.from_sales, coalesce(length(trim(t.body))>=50 and
   t.stamp-lag(t.stamp) over (partition by t.uid,t.recipient_emails,md5(t.body) order by t.stamp,t.mail)<interval '1 day',false)
 from tagged t where t.basis is not null
$$;
revoke all on function private.outreach_roster(uuid,boolean),private.outreach_rows(uuid,date,date,uuid,boolean) from public,anon,authenticated,service_role;

create or replace function public.outreach_board(start_day date,end_day date,person uuid default null,
 operation text default 'read',item uuid default null,reason_text text default null)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='15s' as $$
declare
 a public.profiles; j private.outreach_print_requests; today date:=(now() at time zone 'Asia/Shanghai')::date;
 historical boolean:=operation in ('read','xlsx') and coalesce(reason_text='period-senders',false);
 part record; page jsonb; joined jsonb:='[]'; omitted text[]:='{}'; batch_id uuid;
 result jsonb; req uuid:=gen_random_uuid(); note text:=case when operation in ('request','approve','reject') then btrim(reason_text) end;
 sig text; teams text[]; qty int; total_bytes bigint; audit_stamp jsonb;
begin
 select * into a from public.profiles where id=auth.uid() and active and role in ('owner','sales_manager','marketing')
  and not must_change_password and not is_test_data and data_environment='production' for share;
 if a.id is null or not (coalesce(auth.jwt()->>'role','')='authenticated' or (auth.jwt()->>'role'='crm_marketing_readonly' and a.role='marketing' and operation in ('read','xlsx'))) or auth.jwt()->>'role' is null
  or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')<>'false'
  or operation is null or operation not in ('read','xlsx','letter','request','queue','approve','reject','cancel','print','bundle')
  or (a.role='marketing' and operation not in ('read','xlsx'))
  or (operation not in ('read','queue') and coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'false' and not (a.role='marketing' and operation='xlsx'))
 then raise exception '当前账号无权执行此操作';end if;
 if operation not in ('read','queue','cancel','reject') then
  perform 1 from public.risk_user_controls where user_id=a.id for share;
  if exists(select from public.risk_user_controls where user_id=a.id and
    (download_suspended or export_suspended or sensitive_reveal_suspended)) then raise exception '风险控制已暂停导出和原文查看';end if;
  perform pg_advisory_xact_lock(hashtext('outreach-board:'||a.id::text));
  if (select count(*) from public.audit_logs l where l.actor_id=a.id and l.entity_type='outreach_board'
    and l.created_at>now()-interval '1 minute')>=30 then raise exception '操作频繁，请稍后再试';end if;
 end if;
 -- Claim only the caller's approved parts, in one transaction. The ordinary
 -- print path revalidates each grant, expiry, content digest and risk lock.
 if operation='bundle' then
  for part in select * from private.outreach_print_requests
    where split_group=item and applicant=a.id order by id for update loop
   if part.closed is not null or part.approved is null or part.approved<=now()-interval '10 minutes'
      or part.requested<=now()-interval '24 hours' then
    omitted:=array_append(omitted,part.scope_team);
   else
    page:=public.outreach_board(part.start_day,part.end_day,part.person,'print',part.id,null);
    joined:=joined||(page->'letters');
   end if;
  end loop;
  if jsonb_array_length(joined)=0 then raise exception '暂无可领取的已审批分组';end if;
  select jsonb_agg(v order by v->>'label',v->>'uid',v->>'stamp',v->>'mail') into joined from jsonb_array_elements(joined) v;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
   values(a.id,'outreach_board',item,'outreach_board_bundle',jsonb_build_object('quantity',jsonb_array_length(joined),'omitted',omitted),'按原审批分组合并领取');
  return jsonb_build_object('meta',(page->'meta')||jsonb_build_object('ref',item,'omitted',omitted),'letters',joined);
 end if;
 if operation='queue' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'batch',q.split_group,'by',p.full_name,'mine',q.applicant=a.id,
    'start',q.start_day,'end',q.end_day,'who',coalesce(s.full_name,'全部人员'),'team',q.scope_team,'count',q.quantity,
    'purpose',q.purpose,'stage',case when q.manager_id is null then '主管审批' when q.owner_id is null then '老板审批' else '可导出' end,
    'canReview',a.id<>q.applicant and ((q.manager_id is null and a.role='sales_manager' and private.outreach_covers_all(a.id,q.required_teams))
      or (q.manager_id is not null and q.owner_id is null and a.role='owner' and q.manager_id<>a.id))) order by q.requested desc)
   from private.outreach_print_requests q join public.profiles p on p.id=q.applicant left join public.profiles s on s.id=q.person
   where q.closed is null and q.requested>now()-interval '24 hours' and coalesce(q.approved>now()-interval '10 minutes',true)
   and (a.role='owner' or (a.role='sales_manager' and private.outreach_covers_all(a.id,q.required_teams)))), '[]'::jsonb);
 end if;
 if operation in ('approve','reject','cancel','print') then
  select * into j from private.outreach_print_requests where id=item for update;
  if not found or j.closed is not null or j.requested<=now()-interval '24 hours' or j.approved<=now()-interval '10 minutes'
   then raise exception '申请不存在、已关闭或已过期';end if;
  start_day:=j.start_day;end_day:=j.end_day;person:=j.person;req:=j.id;
 end if;
 if start_day is null or end_day is null or end_day>today or end_day-start_day not between 0 and 365
  then raise exception '日期须在今天及以前，单次最多 366 天';end if;
 if operation in ('approve','reject','request') and coalesce(length(note),0) not between 8 and 300
  then raise exception '请填写 8 至 300 字原因';end if;
 if operation in ('approve','reject') then
  if a.id=j.applicant or a.id=j.manager_id or j.owner_id is not null then raise exception '不可自审或重复审批';end if;
  if j.manager_id is null then
   if a.role<>'sales_manager' or not private.outreach_covers_all(a.id,j.required_teams) then raise exception '需本团队其他主管审批';end if;
   update private.outreach_print_requests set manager_id=a.id where id=req;
  else
   if a.role<>'owner' then raise exception '需其他老板审批';end if;
   if operation='approve' and not private.outreach_covers_all(j.manager_id,j.required_teams)
    then raise exception '主管权限已变化，请重新申请';end if;
   update private.outreach_print_requests set owner_id=a.id,approved=now() where id=req;
  end if;
  if operation='reject' then update private.outreach_print_requests set closed=now() where id=req;end if;
  result:='true';
 elsif operation='cancel' then
  if j.applicant<>a.id and a.role<>'owner' then raise exception '无权撤销';end if;
  update private.outreach_print_requests set closed=now() where id=req; result:='true';
 else
  if operation='print' and j.applicant<>a.id then raise exception '无权下载';end if;
  if person is not null and not exists(select from private.outreach_roster(a.id,historical) s where s.uid=person)
   then raise exception '人员不在权限范围内';end if;
  audit_stamp:=jsonb_build_object('ref',req,'actor',a.full_name,'at',now(),'start',start_day,'end',end_day,'person',person);
  if operation in ('read','xlsx') then
   with daily as (
    select uid,(stamp_time at time zone 'Asia/Shanghai')::date as day,
     count(*) as sent,count(*) filter(where sales_sender) as sales_sent,count(*) filter(where channel='CRM 定时') as scheduled,
     count(*) filter(where channel='CRM 即时') as instant,count(*) filter(where channel='仅邮箱同步') as synced,
     count(*) filter(where basis='内容识别') as inferred,count(opens) as tracked,
     count(*) filter(where opens>0) as opened,sum(opens) as opens,
     count(clicks) as linked,count(*) filter(where clicks>0) as clicked,sum(clicks) as clicks
    from (select b.*,b.stamp as stamp_time from private.outreach_rows(a.id,start_day,end_day,person,historical) b) x
    group by 1,2
   )
   select jsonb_build_object('meta',audit_stamp,'role',a.role,'period_senders',historical,'people',(select coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object('inactive',not p.active) order by s.label,s.uid),'[]')
    from private.outreach_roster(a.id,historical) s join public.profiles p on p.id=s.uid
    where (operation='read' or person is null or s.uid=person)
      and (not historical or exists(select from daily d where d.uid=s.uid))),
    'daily',coalesce((select jsonb_agg(d order by d.day,d.uid) from daily d),'[]')) into result;
   if operation='read' then return result;end if;
   note:='按筛选范围导出开发信汇总';
  elsif operation='letter' then
   if person is null then raise exception '请选择一名业务员';end if;
   select jsonb_build_object('id',b.mail,'name',b.label,'time',b.stamp,'subject',b.subject,'body',b.body,
    'basis',b.basis,'channel',b.channel,'sales_sender',b.sales_sender,'repeated',b.repeated,'opens',b.opens,'clicks',b.clicks) into result
   from private.outreach_rows(a.id,start_day,end_day,person,false) b
   order by b.stamp,b.mail offset (case when reason_text ~ '^[0-9]{1,7}$' then reason_text::int else 0 end) limit 1;
   if result is null then raise exception '找不到此邮件，请刷新看板';end if;
   req:=(result->>'id')::uuid;note:='查看开发信原文';
  else
   if operation='print' and (j.applicant<>a.id or j.approved is null
    or not exists(select from public.profiles p where p.id=j.manager_id and p.active and not p.is_test_data and p.data_environment='production' and not p.must_change_password and p.role='sales_manager' and private.outreach_covers_all(p.id,j.required_teams))
    or not exists(select from public.profiles p where p.id=j.owner_id and p.active and not p.is_test_data and p.data_environment='production' and not p.must_change_password and p.role='owner')
    or exists(select from public.risk_user_controls where user_id in (j.manager_id,j.owner_id) and
      (export_suspended or download_suspended or sensitive_reveal_suspended))) then raise exception '未通过双审批或权限已变化';end if;
   select count(*),array_agg(distinct b.group_name order by b.group_name),sum(octet_length(to_jsonb(b)::text)),
     encode(sha256(convert_to(string_agg(jsonb_build_array(b.uid,b.mail,b.label,b.group_name,b.stamp,b.subject,b.body,b.channel,b.basis,b.sales_sender,b.repeated)::text,'' order by b.mail),'UTF8')),'hex')
   ,case when operation='print' then jsonb_build_object('meta',audit_stamp,'letters',jsonb_agg(b order by b.label,b.uid,b.stamp,b.mail)) end
   into qty,teams,total_bytes,sig,result from private.outreach_rows(a.id,start_day,end_day,person,false) b
   where j.split_group is null or b.group_name=any(j.required_teams);
   if qty=0 or qty>500 or total_bytes>12000000 then raise exception '原文为空或过多，请缩小到 500 封和 12 MB 内';end if;
   if exists(select from unnest(teams) t(team) where nullif(trim(team),'') is null)
    then raise exception '存在未配置部门的人员，请先核对部门';end if;
   if operation='request' then
    if not exists(select from public.profiles reviewer where reviewer.id<>a.id and reviewer.active
      and reviewer.role='sales_manager' and not reviewer.is_test_data and not reviewer.must_change_password
      and reviewer.data_environment='production' and private.outreach_covers_all(reviewer.id,teams))
     then batch_id:=req;end if;
    if not exists(select from public.profiles reviewer where reviewer.id<>a.id and reviewer.active
      and reviewer.role='owner' and not reviewer.is_test_data and not reviewer.must_change_password
      and reviewer.data_environment='production')
     then raise exception '缺少可审批的其他老板，请联系管理员';end if;
    if batch_id is null then
    insert into private.outreach_print_requests(id,applicant,start_day,end_day,person,scope_team,required_teams,purpose,digest,quantity)
     values(req,a.id,start_day,end_day,person,array_to_string(teams,'、'),teams,note,sig,qty);
    else
     -- Only split by an actual team in this request. Never skip an unapprovable team.
     for part in select b.group_name team,count(*) n,
       encode(sha256(convert_to(string_agg(jsonb_build_array(b.uid,b.mail,b.label,b.group_name,b.stamp,b.subject,b.body,b.channel,b.basis,b.sales_sender,b.repeated)::text,'' order by b.mail),'UTF8')),'hex') digest
       from private.outreach_rows(a.id,start_day,end_day,person,false) b group by b.group_name loop
      if not exists(select from public.profiles r where r.id<>a.id and r.active and r.role='sales_manager'
       and not r.is_test_data and not r.must_change_password and r.data_environment='production'
       and private.outreach_covers_all(r.id,array[part.team]))
       then raise exception '缺少有权审批的主管，请核对团队授权或缩小范围';end if;
      insert into private.outreach_print_requests(id,applicant,start_day,end_day,person,scope_team,required_teams,purpose,digest,quantity,split_group)
       values(gen_random_uuid(),a.id,start_day,end_day,person,part.team,array[part.team],note,part.digest,part.n,batch_id);
     end loop;
    end if;
    result:=to_jsonb(req);
   else
    if j.digest is distinct from sig or j.required_teams is distinct from teams then raise exception '原文或范围有变化，请重新申请';end if;
    update private.outreach_print_requests set closed=now() where id=req;

   end if;
  end if;
 end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
 values(a.id,'outreach_board',req,'outreach_board_'||operation,jsonb_build_object('start',start_day,'end',end_day,
 'person',person,'quantity',qty,'period_senders',historical),coalesce(nullif(note,''),'开发信统计与复盘'));
 return result;
end $$;
revoke all on function public.outreach_board(date,date,uuid,text,uuid,text) from public,anon,service_role;
grant execute on function public.outreach_board(date,date,uuid,text,uuid,text) to authenticated,crm_marketing_readonly;
commit;
