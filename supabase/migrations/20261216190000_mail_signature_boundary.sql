begin;
-- Body text already contains the exact signature approved at scheduling time.
-- Keep only its character count, never read a live signature at delivery.
alter table public.mail_outbox add column signature_chars smallint
 check(signature_chars between 1 and 1800);

create function private.mark_scheduled_signature(job_id uuid,signature_text text)
returns void language plpgsql security definer set search_path='' as $$
declare n integer:=char_length(signature_text);
begin
 if coalesce(n,0)=0 then return;end if;
 if n>1800 or signature_text ~ '[<>]' or strpos(signature_text,'原始邮件')>0 then
  raise exception '请核对签名文字';
 end if;
 update public.mail_outbox o set signature_chars=n
 where o.id=job_id and o.sender_user_id=auth.uid() and o.created_at>=transaction_timestamp()
 and o.status='pending' and o.delivery_mode='scheduled' and o.edge_scheduled
 and o.signature_chars is null
 and right(E'\n'||regexp_replace(o.body_text,E'\n[[:space:]]*-{10,}[[:space:]]*原始邮件.*$',''),n+1)=E'\n'||signature_text;
 if not found then raise exception '定时邮件签名与正文不匹配，请重新核对';end if;
end $$;

create function public.schedule_mailbox_message_from_signed(
 target_connection_id uuid,target_inquiry_id uuid,recipient_email text,cc_list text[],mail_subject text,
 mail_body text,reply_message_id text,scheduled_for timestamptz,target_quotation_id uuid,enabled boolean,
 lead_id uuid,signature_text text)
returns uuid language sql security invoker set search_path=''
begin atomic
 with scheduled as materialized (select public.schedule_mailbox_message_from_tracked(target_connection_id,
  target_inquiry_id,recipient_email,cc_list,mail_subject,mail_body,reply_message_id,scheduled_for,
  target_quotation_id,enabled,lead_id) as job)
 select job from scheduled cross join lateral private.mark_scheduled_signature(job,signature_text);
end;
revoke all on function private.mark_scheduled_signature(uuid,text),
 public.schedule_mailbox_message_from_signed(uuid,uuid,text,text[],text,text,text,timestamptz,uuid,boolean,uuid,text) from public,anon;
grant execute on function private.mark_scheduled_signature(uuid,text),
 public.schedule_mailbox_message_from_signed(uuid,uuid,text,text[],text,text,text,timestamptz,uuid,boolean,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
