begin;
create function public.search_crm_business_rag(query_text text,source_names text[])
returns table(source text,source_id uuid,excerpt text) language plpgsql security invoker set search_path='' as $$
begin
 if query_text is null or char_length(btrim(query_text)) not between 2 and 200 then raise exception 'Query must contain 2 to 200 characters';end if;
 if source_names is null or cardinality(source_names) not between 1 and 4 or array_ndims(source_names)<>1
 or array_position(source_names,null) is not null
 or not(source_names <@ array['companies','contacts','email_messages','follow_ups']) then raise exception 'Invalid source scope';end if;
 perform private.crm_rag_read_audit();
 return query select d.source,d.source_id,left(d.content,600)
 from private.crm_rag_documents d
 where d.source=any(source_names) and strpos(lower(d.content),lower(btrim(query_text)))>0
 order by d.indexed_at desc,d.source,d.source_id limit 10;
end $$;
revoke all on function public.search_crm_business_rag(text,text[]) from public,anon,service_role;
grant execute on function public.search_crm_business_rag(text,text[]) to authenticated;
notify pgrst,'reload schema';
commit;
