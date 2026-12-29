begin;
set local lock_timeout='4s';
-- Fixed, one-row-per-active-account export. Never accept caller-supplied role or staff IDs.
create function public.export_mail_connection_report() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 a public.profiles; snapshot jsonb; ref uuid:=gen_random_uuid(); stamp timestamptz:=clock_timestamp();
begin
 select * into a from public.profiles where id=auth.uid() and active and role in ('owner','marketing')
   and not must_change_password and not is_test_data and data_environment='production' for share;
 if a.id is null or coalesce(auth.jwt()->>'role','') not in ('authenticated','crm_marketing_readonly')
   or (a.role<>'marketing' and (auth.jwt()->>'role'='crm_marketing_readonly'
       or coalesce(auth.jwt()->'app_metadata'->>'crm_read_only','false')<>'false'))
   or coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')<>'false'
 then raise exception '当前账号无权导出邮箱连接情况';end if;
 perform 1 from public.risk_user_controls where user_id=a.id for share;
 if exists(select from public.risk_user_controls where user_id=a.id and
   (download_suspended or export_suspended or sensitive_reveal_suspended))
 then raise exception '当前账号已暂停导出';end if;
 perform pg_advisory_xact_lock(hashtext('outreach-board:'||a.id::text));
 if (select count(*) from public.audit_logs where actor_id=a.id and entity_type='outreach_board'
       and created_at>now()-interval '1 minute')>=30 then raise exception '操作频繁，请稍后再试';end if;
 select coalesce(jsonb_agg(jsonb_build_object('name',s.full_name,'sales',b.sales,'main',b.main,
   'login',case when b.sales is null and b.main is null then s.email end)
   order by s.full_name,s.id),'[]'::jsonb) into snapshot
 from public.profiles s cross join lateral (
   select array_agg(distinct lower(trim(m.email)) order by lower(trim(m.email)))
            filter(where lower(trim(m.email)) like '%@sales.wonlyglobal.com') sales,
          array_agg(distinct lower(trim(m.email)) order by lower(trim(m.email)))
            filter(where lower(trim(m.email)) not like '%@sales.wonlyglobal.com') main
   from public.mailbox_connections m where m.user_id=s.id and m.mailbox_kind='personal'
     and m.status='connected' and nullif(trim(m.email),'') is not null
 ) b
 where s.role='sales' and s.active and not s.is_test_data and s.data_environment='production';
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason)
 values(a.id,'outreach_board',ref,'mail_connection_report_export',
   jsonb_build_object('quantity',jsonb_array_length(snapshot),'at',stamp,'format','png'),
   '内部核对在用销售账号的个人邮箱连接情况');
 return jsonb_build_object('at',stamp,'ref',ref,'rows',snapshot);
end $$;
revoke all on function public.export_mail_connection_report() from public,anon,service_role;
grant execute on function public.export_mail_connection_report() to authenticated,crm_marketing_readonly;
commit;
