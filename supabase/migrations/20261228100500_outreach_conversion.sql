begin;
set local lock_timeout='4s';
create function private.outreach_response(box uuid,mid text,addr text,stamp timestamptz,cutoff timestamptz)
returns table(replied boolean,bounced boolean,failure text) language sql stable set search_path='' as $$
   select bool_or(substring(lower(x.sender_email) from '[a-z0-9._%+-]+@[a-z0-9.-]+')=addr
     and coalesce(x.subject,'') !~* '(automatic reply|auto[ -]?reply|out of (the )?office|respuesta autom[aá]tica|fuera de la oficina|r[eé]ponse automatique|resposta autom[aá]tica|自动回复|退信|undeliver|delivery status notification)'
     and x.sender_email !~* '(mailer-daemon|postmaster|no-?reply)@'
     and lower(coalesce(x.raw_headers->>'auto-submitted',x.raw_headers->>'Auto-Submitted','')) in ('','no')
     and nullif(trim(x.body_text),'') is not null) replied,
    bool_or(x.sender_email ~* '(mailer-daemon|postmaster)@' and x.subject ~* '(undeliver|failed|failure|退信|未送达|no entregado)') bounced,
    min(case when x.sender_email ~* '(mailer-daemon|postmaster)@' and x.subject ~* '(undeliver|failed|failure|退信|未送达|no entregado)'
      and substring(lower(x.body_text) from '(?n)^final-recipient:[ \t]*rfc822;[ \t]*([^ \t\r\n]+)')=addr
      and regexp_count(lower(x.body_text),'^final-recipient:',1,'n')=1
      and x.body_text ~* '(?n)^Action:[ \t]*failed[ \t\r]*$'
      then substring(lower(x.body_text) from '(?n)^status:[ \t]*(5\.[0-9]{1,3}\.[0-9]{1,3})[ \t\r]*$') end) failure
    from public.email_messages x where x.mailbox_connection_id=box and x.direction='inbound'
     and x.received_at>=stamp and x.received_at<=cutoff and btrim(x.in_reply_to,' <>')=mid
$$;
revoke all on function private.outreach_response(uuid,text,text,timestamptz,timestamptz) from public,anon,authenticated,service_role,crm_marketing_readonly;

-- Restrict per-letter verification to the very same approved reading scope and position.
create function public.outreach_letter_result(start_day date,end_day date,person uuid,position_in_list integer,letter_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb; result jsonb;
begin
 if position_in_list is null or position_in_list not between 0 and 9999999 or letter_id is null then raise exception '请重新打开原文';end if;
 item:=public.outreach_board(start_day,end_day,person,'letter',null,position_in_list::text);
 if (item->>'id')::uuid is distinct from letter_id then raise exception '原文顺序已变化';end if;
 select jsonb_build_object('reply',coalesce(r.replied,false),'bounce',coalesce(r.bounced,false),'failure',r.failure,
  'matchable',cardinality(m.recipient_emails)=1 and nullif(trim(m.message_id,' <>'),'') is not null)
 into result from public.email_messages m cross join lateral private.outreach_response(m.mailbox_connection_id,
  nullif(trim(m.message_id,' <>'),''),case when cardinality(m.recipient_emails)=1 then substring(lower(m.recipient_emails[1]) from '[a-z0-9._%+-]+@[a-z0-9.-]+') end,
  coalesce(m.sent_at,m.received_at),now()) r where m.id=letter_id;
 return result;
end $$;
revoke all on function public.outreach_letter_result(date,date,uuid,integer,uuid) from public,anon,authenticated,service_role,crm_marketing_readonly;
grant execute on function public.outreach_letter_result(date,date,uuid,integer,uuid) to authenticated;

-- Reuse the board's role, account, risk, date and staff gates. No new table grants.
create function public.outreach_conversion(start_day date,end_day date,person uuid default null,
 historical boolean default false,dimension text default 'staff',operation text default 'read')
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='20s' as $$
declare actor uuid:=auth.uid(); base jsonb; result jsonb; is_market boolean; cutoff timestamptz:=now();
begin
 if operation is null or operation not in ('read','xlsx') or dimension is null or
 dimension not in ('staff','country','product','language','source','channel','mailbox','template') or historical is null
 then raise exception '请核对转化统计选项';end if;
 base:=public.outreach_board(start_day,end_day,person,operation,null,case when historical then 'period-senders' else null end);
 is_market:=base->>'role'='marketing';
 if base->>'role' is null or coalesce((base->>'period_senders')::boolean,false)<>historical then raise exception '看板范围不一致';end if;
 with mail as materialized (
  select o.uid,o.label,o.mail,o.stamp,o.basis,o.channel,o.opens,o.clicks,o.sales_sender,m.mailbox_connection_id box,nullif(btrim(m.message_id,' <>'),'') mid,m.inquiry_id direct_id,
   case when cardinality(m.recipient_emails)=1 then
    substring(lower(m.recipient_emails[1]) from '[a-z0-9._%+-]+@[a-z0-9.-]+') end addr,
   case when dimension in ('product','language') then lower(left(concat_ws(' ',o.subject,o.body),8000)) end words,
   case when lower(btrim(m.sender_email))=lower(b.email) then b.email end box_address
  from private.outreach_rows(actor,start_day,end_day,person,historical) o
  join public.email_messages m on m.id=o.mail
  join public.mailbox_connections b on b.id=m.mailbox_connection_id and b.user_id=o.uid
 ), first_touch as materialized (
  select pb.user_id uid,substring(lower(raw) from '[a-z0-9._%+-]+@[a-z0-9.-]+') addr,min(coalesce(prev.sent_at,prev.received_at)) first_at
  from public.email_messages prev join public.mailbox_connections pb on pb.id=prev.mailbox_connection_id
  cross join lateral unnest(prev.recipient_emails) raw
  where pb.mailbox_kind='personal' and prev.direction='outbound' and pb.user_id in (select uid from mail)
    and coalesce(prev.sent_at,prev.received_at)<(end_day+1)::timestamp at time zone 'Asia/Shanghai'
    and (base->>'role'<>'sales_manager' or prev.inquiry_id is null or private.crm_manager_covers_inquiry(actor,prev.inquiry_id))
    and not exists(select from public.inquiries i where i.id=prev.inquiry_id and (i.is_test_data or i.data_environment<>'production'))
  group by 1,2
 ), signals as materialized (
  select m.*,eng.source_lead_id,eng.inquiry_id tracked_id,eng.has_cc,
   r.replied,r.bounced,r.failure,ev.template_key,
   m.stamp=f.first_at first_seen
  from mail m left join first_touch f on f.uid=m.uid and f.addr=m.addr
  left join lateral (
   select t.inquiry_id,t.source_lead_id,t.has_cc from public.mail_engagement t
    where t.sender=m.uid and t.connection_id=m.box and btrim(t.message_id,' <>')=m.mid
     and abs(extract(epoch from t.sent_at-m.stamp))<86400 and lower(trim(t.recipient))=m.addr
    order by t.sent_at,t.id limit 1
  ) eng on true
  left join lateral private.outreach_response(m.box,m.mid,m.addr,m.stamp,cutoff) r on true
  left join lateral (
   select l.after_data->>'template_id' template_key from public.audit_logs l
   where dimension='template' and l.actor_id=m.uid and l.action in ('outreach_email_sent','mailbox_message_sent','mailbox_scheduled_message_sent')
    and btrim(l.after_data->>'message_id',' <>')=m.mid and abs(extract(epoch from l.created_at-m.stamp))<86400
    and (l.after_data->>'template_id') ~ '^[A-Za-z0-9_-]{1,70}$' order by l.created_at limit 1
  ) ev on true
 ), resolved as (
  select m.*,l.id lead,l.converted_at,l.inquiry_id converted_id,l.country lead_country,l.source lead_source
  from signals m
  left join lateral (
   select v.* from (
    select x.id,x.inquiry_id,x.converted_at,x.country,x.source,count(*) over() n
    from private.sales_leads x where x.sales_id=m.uid and x.recorded_at<=m.stamp and lower(trim(x.email))=m.addr
     and (m.source_lead_id is null or x.id=m.source_lead_id)
   ) v where n=1 and (v.inquiry_id is null or exists(select from public.inquiries check_i
    where check_i.id=v.inquiry_id and check_i.owner_id=m.uid and not check_i.is_test_data and check_i.data_environment='production'
    and (base->>'role'<>'sales_manager' or private.crm_manager_covers_inquiry(actor,check_i.id))))
    and (coalesce(m.direct_id,m.tracked_id) is null or v.inquiry_id=coalesce(m.direct_id,m.tracked_id))
  ) l on true
 ), linked as (
  select m.*,i.id project,i.target_country,i.product_category,i.source::text origin,
   case when m.converted_id=i.id and m.converted_at between m.stamp and cutoff then m.converted_at end converted,
   i.status::text='won' and i.won_at between m.stamp and cutoff won,i.won_amount amount,i.won_currency currency,
   exists(select from public.quotation_versions q where q.inquiry_id=i.id and q.status='sent' and q.sent_at between m.stamp and cutoff) quoted,
   exists(select from public.sample_shipments sh where sh.inquiry_id=i.id and sh.shipped_at between m.stamp and cutoff) sampled
  from resolved m left join public.inquiries i on i.id=coalesce(m.direct_id,m.tracked_id,m.converted_id)
   and (m.direct_id is null or m.tracked_id is null or m.direct_id=m.tracked_id)
   and i.owner_id=m.uid and not i.is_test_data and i.data_environment='production'
   and i.archived_at is null and i.merged_into_id is null and not i.excluded_from_dashboard
   and (base->>'role'<>'sales_manager' or private.crm_manager_covers_inquiry(actor,i.id))
 ), countries as materialized (
  select alias,min(name) country_label from private.email_need_countries() where dimension='country'
   group by alias having count(distinct code)=1
 ), tagged as materialized (
  select x.*, row_number() over(partition by project order by stamp,mail)=1 and project is not null first_project,
   case dimension
    when 'staff' then uid::text
    when 'country' then coalesce(c.country_label,'未核实')
    when 'source' then coalesce(('{"email":"邮箱","whatsapp":"WhatsApp","social_media":"社媒","website":"官网","linkedin":"LinkedIn","exhibition":"展会","google_ads":"Google 广告","meta_ads":"Meta 广告","outbound":"自主开发","organic_search":"自然搜索","customer_referral":"客户转介绍","dealer_referral":"经销商转介绍","internal_referral":"团队转介绍","phone":"电话","wechat":"微信","offline_visit":"拜访","feishu":"飞书","other":"其他"}'::jsonb)->>coalesce(lead_source,origin),'其他或未知')
    when 'product' then case
     when lower(concat_ws(' ',product_category,words)) ~ '(smart[ _-]?lock|智能锁|cerradur[a-z]* inteligente|serrure connect|fechadura inteligente)' then '智能锁'
     when lower(concat_ws(' ',product_category,words)) ~ '(fire[ _-]?(rated )?door|防火门|cortafuego|coupe.feu|corta.fogo)' then '防火门'
     when lower(concat_ws(' ',product_category,words)) ~ '(steel[ _-]?door|security[ _-]?door|防盗门|puerta de seguridad|porte blind)' then '钢质 / 防盗门'
     when words ~ '(locks?|cerraduras?|serrures?|fechaduras?|门锁)' then '其他锁具'
     when words ~ '(doors?|puertas?|portes?|portas?|门)' then '其他门类' else '未识别' end
    when 'language' then case
     when words ~ '(hola|estimad[oa]|puertas?|cerraduras?|cotizaci[oó]n|gracias|¿)' then '西班牙语'
     when words ~ '(bonjour|cordialement|serrures?|merci|portes? de)' then '法语'
     when words ~ '(olá|prezad[oa]|obrigad[oa]|fechaduras?|portas? de)' then '葡萄牙语'
     when words ~ '[一-龥]{3}' then '中文' when words ~ '[ء-ي]{3}' then '阿拉伯语'
     when words ~ '[а-я]{3}' then '俄语' when words ~ '\m(hello|dear|the|our|your|doors?|locks?)\M' then '英语' else '未识别' end
    when 'channel' then channel
    when 'mailbox' then case when sales_sender then 'Sales 邮箱' when lower(box_address) like '%@wonlyglobal.com' then '主邮箱' else '其他或未知' end
    when 'template' then case when template_key is null then '未记录' else '模板 '||left(md5(template_key),10) end
   end bucket
  from linked x left join countries c on c.alias=lower(trim(coalesce(nullif(trim(x.target_country),''),x.lead_country)))
 ), stats as (
  select bucket,grouping(bucket) overall,count(*) sent,count(distinct addr) contacts,count(*) filter(where addr is null) multi,
   count(opens) tracked,count(*) filter(where opens>0) opened,count(clicks) linked,count(*) filter(where clicks>0) clicked,
   count(distinct addr) filter(where first_seen) first_contacts,count(*) filter(where mid is not null and addr is not null) matchable,
   count(*) filter(where mid is not null) identifiable,count(*) filter(where project is not null and (direct_id is not null or tracked_id is not null)) explicit_links,
   count(*) filter(where project is not null and direct_id is null and tracked_id is null) lead_links,
   count(*) filter(where replied) replies,count(distinct addr) filter(where replied) responders,
   count(*) filter(where bounced) bounces,count(failure) failed,count(*) filter(where failure like '5.1.%') bad_address,
   count(*) filter(where failure like '5.7.%') rejected,count(distinct lead) leads,count(*) filter(where first_project) projects,
   count(*) filter(where first_project and converted is not null) converted,
   count(*) filter(where first_project and quoted) quoted,count(*) filter(where first_project and sampled) sampled,
   count(*) filter(where first_project and won) won,count(*) filter(where project is null) unlinked,
   count(*) filter(where inferred_rule) inferred
  from (select t.*,basis='内容识别' inferred_rule from tagged t) z
  group by grouping sets ((bucket),())
 ), amounts as (
  select bucket,grouping(bucket) overall,upper(trim(currency)) currency,sum(amount) amount
  from tagged where not is_market and first_project and won and amount>0 and currency ~* '^[a-z]{3}$'
  group by grouping sets ((bucket,upper(trim(currency))),(upper(trim(currency))))
 ), totals as (
  select s.*,case when dimension='staff' then (select label from tagged t where t.bucket=s.bucket limit 1) else s.bucket end label,
   case when is_market then null else (select jsonb_object_agg(a.currency,a.amount) from amounts a where a.overall=s.overall and a.bucket is not distinct from s.bucket) end revenue
  from stats s
 )
 select jsonb_build_object('totals',(select to_jsonb(t) from totals t where overall=1),
  'rows',coalesce((select jsonb_agg(t order by sent desc,label,bucket) from totals t where overall=0),'[]'),
  'at',cutoff,'dimension',dimension,'ref',base->'meta'->'ref','actor',base->'meta'->'actor','person_name',(select p->>'label' from jsonb_array_elements(base->'people') p where p->>'uid'=person::text),'role',base->>'role') into result;
 if (result->'totals'->>'sent')::int is distinct from
   (select coalesce(sum((d->>'sent')::int),0) from jsonb_array_elements(base->'daily') d) then raise exception '统计范围发生变化，请刷新';end if;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
 values(actor,'outreach_board',(base->'meta'->>'ref')::uuid,'outreach_conversion_'||operation,
  jsonb_build_object('start',start_day,'end',end_day,'person',person,'historical',historical,'dimension',dimension),'开发信转化汇总');
 return result;
end $$;
revoke all on function public.outreach_conversion(date,date,uuid,boolean,text,text) from public,anon,authenticated,service_role,crm_marketing_readonly;
grant execute on function public.outreach_conversion(date,date,uuid,boolean,text,text) to authenticated,crm_marketing_readonly;
commit;
