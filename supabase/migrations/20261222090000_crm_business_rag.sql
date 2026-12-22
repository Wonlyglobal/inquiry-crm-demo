begin;
set local lock_timeout='5s';
create table private.crm_rag_queue (
 source text not null check(source in ('companies','contacts','email_messages','follow_ups')),
 source_id uuid not null, queued_at timestamptz not null default clock_timestamp(),
 primary key(source,source_id)
);
create table private.crm_rag_documents (
 source text not null, source_id uuid not null, content text not null,
 indexed_at timestamptz not null default clock_timestamp(),
 primary key(source,source_id)
);
create table private.crm_rag_runs (
 id bigint generated always as identity primary key,
 finished_at timestamptz not null default clock_timestamp(), processed integer not null
);
create table private.crm_rag_reads (
 id bigint generated always as identity primary key,
 actor uuid not null, at timestamptz not null default clock_timestamp()
);
create index crm_rag_reads_actor_time on private.crm_rag_reads(actor,at);
alter table private.crm_rag_queue enable row level security;
alter table private.crm_rag_documents enable row level security;
alter table private.crm_rag_runs enable row level security;
alter table private.crm_rag_reads enable row level security;
revoke all on private.crm_rag_queue,private.crm_rag_documents,private.crm_rag_runs,private.crm_rag_reads from public,anon,authenticated,service_role;

create function private.crm_rag_text(source text, row_data jsonb)
returns text language sql immutable set search_path='' as $$
 select case source
 when 'companies' then concat_ws(E'\n',row_data->>'name',row_data->>'country',row_data->>'city',row_data->>'main_business',row_data->>'website')
 when 'contacts' then concat_ws(E'\n',row_data->>'full_name',row_data->>'job_title')
 when 'email_messages' then concat_ws(E'\n',row_data->>'subject',row_data->>'body_text')
 when 'follow_ups' then concat_ws(E'\n',row_data->>'content',row_data->>'customer_feedback') end
$$;
revoke all on function private.crm_rag_text(text,jsonb) from public;
grant execute on function private.crm_rag_text(text,jsonb) to authenticated;

-- This function runs as the caller. Every source lookup uses the live source RLS.
create function private.crm_rag_visible(source_name text, record_id uuid, indexed_content text)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare current_content text;
begin
 if source_name not in ('companies','contacts','email_messages','follow_ups') then return false; end if;
 execute format('select private.crm_rag_text($1,to_jsonb(s)) from public.%I s where s.id=$2',source_name)
 into current_content using source_name,record_id;
 return current_content is not null and current_content=indexed_content;
end $$;
revoke all on function private.crm_rag_visible(text,uuid,text) from public;
grant execute on function private.crm_rag_visible(text,uuid,text) to authenticated;

create function private.crm_rag_account_allowed()
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and auth.jwt()->>'role'='authenticated'
 and coalesce(auth.jwt()->'app_metadata'->>'crm_disabled','false')='false'
 and exists(select from public.profiles p where p.id=auth.uid() and p.active and not p.must_change_password
 and not p.is_test_data and p.data_environment='production')
 and not exists(select from public.risk_user_controls r where r.user_id=auth.uid()
 and (r.sensitive_reveal_suspended or r.export_suspended or r.download_suspended))
$$;
revoke all on function private.crm_rag_account_allowed() from public;
grant execute on function private.crm_rag_account_allowed() to authenticated;
create policy crm_rag_live_source on private.crm_rag_documents for select to authenticated
 using(private.crm_rag_account_allowed() and private.crm_rag_visible(source,source_id,content));
grant select on private.crm_rag_documents to authenticated;

create function private.crm_rag_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.crm_rag_queue(source,source_id)
 values(tg_table_name,case when tg_op='DELETE' then old.id else new.id end)
 on conflict(source,source_id) do update set queued_at=clock_timestamp();
 return null;
end $$;
revoke all on function private.crm_rag_enqueue() from public,anon,authenticated,service_role;

create function private.crm_rag_process(batch_size integer default 200)
returns integer language plpgsql security definer set search_path='' as $$
declare item record; current_row jsonb; processed integer:=0;
begin
 if batch_size is null or batch_size not between 1 and 1000 then raise exception 'Invalid batch size'; end if;
 for item in select * from private.crm_rag_queue order by queued_at,source,source_id limit batch_size for update skip locked loop
  execute format('select to_jsonb(s) from public.%I s where id=$1',item.source) into current_row using item.source_id;
  if current_row is null then
   delete from private.crm_rag_documents where source=item.source and source_id=item.source_id;
  else
   insert into private.crm_rag_documents(source,source_id,content)
   values(item.source,item.source_id,private.crm_rag_text(item.source,current_row))
   on conflict(source,source_id) do update set content=excluded.content,indexed_at=clock_timestamp();
  end if;
  delete from private.crm_rag_queue where source=item.source and source_id=item.source_id;
  processed:=processed+1;
 end loop;
 insert into private.crm_rag_runs(processed) values(processed);
 return processed;
end $$;
revoke all on function private.crm_rag_process(integer) from public,anon,authenticated,service_role;

create function private.crm_rag_read_audit() returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.crm_rag_account_allowed() then raise exception 'RAG access denied' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,1222218));
 if (select count(*) from private.crm_rag_reads where actor=auth.uid() and at>clock_timestamp()-interval '1 minute')>=30 then
  raise exception 'RAG request limit exceeded' using errcode='54000';
 end if;
 insert into private.crm_rag_reads(actor) values(auth.uid());
end $$;
revoke all on function private.crm_rag_read_audit() from public;
grant execute on function private.crm_rag_read_audit() to authenticated;

create function public.search_crm_business_rag(query_text text)
returns table(source text,source_id uuid,excerpt text) language plpgsql security invoker set search_path='' as $$
begin
 if query_text is null or char_length(btrim(query_text)) not between 2 and 200 then raise exception 'Query must contain 2 to 200 characters'; end if;
 perform private.crm_rag_read_audit();
 return query select d.source,d.source_id,left(d.content,600)
 from private.crm_rag_documents d
 where strpos(lower(d.content),lower(btrim(query_text)))>0
 order by d.indexed_at desc,d.source,d.source_id limit 10;
end $$;
revoke all on function public.search_crm_business_rag(text) from public,anon,service_role;
grant execute on function public.search_crm_business_rag(text) to authenticated;

do $$
declare source_name text;
begin
 foreach source_name in array array['companies','contacts','email_messages','follow_ups'] loop
  execute format('create trigger crm_rag_change after insert or update or delete on public.%I for each row execute function private.crm_rag_enqueue()',source_name);
  execute format('insert into private.crm_rag_queue(source,source_id) select %L,id from public.%I on conflict do nothing',source_name,source_name);
 end loop;
end $$;


create or replace function private.crm_rag_visible(source_name text, record_id uuid, indexed_content text)
returns boolean language sql stable security invoker set search_path='' as $$
 select case source_name
 when 'companies' then exists(select from public.companies s where s.id=record_id and private.crm_rag_text('companies',to_jsonb(s))=indexed_content)
 when 'contacts' then exists(select from public.contacts s where s.id=record_id and private.crm_rag_text('contacts',to_jsonb(s))=indexed_content)
 when 'email_messages' then exists(select from public.email_messages s where s.id=record_id and private.crm_rag_text('email_messages',to_jsonb(s))=indexed_content)
 when 'follow_ups' then exists(select from public.follow_ups s where s.id=record_id and private.crm_rag_text('follow_ups',to_jsonb(s))=indexed_content)
 else false end
$$;
alter policy crm_rag_live_source on private.crm_rag_documents using((select private.crm_rag_account_allowed()) and private.crm_rag_visible(source,source_id,content));


create table private.crm_rag_checkpoints (
 id boolean primary key default true check(id),
 succeeded_at timestamptz not null, processed integer not null
);
alter table private.crm_rag_checkpoints enable row level security;
revoke all on private.crm_rag_checkpoints from public,anon,authenticated,service_role;
create function private.crm_rag_sync() returns jsonb language plpgsql security definer set search_path='' as $$
declare batch_count integer; total integer:=0; remaining bigint;
begin
 if not pg_try_advisory_xact_lock(122221802) then return jsonb_build_object('status','already_running'); end if;
 for iteration in 1..100 loop
  batch_count:=private.crm_rag_process(1000);
  total:=total+batch_count;
  exit when batch_count=0;
 end loop;
 select count(*) into remaining from private.crm_rag_queue;
 if remaining=0 then
  insert into private.crm_rag_checkpoints(id,succeeded_at,processed) values(true,clock_timestamp(),total)
  on conflict(id) do update set succeeded_at=excluded.succeeded_at,processed=excluded.processed;
 end if;
 return jsonb_build_object('processed',total,'remaining',remaining,'status',case when remaining=0 then 'complete' else 'retry' end);
end $$;
revoke all on function private.crm_rag_sync() from public,anon,authenticated,service_role;
select cron.schedule('crm-business-rag-daily-v1','0 18 * * *','select private.crm_rag_sync()');


commit;
