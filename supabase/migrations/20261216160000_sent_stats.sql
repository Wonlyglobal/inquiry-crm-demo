begin;
alter table public.mail_engagement add column connection_id uuid, add column message_id text, add column from_address text;
grant select(connection_id,message_id,from_address) on public.mail_engagement to authenticated;
update public.mail_engagement e set connection_id=m.id,from_address=m.email,message_id=a.after_data->>'message_id'
from public.audit_logs a join public.mailbox_connections m on m.id::text=a.after_data->>'mailbox_connection_id'
where a.action in ('mailbox_message_sent','quotation_email_sent') and a.after_data->>'tracking_id'=e.id::text and a.actor_id=e.sender and m.user_id=e.sender and m.mailbox_kind='personal';
update public.mail_engagement e set from_address=a.after_data->>'sender_email'
from public.audit_logs a where a.action='mail_pilot_sent' and a.after_data->>'tracking_id'=e.id::text and a.entity_id=e.sender;
commit;
