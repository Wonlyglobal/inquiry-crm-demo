-- Customer priority is an explicit sales choice, never inferred or used to expand visibility.
begin;
alter table private.sales_leads add column customer_grade text check (customer_grade in ('A','B','C'));
create or replace function private.personal_lead_json(l private.sales_leads) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('customer_grade',l.customer_grade,'id',l.id,'sales_id',l.sales_id,'company',l.company,'contact',l.contact,'country',l.country,'email',l.email,'phone',l.phone,'source',l.source,'demand',l.demand,'acquired_on',l.acquired_on,'recorded_at',l.recorded_at,'recorded_on',l.recorded_on,'method',l.method,'inquiry_id',l.inquiry_id,'converted_at',l.converted_at,'progress_note',l.progress_note,'progress_at',l.progress_at,'estimated_amount',case when l.inquiry_id is null then l.estimated_amount else i.estimated_amount end,'currency',case when l.inquiry_id is null then l.currency else i.currency end,'stage',i.status,'next_action',l.next_action,'next_due_at',l.next_due_at,'next_done_at',l.next_done_at,'activity_count',(select count(*) from private.sales_lead_events e where e.target_id=l.id and e.actor_id=l.sales_id and e.action='progress_updated'))
 from (select 1) x left join public.inquiries i on i.id=l.inquiry_id and i.owner_id=l.sales_id
$$;

create function public.set_personal_lead_grade(target_id uuid,grade_value text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.sales_lead_actor(); l private.sales_leads; previous text;
begin
 if a.role<>'sales' or grade_value is null or grade_value not in ('','A','B','C') then raise exception '客户等级不正确';end if;
 select * into l from private.sales_leads where id=target_id and sales_id=a.id for update;
 if l.id is null then raise exception '线索不存在或不属于本人';end if;
 previous:=l.customer_grade;
 if previous is distinct from nullif(grade_value,'') then
  update private.sales_leads set customer_grade=nullif(grade_value,'') where id=l.id;
  insert into private.sales_lead_events(actor_id,target_id,action,details) values(a.id,l.id,'grade_updated',jsonb_build_object('before',previous,'after',nullif(grade_value,'')));
 end if;
 return jsonb_build_object('id',l.id,'customer_grade',nullif(grade_value,''));
end;$$;
revoke all on function public.set_personal_lead_grade(uuid,text) from public,anon,service_role;
grant execute on function public.set_personal_lead_grade(uuid,text) to authenticated;
create function public.personal_sales_lead_grade_list(search_text text default '',lead_state text default 'pending',page_offset integer default 0,country_key text default '',sort_order text default 'recent',grade_key text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.profiles:=private.sales_lead_actor(); items jsonb; total integer; due integer; countries jsonb;
begin
 if a.role<>'sales' then raise exception '仅业务员可查看本人历史线索';end if;
 if grade_key is null or grade_key not in ('','A','B','C','ungraded') then raise exception '客户等级不正确';end if;
 if search_text is null or length(search_text)>300 or lead_state is null or lead_state not in('all','pending','converted','due') or page_offset is null or page_offset<0 or page_offset>100000 or page_offset%50<>0 or country_key is null or length(country_key)>400 or sort_order is null or sort_order not in('recent','country') then raise exception '筛选或分页参数不正确';end if;
 select count(*) into due from private.sales_leads l where l.sales_id=a.id and l.next_due_at<=clock_timestamp() and l.next_done_at is null;
 select coalesce(jsonb_agg(jsonb_build_object('country',country,'count',n) order by country),'[]') into countries from (select l.country,count(*) n from private.sales_leads l where l.sales_id=a.id group by l.country) x;
 with filtered as (select l.* from private.sales_leads l where l.sales_id=a.id and (grade_key='' or l.customer_grade=grade_key or grade_key='ungraded' and l.customer_grade is null) and (lead_state='all' or lead_state='pending' and l.inquiry_id is null or lead_state='converted' and l.inquiry_id is not null or lead_state='due' and l.next_due_at<=clock_timestamp() and l.next_done_at is null) and (country_key='' or private.sales_lead_country_key(l.country)=country_key) and (btrim(search_text)='' or strpos(lower(concat_ws(' ',l.company,l.contact,l.country,l.email,l.phone,l.demand)),lower(btrim(search_text)))>0)) select count(*) into total from filtered;
 select coalesce(jsonb_agg(doc order by n),'[]') into items from (
 select private.personal_lead_json(l) doc,row_number() over(order by case when sort_order='country' then left(private.sales_lead_country_key(l.country),2)='__' end asc,case when sort_order='country' then private.sales_lead_country_key(l.country) end asc,l.recorded_at desc,l.id desc) n
 from private.sales_leads l where l.sales_id=a.id and (grade_key='' or l.customer_grade=grade_key or grade_key='ungraded' and l.customer_grade is null) and (lead_state='all' or lead_state='pending' and l.inquiry_id is null or lead_state='converted' and l.inquiry_id is not null or lead_state='due' and l.next_due_at<=clock_timestamp() and l.next_done_at is null) and (country_key='' or private.sales_lead_country_key(l.country)=country_key) and (btrim(search_text)='' or strpos(lower(concat_ws(' ',l.company,l.contact,l.country,l.email,l.phone,l.demand)),lower(btrim(search_text)))>0)
 order by n limit 50 offset page_offset) x;
 insert into private.sales_lead_events(actor_id,target_id,action,details) values(a.id,a.id,'personal_list_read',jsonb_build_object('state',lead_state,'offset',page_offset,'total',total,'country',country_key,'sort',sort_order,'grade',grade_key));
 return jsonb_build_object('items',items,'total',total,'offset',page_offset,'limit',50,'due',due,'countries',countries,'as_of',clock_timestamp());
end $$;

revoke all on function public.personal_sales_lead_grade_list(text,text,integer,text,text,text) from public,anon,service_role;
grant execute on function public.personal_sales_lead_grade_list(text,text,integer,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
