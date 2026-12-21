begin;
set local lock_timeout='3s';
-- Isolate the audit table. Do not grant access to the general private schema.
create schema web_receipt_audit;
revoke all on schema web_receipt_audit from public,anon,authenticated;
grant usage on schema web_receipt_audit to service_role;
alter table private.web_receipt_recovery set schema web_receipt_audit;
revoke select on web_receipt_audit.web_receipt_recovery from service_role;
do $migration$
declare
  src text:=pg_get_functiondef('public.recover_web_receipt(jsonb,text)'::regprocedure);
begin
  if strpos(src,'insert into private.web_receipt_recovery(')=0 then
    raise exception 'unexpected recovery function';
  end if;
  execute replace(src,'insert into private.web_receipt_recovery(','insert into web_receipt_audit.web_receipt_recovery(');
end $migration$;
notify pgrst,'reload schema';
commit;
