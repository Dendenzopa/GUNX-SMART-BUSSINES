-- GUNX SMART BUSINESS: branch-specific receiving for General Business Mode.
-- Pharmacy is deliberately excluded; its stock must enter through medicine batches.
create table if not exists public.branch_stock_receipts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  branch_id uuid not null,
  idempotency_key text not null,
  request_hash text not null,
  note text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint branch_stock_receipts_idempotency_unique unique(shop_id,idempotency_key),
  constraint branch_stock_receipts_id_shop_unique unique(shop_id,id),
  foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict
);
create table if not exists public.branch_stock_receipt_items (
  shop_id uuid not null,
  receipt_id uuid not null,
  product_id uuid not null,
  quantity numeric(14,3) not null check(quantity>0),
  primary key(receipt_id,product_id),
  foreign key(shop_id,receipt_id) references public.branch_stock_receipts(shop_id,id) on delete restrict,
  foreign key(shop_id,product_id) references public.products(shop_id,id) on delete restrict
);

-- Extend the append-only branch movement ledger to record receiving and transfers.
alter table public.branch_stock_movements alter column transfer_id drop not null;
alter table public.branch_stock_movements
  add column if not exists receipt_id uuid;
alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_movement_type_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_movement_type_check
  check(movement_type in ('transfer_out','transfer_in','receive_in'));
alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_sign_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_sign_check
  -- Preserve negative sale_out entries for the branch-aware POS ledger.
  check (
    (movement_type='transfer_out' and quantity_change < 0)
    or (movement_type in ('transfer_in','receive_in') and quantity_change > 0)
    or (movement_type='sale_out' and quantity_change < 0)
  );
alter table public.branch_stock_movements
  add constraint branch_stock_movements_receipt_fk
  foreign key(shop_id,receipt_id)
  references public.branch_stock_receipts(shop_id,id) on delete restrict;
alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_once;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_reference_check
  check(num_nonnulls(transfer_id,receipt_id)=1);
drop index if exists public.branch_stock_movements_transfer_once;
create unique index branch_stock_movements_transfer_once
  on public.branch_stock_movements(transfer_id,product_id,movement_type)
  where transfer_id is not null;
create unique index if not exists branch_stock_movements_receipt_once
  on public.branch_stock_movements(receipt_id,product_id,movement_type)
  where receipt_id is not null;

alter table public.branch_stock_receipts enable row level security;
alter table public.branch_stock_receipt_items enable row level security;
drop policy if exists branch_stock_receipts_branch_read on public.branch_stock_receipts;
create policy branch_stock_receipts_branch_read on public.branch_stock_receipts
for select to authenticated using(public.has_branch_access(shop_id,branch_id));
drop policy if exists branch_stock_receipt_items_branch_read on public.branch_stock_receipt_items;
create policy branch_stock_receipt_items_branch_read on public.branch_stock_receipt_items
for select to authenticated using(exists(
 select 1 from public.branch_stock_receipts r
 where r.shop_id=branch_stock_receipt_items.shop_id
 and r.id=branch_stock_receipt_items.receipt_id
 and public.has_branch_access(r.shop_id,r.branch_id)
));
revoke all on public.branch_stock_receipts,public.branch_stock_receipt_items from anon,authenticated;
grant select on public.branch_stock_receipts,public.branch_stock_receipt_items to authenticated;

create or replace function public.receive_branch_stock(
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
 v_role_allowed boolean;
 v_mode text;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_shop_id is null or p_branch_id is null then raise exception 'Business and branch are required'; end if;
 if p_idempotency_key is null or length(trim(p_idempotency_key))<8 or length(p_idempotency_key)>128 then
   raise exception 'A valid idempotency key is required';
 end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>200 then
   raise exception 'Receiving must contain between 1 and 200 product lines';
 end if;
 if exists(select 1 from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric)
   where product_id is null or quantity is null or quantity<=0 or quantity>100000000) then
   raise exception 'Invalid product or quantity';
 end if;
 if (select count(*) from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric))
    <> (select count(distinct product_id) from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric)) then
   raise exception 'Duplicate product lines are not allowed';
 end if;
 select s.business_mode into v_mode from public.shops s where s.id=p_shop_id;
 if not found then raise exception 'Business not found'; end if;
 if v_mode<>'general_business' then
   raise exception 'PHARMACY_BATCH_REQUIRED: Pharmacy stock must be received with batch and expiry details';
 end if;
 if not exists(select 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active) then
   raise exception 'Branch not found or inactive';
 end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then
   raise exception 'Not assigned to this branch' using errcode='42501';
 end if;
 v_role_allowed:=public.has_shop_role(p_shop_id,array['owner','stockkeeper']::text[])
   or public.has_shop_permission(p_shop_id,'stock.manage');
 if not v_role_allowed then raise exception 'Stock receiving permission required' using errcode='42501'; end if;

 v_hash:=md5(jsonb_build_object('branch',p_branch_id,'items',p_items)::text);
 insert into public.branch_stock_receipts(shop_id,branch_id,idempotency_key,request_hash,note,created_by)
 values(p_shop_id,p_branch_id,p_idempotency_key,v_hash,left(nullif(trim(p_note),''),500),v_user)
 on conflict(shop_id,idempotency_key) do nothing returning id into v_receipt_id;
 if v_receipt_id is null then
   select id,request_hash into v_receipt_id,v_existing_hash
   from public.branch_stock_receipts where shop_id=p_shop_id and idempotency_key=p_idempotency_key for update;
   if v_existing_hash is distinct from v_hash then
     raise exception 'Idempotency key was already used with a different receiving request';
   end if;
   return v_receipt_id;
 end if;

 for v_item in select x.product_id,x.quantity
   from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric) order by x.product_id
 loop
   if not exists(select 1 from public.products p where p.id=v_item.product_id and p.shop_id=p_shop_id and p.active) then
     raise exception 'Product is missing, inactive, or belongs to another business';
   end if;
   insert into public.branch_stock(shop_id,branch_id,product_id,quantity,reorder_level)
   select p_shop_id,p_branch_id,p.id,0,p.reorder_level
   from public.products p where p.id=v_item.product_id
   on conflict(branch_id,product_id) do nothing;
 end loop;

 perform bs.product_id
 from public.branch_stock bs
 join (select distinct x.product_id from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric)) q
   on q.product_id=bs.product_id
 where bs.shop_id=p_shop_id and bs.branch_id=p_branch_id
 order by bs.product_id
 for update of bs;

 for v_item in select x.product_id,x.quantity
   from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric) order by x.product_id
 loop
   update public.branch_stock
   set quantity=quantity+v_item.quantity,updated_at=now()
   where shop_id=p_shop_id and branch_id=p_branch_id and product_id=v_item.product_id;
   -- Keep the legacy aggregate balance aligned until every client uses branch stock.
   update public.products
   set stock_quantity=stock_quantity+v_item.quantity
   where shop_id=p_shop_id and id=v_item.product_id;
   insert into public.branch_stock_receipt_items(shop_id,receipt_id,product_id,quantity)
   values(p_shop_id,v_receipt_id,v_item.product_id,v_item.quantity);
   insert into public.branch_stock_movements(
     shop_id,branch_id,product_id,receipt_id,movement_type,quantity_change,created_by
   ) values(p_shop_id,p_branch_id,v_item.product_id,v_receipt_id,'receive_in',v_item.quantity,v_user);
 end loop;
 return v_receipt_id;
end;
$$;
revoke all on function public.receive_branch_stock(uuid,uuid,jsonb,text,text) from public,anon;
grant execute on function public.receive_branch_stock(uuid,uuid,jsonb,text,text) to authenticated;

-- Backward-compatible receiving adapter for older app clients.
-- Until the app exposes branch selection, legacy receiving is routed to the tenant's
-- primary branch. New clients should call receive_branch_stock with an explicit branch.
create or replace function public.receive_stock(p_shop_id uuid,p_product_id uuid,p_quantity numeric,p_note text default null)
returns numeric
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
 v_branch_id uuid;
 v_receipt_id uuid;
 v_new_quantity numeric(14,3);
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_quantity is null or p_quantity<=0 or p_quantity>100000000 then
   raise exception 'A positive receiving quantity is required';
 end if;
 select b.id into v_branch_id
 from public.branches b
 where b.shop_id=p_shop_id and b.is_primary and b.active;
 if v_branch_id is null then raise exception 'PRIMARY_BRANCH_REQUIRED: create an active primary branch first'; end if;
 v_receipt_id:=public.receive_branch_stock(
   p_shop_id,v_branch_id,
   jsonb_build_array(jsonb_build_object('product_id',p_product_id,'quantity',p_quantity)),
   'legacy-receive-'||gen_random_uuid()::text,p_note
 );
 select p.stock_quantity into v_new_quantity
 from public.products p where p.shop_id=p_shop_id and p.id=p_product_id;
 if v_new_quantity is null then raise exception 'Product not found'; end if;
 return v_new_quantity;
end;
$$;
revoke all on function public.receive_stock(uuid,uuid,numeric,text) from public,anon;
grant execute on function public.receive_stock(uuid,uuid,numeric,text) to authenticated;
