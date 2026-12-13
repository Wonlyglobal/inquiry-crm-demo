begin;

do $migration$
declare
  target oid := to_regprocedure('private.enforce_inquiry_update_scope()');
  original_body text;
  original_definition text;
  phase_guard constant text := $guard$and (new.validity <> 'valid' or new.owner_id is null) then$guard$;
  amount_only_guard constant text := $guard$and (new.validity <> 'valid' or new.owner_id is null)
    and not (
      old.status = 'received' and new.status = old.status
      and old.validity is not distinct from 'pending'
      and old.estimated_amount is null
      and new.estimated_amount is not null and new.estimated_amount >= 0
      and new.estimated_amount::text not in ('NaN', 'Infinity', '-Infinity')
      and coalesce(new.currency ~ '^[A-Z]{3}$', false)
      and (coalesce(actor_role in ('owner', 'sales'), false)
           or (auth.uid() is null and session_user = 'postgres'))
      and (to_jsonb(new) - array['estimated_amount','currency','updated_at'])
          = (to_jsonb(old) - array['estimated_amount','currency','updated_at'])
    ) then$guard$;
begin
  select prosrc, pg_get_functiondef(oid) into original_body, original_definition
  from pg_proc where oid = target;

  if md5(original_body) is distinct from 'e32420cc1dc9fd830e17dff7bba70ea7'
    or length(original_body) - length(replace(original_body, phase_guard, '')) <> length(phase_guard) then
    raise exception '商机阶段校验定义已变化，停止安装金额补录修复';
  end if;

  -- Authentication, row scope and every other workflow check still run.
  execute replace(original_definition, phase_guard, amount_only_guard);
end
$migration$;

commit;
