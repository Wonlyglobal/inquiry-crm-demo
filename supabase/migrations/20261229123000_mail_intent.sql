begin;
-- No backfill. Only mail from the sync worker's shared inbox path is eligible.
alter table public.email_intake add column auto_intent jsonb;
alter table public.email_intake drop constraint email_intake_triage_label_check;
alter table public.email_intake add constraint email_intake_triage_label_check
  check (triage_label in ('real','warmup','classified'));

create function private.shared_mail_intent(sender text, subject text, body text, thread_reply boolean, automatic boolean)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  fresh text := lower(left(coalesce(body,''),12000));
  msg text;
  label text;
  reason text;
  product text := '\m(doors?|locks?|locksets?|deadbolts?|puertas?|cerraduras?|portas?|fechaduras?|portes?|serrures?|türen?|schlösser|двери|дверей|замки|замков|أبواب|ابواب|أقفال|اقفال)\M|防盗门|防火门|钢门|钢质门|入户门|车库门|门锁|智能锁|锁具|木门|铝合金门';
  buying text := '\m(solicito|solicitamos|necesito|necesitamos|queremos|pueden enviar|por favor|quisiera|comprar|cotizar|gostaria|preciso|envie|veuillez|je souhaite|nous souhaitons|bitte|прошу|нужно|يرجى|أريد|نريد).{0,65}(cotización|cotizacion|presupuesto|precios?|comprar|adquirir|[0-9]+|orçamento|preços?|devis|prix|angebot|preis|цену|цены|купить|عرض سعر|شراء)\M|请.{0,12}(报价|报个价|价格)|求购|需要采购|计划采购|想购买|批量采购|询价';
  english text := '\m((please|kindly|could you|can you|would you|pls).{0,50}(quote|quotation|prices?|pricing|proforma|offer for)|request for (a )?(quote|quotation)|what (is|are) (your |the )?(price|prices|cost)|rfq|how much (for|is|are)|((i|we) (are |am )?(need|require|want|would like|looking for|plan to)).{0,36}(buy|purchase|order|import|quote|quotation|prices?|pricing|[0-9]+))\M';
begin
  -- Only the current message can supply purchasing evidence. Subject can veto it.
  fresh:=regexp_replace(fresh,E'(?w)^[ \\t]*(>|-{2,}[ ]*(original|forwarded)|on .{0,150} wrote:|from:|发件人[：:]|el .{0,140} escribió:|--[ ]*$|best regards|kind regards|regards,|saludos,).*','');
  fresh:=regexp_replace(fresh,'[[:space:]]+',' ','g');
  msg:=lower(left(coalesce(subject,''),500))||' '||fresh;
  if lower(coalesce(sender,'')) ~ '(^|@|\.)(example\.(org|net|com)|wonlyglobal\.com|wonly\.net|web3forms\.com|test|invalid)$'
     or msg ~ '\m(test|testing|qa|unsubscribe|remove me|stop emailing|not interested|do not contact|darme de baja|no me interesa)\M|测试|退订|拒收|取消订阅' then
    label:='测试或退订';reason:='内部、测试、表单服务或退订信号，保留原件';
  elsif automatic or lower(sender) ~ '^(no-?reply|mailer-daemon|postmaster)@'
     or msg ~ 'out of (the )?office|auto(matic)?[ -]?reply|delivery (failure|status)|undeliver|自动回复|退信|fuera de la oficina' then
    label:='系统通知';reason:='自动发送、退信或休假回复';
  elsif msg ~ 'reset (your )?password|verify your account|bank details|urgent transfer|wire transfer|bitcoin|验证码|更改收款|修改银行' then
    label:='风险提示';reason:='含账户或付款变更信号';
  elsif msg ~ 'warranty|repair|defect|broken|damaged|replacement part|tracking number|order status|售后|维修|损坏|garantía|reclamación' then
    label:='售后服务';reason:='保修、维修或已购订单';
  elsif thread_reply or lower(coalesce(subject,'')) ~ '^\s*(re|fw|fwd|aw|rv|回复|转发)[：:]' then
    label:='往来跟进';reason:='回复或转发，不重复建档';
  elsif msg ~ '\mwe (are (a |an )?(leading )?(manufacturer|supplier|factory)|manufacture|supply|offer|export|produce|sell)|\mour (factory|price list|catalog|products|quotation|offer)|attached .{0,25}(quote|quotation|prices?|proposal)|find (our|attached)|we can (provide|offer|supply)|contact us|special offer|freight|for your (inquiry|enquiry)|somos fabricantes|ofrecemos|nuestro catálogo|招聘|求职|我司生产|厂家直销|货代' then
    label:='供应推广';reason:='供应商、推广或非采购业务';
  elsif msg ~ '\m(not|never|without|no longer|don.t|do not|no quiero|no necesitamos|no solicito)\M|不需|不要|无需|不想|取消订单' then
    label:='其他来信';reason:='存在否定或取消表达';
  elsif msg ~ 'send (me |us )?your (company )?(profile|brochure|catalog(ue)?)[ .]*$' and fresh !~ '(price|quote|quotation|pricing|采购|报价)' then
    label:='产品咨询';reason:='仅请求产品资料';
  elsif fresh ~ product and (fresh ~ english or fresh ~ buying)
    and exists(select from regexp_split_to_table(fresh,'[.!?。！？;；]') s
      where s ~ product and (s ~ english or s ~ buying)) then
    label:='明确采购';reason:='新正文同句出现门锁产品及询价或采购请求';
  elsif msg ~ 'dealer|distribut|reseller|wholesal|代理|经销|批发|mayorista' then
    label:='渠道合作';reason:='询问经销或合作条件';
  elsif msg ~ product or msg ~ 'catalog|brochure|sample|muestra|catálogo|画册|样品|目录' then
    label:='产品咨询';reason:='产品、资料或样品兴趣，采购证据不足';
  else
    label:='其他来信';reason:='未发现明确采购请求';
  end if;
  return jsonb_build_object('version',1,'label',label,'reason',reason);
end $$;
revoke all on function private.shared_mail_intent(text,text,text,boolean,boolean) from public,anon,authenticated,service_role;

create function private.screen_shared_mail() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  decision jsonb; fields jsonb; company uuid; contact uuid; lead uuid;
  sender text := lower(btrim(new.sender_email));
  title_text text := coalesce(nullif(btrim(new.subject),''),'来自客户邮件的询盘');
  received timestamptz := coalesce(new.received_at,now());
  hold text;
begin
  if auth.role() is distinct from 'service_role'
     or new.processing_status is distinct from 'pending_review' or new.trashed_at is not null
     or new.inquiry_id is not null or new.triage_label is not null or new.triaged_by is not null
     or new.parsed_data->>'detected_source' is distinct from 'email'
     or new.parsed_data->>'mailbox_folder' is distinct from 'INBOX'
     or new.parsed_data ?| array['triage_reason','submission_id','receipt_proof']
     or lower(new.recipient_email) is distinct from 'inquiry@wonlyglobal.com'
     or not exists(select from public.mailbox_connections b where b.id::text=new.parsed_data->>'mailbox_id'
          and lower(b.email)=lower(new.recipient_email) and b.mailbox_kind='shared_inquiry'
          and b.created_by=new.created_by and b.status='connected' and b.sync_enabled)
  then return new; end if;

  decision:=private.shared_mail_intent(sender,new.subject,new.body_text,
    new.parsed_data->>'reply' is distinct from 'false',new.parsed_data->>'automated' is distinct from 'false');
  if decision->>'label'='明确采购' then
    perform pg_advisory_xact_lock(hashtextextended(sender,0));
    if coalesce(sender,'') !~ '^[^@[:space:]<>]+@[^@[:space:]<>]+\.[[:alpha:]]{2,}$'
       or nullif(trim(new.message_id),'') is null or new.parsed_data->>'fresh_delivery' is distinct from 'true'
       or received not between now()-interval '48 hours' and now()+interval '10 minutes' then
      hold:='缺少可靠的来件身份或属于历史补同步';
    elsif exists(select from public.email_intake e where e.id<>new.id and
        (e.message_id=new.message_id or (lower(e.sender_email)=sender and
          e.received_at >= received-interval '7 days' and btrim(e.body_text)=btrim(new.body_text)))) then
      hold:='疑似重复邮件，保留原件';
    else
      begin
        select c.id,c.company_id into strict contact,company from public.contacts c where lower(c.email)=sender;
        if company is null or exists(select from public.inquiries i where i.company_id=company
             and i.archived_at is null and i.merged_into_id is null and (i.owner_id is not null or i.validity in ('valid','pending'))) then
          hold:='已有客户归属或在跟询盘，未自动关联';
        end if;
      exception
        when no_data_found then contact:=null;company:=null;
        when too_many_rows then hold:='对应多位联系人，未自动关联';
      end;
    end if;
    if hold is null then
      begin
        if company is null then
          insert into public.companies(name,domain,created_by)
            values('待核实邮件客户',null,new.created_by) returning id into company;
          insert into public.contacts(company_id,full_name,email,created_by)
            values(company,nullif(btrim(new.sender_name),''),sender,new.created_by) returning id into contact;
        end if;
        fields:=private.parse_email_needs(title_text,new.body_text)->'fields';
        insert into public.inquiries(company_id,contact_id,title,source,original_message,status,validity,
           product_category,target_country,quantity,demand_summary,created_by,updated_by,created_at,first_contact_due_at,last_change_reason)
          values(company,contact,title_text,'email',new.body_text,'pending_assignment','pending',
           fields->>'product_category',fields->>'target_country',fields->>'quantity',fields->>'demand_summary',
           new.created_by,new.created_by,received,received+interval '10 minutes','公共邮箱自动分拣，采购需求待确认有效性')
          returning id into lead;
      exception when others then
        lead:=null; hold:='自动建档异常，原件已保留';
        raise warning 'Shared mail creation failed % (%)',new.id,sqlstate;
      end;
    end if;
  end if;
  decision:=decision||jsonb_strip_nulls(jsonb_build_object('hold',hold,'converted',lead is not null));
  update public.email_intake set auto_intent=decision,triaged_at=clock_timestamp(),
    triage_label=case when lead is null then 'classified' else 'real' end,
    processing_status=case when lead is null then new.processing_status else 'converted' end,
    inquiry_id=lead,updated_at=clock_timestamp() where id=new.id;
  insert into public.audit_logs(actor_id,entity_type,entity_id,action,before_data,after_data,reason)
    values(null,'email_intake',new.id,case when lead is null then 'auto_classify_mail' else 'auto_screen_mail' end,
      jsonb_build_object('processing_status',new.processing_status),
      decision||jsonb_build_object('inquiry_id',lead,'mechanism','shared_inbox_v1'),
      coalesce(hold,decision->>'reason'));
  return new;
exception when others then
  -- Roll back all derived writes, leaving the original in the old inbox path.
  raise warning 'Shared mail screening failed % (%)',new.id,sqlstate;
  return new;
end $$;
revoke all on function private.screen_shared_mail() from public,anon,authenticated,service_role;
create trigger screen_shared_mail after insert on public.email_intake for each row
when (new.parsed_data->>'intent_route'='shared_inbox_v1') execute function private.screen_shared_mail();

create or replace function public.get_dashboard_inquiry_origins(target_ids uuid[])
returns table(id uuid, origin text)
language sql stable security definer set search_path=''
as $$
 with visible as materialized (
   -- Existing active-account, team/owner, production and 200-ID checks.
   select o.id,o.origin from public.get_inquiry_channel_origins(target_ids) o
 )
 select v.id,case
   when v.origin <> 'official' then v.origin
   when i.validity is null or i.validity not in ('valid','pending') then 'intake'
   -- Explicitly registered / reviewed by operations, including social inquiries.
   when exists(select from private.official_social_corrections c
     where c.inquiry_id=v.id and c.revoked_at is null) then 'official'
   when exists(select from public.email_intake e join public.audit_logs a
     on a.entity_type='email_intake' and a.entity_id=e.id and a.actor_id is null
     and a.action='auto_screen_mail' and a.after_data->>'inquiry_id'=v.id::text
     and a.after_data->>'mechanism'='shared_inbox_v1' and a.after_data->>'label'='明确采购'
     where e.inquiry_id=v.id and e.trashed_at is null and e.triage_label='real'
       and e.auto_intent->>'converted'='true' and e.triaged_at is not null
       and e.processing_status in ('converted','researching','researched','registered','forwarded')) then 'official'
   -- A link, auto-forward or "real" flag alone is not a conversion.
   when exists(select from public.email_intake e join public.audit_logs a
     on a.entity_type='email_intake' and a.entity_id=e.id
     and a.action='convert_email_to_inquiry' and a.actor_id is not null
     and a.after_data->>'inquiry_id'=v.id::text
     where e.inquiry_id=v.id and e.trashed_at is null and e.triage_label='real'
       and e.triaged_by is not null and e.triaged_at is not null
       and e.processing_status in ('converted','researching','researched','registered','forwarded')) then 'official'
   -- Website forms can be screened directly via decide_inquiry_validity.
   when i.validity='valid' and exists(select from public.audit_logs a
     where a.entity_type='inquiry' and a.entity_id=v.id and a.action='update'
       and a.actor_id is not null and a.reason='确认询盘有效'
       and a.after_data->>'validity'='valid') then 'official'
   else 'intake' end
 from visible v join public.inquiries i on i.id=v.id
 where i.merged_into_id is null and i.archived_at is null and not i.excluded_from_dashboard
$$;
revoke all on function public.get_dashboard_inquiry_origins(uuid[]) from public,anon,service_role;
grant execute on function public.get_dashboard_inquiry_origins(uuid[]) to authenticated,crm_marketing_readonly;
commit;
