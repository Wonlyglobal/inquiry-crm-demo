-- Store a display-only flag for self-owned WhatsApp opportunities.
-- The insert trigger runs before create_customer_opportunity writes its creation audit.
do $sales_development$
declare
  definition text := pg_get_functiondef('private.capture_pipeline_feishu()'::regprocedure);
  anchor text := $anchor$'source_channel',case$anchor$;
  projection text := $projection$
    'sales_developed_whatsapp',coalesce(
      kind='inquiry'
      and base->>'source'='whatsapp'
      and owner_id is not null
      and base->>'created_by'=owner_id::text
      and case when tg_op='INSERT'
        then actor_id=owner_id and base->>'last_change_reason'='业务员登记自有多渠道客户商机'
        else exists (
          select 1 from public.audit_logs a
          where a.entity_type='inquiry' and a.entity_id=target
            and a.action='multichannel_customer_opportunity_created'
            and a.actor_id=owner_id and a.reason='业务员登记自有客户并创建商机'
        ) end,
      false
    ),
$projection$;
begin
  if length(definition)-length(replace(definition,anchor,'')) <> length(anchor)
     or position('''sales_developed_whatsapp''' in definition)>0 then
    raise exception 'Unexpected Feishu event projection version';
  end if;
  execute replace(definition,anchor,projection||anchor);
end $sales_development$;
