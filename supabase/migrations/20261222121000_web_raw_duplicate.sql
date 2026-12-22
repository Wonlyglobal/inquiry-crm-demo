begin;
set local lock_timeout='3s';
set local statement_timeout='15s';

-- Before legacy mailbox INSERTs, serialize with wonly_p7_receive. Only a
-- completed receipt can veto a raw replay. This trigger never chooses a buyer.
create function private.reject_duplicate_web_envelope() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  raw text := replace(new.original_message,chr(13),'');
  sid text;
begin
  if raw !~* '(?n)^[[:blank:]]*form_version[[:blank:]]*:[[:blank:]]*p7_1[[:blank:]]*$'
    or raw !~* '(?n)^[[:blank:]]*journey_session[[:blank:]]*:'
    then return new; end if;
  sid := lower(substring(raw from '(?in)^[[:blank:]]*submission_id[[:blank:]]*:[[:blank:]]*([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})[[:blank:]]*$'));
  if sid is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('wonly_p7:'||sid,0));
  if exists(select 1 from public.website_intake_attempts a
    where a.event_key=sid and a.status='completed' and a.inquiry_id is not null
      and a.request_payload->>'form_version'='p7_1'
      and a.request_payload->>'submission_id'=sid
      and a.request_payload->>'delivery' in ('crm','email')) then
    raise exception using errcode='23505', message='Duplicate web envelope: use receipt intake',constraint='web_envelope_receipt';
  end if;
  return new;
end $$;
revoke all on function private.reject_duplicate_web_envelope() from public,anon,authenticated,service_role;
create trigger reject_duplicate_web_envelope before insert on public.inquiries
for each row when (new.source='website' and new.original_message ilike '%submission\_id%'
 and current_user in ('service_role','postgres','supabase_admin'))
execute function private.reject_duplicate_web_envelope();
commit;
