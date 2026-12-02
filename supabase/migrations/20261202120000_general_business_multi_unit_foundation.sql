-- GUNX SMART BUSINESS: General Business multi-unit catalogue and receiving foundation.
-- Stock is always stored in the product's base unit. Pack conversions are server-owned.
-- Pharmacy remains on its separate batch/FEFO workflow.

create table if not exists public.product_unit_options (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  product_id uuid not null,
  unit_name text not null check (length(trim(unit_name)) between 1 and 40),
  conversion_factor numeric(14,3) not null check (conversion_factor >= 1 and conversion_factor <= 1000000),
  selling_price numeric(14,2) not null check (selling_price >= 0 and selling_price <= 999999999999),
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_unit_options_product_unit_unique unique(shop_id,product_id,unit_name),
  constraint product_unit_options_shop_product_id_unique unique(shop_id,product_id,id),
  foreign key(shop_id,product_id) references public.products(shop_id,id) on delete cascade
);

create index if not exists product_unit_options_active_idx
  on public.product_unit_options(shop_id,product_id,active);

alter table public.product_unit_options enable row level security;
drop policy if exists product_unit_options_member_read on public.product_unit_options;
create policy product_unit_options_member_read on public.product_unit_options
for select to authenticated using(public.is_shop_member(shop_id));
revoke all on public.product_unit_options from anon,authenticated;
grant select on public.product_unit_options to authenticated;

-- Sale lines retain base-unit quantity/cost for existing profit and refund maths,
-- while these snapshots preserve what the cashier actually sold.
alter table public.sale_items add column if not exists sale_unit_name text;
alter table public.sale_items add column if not exists sale_unit_quantity numeric(14,3);
alter table public.sale_items add column if not exists unit_conversion_factor numeric(14,3);
alter table public.sale_items add column if not exists sale_unit_price numeric(14,2);
alter table public.sale_items add column if not exists product_unit_option_id uuid;
create unique index if not exists product_unit_options_product_id_id_unique
  on public.product_unit_options(product_id,id);
create unique index if not exists product_unit_options_casefold_unit_unique
  on public.product_unit_options(shop_id,product_id,lower(unit_name));
alter table public.sale_items drop constraint if exists sale_items_product_unit_option_fk;
alter table public.sale_items add constraint sale_items_product_unit_option_fk
  foreign key(product_id,product_unit_option_id)
  references public.product_unit_options(product_id,id) on delete restrict;
alter table public.branch_stock_receipt_items add column if not exists received_quantity numeric(14,3);
alter table public.branch_stock_receipt_items add column if not exists received_unit_name text;
alter table public.branch_stock_receipt_items add column if not exists conversion_factor numeric(14,3);
alter table public.branch_stock_receipt_items add column if not exists purchase_unit_cost numeric(14,2);
alter table public.branch_stock_receipt_items add column if not exists base_unit_cost_snapshot numeric(14,2);

create or replace function public.save_product_unit_option(
  p_shop_id uuid,
  p_product_id uuid,
  p_unit_name text,
  p_conversion_factor numeric,
  p_selling_price numeric,
  p_unit_option_id uuid default null,
  p_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_id uuid;
  v_base_unit text;
  v_mode text;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_shop_id is null or p_product_id is null then raise exception 'Business and product are required'; end if;
  if p_unit_name is null or length(trim(p_unit_name)) not between 1 and 40
     or p_conversion_factor is null or p_conversion_factor < 1 or p_conversion_factor > 1000000
     or p_selling_price is null or p_selling_price < 0 or p_selling_price > 999999999999 then
    raise exception 'Invalid unit name, conversion factor or selling price';
  end if;
  if not (public.has_shop_role(p_shop_id,array['owner']::text[])
      or public.has_shop_permission(p_shop_id,'products.manage')) then
    raise exception 'Product management permission required' using errcode='42501';
  end if;
  select s.business_mode,p.unit into v_mode,v_base_unit
  from public.shops s join public.products p on p.shop_id=s.id
  where s.id=p_shop_id and p.id=p_product_id and p.active
  for update of p;
  if not found then raise exception 'Product not found or inactive'; end if;
  if v_mode is distinct from 'general_business' then
    raise exception 'PHARMACY_UNIT_FLOW_REQUIRED: Pharmacy units are managed with medicine details and FEFO batches';
  end if;
  if lower(trim(p_unit_name))=lower(trim(v_base_unit)) then
    raise exception 'The base unit already exists; edit the base product price instead';
  end if;
  if p_unit_option_id is null then
    select id into p_unit_option_id
    from public.product_unit_options
    where shop_id=p_shop_id and product_id=p_product_id
      and lower(unit_name)=lower(trim(p_unit_name))
    limit 1;
  else
    if exists(
      select 1 from public.product_unit_options
      where shop_id=p_shop_id and product_id=p_product_id
        and lower(unit_name)=lower(trim(p_unit_name)) and id<>p_unit_option_id
    ) then raise exception 'A unit with this name already exists for the product'; end if;
  end if;

  if p_unit_option_id is null then
    insert into public.product_unit_options(shop_id,product_id,unit_name,conversion_factor,selling_price,active,created_by)
    values(p_shop_id,p_product_id,trim(p_unit_name),p_conversion_factor,p_selling_price,coalesce(p_active,true),auth.uid())
    on conflict(shop_id,product_id,unit_name) do update
      set conversion_factor=excluded.conversion_factor,
          selling_price=excluded.selling_price,
          active=excluded.active,
          updated_at=now()
    returning id into v_id;
  else
    update public.product_unit_options
    set unit_name=trim(p_unit_name),conversion_factor=p_conversion_factor,
        selling_price=p_selling_price,active=coalesce(p_active,true),updated_at=now()
    where id=p_unit_option_id and shop_id=p_shop_id and product_id=p_product_id
    returning id into v_id;
    if v_id is null then raise exception 'Unit option not found for this product'; end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.save_product_unit_option(uuid,uuid,text,numeric,numeric,uuid,boolean) from public,anon;
grant execute on function public.save_product_unit_option(uuid,uuid,text,numeric,numeric,uuid,boolean) to authenticated;

create or replace function public.receive_branch_stock_in_unit(
  p_shop_id uuid,
  p_branch_id uuid,
  p_items jsonb,
  p_idempotency_key text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_user uuid:=auth.uid();
  v_receipt_id uuid;
  v_existing_hash text;
  v_hash text;
  v_item record;
  v_product public.products%rowtype;
  v_unit_name text;
  v_factor numeric(14,3);
  v_base_qty numeric(14,3);
  v_base_cost numeric(14,2);
  v_new_cost numeric(14,2);
  v_mode text;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_shop_id is null or p_branch_id is null then raise exception 'Business and branch are required'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key))<8 or length(p_idempotency_key)>128 then
    raise exception 'A valid idempotency key is required';
  end if;
  if p_items is null or jsonb_typeof(p_items)<>'array'
     or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>200 then
    raise exception 'Receiving must contain between 1 and 200 product lines';
  end if;
  if exists(
    select 1 from jsonb_to_recordset(p_items)
      x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric)
    where product_id is null or quantity is null or quantity<=0 or quantity>100000000
       or unit_cost is null or unit_cost<0 or unit_cost>999999999999
  ) then raise exception 'Invalid product, quantity or purchase unit cost'; end if;
  if (select count(*) from jsonb_to_recordset(p_items)
        x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric))
     <> (select count(distinct product_id) from jsonb_to_recordset(p_items)
        x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric)) then
    raise exception 'Duplicate product lines are not allowed';
  end if;
  select business_mode into v_mode from public.shops where id=p_shop_id;
  if not found then raise exception 'Business not found'; end if;
  if v_mode is distinct from 'general_business' then
    raise exception 'PHARMACY_BATCH_REQUIRED: Pharmacy stock must be received with batch and expiry details';
  end if;
  if not exists(select 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active) then
    raise exception 'Branch not found or inactive';
  end if;
  if not public.has_branch_access(p_shop_id,p_branch_id) then
    raise exception 'Not assigned to this branch' using errcode='42501';
  end if;
  if not (public.has_shop_role(p_shop_id,array['owner','stockkeeper']::text[])
      or public.has_shop_permission(p_shop_id,'stock.manage')) then
    raise exception 'Stock receiving permission required' using errcode='42501';
  end if;

  v_hash:=md5(jsonb_build_object('branch',p_branch_id,'items',p_items,'note',nullif(trim(p_note),''))::text);
  insert into public.branch_stock_receipts(shop_id,branch_id,idempotency_key,request_hash,note,created_by)
  values(p_shop_id,p_branch_id,'unit-'||p_idempotency_key,v_hash,left(nullif(trim(p_note),''),500),v_user)
  on conflict(shop_id,idempotency_key) do nothing returning id into v_receipt_id;
  if v_receipt_id is null then
    select id,request_hash into v_receipt_id,v_existing_hash
    from public.branch_stock_receipts
    where shop_id=p_shop_id and idempotency_key='unit-'||p_idempotency_key
    for update;
    if v_existing_hash is distinct from v_hash then
      raise exception 'Idempotency key was already used with a different receiving request';
    end if;
    return v_receipt_id;
  end if;

  -- Lock products in a stable order before changing aggregate stock or weighted cost.
  perform p.id
  from public.products p
  join (select distinct x.product_id
        from jsonb_to_recordset(p_items)
          x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric)) q
    on q.product_id=p.id
  where p.shop_id=p_shop_id
  order by p.id
  for update of p;

  for v_item in
    select x.product_id,x.quantity,x.unit_option_id,x.unit_cost
    from jsonb_to_recordset(p_items)
      x(product_id uuid,quantity numeric,unit_option_id uuid,unit_cost numeric)
    order by x.product_id
  loop
    select * into v_product from public.products p
    where p.shop_id=p_shop_id and p.id=v_item.product_id and p.active
    for update;
    if not found then raise exception 'Product is missing, inactive, or belongs to another business'; end if;

    v_factor:=1;
    v_unit_name:=v_product.unit;
    if v_item.unit_option_id is not null then
      select u.conversion_factor,u.unit_name into v_factor,v_unit_name
      from public.product_unit_options u
      where u.id=v_item.unit_option_id and u.shop_id=p_shop_id
        and u.product_id=v_item.product_id and u.active
      for share;
      if not found then raise exception 'Receiving unit is unavailable for this product'; end if;
    end if;
    v_base_qty:=round(v_item.quantity*v_factor,3);
    if v_base_qty<=0 or v_base_qty>100000000 then raise exception 'Converted base quantity is out of range'; end if;
    v_base_cost:=round(v_item.unit_cost/v_factor,2);

    insert into public.branch_stock(shop_id,branch_id,product_id,quantity,reorder_level)
    values(p_shop_id,p_branch_id,v_product.id,0,v_product.reorder_level)
    on conflict(branch_id,product_id) do nothing;
    perform 1 from public.branch_stock bs
    where bs.shop_id=p_shop_id and bs.branch_id=p_branch_id and bs.product_id=v_product.id
    for update;

    if v_product.stock_quantity+v_base_qty>100000000 then raise exception 'Stock quantity limit exceeded'; end if;
    if v_product.stock_quantity>0 then
      v_new_cost:=round(((v_product.stock_quantity*v_product.cost_price)+(v_base_qty*v_base_cost))
                        /(v_product.stock_quantity+v_base_qty),2);
    else
      v_new_cost:=v_base_cost;
    end if;

    update public.branch_stock
    set quantity=quantity+v_base_qty,updated_at=now()
    where shop_id=p_shop_id and branch_id=p_branch_id and product_id=v_product.id;
    update public.products
    set stock_quantity=stock_quantity+v_base_qty,cost_price=v_new_cost
    where shop_id=p_shop_id and id=v_product.id;

    insert into public.branch_stock_receipt_items(
      shop_id,receipt_id,product_id,quantity,received_quantity,received_unit_name,
      conversion_factor,purchase_unit_cost,base_unit_cost_snapshot
    ) values(
      p_shop_id,v_receipt_id,v_product.id,v_base_qty,v_item.quantity,v_unit_name,
      v_factor,v_item.unit_cost,v_base_cost
    );
    insert into public.branch_stock_movements(
      shop_id,branch_id,product_id,receipt_id,movement_type,quantity_change,created_by
    ) values(p_shop_id,p_branch_id,v_product.id,v_receipt_id,'receive_in',v_base_qty,v_user);
  end loop;
  return v_receipt_id;
end;
$$;
revoke all on function public.receive_branch_stock_in_unit(uuid,uuid,jsonb,text,text) from public,anon;
grant execute on function public.receive_branch_stock_in_unit(uuid,uuid,jsonb,text,text) to authenticated;

comment on table public.product_unit_options is
  'General Business selling/receiving units. conversion_factor maps one selected unit to base stock units; stock is never stored in packs.';
comment on function public.receive_branch_stock_in_unit(uuid,uuid,jsonb,text,text) is
  'Atomic General Business receiving in base or configured pack units; updates branch and aggregate stock once, stores unit snapshots, and recalculates weighted average base-unit cost.';
