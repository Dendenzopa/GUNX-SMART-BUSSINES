-- GUNX SMART BUSINESS: branch-aware General Business checkout.
-- Clone the currently deployed checkout implementation so quota, payment,
-- price-validation, customer and debt guards remain intact. Fail closed if its
-- expected stock/idempotency contract has drifted.
alter table public.sales add column if not exists branch_id uuid;
alter table public.sales add constraint sales_branch_fk
  foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict;
create unique index if not exists sales_shop_id_id_unique on public.sales(shop_id,id);
create index if not exists sales_shop_branch_created_idx on public.sales(shop_id,branch_id,created_at desc);
update public.sales s
set branch_id=b.id
from public.branches b
where b.shop_id=s.shop_id and b.is_primary and s.branch_id is null;


alter table public.checkout_requests add column if not exists branch_id uuid;
alter table public.checkout_requests add constraint checkout_requests_branch_fk
  foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict;
update public.checkout_requests cr
set branch_id=s.branch_id
from public.sales s
where s.shop_id=cr.shop_id and s.id=cr.sale_id and cr.branch_id is null;


alter table public.stock_movements add column if not exists branch_id uuid;
alter table public.stock_movements add constraint stock_movements_branch_fk
  foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict;
create index if not exists stock_movements_shop_branch_created_idx
  on public.stock_movements(shop_id,branch_id,created_at desc);
update public.stock_movements sm
set branch_id=b.id
from public.branches b
where b.shop_id=sm.shop_id and b.is_primary and sm.branch_id is null;

-- Existing employees and newly accepted invitations start on the primary branch.
-- Boss can subsequently assign additional branches through the owner workflow.
insert into public.shop_member_branches(shop_id,branch_id,user_id,assigned_by)
select sm.shop_id,b.id,sm.user_id,s.owner_id
from public.shop_members sm
join public.shops s on s.id=sm.shop_id
join public.branches b on b.shop_id=sm.shop_id and b.is_primary
where sm.role<>'owner'
on conflict do nothing;

create or replace function public.assign_new_member_to_primary_branch()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $assign_primary_branch$
declare v_owner_id uuid;
begin
 if new.role='owner' then return new; end if;
 select owner_id into v_owner_id from public.shops where id=new.shop_id;
 insert into public.shop_member_branches(shop_id,branch_id,user_id,assigned_by)
 select new.shop_id,b.id,new.user_id,v_owner_id
 from public.branches b
 where b.shop_id=new.shop_id and b.is_primary
 on conflict do nothing;
 return new;
end;
$assign_primary_branch$;
revoke all on function public.assign_new_member_to_primary_branch() from public,anon,authenticated;
drop trigger if exists shop_member_assign_primary_branch on public.shop_members;
create trigger shop_member_assign_primary_branch
after insert on public.shop_members
for each row execute function public.assign_new_member_to_primary_branch();

alter table public.branch_stock_movements add column if not exists sale_id uuid;
alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_movement_type_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_movement_type_check
  check(movement_type in ('transfer_out','transfer_in','receive_in','sale_out'));
alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_reference_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_reference_check
  check(num_nonnulls(transfer_id,receipt_id,sale_id)=1);
alter table public.branch_stock_movements
  add constraint branch_stock_movements_sale_fk
  foreign key(shop_id,sale_id) references public.sales(shop_id,id) on delete restrict;
create unique index if not exists branch_stock_movements_sale_once
  on public.branch_stock_movements(sale_id,product_id,movement_type)
  where sale_id is not null;

do $branch_checkout$
declare
  v_def text;
  v_old text;
begin
  -- Support both deployed checkout baselines: the original six-argument RPC
  -- and the newer seven-argument RPC with a server-checked expected total.
  if to_regprocedure('public.checkout_sale(uuid,uuid,jsonb,text,numeric,uuid,numeric)') is not null then
    v_def:=pg_get_functiondef('public.checkout_sale(uuid,uuid,jsonb,text,numeric,uuid,numeric)'::regprocedure);
  elsif to_regprocedure('public.checkout_sale(uuid,uuid,jsonb,text,numeric,uuid)') is not null then
    v_def:=pg_get_functiondef('public.checkout_sale(uuid,uuid,jsonb,text,numeric,uuid)'::regprocedure);
    v_old:='p_customer_id uuid DEFAULT NULL::uuid';
    if position(v_old in v_def)=0 then raise exception 'Checkout customer parameter contract drifted'; end if;
    v_def:=replace(v_def,v_old,'p_customer_id uuid DEFAULT NULL::uuid, p_expected_total numeric DEFAULT NULL::numeric');
    v_old:='v_paid := coalesce(p_amount_paid, case when p_payment_method = ''credit'' then 0 else v_total end);';
    if position(v_old in v_def)=0 then raise exception 'Checkout total calculation contract drifted'; end if;
    v_def:=replace(v_def,v_old,E'if p_expected_total is not null and round(p_expected_total,2) <> round(v_total,2) then\n    raise exception ''Checkout total changed; refresh cart and try again'';\n  end if;\n  '||v_old);
  else
    raise exception 'Supported checkout baseline not found';
  end if;

  v_old:='CREATE OR REPLACE FUNCTION public.checkout_sale(';
  if position(v_old in v_def)=0 then raise exception 'Checkout function header drifted'; end if;
  v_def:=replace(v_def,v_old,'CREATE OR REPLACE FUNCTION public.checkout_sale_in_branch(');
  v_old:='p_shop_id uuid, p_idempotency_key uuid';
  if position(v_old in v_def)=0 then raise exception 'Checkout signature drifted'; end if;
  v_def:=replace(v_def,v_old,'p_shop_id uuid, p_branch_id uuid, p_idempotency_key uuid');
  v_old:='v_product public.products%rowtype;';
  if position(v_old in v_def)=0 then raise exception 'Checkout product declaration drifted'; end if;
  v_def:=replace(v_def,v_old,v_old||E'\n v_branch_qty numeric(14,3); v_existing_branch uuid; v_business_mode text;');

  v_def:=regexp_replace(v_def,
    $pattern$if not public\.has_shop_role\(p_shop_id,\s*array\['owner','manager','cashier'\]\) then\s+raise exception 'Not permitted to make sales for this shop';\s+end if;$pattern$,
    $replacement$if not (public.has_shop_role(p_shop_id, array['owner','cashier']) or public.has_shop_permission(p_shop_id,'pos.use')) then
      raise exception 'Not permitted to make sales for this shop';
    end if;
    select s.business_mode into v_business_mode from public.shops s where s.id=p_shop_id;
    if v_business_mode is distinct from 'general_business' then
      raise exception 'PHARMACY_FEFO_REQUIRED: Pharmacy checkout must allocate valid medicine batches';
    end if;
    if not exists(select 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active) then
      raise exception 'Branch not found or inactive';
    end if;
    if not public.has_branch_access(p_shop_id,p_branch_id) then
      raise exception 'Not assigned to this branch' using errcode='42501';
    end if;$replacement$,
    's');
  if position('PHARMACY_FEFO_REQUIRED' in v_def)=0 then
    v_def:=regexp_replace(v_def,
      $pattern$if not \(public\.has_shop_role\(p_shop_id, array\['owner','cashier'\]\) or public\.has_shop_permission\(p_shop_id,'pos\.use'\)\) then\s+raise exception 'Not permitted to make sales for this shop';\s+end if;$pattern$,
      $replacement$if not (public.has_shop_role(p_shop_id, array['owner','cashier']) or public.has_shop_permission(p_shop_id,'pos.use')) then
        raise exception 'Not permitted to make sales for this shop';
      end if;
      select s.business_mode into v_business_mode from public.shops s where s.id=p_shop_id;
      if v_business_mode is distinct from 'general_business' then
        raise exception 'PHARMACY_FEFO_REQUIRED: Pharmacy checkout must allocate valid medicine batches';
      end if;
      if not exists(select 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active) then
        raise exception 'Branch not found or inactive';
      end if;
      if not public.has_branch_access(p_shop_id,p_branch_id) then
        raise exception 'Not assigned to this branch' using errcode='42501';
      end if;$replacement$,
      's');
  end if;
  if position('PHARMACY_FEFO_REQUIRED' in v_def)=0 then raise exception 'Could not add branch authorization guard'; end if;

  v_def:=regexp_replace(v_def,
    $pattern$select cr\.sale_id\s+into\s+v_sale_id\s+from public\.checkout_requests cr\s+where cr\.shop_id\s*=\s*p_shop_id\s+and cr\.idempotency_key\s*=\s*p_idempotency_key;\s+if v_sale_id is not null then\s+return query select s\.id\s*,\s*s\.receipt_number\s*,\s*s\.total from public\.sales s where s\.id\s*=\s*v_sale_id;\s+return;\s+end if;$pattern$,
    $replacement$select cr.sale_id,cr.branch_id into v_sale_id,v_existing_branch
      from public.checkout_requests cr
      where cr.shop_id=p_shop_id and cr.idempotency_key=p_idempotency_key;
    if v_sale_id is not null then
      if v_existing_branch is distinct from p_branch_id then
        raise exception 'Idempotency key belongs to another branch or legacy checkout';
      end if;
      return query select s.id,s.receipt_number,s.total from public.sales s where s.id=v_sale_id;
      return;
    end if;$replacement$,
    's');
  if position('v_existing_branch' in v_def)=0 or position('Idempotency key belongs to another branch' in v_def)=0 then
    raise exception 'Could not add branch-scoped idempotency guard';
  end if;

  v_def:=regexp_replace(v_def,
    $pattern$if v_product\.stock_quantity\s*<\s*v_item\.quantity then\s+raise exception 'Insufficient stock for %'\s*,\s*v_product\.name;\s+end if;$pattern$,
    $replacement$insert into public.branch_stock(shop_id,branch_id,product_id,quantity,reorder_level)
      values(p_shop_id,p_branch_id,v_product.id,0,v_product.reorder_level)
      on conflict(branch_id,product_id) do nothing;
    select bs.quantity into v_branch_qty from public.branch_stock bs
      where bs.shop_id=p_shop_id and bs.branch_id=p_branch_id and bs.product_id=v_product.id
      for update;
    if not found or v_branch_qty < v_item.quantity then
      raise exception 'Insufficient branch stock for %',v_product.name;
    end if;$replacement$,
    's');
  if position('Insufficient branch stock for' in v_def)=0 then raise exception 'Could not replace shop-wide stock guard'; end if;

  v_def:=regexp_replace(v_def,
    $pattern$insert into public\.sales\(shop_id, receipt_number, customer_id, status, subtotal, discount, total, amount_paid, created_by\)\s+values\s*\(\s*p_shop_id\s*,\s*v_receipt\s*,\s*p_customer_id\s*,\s*v_status\s*,\s*v_total\s*,\s*0\s*,\s*v_total\s*,\s*v_paid\s*,\s*auth\.uid\(\)\s*\)\s+returning id into v_sale_id;$pattern$,
    $replacement$insert into public.sales(shop_id, branch_id, receipt_number, customer_id, status, subtotal, discount, total, amount_paid, created_by)
  values(p_shop_id, p_branch_id, v_receipt, p_customer_id, v_status, v_total, 0, v_total, v_paid, auth.uid())
  returning id into v_sale_id;$replacement$,
    's');
  if position('insert into public.sales(shop_id, branch_id' in v_def)=0 then raise exception 'Sales insert contract drifted'; end if;

  v_old:='update public.products set stock_quantity = stock_quantity - v_item.quantity where id = v_product.id;';
  if position(v_old in v_def)=0 then raise exception 'Stock decrement contract drifted'; end if;
  v_def:=replace(v_def,
    v_old,
    'update public.branch_stock set quantity=quantity-v_item.quantity,updated_at=now()
     where shop_id=p_shop_id and branch_id=p_branch_id and product_id=v_product.id;
     update public.products set stock_quantity=stock_quantity-v_item.quantity
     where shop_id=p_shop_id and id=v_product.id;');

  v_def:=regexp_replace(v_def,
    $pattern$insert into public\.stock_movements\(shop_id, product_id, movement_type, quantity_change, reference_id, created_by\)\s+values\(p_shop_id, v_product\.id, 'sale', -v_item\.quantity, v_sale_id, auth\.uid\(\)\);$pattern$,
    $replacement$insert into public.stock_movements(shop_id, branch_id, product_id, movement_type, quantity_change, reference_id, created_by)
  values(p_shop_id, p_branch_id, v_product.id, 'sale', -v_item.quantity, v_sale_id, auth.uid());
  insert into public.branch_stock_movements(shop_id,branch_id,product_id,sale_id,movement_type,quantity_change,created_by)
  values(p_shop_id,p_branch_id,v_product.id,v_sale_id,'sale_out',-v_item.quantity,auth.uid());$replacement$,
    's');
  if position('insert into public.branch_stock_movements(shop_id,branch_id,product_id,sale_id' in v_def)=0 then
    raise exception 'Stock movement insert contract drifted';
  end if;

  v_def:=regexp_replace(v_def,
    $pattern$insert into public\.checkout_requests\(shop_id\s*,\s*idempotency_key\s*,\s*sale_id\)\s+values\s*\(\s*p_shop_id\s*,\s*p_idempotency_key\s*,\s*v_sale_id\s*\);$pattern$,
    $replacement$insert into public.checkout_requests(shop_id, idempotency_key, sale_id, branch_id)
  values(p_shop_id, p_idempotency_key, v_sale_id, p_branch_id);$replacement$,
    's');
  if position('insert into public.checkout_requests(shop_id, idempotency_key, sale_id, branch_id)' in v_def)=0 then
    raise exception 'Checkout request insert contract drifted';
  end if;

  execute v_def;
end;
$branch_checkout$;

revoke all on function public.checkout_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) from public,anon;
grant execute on function public.checkout_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) to authenticated;

-- No caller may bypass branch stock by invoking the old shop-wide endpoint.
create or replace function public.checkout_sale(
 p_shop_id uuid,p_idempotency_key uuid,p_items jsonb,
 p_payment_method text default 'cash',p_amount_paid numeric default null,
 p_customer_id uuid default null,p_expected_total numeric default null
)
returns table(sale_id uuid,receipt_number text,sale_total numeric)
language plpgsql security definer set search_path=public,pg_temp
as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 raise exception 'BRANCH_REQUIRED: use checkout_sale_in_branch with an explicit branch id';
end;
$$;
revoke all on function public.checkout_sale(uuid,uuid,jsonb,text,numeric,uuid,numeric) from public,anon;
grant execute on function public.checkout_sale(uuid,uuid,jsonb,text,numeric,uuid,numeric) to authenticated;

-- Branch-scope direct row reads and writes; owner retains all-branch visibility.
drop policy if exists sales_role_select on public.sales;
create policy sales_role_select on public.sales for select to authenticated
using (
 public.has_shop_role(shop_id,array['owner']::text[])
 or (
   branch_id is not null and public.has_branch_access(shop_id,branch_id)
   and (
     (public.has_shop_role(shop_id,array['cashier']::text[]) and created_by=(select auth.uid()))
     or public.has_shop_permission(shop_id,'sales.view')
     or public.has_shop_permission(shop_id,'reports.view')
   )
 )
);
drop policy if exists sales_role_insert on public.sales;
create policy sales_role_insert on public.sales for insert to authenticated
with check (
 branch_id is not null and public.has_branch_access(shop_id,branch_id)
 and (public.has_shop_role(shop_id,array['owner','cashier']::text[]) or public.has_shop_permission(shop_id,'pos.use'))
);
drop policy if exists sale_items_role_select on public.sale_items;
create policy sale_items_role_select on public.sale_items for select to authenticated
using (exists(
 select 1 from public.sales s where s.id=sale_items.sale_id
 and (
   public.has_shop_role(s.shop_id,array['owner']::text[])
   or (s.branch_id is not null and public.has_branch_access(s.shop_id,s.branch_id)
     and ((public.has_shop_role(s.shop_id,array['cashier']::text[]) and s.created_by=(select auth.uid()))
       or public.has_shop_permission(s.shop_id,'sales.view')
       or public.has_shop_permission(s.shop_id,'reports.view')))
 )
));
drop policy if exists sale_items_role_insert on public.sale_items;
create policy sale_items_role_insert on public.sale_items for insert to authenticated
with check(exists(
 select 1 from public.sales s where s.id=sale_items.sale_id
 and s.branch_id is not null and public.has_branch_access(s.shop_id,s.branch_id)
 and (public.has_shop_role(s.shop_id,array['owner','cashier']::text[]) or public.has_shop_permission(s.shop_id,'pos.use'))
));
drop policy if exists payments_role_select on public.payments;
create policy payments_role_select on public.payments for select to authenticated
using(exists(
 select 1 from public.sales s where s.id=payments.sale_id and s.shop_id=payments.shop_id
 and (
  public.has_shop_role(s.shop_id,array['owner']::text[])
  or (s.branch_id is not null and public.has_branch_access(s.shop_id,s.branch_id)
    and ((public.has_shop_role(s.shop_id,array['cashier']::text[]) and s.created_by=(select auth.uid()))
      or public.has_shop_permission(s.shop_id,'payments.view')))
 )
));
drop policy if exists payments_role_insert on public.payments;
create policy payments_role_insert on public.payments for insert to authenticated
with check(exists(
 select 1 from public.sales s where s.id=payments.sale_id and s.shop_id=payments.shop_id
 and s.branch_id is not null and public.has_branch_access(s.shop_id,s.branch_id)
 and (public.has_shop_role(s.shop_id,array['owner','cashier']::text[]) or public.has_shop_permission(s.shop_id,'pos.use'))
));

drop policy if exists stock_movements_role_select on public.stock_movements;
create policy stock_movements_role_select on public.stock_movements for select to authenticated
using (
 public.has_shop_role(shop_id,array['owner']::text[])
 or (branch_id is not null and public.has_branch_access(shop_id,branch_id)
   and (public.has_shop_role(shop_id,array['stockkeeper','cashier']::text[])
     or public.has_shop_permission(shop_id,'stock.manage')
     or public.has_shop_permission(shop_id,'sales.view')))
);
drop policy if exists stock_movements_role_insert on public.stock_movements;
create policy stock_movements_role_insert on public.stock_movements for insert to authenticated
with check (
 branch_id is not null and public.has_branch_access(shop_id,branch_id)
 and (public.has_shop_role(shop_id,array['owner','stockkeeper']::text[]) or public.has_shop_permission(shop_id,'stock.manage'))
);

-- The historical helper is security-definer; restrict its result to branches
-- the caller is actually assigned to, and preserve cashier own-sale privacy.
do $branch_sales_reader$
declare v_def text;
begin
 if to_regprocedure('public.get_shop_sales(uuid,uuid)') is not null then
  v_def:=pg_get_functiondef('public.get_shop_sales(uuid,uuid)'::regprocedure);
  v_def:=regexp_replace(v_def,
   $pattern$WHERE s\.shop_id\s*=\s*p_shop_id AND \(p_sale_id IS NULL OR s\.id=p_sale_id\)$pattern$,
   $replacement$WHERE s.shop_id=p_shop_id
     AND s.branch_id IS NOT NULL
     AND public.has_branch_access(s.shop_id,s.branch_id)
     AND (p_sale_id IS NULL OR s.id=p_sale_id)
     AND (public.has_shop_role(p_shop_id,ARRAY['owner']::text[])
       OR (public.has_shop_role(p_shop_id,ARRAY['cashier']::text[]) AND s.created_by=auth.uid())
       OR public.has_shop_permission(p_shop_id,'sales.view')
       OR public.has_shop_permission(p_shop_id,'reports.view'))$replacement$,
   'si');
  if position('s.branch_id IS NOT NULL' in v_def)=0 then raise exception 'Could not branch-scope get_shop_sales'; end if;
  execute v_def;

  -- A selected-branch sales reader for the Reports screen; preserve the same
  -- cost privacy and cashier-own-sale rules as get_shop_sales.
  v_def:=pg_get_functiondef('public.get_shop_sales(uuid,uuid)'::regprocedure);
  v_def:=replace(v_def,
    'FUNCTION public.get_shop_sales(p_shop_id uuid, p_sale_id uuid DEFAULT NULL::uuid)',
    'FUNCTION public.get_branch_sales(p_shop_id uuid, p_branch_id uuid, p_sale_id uuid DEFAULT NULL::uuid)');
  v_def:=replace(v_def,'WHERE s.shop_id=p_shop_id','WHERE s.shop_id=p_shop_id AND s.branch_id=p_branch_id');
  v_def:=replace(v_def,E'BEGIN\n',
    E'BEGIN\n  IF auth.uid() IS NULL OR NOT public.has_branch_access(p_shop_id,p_branch_id) THEN\n    RAISE EXCEPTION ''Not authorized for this branch'' USING ERRCODE=''42501'';\n  END IF;\n');
  if position('FUNCTION public.get_branch_sales(' in v_def)=0
     or position('s.branch_id=p_branch_id' in v_def)=0
     or position('Not authorized for this branch' in v_def)=0 then
    raise exception 'Could not create selected-branch sales reader';
  end if;
  execute v_def;
 end if;
end;
$branch_sales_reader$;

revoke all on function public.get_branch_sales(uuid,uuid,uuid) from public,anon;
grant execute on function public.get_branch_sales(uuid,uuid,uuid) to authenticated;

comment on column public.sales.branch_id is 'Branch where the sale was completed; null is retained only for pre-branch historical sales.';
comment on function public.checkout_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) is
'Branch-aware General Business checkout cloned from the current guarded checkout transaction; atomically decrements branch and aggregate stock, records branch ledger, enforces branch assignment and idempotency.';
