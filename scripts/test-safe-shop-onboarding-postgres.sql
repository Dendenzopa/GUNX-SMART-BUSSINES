-- Disposable PostgreSQL integration test for safe first-time shop onboarding.
-- Run from repository root with psql -v ON_ERROR_STOP=1 -f scripts/test-safe-shop-onboarding-postgres.sql.

create schema auth;
select 'create role anon nologin' where not exists (select 1 from pg_roles where rolname='anon') \gexec
select 'create role authenticated nologin' where not exists (select 1 from pg_roles where rolname='authenticated') \gexec

create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null
);
create table public.shop_members (
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null,
  role text not null,
  primary key (shop_id,user_id)
);

\ir ../supabase/migrations/20261229170000_safe_shop_onboarding_check.sql

insert into public.shops(id,owner_id,name)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','Existing owner shop');
insert into public.shops(id,owner_id,name)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','Employee shop');
insert into public.shop_members(shop_id,user_id,role)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','33333333-3333-4333-8333-333333333333','cashier');

set role authenticated;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
do $$ begin
  if public.can_start_shop_onboarding() is distinct from true then
    raise exception 'A new authenticated user should be allowed to start onboarding';
  end if;
end $$;

select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$ begin
  if public.can_start_shop_onboarding() is distinct from false then
    raise exception 'An existing owner must not be sent to duplicate onboarding';
  end if;
end $$;

select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
do $$ begin
  if public.can_start_shop_onboarding() is distinct from false then
    raise exception 'An existing employee must not be sent to owner onboarding';
  end if;
end $$;

select set_config('request.jwt.claim.sub','',false);
do $$ begin
  if public.can_start_shop_onboarding() is distinct from false then
    raise exception 'Unauthenticated callers must not pass onboarding verification';
  end if;
end $$;
reset role;

do $$ begin
  if has_function_privilege('anon','public.can_start_shop_onboarding()','EXECUTE') then
    raise exception 'Anonymous callers must not execute onboarding verification';
  end if;
  if not has_function_privilege('authenticated','public.can_start_shop_onboarding()','EXECUTE') then
    raise exception 'Authenticated callers must execute onboarding verification';
  end if;
end $$;

select 'safe shop onboarding RPC integration checks passed' as result;
