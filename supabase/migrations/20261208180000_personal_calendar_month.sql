-- Personal month projection. No task, ownership or reminder writes.
begin;
create function public.personal_calendar_month(target_month date, page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 actor public.profiles:=private.sales_lead_actor();
 starts_at timestamptz;
 ends_at timestamptz;
begin
 if actor.role<>'sales' then raise exception '仅业务员可查看本人跟进日历'; end if;
 if target_month is null or extract(day from target_month)<>1
    or target_month not between date '2000-01-01' and date '2100-12-01'
    or page_offset is null or page_offset not between 0 and 100000 or page_offset%100<>0
 then raise exception '月份或分页不正确'; end if;
 starts_at:=target_month::timestamp at time zone 'Asia/Shanghai';
 ends_at:=(target_month+interval '1 month') at time zone 'Asia/Shanghai';
 return (
  with lead_tasks as (
   select 'lead:'||l.id::text as sort_id,l.id as lead_id,l.inquiry_id,l.next_due_at as due_at,
     coalesce(nullif(l.company,''),nullif(l.contact,''),'客户线索') as title,
     l.next_action as action,l.next_done_at is not null as completed
   from private.sales_leads l
   where l.sales_id=actor.id and l.next_due_at>=starts_at and l.next_due_at<ends_at
     and (l.inquiry_id is null or exists (
      select 1 from public.inquiries i where i.id=l.inquiry_id and i.owner_id=actor.id
       and i.archived_at is null and i.merged_into_id is null and not i.is_test_data
       and i.data_environment='production'
     ))
  ), tasks as (
   select * from lead_tasks
   union all
   select 'inquiry:'||f.id::text,null::uuid,i.id,f.next_follow_up_at,
     coalesce(nullif(c.name,''),i.title,'客户跟进'),null::text,f.completed_at is not null
   from public.follow_ups f
   join public.inquiries i on i.id=f.inquiry_id
   left join public.companies c on c.id=i.company_id
   where i.owner_id=actor.id and f.author_id=actor.id and i.archived_at is null
     and i.merged_into_id is null and not i.is_test_data and i.data_environment='production'
     and f.next_follow_up_at>=starts_at and f.next_follow_up_at<ends_at
     and not exists(select 1 from lead_tasks l where l.inquiry_id=i.id and l.due_at=f.next_follow_up_at)
  ), page as (
   select * from tasks order by due_at,sort_id limit 100 offset page_offset
  )
  select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(page)-'sort_id' order by due_at,sort_id),'[]'::jsonb))
  from page
 );
end $$;
revoke all on function public.personal_calendar_month(date,integer) from public,anon,service_role;
grant execute on function public.personal_calendar_month(date,integer) to authenticated;
commit;
