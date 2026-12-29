-- Owner Business onboarding and tenant-isolation integration test.
-- Run with: psql -v ON_ERROR_STOP=1 -f scripts/test-owner-business-onboarding-postgres.sql

create extension if not exists pgcrypto;
select 'create role anon nologin' where not exists (select 1 from pg_roles where rolname='anon') \gexec
select 'create role authenticated nologin' where not exists (select 1 from pg_roles where rolname='authenticated') \gexec

create schema auth;
create table auth.users(id uuid primary key);
create or replace function auth.uid()
returns uuid language sql stable
as $uid$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $uid$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

insert into auth.users(id) values
 ('11111111-1111-4111-8111-111111111111'),
 ('22222222-2222-4222-8222-222222222222'),
 ('33333333-3333-4333-8333-333333333333');

\ir ../supabase/migrations/20261229190000_restore_owner_business_onboarding_core.sql

-- Owner A creates a shop and becomes its owner in one transaction.
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.create_shop('Owner A shop','general_business');
do $$
declare n integer;
begin
  select count(*) into n from public.shop_members
  where user_id=auth.uid() and role='owner';
  if n <> 1 then raise exception 'Owner A did not receive exactly one owner membership'; end if;
  if public.can_start_shop_onboarding() is distinct from false then
    raise exception 'Existing owner must not pass first-time onboarding check';
  end if;
end $$;

-- Owner B creates a separate shop.
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.create_shop('Owner B shop','pharmacy');

-- Owner A can add a registered staff member, but only with a staff role.
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.add_shop_member(
  (select id from public.shops where owner_id='11111111-1111-4111-8111-111111111111'),
  '33333333-3333-4333-8333-333333333333',
  'cashier'
);
do $staff$
begin
  if not exists (
    select 1 from public.shop_members
    where user_id='33333333-3333-4333-8333-333333333333' and role='cashier'
  ) then raise exception 'Owner could not add a cashier with the permitted role'; end if;
end $staff$;

-- Owner A cannot see Owner B's shop or membership.
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$
begin
  if (select count(*) from public.shops) <> 1 then
    raise exception 'Owner A can see another tenant shop or cannot see own shop';
  end if;
  if (select count(*) from public.shop_members) <> 2 then
    raise exception 'Owner A cannot see own staff or can see another tenant membership';
  end if;
end $$;

-- Direct membership creation is not granted to authenticated clients.
do $$
begin
  begin
    insert into public.shop_members(shop_id,user_id,role)
    select id,'33333333-3333-4333-8333-333333333333','owner'
    from public.shops limit 1;
    raise exception 'Authenticated client unexpectedly inserted a membership';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- A second shop cannot be created by bypassing the onboarding UI.
do $$
begin
  begin
    perform public.create_shop('Duplicate shop','general_business');
    raise exception 'Authenticated owner unexpectedly created a second shop';
  exception when others then
    if sqlerrm = 'Authenticated owner unexpectedly created a second shop' then raise; end if;
    if sqlerrm not like '%already has a shop or membership%' then raise; end if;
  end;
end $$;
reset role;

do $$
begin
  if has_function_privilege('anon','public.create_shop(text,text)','EXECUTE') then
    raise exception 'Anonymous callers must not create shops';
  end if;
  if has_function_privilege('anon','public.can_start_shop_onboarding()','EXECUTE') then
    raise exception 'Anonymous callers must not inspect onboarding status';
  end if;
  if not has_function_privilege('authenticated','public.create_shop(text,text)','EXECUTE') then
    raise exception 'Authenticated owners must be able to create a shop';
  end if;
end $$;

select 'Owner Business onboarding, role assignment, duplicate prevention and tenant isolation passed' as result;
