-- Project owner explicitly approved removing the member email domain restriction on 2026-12-03.
begin;
create or replace function public.finalize_member_account_creation(target_user uuid,member_email text,member_name text,member_team text,member_title text,member_role text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare roles text[]:=private.member_account_create_roles();new_user record;actor_role text;member public.profiles;new_role public.profiles.role%type;
begin
 if member_role is null or not member_role=any(roles) then raise exception '当前账号无权新增此角色';end if;
 select role into actor_role from public.profiles where id=auth.uid();
 member_email:=lower(trim(member_email));member_name:=trim(member_name);member_team:=trim(member_team);member_title:=trim(member_title);
 if coalesce(length(member_email),0) not between 5 and 254 or member_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or coalesce(length(member_name),0) not between 1 and 120 or coalesce(length(member_team),0) not between 1 and 100 or coalesce(length(member_title),0) not between 1 and 100 then raise exception '请完整填写成员信息';end if;
 if exists(select 1 from public.profiles where id=target_user or lower(trim(email))=member_email) then raise exception '账号已登记，不重复创建';end if;
 select u.id,u.email,u.role,u.created_at,u.email_confirmed_at,u.banned_until into new_user from auth.users u where u.id=target_user for update;
 if new_user.id is null or lower(new_user.email) is distinct from member_email or new_user.created_at is null or new_user.created_at<now()-interval '2 minutes' or new_user.email_confirmed_at is null or new_user.role is distinct from 'authenticated' or new_user.banned_until>now() then raise exception '新账号验证未完成';end if;
 new_role:=member_role;
 insert into public.profiles(id,email,full_name,team,job_title,role,active,must_change_password) values(target_user,member_email,member_name,member_team,member_title,new_role,true,true) returning * into member;
 insert into public.audit_logs(actor_id,entity_type,entity_id,action,after_data,reason) values(auth.uid(),'profile',target_user,'member_created',jsonb_build_object('email',member_email,'full_name',member_name,'team',member_team,'job_title',member_title,'role',member_role,'must_change_password',true,'delegated',not('owner'=any(roles))),'通过已授权的成员创建入口新增账号；身份与权限服务器复核，首次登录须改密，不记录临时密码');
 return jsonb_build_object('id',member.id,'email',member.email,'full_name',member.full_name);
end $$;
revoke all on function public.finalize_member_account_creation(uuid,text,text,text,text,text) from public,anon,service_role;
grant execute on function public.finalize_member_account_creation(uuid,text,text,text,text,text) to authenticated,crm_marketing_readonly;
notify pgrst,'reload schema';
commit;
