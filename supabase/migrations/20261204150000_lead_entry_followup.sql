-- One manual entry transaction; delegate existing own-sales validation and immutable history.
create function public.record_sales_lead_with_activity(lead_row jsonb,note text default '',next_due_at timestamptz default null,customer_grade text default '')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare receipt jsonb; request_key uuid; clean_note text:=btrim(coalesce(note,''));
begin
 if jsonb_typeof(lead_row) is distinct from 'object' then raise exception '请填写一条客户线索';end if;
 request_key:=(lead_row->>'request_id')::uuid;
 if request_key is null then raise exception '缺少保存标识，请刷新后重试';end if;
 if clean_note<>'' and length(clean_note) not between 4 and 2000 then raise exception '跟进情况需4—2000字';end if;
 if next_due_at is not null and clean_note='' then raise exception '请填写当前跟进情况后安排下次跟进';end if;
 if customer_grade is null or customer_grade not in ('','A','B','C') then raise exception '客户等级不正确';end if;
 receipt:=public.record_sales_leads(jsonb_build_array(lead_row),'manual');
 if customer_grade<>'' then perform public.set_personal_lead_grade((receipt->0->>'id')::uuid,customer_grade);end if;
 if clean_note<>'' then
  perform public.record_personal_lead_activity((receipt->0->>'id')::uuid,request_key,clean_note,
   case when next_due_at is null then '' else '跟进客户' end,next_due_at,false);
 end if;
 return receipt;
end;$$;
revoke all on function public.record_sales_lead_with_activity(jsonb,text,timestamptz,text) from public,anon,service_role;
grant execute on function public.record_sales_lead_with_activity(jsonb,text,timestamptz,text) to authenticated;
notify pgrst,'reload schema';
