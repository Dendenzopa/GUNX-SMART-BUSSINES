-- Restore the trusted GUNX platform administrator gate after the production
-- database recovery. The platform Super Admin is the separately verified
-- platform-owner Auth account; business-owner accounts remain separate.

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  note text
);

alter table public.platform_admins enable row level security;
revoke all on table public.platform_admins from anon, authenticated;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select exists (
    select 1
    from public.platform_admins
    where user_id = (select auth.uid())
  );
$function$;

revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

-- Remove the previously misassigned business-owner account from the platform
-- administrator allowlist, then provision the confirmed Super Admin account.
delete from public.platform_admins pa
using auth.users u
where pa.user_id = u.id
  and lower(u.email) = lower('mopalimo01@gmail.com');

insert into public.platform_admins (user_id, note)
select id, 'Confirmed GUNX platform Super Admin account'
from auth.users
where lower(email) = lower('eliaspaulmarwa505@gmail.com')
on conflict (user_id) do update
set note = excluded.note;

do $verify$
begin
  if not exists (
    select 1
    from public.platform_admins pa
    join auth.users u on u.id = pa.user_id
    where lower(u.email) = lower('eliaspaulmarwa505@gmail.com')
  ) then
    raise exception 'Confirmed GUNX platform Super Admin account was not provisioned';
  end if;

  if exists (
    select 1
    from public.platform_admins pa
    join auth.users u on u.id = pa.user_id
    where lower(u.email) = lower('mopalimo01@gmail.com')
  ) then
    raise exception 'Business-owner account must not remain a platform Super Admin';
  end if;
end;
$verify$;
