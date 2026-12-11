begin;
alter table public.sales_target_plan_items drop constraint sales_target_plan_items_metric_check;
alter table public.sales_target_plan_items add constraint sales_target_plan_items_metric_check
  check (metric in ('contract_count','customer_development','crm_collection','shipment_amount'));

-- New annual targets are personal. Preserve the historical policy while
-- using the existing CRM manager scope for new periods.
create function private.can_read_new_sales_target(target_person uuid, assignment_only boolean default false)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.profiles a join public.sales_target_people p on p.id=target_person
    where a.id=auth.uid() and a.active and a.data_environment='production'
      and not coalesce(a.is_test_data,false) and (
        a.role='owner'
        or (not assignment_only and p.profile_id=a.id)
        or (a.role='sales_manager' and private.crm_manager_covers_user(a.id,p.profile_id))
      )
  )
$$;
revoke all on function private.can_read_new_sales_target(uuid,boolean) from public,anon,service_role;
grant execute on function private.can_read_new_sales_target(uuid,boolean) to authenticated,crm_marketing_readonly;

create policy sales_target_plan_new_year_scope on public.sales_target_plan_items
  as restrictive for select to authenticated,crm_marketing_readonly using (
    target_year < 2027 or private.can_read_new_sales_target(person_id,false)
  );
create policy sales_target_plan_new_year_insert_scope on public.sales_target_plan_items
  as restrictive for insert to authenticated,crm_marketing_readonly with check (
    target_year < 2027 or private.can_read_new_sales_target(person_id,true)
  );
commit;
