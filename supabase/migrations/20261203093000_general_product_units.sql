-- General-business multi-unit catalogue foundation.
-- Stock remains stored in the product's base unit. Each product_units row
-- defines a sellable unit and its conversion into that base unit.
create table if not exists public.product_units (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  unit_name text not null check (length(btrim(unit_name)) between 1 and 40),
  conversion_factor numeric(14,3) not null check (conversion_factor > 0),
  purchase_price numeric(14,2) not null default 0 check (purchase_price >= 0),
  selling_price numeric(14,2) not null default 0 check (selling_price >= 0),
  is_base boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_units_shop_product_unit_unique unique (shop_id, product_id, unit_name)
);

create index if not exists product_units_product_active_idx
  on public.product_units(shop_id, product_id, active);

create unique index if not exists product_units_one_base_unit_idx
  on public.product_units(product_id) where is_base;

alter table public.product_units enable row level security;

drop policy if exists product_units_member_select on public.product_units;
create policy product_units_member_select
  on public.product_units for select to authenticated
  using (
    exists (
      select 1 from public.products p
      where p.id = product_units.product_id
        and p.shop_id = product_units.shop_id
    )
  );

drop policy if exists product_units_manage_insert on public.product_units;
create policy product_units_manage_insert
  on public.product_units for insert to authenticated
  with check (
    exists (
      select 1 from public.products p
      where p.id = product_units.product_id
        and p.shop_id = product_units.shop_id
    )
    and (
      public.has_shop_role(shop_id, array['owner']::text[])
      or public.has_shop_permission(shop_id, 'products.manage')
    )
  );

drop policy if exists product_units_manage_update on public.product_units;
create policy product_units_manage_update
  on public.product_units for update to authenticated
  using (
    exists (
      select 1 from public.products p
      where p.id = product_units.product_id
        and p.shop_id = product_units.shop_id
    )
    and (
      public.has_shop_role(shop_id, array['owner']::text[])
      or public.has_shop_permission(shop_id, 'products.manage')
    )
  )
  with check (
    exists (
      select 1 from public.products p
      where p.id = product_units.product_id
        and p.shop_id = product_units.shop_id
    )
    and (
      public.has_shop_role(shop_id, array['owner']::text[])
      or public.has_shop_permission(shop_id, 'products.manage')
    )
  );

drop policy if exists product_units_manage_delete on public.product_units;
create policy product_units_manage_delete
  on public.product_units for delete to authenticated
  using (
    public.has_shop_role(shop_id, array['owner']::text[])
    or public.has_shop_permission(shop_id, 'products.manage')
  );

-- Backfill a base-unit price row for existing catalogue items. Existing
-- products, quantities, pharmacy pack metadata and historical sales remain
-- unchanged; this table is additive and does not yet change checkout behavior.
insert into public.product_units (
  shop_id, product_id, unit_name, conversion_factor,
  purchase_price, selling_price, is_base, active
)
select
  p.shop_id, p.id, p.unit, 1,
  p.cost_price, p.selling_price, true, p.active
from public.products p
where not exists (
  select 1 from public.product_units pu
  where pu.product_id = p.id and pu.is_base
)
on conflict (shop_id, product_id, unit_name) do nothing;

comment on table public.product_units is
  'Sellable units and unit-specific prices. conversion_factor converts the selected unit into the product base-stock unit; products.stock_quantity and branch_stock.quantity remain base-unit quantities.';
comment on column public.product_units.purchase_price is
  'Purchase cost for one selected unit, not the retail selling price.';
comment on column public.product_units.selling_price is
  'Selling price for one selected unit; checkout must validate this server-side.';
comment on column public.product_units.conversion_factor is
  'Number of base units represented by one selected unit (e.g. one crate = 24 bottles).';
