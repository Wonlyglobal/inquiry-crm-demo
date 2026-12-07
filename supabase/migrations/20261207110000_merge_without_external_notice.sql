-- Merge/restore retains immutable audit and existing CRM state, without external group messages.
-- No role, RLS, grant, approval or merge-state changes.
do $merge_notice$ declare definition text;begin
 definition:=pg_get_functiondef('private.capture_pipeline_feishu()'::regprocedure);
 if position('''app.central_forward_route''' in definition)=0 or position('''app.inquiry_merge_rpc''' in definition)>0 then raise exception 'Unexpected external notice trigger version';end if;
 definition:=replace(definition,$guard$current_setting('app.central_forward_route',true)='on'$guard$,$guard$(current_setting('app.central_forward_route',true)='on' or current_setting('app.inquiry_merge_rpc',true)='on')$guard$);
 execute definition;
end $merge_notice$;
