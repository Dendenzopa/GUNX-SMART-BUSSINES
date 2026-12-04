-- GUNX SMART BUSINESS: independent Central Main Stock / warehouse.
-- Warehouse receipts never mutate branch stock or the legacy POS aggregate.
-- Only a confirmed, idempotent warehouse-to-branch transfer changes branch/POS balances.
begin;

create table if not exists public.main_stock (
  shop_id uuid not null references public.shops(id) on delete cascade,
  product_id uuid not null,
  quantity numeric(14,3) not null default 0 check (quantity >= 0),
  reorder_level numeric(14,3) not null default 0 check (reorder_level >= 0),
  average_unit_cost numeric(14,2) not null default 0 check (average_unit_cost >= 0),
  updated_at timestamptz not null default now(),
  primary key (shop_id, product_id),
  foreign key (shop_id, product_id) references public.products(shop_id,id) on delete cascade
);
create index if not exists main_stock_low_idx
  on public.main_stock(shop_id,quantity) where quantity <= reorder_level;

create table if not exists public.main_stock_receipts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  idempotency_key text not null,
  request_hash text not null,
  note text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(shop_id,idempotency_key),
  unique(shop_id,id)
);
create table if not exists public.main_stock_receipt_items (
  shop_id uuid not null,
  receipt_id uuid not null,
  product_id uuid not null,
  quantity numeric(14,3) not null check(quantity>0),
  received_quantity numeric(14,3) not null check(received_quantity>0),
  received_unit_name text not null,
  conversion_factor numeric(14,3) not null check(conversion_factor>=1),
  purchase_unit_cost numeric(14,2) not null check(purchase_unit_cost>=0),
  base_unit_cost_snapshot numeric(14,2) not null check(base_unit_cost_snapshot>=0),
  primary key(receipt_id,product_id),
  foreign key(shop_id,receipt_id) references public.main_stock_receipts(shop_id,id) on delete restrict,
  foreign key(shop_id,product_id) references public.products(shop_id,id) on delete restrict
);

create table if not exists public.main_stock_transfers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  branch_id uuid not null,
  idempotency_key text not null,
  request_hash text not null,
  note text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(shop_id,idempotency_key),
  unique(shop_id,id),
  foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict
);
create table if not exists public.main_stock_transfer_items (
  shop_id uuid not null,
  transfer_id uuid not null,
  product_id uuid not null,
  quantity numeric(14,3) not null check(quantity>0),
  transferred_quantity numeric(14,3) not null check(transferred_quantity>0),
  transferred_unit_name text not null,
  conversion_factor numeric(14,3) not null check(conversion_factor>=1),
  primary key(transfer_id,product_id),
  foreign key(shop_id,transfer_id) references public.main_stock_transfers(shop_id,id) on delete restrict,
  foreign key(shop_id,product_id) references public.products(shop_id,id) on delete restrict
);

create table if not exists public.main_stock_movements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  product_id uuid not null,
  receipt_id uuid,
  transfer_id uuid,
  movement_type text not null check(movement_type in ('receive_in','transfer_out')),
  quantity_change numeric(14,3) not null check(quantity_change<>0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint main_stock_movements_sign_check check(
    (movement_type='receive_in' and quantity_change>0)
    or (movement_type='transfer_out' and quantity_change<0)
  ),
  constraint main_stock_movements_reference_check check(num_nonnulls(receipt_id,transfer_id)=1),
  foreign key(shop_id,product_id) references public.products(shop_id,id) on delete restrict,
  foreign key(shop_id,receipt_id) references public.main_stock_receipts(shop_id,id) on delete restrict,
  foreign key(shop_id,transfer_id) references public.main_stock_transfers(shop_id,id) on delete restrict
);
create unique index if not exists main_stock_movements_receipt_once
  on public.main_stock_movements(receipt_id,product_id) where receipt_id is not null;
create unique index if not exists main_stock_movements_transfer_once
  on public.main_stock_movements(transfer_id,product_id) where transfer_id is not null;
create index if not exists main_stock_movements_product_created_idx
  on public.main_stock_movements(shop_id,product_id,created_at desc);

-- A central-warehouse transfer is the only route that adds warehouse stock to a branch.
alter table public.branch_stock_movements add column if not exists sale_id uuid;
alter table public.branch_stock_movements add column if not exists pharmacy_receipt_id uuid;
alter table public.branch_stock_movements add column if not exists main_transfer_id uuid;
alter table public.branch_stock_movements drop constraint if exists branch_stock_movements_reference_check;
alter table public.branch_stock_movements add constraint branch_stock_movements_reference_check
  check(num_nonnulls(transfer_id,receipt_id,sale_id,pharmacy_receipt_id,adjustment_id,main_transfer_id)=1);
alter table public.branch_stock_movements drop constraint if exists branch_stock_movements_movement_type_check;
alter table public.branch_stock_movements add constraint branch_stock_movements_movement_type_check
  check(movement_type in ('transfer_out','transfer_in','receive_in','sale_out','main_transfer_in',
    'pharmacy_receive_in','pharmacy_opening_in','pharmacy_dispense_out','pharmacy_adjust_in','pharmacy_adjust_out',
    'adjustment_in','adjustment_out'));
alter table public.branch_stock_movements drop constraint if exists branch_stock_movements_sign_check;
alter table public.branch_stock_movements add constraint branch_stock_movements_sign_check check(
  (movement_type in ('transfer_out','sale_out','pharmacy_dispense_out','pharmacy_adjust_out','adjustment_out') and quantity_change<0)
  or (movement_type in ('transfer_in','receive_in','main_transfer_in','pharmacy_receive_in','pharmacy_opening_in','pharmacy_adjust_in','adjustment_in') and quantity_change>0)
);
alter table public.branch_stock_movements add constraint branch_stock_movements_main_transfer_fk
  foreign key(shop_id,main_transfer_id) references public.main_stock_transfers(shop_id,id) on delete restrict;
create unique index if not exists branch_stock_movements_main_transfer_once
  on public.branch_stock_movements(main_transfer_id,product_id,movement_type)
  where main_transfer_id is not null;

alter table public.main_stock enable row level security;
alter table public.main_stock_receipts enable row level security;
alter table public.main_stock_receipt_items enable row level security;
alter table public.main_stock_transfers enable row level security;
alter table public.main_stock_transfer_items enable row level security;
alter table public.main_stock_movements enable row level security;

create policy main_stock_authorized_read on public.main_stock for select to authenticated
using(public.has_shop_role(shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(shop_id,'stock.manage'));
create policy main_stock_receipts_authorized_read on public.main_stock_receipts for select to authenticated
using(public.has_shop_role(shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(shop_id,'stock.manage'));
create policy main_stock_receipt_items_authorized_read on public.main_stock_receipt_items for select to authenticated
using(exists(select 1 from public.main_stock_receipts r where r.shop_id=main_stock_receipt_items.shop_id
 and r.id=main_stock_receipt_items.receipt_id
 and (public.has_shop_role(r.shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(r.shop_id,'stock.manage'))));
create policy main_stock_transfers_authorized_read on public.main_stock_transfers for select to authenticated
using(public.has_shop_role(shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(shop_id,'stock.manage'));
create policy main_stock_transfer_items_authorized_read on public.main_stock_transfer_items for select to authenticated
using(exists(select 1 from public.main_stock_transfers t where t.shop_id=main_stock_transfer_items.shop_id
 and t.id=main_stock_transfer_items.transfer_id
 and (public.has_shop_role(t.shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(t.shop_id,'stock.manage'))));
create policy main_stock_movements_authorized_read on public.main_stock_movements for select to authenticated
using(public.has_shop_role(shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(shop_id,'stock.manage'));

revoke all on public.main_stock,public.main_stock_receipts,public.main_stock_receipt_items,
 public.main_stock_transfers,public.main_stock_transfer_items,public.main_stock_movements from public,anon,authenticated;
grant select(shop_id,product_id,quantity,reorder_level,updated_at) on public.main_stock to authenticated;
grant select(id,shop_id,idempotency_key,note,created_by,created_at) on public.main_stock_receipts to authenticated;
grant select(shop_id,receipt_id,product_id,quantity,received_quantity,received_unit_name,conversion_factor)
 on public.main_stock_receipt_items to authenticated;
grant select(id,shop_id,branch_id,idempotency_key,note,created_by,created_at) on public.main_stock_transfers to authenticated;
grant select(shop_id,transfer_id,product_id,quantity,transferred_quantity,transferred_unit_name,conversion_factor)
 on public.main_stock_transfer_items to authenticated;
grant select(id,shop_id,product_id,receipt_id,transfer_id,movement_type,quantity_change,created_by,created_at)
 on public.main_stock_movements to authenticated;
grant select(id,shop_id,branch_id,product_id,movement_type,quantity_change,main_transfer_id,created_at)
 on public.branch_stock_movements to authenticated;

create or replace function public.receive_main_stock_in_unit(
 p_shop_id uuid,p_items jsonb,p_idempotency_key text,p_note text default null
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_user uuid:=auth.uid(); v_receipt uuid; v_existing_hash text; v_hash text;
 v_item record; v_product public.products%rowtype; v_unit_name text;
 v_factor numeric(14,3); v_base_qty numeric(14,3); v_base_cost numeric(14,2);
 v_old_qty numeric(14,3); v_old_cost numeric(14,2); v_new_cost numeric(14,2);
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_shop_id is null or p_idempotency_key is null or length(trim(p_idempotency_key))<8 or length(p_idempotency_key)>120 then
  raise exception 'Business and valid idempotency key are required';
 end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>200 then
  raise exception 'Receiving must contain between 1 and 200 product lines';
 end if;
 if exists(select 1 from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric)
  where product_id is null or quantity is null or quantity<=0 or quantity>100000000
   or unit_cost is null or unit_cost<0 or unit_cost>999999999999) then
  raise exception 'Invalid product, quantity or purchase unit cost';
 end if;
 if (select count(*) from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric))
  <> (select count(distinct product_id) from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric)) then
  raise exception 'Duplicate product lines are not allowed';
 end if;
 if not exists(select 1 from public.shops where id=p_shop_id and business_mode='general_business') then
  raise exception 'PHARMACY_BATCH_REQUIRED: Pharmacy stock must be received with batch and expiry details';
 end if;
 if not (public.has_shop_role(p_shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(p_shop_id,'stock.manage')) then
  raise exception 'Main Stock receiving permission required' using errcode='42501';
 end if;
 v_hash:=md5(jsonb_build_object('items',p_items,'note',nullif(trim(p_note),''))::text);
 insert into public.main_stock_receipts(shop_id,idempotency_key,request_hash,note,created_by)
 values(p_shop_id,p_idempotency_key,v_hash,left(nullif(trim(p_note),''),500),v_user)
 on conflict(shop_id,idempotency_key) do nothing returning id into v_receipt;
 if v_receipt is null then
  select id,request_hash into v_receipt,v_existing_hash from public.main_stock_receipts
   where shop_id=p_shop_id and idempotency_key=p_idempotency_key for update;
  if v_existing_hash is distinct from v_hash then raise exception 'Idempotency key was already used with a different receiving request'; end if;
  return v_receipt;
 end if;
 for v_item in select x.product_id,x.quantity,x.unit_option_id,x.unit_cost
  from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric)
  order by x.product_id
 loop
  select * into v_product from public.products p where p.shop_id=p_shop_id and p.id=v_item.product_id and p.active for update;
  if not found then raise exception 'Product is missing, inactive, or belongs to another business'; end if;
  v_factor:=1; v_unit_name:=v_product.unit;
  if v_item.unit_option_id is not null then
   select conversion_factor,unit_name into v_factor,v_unit_name from public.product_unit_options
    where id=v_item.unit_option_id and shop_id=p_shop_id and product_id=v_item.product_id and active for share;
   if not found then raise exception 'Receiving unit is unavailable for this product'; end if;
  end if;
  v_base_qty:=round(v_item.quantity*v_factor,3);
  if v_base_qty<=0 or v_base_qty>100000000 then raise exception 'Converted base quantity is out of range'; end if;
  v_base_cost:=round(v_item.unit_cost/v_factor,2);
  insert into public.main_stock(shop_id,product_id,quantity,reorder_level,average_unit_cost)
   values(p_shop_id,v_product.id,0,v_product.reorder_level,0) on conflict(shop_id,product_id) do nothing;
  select quantity,average_unit_cost into v_old_qty,v_old_cost from public.main_stock
   where shop_id=p_shop_id and product_id=v_product.id for update;
  if v_old_qty+v_base_qty>100000000 then raise exception 'Main Stock quantity limit exceeded'; end if;
  v_new_cost:=case when v_old_qty>0
   then round(((v_old_qty*v_old_cost)+(v_base_qty*v_base_cost))/(v_old_qty+v_base_qty),2)
   else v_base_cost end;
  update public.main_stock set quantity=quantity+v_base_qty,average_unit_cost=v_new_cost,updated_at=now()
   where shop_id=p_shop_id and product_id=v_product.id;
  insert into public.main_stock_receipt_items(shop_id,receipt_id,product_id,quantity,received_quantity,
   received_unit_name,conversion_factor,purchase_unit_cost,base_unit_cost_snapshot)
   values(p_shop_id,v_receipt,v_product.id,v_base_qty,v_item.quantity,v_unit_name,v_factor,v_item.unit_cost,v_base_cost);
  insert into public.main_stock_movements(shop_id,product_id,receipt_id,movement_type,quantity_change,created_by)
   values(p_shop_id,v_product.id,v_receipt,'receive_in',v_base_qty,v_user);
 end loop;
 return v_receipt;
end $$;
revoke all on function public.receive_main_stock_in_unit(uuid,jsonb,text,text) from public,anon;
grant execute on function public.receive_main_stock_in_unit(uuid,jsonb,text,text) to authenticated;

create or replace function public.transfer_main_stock_to_branch(
 p_shop_id uuid,p_branch_id uuid,p_items jsonb,p_idempotency_key text,p_note text default null
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_user uuid:=auth.uid(); v_transfer uuid; v_existing_hash text; v_hash text;
 v_item record; v_product public.products%rowtype; v_factor numeric(14,3); v_unit_name text;
 v_base_qty numeric(14,3); v_main_qty numeric(14,3); v_main_cost numeric(14,2);
 v_branch_qty numeric(14,3); v_new_cost numeric(14,2);
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_shop_id is null or p_branch_id is null or p_idempotency_key is null
  or length(trim(p_idempotency_key))<8 or length(p_idempotency_key)>120 then raise exception 'Business, branch and valid idempotency key are required'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>200 then
  raise exception 'Transfer must contain between 1 and 200 product lines';
 end if;
 if exists(select 1 from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid)
  where product_id is null or quantity is null or quantity<=0 or quantity>100000000) then raise exception 'Invalid product or transfer quantity'; end if;
 if (select count(*) from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid))
  <> (select count(distinct product_id) from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid)) then raise exception 'Duplicate product lines are not allowed'; end if;
 if not exists(select 1 from public.shops where id=p_shop_id and business_mode='general_business') then raise exception 'Pharmacy stock must use batch/FEFO transfers'; end if;
 if not exists(select 1 from public.branches where shop_id=p_shop_id and id=p_branch_id and active) then raise exception 'Destination branch is missing or inactive'; end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then raise exception 'Not assigned to destination branch' using errcode='42501'; end if;
 if not (public.has_shop_role(p_shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(p_shop_id,'stock.manage')) then raise exception 'Stock transfer permission required' using errcode='42501'; end if;
 v_hash:=md5(jsonb_build_object('branch',p_branch_id,'items',p_items,'note',nullif(trim(p_note),''))::text);
 insert into public.main_stock_transfers(shop_id,branch_id,idempotency_key,request_hash,note,created_by)
  values(p_shop_id,p_branch_id,p_idempotency_key,v_hash,left(nullif(trim(p_note),''),500),v_user)
  on conflict(shop_id,idempotency_key) do nothing returning id into v_transfer;
 if v_transfer is null then
  select id,request_hash into v_transfer,v_existing_hash from public.main_stock_transfers
   where shop_id=p_shop_id and idempotency_key=p_idempotency_key for update;
  if v_existing_hash is distinct from v_hash then raise exception 'Idempotency key was already used with a different transfer request'; end if;
  return v_transfer;
 end if;
 -- Lock product rows in stable order before warehouse and branch balances.
 for v_item in select x.product_id from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid) order by x.product_id loop
  select * into v_product from public.products p where p.shop_id=p_shop_id and p.id=v_item.product_id and p.active for update;
  if not found then raise exception 'Product is missing, inactive, or belongs to another business'; end if;
  insert into public.main_stock(shop_id,product_id,quantity,reorder_level,average_unit_cost)
   values(p_shop_id,v_product.id,0,v_product.reorder_level,0) on conflict(shop_id,product_id) do nothing;
  insert into public.branch_stock(shop_id,branch_id,product_id,quantity,reorder_level)
   values(p_shop_id,p_branch_id,v_product.id,0,v_product.reorder_level) on conflict(branch_id,product_id) do nothing;
 end loop;
 perform 1 from public.main_stock m join (select distinct x.product_id from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid)) q
  on q.product_id=m.product_id where m.shop_id=p_shop_id order by m.product_id for update of m;
 perform 1 from public.branch_stock b join (select distinct x.product_id from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid)) q
  on q.product_id=b.product_id where b.shop_id=p_shop_id and b.branch_id=p_branch_id order by b.product_id for update of b;
 for v_item in select x.product_id,x.quantity,x.unit_option_id
  from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_option_id uuid) order by x.product_id
 loop
  select * into v_product from public.products p where p.shop_id=p_shop_id and p.id=v_item.product_id;
  v_factor:=1; v_unit_name:=v_product.unit;
  if v_item.unit_option_id is not null then
   if v_item.quantity<>trunc(v_item.quantity) then raise exception 'Package transfer quantities must be whole numbers'; end if;
   select conversion_factor,unit_name into v_factor,v_unit_name from public.product_unit_options
    where id=v_item.unit_option_id and shop_id=p_shop_id and product_id=v_item.product_id and active for share;
   if not found then raise exception 'Transfer unit is unavailable for this product'; end if;
  end if;
  v_base_qty:=round(v_item.quantity*v_factor,3);
  if v_base_qty<=0 or v_base_qty>100000000 then raise exception 'Converted transfer quantity is out of range'; end if;
  select quantity,average_unit_cost into v_main_qty,v_main_cost from public.main_stock
   where shop_id=p_shop_id and product_id=v_item.product_id;
  if v_main_qty<v_base_qty then raise exception 'Insufficient Main Stock for product %',v_product.name using errcode='23514'; end if;
  select quantity into v_branch_qty from public.branch_stock
   where shop_id=p_shop_id and branch_id=p_branch_id and product_id=v_item.product_id;
  if v_product.stock_quantity+v_base_qty>100000000 then raise exception 'Branch aggregate stock limit exceeded'; end if;
  v_new_cost:=case when v_product.stock_quantity>0
   then round(((v_product.stock_quantity*v_product.cost_price)+(v_base_qty*v_main_cost))/(v_product.stock_quantity+v_base_qty),2)
   else v_main_cost end;
  update public.main_stock set quantity=quantity-v_base_qty,updated_at=now()
   where shop_id=p_shop_id and product_id=v_item.product_id;
  update public.branch_stock set quantity=quantity+v_base_qty,updated_at=now()
   where shop_id=p_shop_id and branch_id=p_branch_id and product_id=v_item.product_id;
  update public.products set stock_quantity=stock_quantity+v_base_qty,cost_price=v_new_cost
   where shop_id=p_shop_id and id=v_item.product_id;
  insert into public.main_stock_transfer_items(shop_id,transfer_id,product_id,quantity,transferred_quantity,transferred_unit_name,conversion_factor)
   values(p_shop_id,v_transfer,v_item.product_id,v_base_qty,v_item.quantity,v_unit_name,v_factor);
  insert into public.main_stock_movements(shop_id,product_id,transfer_id,movement_type,quantity_change,created_by)
   values(p_shop_id,v_item.product_id,v_transfer,'transfer_out',-v_base_qty,v_user);
  insert into public.branch_stock_movements(shop_id,branch_id,product_id,main_transfer_id,movement_type,quantity_change,created_by)
   values(p_shop_id,p_branch_id,v_item.product_id,v_transfer,'main_transfer_in',v_base_qty,v_user);
 end loop;
 return v_transfer;
end $$;
revoke all on function public.transfer_main_stock_to_branch(uuid,uuid,jsonb,text,text) from public,anon;
grant execute on function public.transfer_main_stock_to_branch(uuid,uuid,jsonb,text,text) to authenticated;

create or replace function public.get_main_stock_costs(p_shop_id uuid)
returns table(product_id uuid,average_unit_cost numeric)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or not (public.has_shop_role(p_shop_id,array['owner','stockkeeper']::text[])
  or public.has_shop_permission(p_shop_id,'costs.view') or public.has_shop_permission(p_shop_id,'reports.profit')) then
  raise exception 'Main Stock cost visibility permission required' using errcode='42501';
 end if;
 return query select m.product_id,m.average_unit_cost from public.main_stock m where m.shop_id=p_shop_id order by m.product_id;
end $$;
revoke all on function public.get_main_stock_costs(uuid) from public,anon;
grant execute on function public.get_main_stock_costs(uuid) to authenticated;

comment on table public.main_stock is 'Independent central warehouse stock. Not included in branch POS availability until transferred to a branch.';
comment on function public.receive_main_stock_in_unit(uuid,jsonb,text,text) is 'Atomic, idempotent General Business receiving into Central Main Stock using server-owned package conversion. Does not mutate branch or POS stock.';
comment on function public.transfer_main_stock_to_branch(uuid,uuid,jsonb,text,text) is 'Atomically transfers Central Main Stock to one authorized branch, updates branch POS availability exactly once, and records both warehouse and branch movement ledgers.';

commit;
