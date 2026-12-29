-- GUNX SMART BUSINESS: safely distinguish first-time owners from accounts
-- that already have shop ownership or membership history.
-- Additive and read-only: this function never creates or changes business data.
create or replace function public.can_start_shop_onboarding()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (select auth.uid()) is not null
    and not exists (
      select 1 from public.shops s where s.owner_id = (select auth.uid())
    )
    and not exists (
      select 1 from public.shop_members sm where sm.user_id = (select auth.uid())
    );
$$;

revoke all on function public.can_start_shop_onboarding() from public, anon;
grant execute on function public.can_start_shop_onboarding() to authenticated;

comment on function public.can_start_shop_onboarding() is
  'Returns only whether the authenticated user has no existing shop ownership or membership history; does not expose shop IDs or modify data.';
