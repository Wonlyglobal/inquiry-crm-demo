-- Snapshot only the structured acquisition channel and a fixed Instagram classification.
do $pipeline_source$
declare
  definition text := pg_get_functiondef('private.capture_pipeline_feishu()'::regprocedure);
  anchor text := $anchor$'raw_product',left(coalesce(base->>'product_category',''),200)$anchor$;
  source_projection text := $projection$
    'source_channel',case
      when coalesce(nullif(base->>'origin_channel',''),base->>'source') = 'social_media'
        and lower(ltrim(coalesce(base->>'source_detail',''))) ~ '^instagram[[:space:]]*(私信|dm([[:space:]]|$))'
        then 'instagram_dm'
      when kind='intake' and target is null then 'email'
      when coalesce(nullif(base->>'origin_channel',''),base->>'source') in (
        'email','website','whatsapp','wechat','phone','social_media','exhibition','offline_visit',
        'dealer_referral','customer_referral','internal_referral','referral','outbound','linkedin',
        'organic_search','google_ads','meta_ads','manual','other'
      ) then coalesce(nullif(base->>'origin_channel',''),base->>'source')
    end,
$projection$;
begin
  if length(definition)-length(replace(definition,anchor,'')) <> length(anchor)
     or position('''source_channel''' in definition)>0 then
    raise exception 'Unexpected pipeline event projection';
  end if;
  execute replace(definition,anchor,source_projection||anchor);
end $pipeline_source$;
