\set ON_ERROR_STOP on

-- Disposable PostgreSQL contract test for the trusted platform-admin bootstrap.
create schema if not exists auth;
create role anon nologin;
create role authenticated nologin;

create table auth.users (
  id uuid primary key,
  email text unique
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

insert into auth.users(id, email) values
  ('77453241-b0f9-4e76-9cb1-640947c23c9f', 'mopalimo01@gmail.com'),
  ('326d2524-fe3f-44c8-878e-81566d85cdf1', 'samwelyvincent393@gmail.com');

\ir ../supabase/migrations/20261229142712_restore_verified_gunx_platform_admin.sql

-- The verified application owner must be recognized as platform admin.
select set_config('request.jwt.claim.sub', '77453241-b0f9-4e76-9cb1-640947c23c9f', false);
set role authenticated;
do $$
begin
  if public.is_platform_admin() is not true then
    raise exception 'Verified application owner was not recognized as platform admin';
  end if;
end;
$$;
reset role;

-- A normal account must not be recognized or be able to self-promote.
select set_config('request.jwt.claim.sub', '326d2524-fe3f-44c8-878e-81566d85cdf1', false);
set role authenticated;
do $$
begin
  if public.is_platform_admin() is not false then
    raise exception 'Ordinary account was incorrectly recognized as platform admin';
  end if;
  if has_table_privilege(current_user, 'public.platform_admins', 'SELECT')
     or has_table_privilege(current_user, 'public.platform_admins', 'INSERT')
     or has_table_privilege(current_user, 'public.platform_admins', 'UPDATE')
     or has_table_privilege(current_user, 'public.platform_admins', 'DELETE') then
    raise exception 'Authenticated account has direct platform-admin table privileges';
  end if;
end;
$$;
reset role;

do $$
begin
  if (select relrowsecurity from pg_class where oid = 'public.platform_admins'::regclass) is not true then
    raise exception 'RLS is not enabled on platform_admins';
  end if;
end;
$$;

select 'platform admin bootstrap security checks passed' as result;
