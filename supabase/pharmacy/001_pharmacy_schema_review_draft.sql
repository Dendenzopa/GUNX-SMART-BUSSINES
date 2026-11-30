-- GUNX PHARMACY MODE — NON-EXECUTABLE SCHEMA REVIEW DRAFT
-- This file is intentionally outside supabase/migrations/.
-- Do NOT apply it to Production. It requires the branch schema (PR #12),
-- branch inventory/checkout (PRs #13–#15), and shops.business_mode (PR #56).
-- Final migration must be tested against a disposable PostgreSQL database.

begin;

-- One-to-one medicine identity/dispensing metadata; commercial price/SKU remain
-- on public.products. Pack conversion is explicit and must not be inferred.
create table if not exists public.pharmacy_product_details (
  shop_id uuid not null,
  product_id uuid not null,
  generic_name text not null check (length(trim(generic_name)) > 0),
  brand_name text,
  strength text not null check (length(trim(strength)) > 0),
  dosage_form text not null check (length(trim(dosage_form)) > 0),
  pack_size numeric(14,3) not null check (pack_size > 0),
  pack_unit text not null check (length(trim(pack_unit)) > 0),
  dispense_unit text not null check (length(trim(dispense_unit)) > 0),
  units_per_pack numeric(14,3) not null check (units_per_pack > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (shop_id, product_id),
  constraint pharmacy_product_details_product_fk
    foreign key (shop_id, product_id)
    references public.products(shop_id, id) on delete cascade
);

-- Every received batch belongs to exactly one product and one authorized branch.
-- Remaining quantity is changed only by trusted database RPCs.
create table if not exists public.pharmacy_batches (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  branch_id uuid not null,
  product_id uuid not null,
  batch_number text not null check (length(trim(batch_number)) > 0),
  manufactured_on date,
  expiry_date date not null,
  quantity_received numeric(14,3) not null check (quantity_received > 0),
  quantity_remaining numeric(14,3) not null check (
    quantity_remaining >= 0 and quantity_remaining <= quantity_received
  ),
  received_at timestamptz not null default now(),
  received_by uuid not null references auth.users(id),
  supplier_reference text,
  note text,
  created_at timestamptz not null default now(),
  constraint pharmacy_batches_product_fk
    foreign key (shop_id, product_id)
    references public.products(shop_id, id),
  constraint pharmacy_batches_branch_fk
    foreign key (shop_id, branch_id)
    references public.branches(shop_id, id),
  constraint pharmacy_batches_date_check
    check (manufactured_on is null or manufactured_on <= expiry_date),
  constraint pharmacy_batches_identity_unique
    unique (shop_id, branch_id, product_id, batch_number),
  constraint pharmacy_batches_id_tenant_unique
    unique (shop_id, id)
);

create index if not exists pharmacy_batches_fefo_idx
  on public.pharmacy_batches(shop_id, branch_id, product_id, expiry_date, received_at, id)
  where quantity_remaining > 0;

-- Append-only audit ledger. A final migration must add immutable-ledger triggers
-- and expose writes only through audited SECURITY DEFINER RPCs.
create table if not exists public.pharmacy_batch_movements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  product_id uuid not null,
  movement_type text not null check (movement_type in (
    'receipt','sale','return','adjustment_in','adjustment_out','quarantine','write_off'
  )),
  quantity_change numeric(14,3) not null check (quantity_change <> 0),
  reference_type text,
  reference_id uuid,
  reason text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint pharmacy_batch_movements_batch_fk
    foreign key (shop_id, batch_id)
    references public.pharmacy_batches(shop_id, id),
  constraint pharmacy_batch_movements_branch_fk
    foreign key (shop_id, branch_id)
    references public.branches(shop_id, id),
  constraint pharmacy_batch_movements_product_fk
    foreign key (shop_id, product_id)
    references public.products(shop_id, id)
);

create index if not exists pharmacy_batch_movements_batch_date_idx
  on public.pharmacy_batch_movements(shop_id, batch_id, created_at desc);

-- One row per product/batch consumed by a sale, so a single sale line can split
-- across multiple FEFO batches. Exact sale-item FK is intentionally deferred
-- until the deployed sale_items key structure is verified.
create table if not exists public.pharmacy_sale_batch_allocations (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  sale_id uuid not null,
  sale_item_id uuid not null,
  batch_id uuid not null,
  product_id uuid not null,
  quantity numeric(14,3) not null check (quantity > 0),
  expiry_date_snapshot date not null,
  allocated_at timestamptz not null default now(),
  constraint pharmacy_allocations_batch_fk
    foreign key (shop_id, batch_id)
    references public.pharmacy_batches(shop_id, id),
  constraint pharmacy_allocations_branch_fk
    foreign key (shop_id, branch_id)
    references public.branches(shop_id, id),
  constraint pharmacy_allocations_product_fk
    foreign key (shop_id, product_id)
    references public.products(shop_id, id)
);

create index if not exists pharmacy_allocations_sale_idx
  on public.pharmacy_sale_batch_allocations(shop_id, sale_id);
create index if not exists pharmacy_allocations_batch_idx
  on public.pharmacy_sale_batch_allocations(shop_id, batch_id);

-- Explicit, branch-scoped pharmacy capabilities. No implicit cashier rights.
create table if not exists public.pharmacy_staff_permissions (
  shop_id uuid not null references public.shops(id) on delete cascade,
  branch_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  permission_code text not null check (permission_code in (
    'pharmacy.catalogue.manage',
    'pharmacy.batch.receive',
    'pharmacy.stock.adjust',
    'pharmacy.expiry.view',
    'pharmacy.dispense'
  )),
  granted_by uuid not null references auth.users(id),
  granted_at timestamptz not null default now(),
  primary key (shop_id, branch_id, user_id, permission_code),
  constraint pharmacy_staff_permissions_branch_fk
    foreign key (shop_id, branch_id)
    references public.branches(shop_id, id)
);

-- Tenant/branch row filtering. Reads are branch-scoped; no client writes.
alter table public.pharmacy_product_details enable row level security;
alter table public.pharmacy_batches enable row level security;
alter table public.pharmacy_batch_movements enable row level security;
alter table public.pharmacy_sale_batch_allocations enable row level security;
alter table public.pharmacy_staff_permissions enable row level security;

drop policy if exists pharmacy_product_details_read on public.pharmacy_product_details;
create policy pharmacy_product_details_read on public.pharmacy_product_details
for select to authenticated
using (
  public.has_shop_role(shop_id, array['owner','manager','cashier','stockkeeper'])
  and exists (
    select 1 from public.shops s
    where s.id = pharmacy_product_details.shop_id and s.business_mode = 'pharmacy'
  )
);

drop policy if exists pharmacy_batches_read on public.pharmacy_batches;
create policy pharmacy_batches_read on public.pharmacy_batches
for select to authenticated
using (
  public.has_branch_access(shop_id, branch_id)
  and exists (
    select 1 from public.shops s
    where s.id = pharmacy_batches.shop_id and s.business_mode = 'pharmacy'
  )
);

drop policy if exists pharmacy_batch_movements_read on public.pharmacy_batch_movements;
create policy pharmacy_batch_movements_read on public.pharmacy_batch_movements
for select to authenticated
using (
  public.has_branch_access(shop_id, branch_id)
  and exists (
    select 1 from public.shops s
    where s.id = pharmacy_batch_movements.shop_id and s.business_mode = 'pharmacy'
  )
);

drop policy if exists pharmacy_allocations_read on public.pharmacy_sale_batch_allocations;
create policy pharmacy_allocations_read on public.pharmacy_sale_batch_allocations
for select to authenticated
using (
  public.has_branch_access(shop_id, branch_id)
  and exists (
    select 1 from public.shops s
    where s.id = pharmacy_sale_batch_allocations.shop_id and s.business_mode = 'pharmacy'
  )
);

drop policy if exists pharmacy_staff_permissions_read on public.pharmacy_staff_permissions;
create policy pharmacy_staff_permissions_read on public.pharmacy_staff_permissions
for select to authenticated
using (
  public.has_branch_access(shop_id, branch_id)
  and (
    user_id = (select auth.uid())
    or public.has_shop_role(shop_id, array['owner','manager'])
  )
);

revoke all on public.pharmacy_product_details,
  public.pharmacy_batches,
  public.pharmacy_batch_movements,
  public.pharmacy_sale_batch_allocations,
  public.pharmacy_staff_permissions
from anon, authenticated;

grant select on public.pharmacy_product_details,
  public.pharmacy_batches,
  public.pharmacy_batch_movements,
  public.pharmacy_sale_batch_allocations,
  public.pharmacy_staff_permissions
to authenticated;

comment on table public.pharmacy_batches is
'Branch-scoped pharmacy batch balances; mutate only through FEFO/receiving/adjustment RPCs.';
comment on table public.pharmacy_batch_movements is
'Pharmacy stock audit ledger; append-only writes through trusted RPCs only.';
comment on table public.pharmacy_sale_batch_allocations is
'FEFO batch allocations for each pharmacy sale item; a sale item may consume multiple batches.';

rollback;
