-- GUNX SMART BUSINESS: tenant-scoped General Business / Pharmacy mode.
-- Additive migration. Apply only after reconciling the live migration ledger and
-- validating the complete migration chain in a disposable PostgreSQL/Supabase database.

alter table public.shops
  add column if not exists business_mode text;

update public.shops
set business_mode = 'general_business'
where business_mode is null;

alter table public.shops
  alter column business_mode set default 'general_business',
  alter column business_mode set not null;

do $business_mode_constraint$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'shops_business_mode_check'
      and conrelid = 'public.shops'::regclass
  ) then
    alter table public.shops
      add constraint shops_business_mode_check
      check (business_mode in ('general_business', 'pharmacy'));
  end if;
end;
$business_mode_constraint$;

-- Keep existing create_shop(text) and create_shop(text,text,text) callers working.
-- New onboarding uses this two-argument overload so the mode is saved atomically
-- with tenant creation and cannot be supplied later by an employee.
create or replace function public.create_shop(
  p_name text,
  p_business_mode text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop_id uuid;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_name is null or length(trim(p_name)) < 2 or length(trim(p_name)) > 120 then
    raise exception 'Shop name must be between 2 and 120 characters';
  end if;

  if p_business_mode is null
     or p_business_mode not in ('general_business', 'pharmacy') then
    raise exception 'Unsupported business mode';
  end if;

  insert into public.shops(owner_id, name, business_mode)
  values (v_user_id, trim(p_name), p_business_mode)
  returning id into v_shop_id;

  insert into public.shop_members(shop_id, user_id, role)
  values (v_shop_id, v_user_id, 'owner');

  return v_shop_id;
end;
$$;

revoke all on function public.create_shop(text, text) from public, anon;
grant execute on function public.create_shop(text, text) to authenticated;

-- The mode is selected at registration. Direct client updates are blocked;
-- any future conversion must be a separately reviewed, audited migration flow.
create or replace function public.prevent_shop_business_mode_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.business_mode is distinct from old.business_mode then
    raise exception 'Business mode changes require an authorized conversion workflow';
  end if;
  return new;
end;
$$;

drop trigger if exists shops_business_mode_immutable on public.shops;
create trigger shops_business_mode_immutable
before update of business_mode on public.shops
for each row
execute function public.prevent_shop_business_mode_change();

comment on column public.shops.business_mode is
  'Tenant-level product mode: general_business or pharmacy. Selected by the owner at registration.';
comment on function public.create_shop(text, text) is
  'Creates a tenant and its owner membership with a validated business mode in one transaction.';
