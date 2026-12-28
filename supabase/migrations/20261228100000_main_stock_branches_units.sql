-- GUNX SMART BUSINESS: additive Main Stock + Branch foundation.
-- Feature branch only. Review before applying to any Supabase database.
-- Existing products.stock_quantity and historical sales are preserved.
begin;

create table if not exists public.shop_branches (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 name text not null, branch_code text not null,
 branch_type text not null default 'store' check (branch_type in ('main_stock','store')),
 active boolean not null default true, created_at timestamptz not null default now(),
 unique(shop_id,branch_code), unique(id,shop_id)
);
create unique index if not exists shop_branches_one_main_stock
 on public.shop_branches(shop_id) where branch_type='main_stock';

create table if not exists public.product_units (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete cascade,
 unit_code text not null, unit_name text not null,
 conversion_to_base numeric(18,6) not null check(conversion_to_base>0),
 is_base_unit boolean not null default false, created_at timestamptz not null default now(),
 unique(product_id,unit_code), unique(id,product_id,shop_id)
);
create unique index if not exists product_units_one_base
 on public.product_units(product_id) where is_base_unit;

create table if not exists public.product_unit_prices (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete cascade,
 unit_id uuid not null, price_type text not null check(price_type in ('retail','wholesale')),
 price numeric(14,2) not null check(price>=0), updated_at timestamptz not null default now(),
 unique(product_id,unit_id,price_type),
 foreign key(unit_id,product_id,shop_id) references public.product_units(id,product_id,shop_id) on delete cascade
);

create table if not exists public.branch_inventory (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 branch_id uuid not null, product_id uuid not null references public.products(id) on delete restrict,
 quantity_base numeric(18,3) not null default 0 check(quantity_base>=0),
 updated_at timestamptz not null default now(), unique(branch_id,product_id),
 foreign key(branch_id,shop_id) references public.shop_branches(id,shop_id) on delete cascade
);

create table if not exists public.stock_transfers (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 from_branch_id uuid not null, to_branch_id uuid not null,
 status text not null default 'draft' check(status in ('draft','completed','cancelled')),
 reference_number text, note text, created_by uuid references auth.users(id),
 completed_by uuid references auth.users(id), created_at timestamptz not null default now(),
 completed_at timestamptz, check(from_branch_id<>to_branch_id),
 foreign key(from_branch_id,shop_id) references public.shop_branches(id,shop_id),
 foreign key(to_branch_id,shop_id) references public.shop_branches(id,shop_id)
);
create table if not exists public.stock_transfer_items (
 id uuid primary key default gen_random_uuid(),
 transfer_id uuid not null references public.stock_transfers(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete restrict,
 unit_id uuid, quantity numeric(18,3) not null check(quantity>0),
 quantity_base numeric(18,3) not null check(quantity_base>0),
 unit_name_snapshot text not null, conversion_snapshot numeric(18,6) not null check(conversion_snapshot>0)
);

create table if not exists public.stock_purchases (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 branch_id uuid not null, supplier_name text, reference_number text,
 total_cost numeric(14,2) not null default 0 check(total_cost>=0), note text,
 received_by uuid references auth.users(id), received_at timestamptz not null default now(),
 foreign key(branch_id,shop_id) references public.shop_branches(id,shop_id)
);
create table if not exists public.stock_purchase_items (
 id uuid primary key default gen_random_uuid(),
 purchase_id uuid not null references public.stock_purchases(id) on delete cascade,
 product_id uuid not null references public.products(id) on delete restrict,
 unit_id uuid, quantity numeric(18,3) not null check(quantity>0),
 quantity_base numeric(18,3) not null check(quantity_base>0),
 unit_name_snapshot text not null, conversion_snapshot numeric(18,6) not null check(conversion_snapshot>0),
 unit_cost numeric(14,2) not null default 0 check(unit_cost>=0)
);

alter table public.sales add column if not exists branch_id uuid;
alter table public.sales add constraint sales_branch_shop_fk
 foreign key(branch_id,shop_id) references public.shop_branches(id,shop_id);
alter table public.stock_movements add column if not exists branch_id uuid;
alter table public.stock_movements add constraint stock_movements_branch_shop_fk
 foreign key(branch_id,shop_id) references public.shop_branches(id,shop_id);
alter table public.sale_items add column if not exists unit_code text;
alter table public.sale_items add column if not exists unit_name_snapshot text;
alter table public.sale_items add column if not exists quantity_base numeric(18,3);
alter table public.sale_items add column if not exists conversion_snapshot numeric(18,6);

-- Bootstrap Main Stock for existing shops. Legacy quantities are copied once; source column remains unchanged.
insert into public.shop_branches(shop_id,name,branch_code,branch_type)
select s.id,'Main Stock','MAIN','main_stock' from public.shops s
where not exists(select 1 from public.shop_branches b where b.shop_id=s.id and b.branch_type='main_stock');

insert into public.branch_inventory(shop_id,branch_id,product_id,quantity_base)
select p.shop_id,b.id,p.id,greatest(p.stock_quantity,0)
from public.products p join public.shop_branches b
 on b.shop_id=p.shop_id and b.branch_type='main_stock'
on conflict(branch_id,product_id) do nothing;

-- Current product unit becomes base unit (factor 1). No assumed wholesale prices.
insert into public.product_units(shop_id,product_id,unit_code,unit_name,conversion_to_base,is_base_unit)
select p.shop_id,p.id,lower(regexp_replace(trim(p.unit),'[^a-zA-Z0-9]+','_','g')),p.unit,1,true
from public.products p
where not exists(select 1 from public.product_units u where u.product_id=p.id and u.is_base_unit);

insert into public.product_unit_prices(shop_id,product_id,unit_id,price_type,price)
select u.shop_id,u.product_id,u.id,'retail',p.selling_price
from public.product_units u join public.products p on p.id=u.product_id
where u.is_base_unit on conflict(product_id,unit_id,price_type) do nothing;

create index if not exists branch_inventory_branch_product_idx on public.branch_inventory(branch_id,product_id);
create index if not exists stock_transfers_shop_date_idx on public.stock_transfers(shop_id,created_at desc);
create index if not exists stock_purchases_shop_date_idx on public.stock_purchases(shop_id,received_at desc);
create index if not exists sales_branch_date_idx on public.sales(branch_id,created_at desc);

-- RLS is enabled now; application-specific policies and atomic stock RPCs are a separate reviewed step.
alter table public.shop_branches enable row level security;
alter table public.product_units enable row level security;
alter table public.product_unit_prices enable row level security;
alter table public.branch_inventory enable row level security;
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_items enable row level security;
alter table public.stock_purchases enable row level security;
alter table public.stock_purchase_items enable row level security;

commit;
