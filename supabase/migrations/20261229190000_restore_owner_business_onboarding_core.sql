-- GUNX SMART BUSINESS: restore Owner Business onboarding and tenant-scoped core access.
-- Rebuilds the core schema removed by the 2026-12-10 reset while preserving Auth users
-- and the separately managed platform_admins table. Additive to the current recovery state.
-- Owner creation is authenticated, atomic, one-shop-per-account, and isolated by RLS.

-- GUNX SMART BUSINESS: initial multi-tenant PostgreSQL schema
-- Apply only to a new Supabase project after reviewing the deployment checklist.
create extension if not exists pgcrypto;

create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  name text not null,
  currency text not null default 'TZS' check (currency = 'TZS'),
  timezone text not null default 'Africa/Dar_es_Salaam',
  created_at timestamptz not null default now()
);

create table if not exists public.shop_members (
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','manager','cashier','stockkeeper')),
  created_at timestamptz not null default now(),
  primary key (shop_id,user_id)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  sku text,
  unit text not null default 'piece',
  cost_price numeric(14,2) not null check (cost_price >= 0),
  selling_price numeric(14,2) not null check (selling_price >= 0),
  stock_quantity numeric(14,3) not null default 0 check (stock_quantity >= 0),
  reorder_level numeric(14,3) not null default 0 check (reorder_level >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(shop_id,sku)
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  phone text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  receipt_number text not null,
  customer_id uuid references public.customers(id) on delete set null,
  status text not null default 'completed' check (status in ('completed','partially_paid','refunded','voided')),
  subtotal numeric(14,2) not null check (subtotal >= 0),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  total numeric(14,2) not null check (total >= 0),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique(shop_id,receipt_number)
);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete restrict,
  product_id uuid references public.products(id) on delete set null,
  product_name_snapshot text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  unit_cost_snapshot numeric(14,2) not null check (unit_cost_snapshot >= 0),
  line_total numeric(14,2) not null check (line_total >= 0)
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  sale_id uuid references public.sales(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  method text not null check (method in ('cash','mobile_money','bank','credit')),
  amount numeric(14,2) not null check (amount > 0),
  provider_reference text,
  received_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  description text not null,
  category text not null,
  amount numeric(14,2) not null check (amount > 0),
  expense_date date not null default current_date,
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  movement_type text not null check (movement_type in ('stock_in','sale','return','adjustment')),
  quantity_change numeric(14,3) not null check (quantity_change <> 0),
  reference_id uuid,
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.debt_repayments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  method text not null check (method in ('cash','mobile_money','bank')),
  received_at timestamptz not null default now(),
  note text
);

create index if not exists products_shop_idx on public.products(shop_id);
create index if not exists sales_shop_date_idx on public.sales(shop_id,created_at desc);
create index if not exists expenses_shop_date_idx on public.expenses(shop_id,expense_date desc);
create index if not exists stock_movements_product_date_idx on public.stock_movements(product_id,created_at desc);
create index if not exists customers_shop_idx on public.customers(shop_id);

-- Enable RLS. Policies are deliberately not permissive defaults:
-- add membership/role-aware policies before exposing tables to client sessions.
alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.stock_movements enable row level security;
alter table public.debt_repayments enable row level security;


-- GUNX SMART BUSINESS: membership-scoped RLS policies
-- Apply after 0001_initial_schema.sql. Never expose the service-role key to clients.

create or replace function public.is_shop_member(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.shop_members sm
    where sm.shop_id = p_shop_id
      and sm.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_shop_member(uuid) from public;
grant execute on function public.is_shop_member(uuid) to authenticated;

-- Shop creation is atomic: clients cannot self-assign membership to an existing shop.
create or replace function public.create_shop(p_name text)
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

  insert into public.shops(owner_id, name)
  values (v_user_id, trim(p_name))
  returning id into v_shop_id;

  insert into public.shop_members(shop_id, user_id, role)
  values (v_shop_id, v_user_id, 'owner');

  return v_shop_id;
end;
$$;

revoke all on function public.create_shop(text) from public;
grant execute on function public.create_shop(text) to authenticated;

-- Shops: members may read their shop; only the owner may change shop settings.
drop policy if exists shops_member_select on public.shops;
create policy shops_member_select on public.shops
for select to authenticated
using (public.is_shop_member(id));

drop policy if exists shops_owner_update on public.shops;
create policy shops_owner_update on public.shops
for update to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

-- Membership visibility only. Membership mutations are performed by trusted server/admin flows.
drop policy if exists shop_members_self_or_peer_select on public.shop_members;
create policy shop_members_self_or_peer_select on public.shop_members
for select to authenticated
using (user_id = (select auth.uid()) or public.is_shop_member(shop_id));

-- Shop-scoped operational tables.
do $$
declare
  t text;
begin
  foreach t in array array[
    'products','customers','sales','payments',
    'expenses','stock_movements','debt_repayments'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_member_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.is_shop_member(shop_id))',
      t || '_member_select', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_member_insert', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.is_shop_member(shop_id))',
      t || '_member_insert', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_member_update', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.is_shop_member(shop_id)) with check (public.is_shop_member(shop_id))',
      t || '_member_update', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_member_delete', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.is_shop_member(shop_id))',
      t || '_member_delete', t
    );
  end loop;
end $$;

-- Sale items inherit shop access from their parent sale; sale_items has no shop_id column.
drop policy if exists sale_items_member_select on public.sale_items;
create policy sale_items_member_select on public.sale_items
for select to authenticated
using (
  exists (
    select 1 from public.sales s
    where s.id = sale_id and public.is_shop_member(s.shop_id)
  )
);

drop policy if exists sale_items_member_insert on public.sale_items;
create policy sale_items_member_insert on public.sale_items
for insert to authenticated
with check (
  exists (
    select 1 from public.sales s
    where s.id = sale_id and public.is_shop_member(s.shop_id)
  )
);

drop policy if exists sale_items_member_update on public.sale_items;
create policy sale_items_member_update on public.sale_items
for update to authenticated
using (
  exists (
    select 1 from public.sales s
    where s.id = sale_id and public.is_shop_member(s.shop_id)
  )
)
with check (
  exists (
    select 1 from public.sales s
    where s.id = sale_id and public.is_shop_member(s.shop_id)
  )
);

drop policy if exists sale_items_member_delete on public.sale_items;
create policy sale_items_member_delete on public.sale_items
for delete to authenticated
using (
  exists (
    select 1 from public.sales s
    where s.id = sale_id and public.is_shop_member(s.shop_id)
  )
);


-- Keep financial and stock ledgers append-only for authenticated clients.
-- Corrections should be represented by compensating transactions, not destructive edits.
do $$
declare t text;
begin
  foreach t in array array['sales','payments','stock_movements','debt_repayments','sale_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_member_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_member_delete', t);
  end loop;
end $$;


-- GUNX SMART BUSINESS: role-aware table permissions.
-- Roles are owner, manager, cashier and stockkeeper.

create or replace function public.has_shop_role(p_shop_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.shop_members sm
    where sm.shop_id = p_shop_id
      and sm.user_id = (select auth.uid())
      and sm.role = any(p_roles)
  );
$$;

revoke all on function public.has_shop_role(uuid, text[]) from public;
grant execute on function public.has_shop_role(uuid, text[]) to authenticated;

-- PRODUCTS: all members can read; owner/manager/stockkeeper maintain catalogue and stock counts.
drop policy if exists products_member_insert on public.products;
drop policy if exists products_member_update on public.products;
drop policy if exists products_member_delete on public.products;
create policy products_role_insert on public.products
for insert to authenticated
with check (public.has_shop_role(shop_id, array['owner','manager','stockkeeper']));
create policy products_role_update on public.products
for update to authenticated
using (public.has_shop_role(shop_id, array['owner','manager','stockkeeper']))
with check (public.has_shop_role(shop_id, array['owner','manager','stockkeeper']));
create policy products_role_delete on public.products
for delete to authenticated
using (public.has_shop_role(shop_id, array['owner','manager','stockkeeper']));

-- CUSTOMERS: cashiers can create/update customers; only management may delete.
drop policy if exists customers_member_insert on public.customers;
drop policy if exists customers_member_update on public.customers;
drop policy if exists customers_member_delete on public.customers;
create policy customers_role_insert on public.customers
for insert to authenticated
with check (public.has_shop_role(shop_id, array['owner','manager','cashier']));
create policy customers_role_update on public.customers
for update to authenticated
using (public.has_shop_role(shop_id, array['owner','manager','cashier']))
with check (public.has_shop_role(shop_id, array['owner','manager','cashier']));
create policy customers_role_delete on public.customers
for delete to authenticated
using (public.has_shop_role(shop_id, array['owner','manager']));

-- SALES: create-only from the app; changes are represented by compensating records.
drop policy if exists sales_member_insert on public.sales;
create policy sales_role_insert on public.sales
for insert to authenticated
with check (public.has_shop_role(shop_id, array['owner','manager','cashier']));

-- SALE ITEMS: item creation is permitted only if the parent sale belongs to the same shop
-- and the user is a permitted cashier/manager/owner.
drop policy if exists sale_items_member_insert on public.sale_items;
create policy sale_items_role_insert on public.sale_items
for insert to authenticated
with check (
  exists (
    select 1 from public.sales s
    where s.id = sale_id
      and public.has_shop_role(s.shop_id, array['owner','manager','cashier'])
  )
);

-- PAYMENTS: authenticated permitted staff can append payments; no client edits/deletes.
drop policy if exists payments_member_insert on public.payments;
create policy payments_role_insert on public.payments
for insert to authenticated
with check (public.has_shop_role(shop_id, array['owner','manager','cashier']));

-- EXPENSES: financial expense records are management-only.
drop policy if exists expenses_member_insert on public.expenses;
drop policy if exists expenses_member_update on public.expenses;
drop policy if exists expenses_member_delete on public.expenses;
create policy expenses_role_insert on public.expenses
for insert to authenticated
with check (public.has_shop_role(shop_id, array['owner','manager']));
create policy expenses_role_update on public.expenses
for update to authenticated
using (public.has_shop_role(shop_id, array['owner','manager']))
with check (public.has_shop_role(shop_id, array['owner','manager']));
create policy expenses_role_delete on public.expenses
for delete to authenticated
using (public.has_shop_role(shop_id, array['owner','manager']));

-- STOCK MOVEMENTS: stockkeeper and management may append; history stays immutable.
drop policy if exists stock_movements_member_insert on public.stock_movements;
create policy stock_movements_role_insert on public.stock_movements
for insert to authenticated
with check (public.has_shop_role(shop_id, array['owner','manager','stockkeeper']));

-- DEBT REPAYMENTS: cashier and management may append; history stays immutable.
drop policy if exists debt_repayments_member_insert on public.debt_repayments;
create policy debt_repayments_role_insert on public.debt_repayments
for insert to authenticated
with check (public.has_shop_role(shop_id, array['owner','manager','cashier']));


-- Restore the business mode required by the current Android onboarding flow.
alter table public.shops
  add column if not exists business_mode text;
update public.shops set business_mode='general_business' where business_mode is null;
alter table public.shops alter column business_mode set default 'general_business';
alter table public.shops alter column business_mode set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='shops_business_mode_check'
      and conrelid='public.shops'::regclass
  ) then
    alter table public.shops add constraint shops_business_mode_check
      check (business_mode in ('general_business','pharmacy'));
  end if;
end $$;

-- Restore the optional Owner Dashboard branding fields without requiring image upload.
alter table public.shops
  add column if not exists hero_media_type text
    check (hero_media_type is null or hero_media_type in ('owner_photo','business_logo')),
  add column if not exists hero_media_url text;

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
for each row execute function public.prevent_shop_business_mode_change();

-- Enforce one shop ownership and one shop membership per account at the database level,
-- closing concurrent duplicate-onboarding races as well as direct RPC bypasses.
create unique index if not exists shops_one_owner_per_account_idx on public.shops(owner_id);
create unique index if not exists shop_members_one_shop_per_account_idx on public.shop_members(user_id);

-- Harden both onboarding RPC overloads: a user can own/join only one shop and
-- cannot create another shop by calling the RPC directly after bypassing the UI.
create or replace function public.create_shop(p_name text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop_id uuid;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_name is null or length(trim(p_name)) < 2 or length(trim(p_name)) > 120 then
    raise exception 'Shop name must be between 2 and 120 characters';
  end if;
  if exists (select 1 from public.shops where owner_id=v_user_id)
     or exists (select 1 from public.shop_members where user_id=v_user_id) then
    raise exception 'This account already has a shop or membership';
  end if;
  insert into public.shops(owner_id,name,business_mode)
  values(v_user_id,trim(p_name),'general_business')
  returning id into v_shop_id;
  insert into public.shop_members(shop_id,user_id,role)
  values(v_shop_id,v_user_id,'owner');
  return v_shop_id;
end;
$$;

create or replace function public.create_shop(p_name text, p_business_mode text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop_id uuid;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_name is null or length(trim(p_name)) < 2 or length(trim(p_name)) > 120 then
    raise exception 'Shop name must be between 2 and 120 characters';
  end if;
  if p_business_mode is null or p_business_mode not in ('general_business','pharmacy') then
    raise exception 'Unsupported business mode';
  end if;
  if exists (select 1 from public.shops where owner_id=v_user_id)
     or exists (select 1 from public.shop_members where user_id=v_user_id) then
    raise exception 'This account already has a shop or membership';
  end if;
  insert into public.shops(owner_id,name,business_mode)
  values(v_user_id,trim(p_name),p_business_mode)
  returning id into v_shop_id;
  insert into public.shop_members(shop_id,user_id,role)
  values(v_shop_id,v_user_id,'owner');
  return v_shop_id;
end;
$$;

revoke all on function public.create_shop(text) from public, anon;
revoke all on function public.create_shop(text,text) from public, anon;
grant execute on function public.create_shop(text) to authenticated;
grant execute on function public.create_shop(text,text) to authenticated;

-- Read-only onboarding check; never exposes another user's shop ID or membership.
create or replace function public.can_start_shop_onboarding()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (select auth.uid()) is not null
    and not exists (select 1 from public.shops s where s.owner_id=(select auth.uid()))
    and not exists (select 1 from public.shop_members sm where sm.user_id=(select auth.uid()));
$$;
revoke all on function public.can_start_shop_onboarding() from public, anon;
grant execute on function public.can_start_shop_onboarding() to authenticated;

-- PostgreSQL defaults in this project intentionally do not grant table reads/writes.
-- Give authenticated clients only the operations that the RLS policies below permit.
grant select, update on public.shops to authenticated;
grant select on public.shop_members to authenticated;
grant select, insert, update, delete on public.products, public.customers to authenticated;
grant select, insert on public.sales, public.sale_items, public.payments,
  public.stock_movements, public.debt_repayments to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;

comment on function public.can_start_shop_onboarding() is
  'Returns only whether auth.uid() has no shop ownership or membership; read-only and tenant-private.';
comment on function public.create_shop(text,text) is
  'Atomically creates one shop and its owner membership for the authenticated user; one shop or membership per account.';


-- Restore Owner-controlled staff role management for registered Auth accounts.
-- GUNX SMART BUSINESS: owner-controlled staff membership administration.
-- This migration manages registered Supabase Auth users. Email invitations are handled by
-- the trusted invite-staff Edge Function, which must be deployed separately.

create or replace function public.add_shop_member(
  p_shop_id uuid,
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_shop_role(p_shop_id, array['owner']) then
    raise exception 'Only the shop owner can add staff';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'Choose another registered user';
  end if;
  if p_role is null or p_role not in ('manager','cashier','stockkeeper') then
    raise exception 'Unsupported staff role';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'User account not found';
  end if;

  insert into public.shop_members(shop_id, user_id, role)
  values (p_shop_id, p_user_id, p_role)
  on conflict (shop_id, user_id) do nothing;

  if not found then raise exception 'This user is already a member of the shop'; end if;
end;
$$;

create or replace function public.update_shop_member_role(
  p_shop_id uuid,
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_shop_role(p_shop_id, array['owner']) then
    raise exception 'Only the shop owner can change staff roles';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'The owner role cannot be changed here';
  end if;
  if p_role is null or p_role not in ('manager','cashier','stockkeeper') then
    raise exception 'Unsupported staff role';
  end if;

  update public.shop_members
  set role = p_role
  where shop_id = p_shop_id
    and user_id = p_user_id
    and role <> 'owner';

  if not found then raise exception 'Staff member not found or cannot be changed'; end if;
end;
$$;

create or replace function public.remove_shop_member(
  p_shop_id uuid,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_shop_role(p_shop_id, array['owner']) then
    raise exception 'Only the shop owner can remove staff';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'The owner cannot remove themselves';
  end if;

  delete from public.shop_members
  where shop_id = p_shop_id
    and user_id = p_user_id
    and role <> 'owner';

  if not found then raise exception 'Staff member not found or cannot be removed'; end if;
end;
$$;

revoke all on function public.add_shop_member(uuid, uuid, text) from public;
revoke all on function public.update_shop_member_role(uuid, uuid, text) from public;
revoke all on function public.remove_shop_member(uuid, uuid) from public;
grant execute on function public.add_shop_member(uuid, uuid, text) to authenticated;
grant execute on function public.update_shop_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.remove_shop_member(uuid, uuid) to authenticated;
