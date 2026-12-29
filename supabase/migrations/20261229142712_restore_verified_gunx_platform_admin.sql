-- Restore the trusted GUNX platform administrator gate after the production
-- database recovery. Only the verified application-owner Auth account is seeded.
-- Business owners remain separate from platform administrators.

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

insert into public.platform_admins (user_id, note)
select id, 'Verified GUNX application owner account; provisioned during database recovery'
from auth.users
where lower(email) = lower('mopalimo01@gmail.com')
on conflict (user_id) do nothing;

do $verify$
begin
  if not exists (
    select 1
    from public.platform_admins pa
    join auth.users u on u.id = pa.user_id
    where lower(u.email) = lower('mopalimo01@gmail.com')
  ) then
    raise exception 'Expected GUNX app owner Auth account was not provisioned';
  end if;
end;
$verify$;
