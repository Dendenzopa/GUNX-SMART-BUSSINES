-- GUNX SMART BUSINESS: atomic, idempotent, auditable inter-branch stock transfers.
-- No direct client writes: all quantity changes happen inside transfer_branch_stock().
create table if not exists public.branch_stock_transfers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  from_branch_id uuid not null,
  to_branch_id uuid not null,
  idempotency_key text not null,
  request_hash text not null,
  status text not null default 'completed' check (status = 'completed'),
  note text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint branch_stock_transfers_distinct_branches check (from_branch_id <> to_branch_id),
  constraint branch_stock_transfers_idempotency_unique unique (shop_id,idempotency_key),
  constraint branch_stock_transfers_from_fk foreign key (shop_id,from_branch_id)
    references public.branches(shop_id,id) on delete restrict,
  constraint branch_stock_transfers_to_fk foreign key (shop_id,to_branch_id)
    references public.branches(shop_id,id) on delete restrict,
  constraint branch_stock_transfers_id_shop_unique unique (shop_id,id)
);

create table if not exists public.branch_stock_transfer_items (
  shop_id uuid not null,
  transfer_id uuid not null,
  product_id uuid not null,
  quantity numeric(14,3) not null check (quantity > 0),
  primary key (transfer_id,product_id),
  foreign key (shop_id,transfer_id)
    references public.branch_stock_transfers(shop_id,id) on delete restrict,
  foreign key (shop_id,product_id)
    references public.products(shop_id,id) on delete restrict
);

-- Immutable audit ledger: one negative source row and one positive destination row per product.
create table if not exists public.branch_stock_movements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  transfer_id uuid not null,
  movement_type text not null check (movement_type in ('transfer_out','transfer_in')),
  quantity_change numeric(14,3) not null check (quantity_change <> 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint branch_stock_movements_sign_check check (
    (movement_type='transfer_out' and quantity_change < 0)
    or (movement_type='transfer_in' and quantity_change > 0)
  ),
  constraint branch_stock_movements_once unique (transfer_id,product_id,movement_type),
  foreign key (shop_id,branch_id) references public.branches(shop_id,id) on delete restrict,
  foreign key (shop_id,product_id) references public.products(shop_id,id) on delete restrict,
  foreign key (shop_id,transfer_id) references public.branch_stock_transfers(shop_id,id) on delete restrict
);

create index if not exists branch_stock_transfers_shop_created_idx
  on public.branch_stock_transfers(shop_id,created_at desc);
create index if not exists branch_stock_movements_branch_product_idx
  on public.branch_stock_movements(shop_id,branch_id,product_id,created_at desc);

alter table public.branch_stock_transfers enable row level security;
alter table public.branch_stock_transfer_items enable row level security;
alter table public.branch_stock_movements enable row level security;

drop policy if exists branch_stock_transfers_branch_read on public.branch_stock_transfers;
create policy branch_stock_transfers_branch_read on public.branch_stock_transfers
for select to authenticated
using (
  public.has_branch_access(shop_id,from_branch_id)
  and public.has_branch_access(shop_id,to_branch_id)
);

drop policy if exists branch_stock_transfer_items_branch_read on public.branch_stock_transfer_items;
create policy branch_stock_transfer_items_branch_read on public.branch_stock_transfer_items
for select to authenticated
using (exists (
  select 1 from public.branch_stock_transfers t
  where t.shop_id=branch_stock_transfer_items.shop_id
    and t.id=branch_stock_transfer_items.transfer_id
    and public.has_branch_access(t.shop_id,t.from_branch_id)
    and public.has_branch_access(t.shop_id,t.to_branch_id)
));

drop policy if exists branch_stock_movements_branch_read on public.branch_stock_movements;
create policy branch_stock_movements_branch_read on public.branch_stock_movements
for select to authenticated
using (public.has_branch_access(shop_id,branch_id));

revoke all on public.branch_stock_transfers,public.branch_stock_transfer_items,public.branch_stock_movements from anon,authenticated;
grant select on public.branch_stock_transfers,public.branch_stock_transfer_items,public.branch_stock_movements to authenticated;

create or replace function public.transfer_branch_stock(
  p_shop_id uuid,
  p_from_branch_id uuid,
  p_to_branch_id uuid,
  p_items jsonb,
  p_idempotency_key text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_transfer_id uuid;
  v_existing_hash text;
  v_hash text;
  v_item record;
  v_source_qty numeric(14,3);
  v_permission boolean;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_shop_id is null or p_from_branch_id is null or p_to_branch_id is null
     or p_from_branch_id=p_to_branch_id then
    raise exception 'Invalid transfer branches';
  end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 8
     or length(p_idempotency_key)>128 then
    raise exception 'A valid idempotency key is required';
  end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0
     or jsonb_array_length(p_items)>200 then
    raise exception 'Transfer must contain between 1 and 200 product lines';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric)
    where product_id is null or quantity is null or quantity<=0 or quantity>100000000
  ) then raise exception 'Invalid product or quantity in transfer'; end if;
  if (select count(*) from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric))
     <> (select count(distinct product_id) from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric)) then
    raise exception 'Duplicate product lines are not allowed';
  end if;

  if not exists(select 1 from public.branches where id=p_from_branch_id and shop_id=p_shop_id and active)
     or not exists(select 1 from public.branches where id=p_to_branch_id and shop_id=p_shop_id and active) then
    raise exception 'Both branches must belong to this business and be active';
  end if;
  if not public.has_branch_access(p_shop_id,p_from_branch_id)
     or not public.has_branch_access(p_shop_id,p_to_branch_id) then
    raise exception 'You must be assigned to both branches to transfer stock' using errcode='42501';
  end if;

  v_permission := public.has_shop_role(p_shop_id,array['owner','stockkeeper']::text[])
    or public.has_shop_permission(p_shop_id,'stock.manage');
  if not v_permission then
    raise exception 'Stock transfer permission required' using errcode='42501';
  end if;

  v_hash := md5(jsonb_build_object(
    'from',p_from_branch_id,'to',p_to_branch_id,'items',p_items
  )::text);

  insert into public.branch_stock_transfers(
    shop_id,from_branch_id,to_branch_id,idempotency_key,request_hash,note,created_by
  ) values (
    p_shop_id,p_from_branch_id,p_to_branch_id,p_idempotency_key,v_hash,left(nullif(trim(p_note),''),500),v_user
  )
  on conflict (shop_id,idempotency_key) do nothing
  returning id into v_transfer_id;

  if v_transfer_id is null then
    select id,request_hash into v_transfer_id,v_existing_hash
    from public.branch_stock_transfers
    where shop_id=p_shop_id and idempotency_key=p_idempotency_key
    for update;
    if v_existing_hash is distinct from v_hash then
      raise exception 'Idempotency key was already used with a different transfer request';
    end if;
    return v_transfer_id;
  end if;

  -- Ensure both rows exist before locking; ordering below prevents opposite-direction deadlocks.
  for v_item in
    select x.product_id,x.quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric)
    order by x.product_id
  loop
    if not exists(select 1 from public.products p where p.id=v_item.product_id and p.shop_id=p_shop_id and p.active) then
      raise exception 'Product is missing, inactive, or belongs to another business';
    end if;
    insert into public.branch_stock(shop_id,branch_id,product_id,quantity,reorder_level)
    values (p_shop_id,p_from_branch_id,v_item.product_id,0,0),
           (p_shop_id,p_to_branch_id,v_item.product_id,0,0)
    on conflict (branch_id,product_id) do nothing;
  end loop;

  -- Lock every affected balance in stable branch/product order for concurrency safety.
  perform bs.branch_id
  from public.branch_stock bs
  join (select distinct x.product_id from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric)) q
    on q.product_id=bs.product_id
  where bs.shop_id=p_shop_id and bs.branch_id in (p_from_branch_id,p_to_branch_id)
  order by bs.branch_id,bs.product_id
  for update of bs;

  for v_item in
    select x.product_id,x.quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric)
    order by x.product_id
  loop
    select quantity into v_source_qty from public.branch_stock
    where shop_id=p_shop_id and branch_id=p_from_branch_id and product_id=v_item.product_id;
    if v_source_qty < v_item.quantity then
      raise exception 'Insufficient source branch stock for product %',v_item.product_id
        using errcode='23514';
    end if;
    update public.branch_stock
      set quantity=quantity-v_item.quantity,updated_at=now()
      where shop_id=p_shop_id and branch_id=p_from_branch_id and product_id=v_item.product_id;
    update public.branch_stock
      set quantity=quantity+v_item.quantity,updated_at=now()
      where shop_id=p_shop_id and branch_id=p_to_branch_id and product_id=v_item.product_id;

    insert into public.branch_stock_transfer_items(shop_id,transfer_id,product_id,quantity)
    values(p_shop_id,v_transfer_id,v_item.product_id,v_item.quantity);
    insert into public.branch_stock_movements(
      shop_id,branch_id,product_id,transfer_id,movement_type,quantity_change,created_by
    ) values
      (p_shop_id,p_from_branch_id,v_item.product_id,v_transfer_id,'transfer_out',-v_item.quantity,v_user),
      (p_shop_id,p_to_branch_id,v_item.product_id,v_transfer_id,'transfer_in',v_item.quantity,v_user);
  end loop;

  return v_transfer_id;
end;
$$;

revoke all on function public.transfer_branch_stock(uuid,uuid,uuid,jsonb,text,text) from public,anon;
grant execute on function public.transfer_branch_stock(uuid,uuid,uuid,jsonb,text,text) to authenticated;

comment on function public.transfer_branch_stock(uuid,uuid,uuid,jsonb,text,text) is
'Atomically transfers stock between two assigned branches, with permission checks, row locks, idempotency and immutable movement audit rows.';
