-- Isolated PostgreSQL integration test for the tenant business-mode migration.
-- Run from the repository root with psql -v ON_ERROR_STOP=1 -f scripts/test-business-mode-postgres.sql.

create schema auth;
do $
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end;
$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null
);

create table public.shop_members (
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null,
  role text not null,
  primary key (shop_id, user_id)
);

\ir ../supabase/migrations/20261130062000_business_mode.sql

select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

do $$
declare
  v_general uuid;
  v_pharmacy uuid;
  v_mode text;
begin
  v_general := public.create_shop('General Test Store', 'general_business');
  select business_mode into v_mode from public.shops where id = v_general;
  if v_mode <> 'general_business' then
    raise exception 'General Business Mode was not persisted';
  end if;
  if not exists (
    select 1 from public.shop_members
    where shop_id = v_general
      and user_id = auth.uid()
      and role = 'owner'
  ) then
    raise exception 'Owner membership was not created atomically';
  end if;

  v_pharmacy := public.create_shop('Pharmacy Test', 'pharmacy');
  select business_mode into v_mode from public.shops where id = v_pharmacy;
  if v_mode <> 'pharmacy' then
    raise exception 'Pharmacy Mode was not persisted';
  end if;

  begin
    perform public.create_shop('Invalid Mode Store', 'unknown_mode');
    raise exception 'Invalid business mode was accepted';
  exception
    when raise_exception then
      if sqlerrm = 'Invalid business mode was accepted' then
        raise;
      end if;
  end;

  begin
    update public.shops set business_mode = 'pharmacy' where id = v_general;
    raise exception 'Direct business mode update was accepted';
  exception
    when raise_exception then
      if sqlerrm = 'Direct business mode update was accepted' then
        raise;
      end if;
  end;

  if not has_function_privilege('authenticated', 'public.create_shop(text,text)', 'EXECUTE') then
    raise exception 'Authenticated users must be able to execute the business-mode shop creation RPC';
  end if;
  if has_function_privilege('anon', 'public.create_shop(text,text)', 'EXECUTE') then
    raise exception 'Anonymous users must not be able to execute the business-mode shop creation RPC';
  end if;
end;
$$;

select 'business-mode migration integration checks passed' as result;
