-- GUNX SMART BUSINESS: authoritative multi-unit General Business checkout.
-- POS sends product_id + selected unit_id + sold quantity. The server loads the
-- unit conversion and prices from product_units; stock remains in base units.
-- A base unit's purchase cost can be a repeating decimal (14,000 / 24).
-- Preserve six decimal places so individual-unit profit does not lose cents.
alter table public.product_units
  alter column purchase_price type numeric(14,6) using purchase_price::numeric(14,6);

alter table public.sale_items
  add column if not exists sold_quantity_snapshot numeric(14,3) not null default 1,
  add column if not exists sold_unit_label text not null default 'piece',
  add column if not exists unit_conversion_factor_snapshot numeric(14,3) not null default 1,
  add column if not exists sell_unit_price_snapshot numeric(14,2) not null default 0,
  add column if not exists purchase_unit_price_snapshot numeric(14,2) not null default 0;

-- Keep per-base-unit snapshots precise enough that a 14,000 TZS crate divided
-- into 24 bottles still totals exactly 14,000 TZS when profit is calculated.
alter table public.sale_items
  alter column unit_price type numeric(14,6) using unit_price::numeric(14,6),
  alter column unit_cost_snapshot type numeric(14,6) using unit_cost_snapshot::numeric(14,6),
  alter column purchase_unit_price_snapshot type numeric(14,6) using purchase_unit_price_snapshot::numeric(14,6);

update public.sale_items si
set sold_quantity_snapshot = si.quantity,
    sold_unit_label = coalesce(nullif(p.unit,''),'piece'),
    unit_conversion_factor_snapshot = 1,
    sell_unit_price_snapshot = si.unit_price,
    purchase_unit_price_snapshot = si.unit_cost_snapshot
from public.products p
where p.id = si.product_id;

do $multi_unit_checkout$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.checkout_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric)'::regprocedure);

  v_old := 'v_product public.products%rowtype;';
  if position(v_old in v_def)=0 then raise exception 'Multi-unit checkout product declaration anchor missing'; end if;
  v_def := replace(v_def,v_old,v_old || E'\n v_unit public.product_units%rowtype; v_stock_quantity numeric(14,3);');

  v_def := regexp_replace(
    v_def,
    $pattern$jsonb_to_recordset\(p_items\)[[:space:]]+(as[[:space:]]+)?x\(product_id uuid,[[:space:]]*quantity numeric\)$pattern$,
    'jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, unit_id uuid)',
    'gi'
  );
  v_def := regexp_replace(
    v_def,
    $pattern$select[[:space:]]+x\.product_id,[[:space:]]*x\.quantity$pattern$,
    'select x.product_id, x.quantity, x.unit_id',
    'gi'
  );
  v_def := regexp_replace(
    v_def,
    $pattern$group by x\.product_id[[:space:]]+having[[:space:]]+count\(\*\)[[:space:]]*>[[:space:]]*1$pattern$,
    'group by x.product_id having count(*) > 1',
    'gi'
  );
  if position('x.unit_id' in v_def)=0 then raise exception 'Multi-unit checkout could not read selected unit IDs'; end if;

  v_old := 'if not found then raise exception ''Product not found or inactive''; end if;';
  if position(v_old in v_def)=0 then raise exception 'Multi-unit checkout product guard anchor missing'; end if;
  v_new := $unit_guard$
if not found then raise exception 'Product not found or inactive'; end if;
    if v_item.unit_id is null then
      select * into v_unit from public.product_units pu
      where pu.shop_id=p_shop_id and pu.product_id=v_product.id and pu.is_base and pu.active
      for share;
    else
      select * into v_unit from public.product_units pu
      where pu.shop_id=p_shop_id and pu.product_id=v_product.id and pu.id=v_item.unit_id and pu.active
      for share;
    end if;
    if not found then raise exception 'Selected product unit is invalid or inactive'; end if;
    v_stock_quantity := round(v_item.quantity * v_unit.conversion_factor, 3);
$unit_guard$;
  v_def := replace(v_def,v_old,v_new);

  v_def := replace(v_def,
    'if not found or v_branch_qty < v_item.quantity then',
    'if not found or v_branch_qty < v_stock_quantity then'
  );
  if position('v_branch_qty < v_stock_quantity' in v_def)=0 then
    raise exception 'Multi-unit checkout could not convert branch stock validation';
  end if;

  v_def := regexp_replace(
    v_def,
    $pattern$select[[:space:]]+\*[[:space:]]+into[[:space:]]+v_product[[:space:]]+from[[:space:]]+public\.products[[:space:]]+p[[:space:]]+where[[:space:]]+p\.id[[:space:]]*=[[:space:]]*v_item\.product_id[[:space:]]+and[[:space:]]+p\.shop_id[[:space:]]*=[[:space:]]*p_shop_id[[:space:]]+for update;$pattern$,
    $replacement$select * into v_product from public.products p
    where p.id=v_item.product_id and p.shop_id=p_shop_id for update;
    if v_item.unit_id is null then
      select * into v_unit from public.product_units pu
      where pu.shop_id=p_shop_id and pu.product_id=v_product.id and pu.is_base and pu.active
      for share;
    else
      select * into v_unit from public.product_units pu
      where pu.shop_id=p_shop_id and pu.product_id=v_product.id and pu.id=v_item.unit_id and pu.active
      for share;
    end if;
    if not found then raise exception 'Selected product unit is invalid or inactive'; end if;
    v_stock_quantity := round(v_item.quantity * v_unit.conversion_factor, 3);$replacement$,
    'gi'
  );
  if position('v_stock_quantity := round(v_item.quantity * v_unit.conversion_factor, 3);' in v_def)=0 then
    raise exception 'Multi-unit checkout could not adapt sale-item unit lookup';
  end if;

  v_def := regexp_replace(
    v_def,
    $pattern$v_line[[:space:]]*:=?[[:space:]]*round\(v_product\.selling_price[[:space:]]*\*[[:space:]]*v_item\.quantity,[[:space:]]*2\);$pattern$,
    'v_line := round(v_unit.selling_price * v_item.quantity, 2);',
    'gi'
  );
  if position('v_line := round(v_unit.selling_price * v_item.quantity, 2);' in v_def)=0 then
    raise exception 'Multi-unit checkout could not replace unit selling price';
  end if;

  v_def := regexp_replace(
    v_def,
    $pattern$insert into public\.sale_items\(sale_id,[[:space:]]*product_id,[[:space:]]*product_name_snapshot,[[:space:]]*quantity,[[:space:]]*unit_price,[[:space:]]*unit_cost_snapshot,[[:space:]]*line_total\)[[:space:]]+values\(v_sale_id,[[:space:]]*v_product\.id,[[:space:]]*v_product\.name,[[:space:]]*v_item\.quantity,[[:space:]]*v_product\.selling_price,[[:space:]]*v_product\.cost_price,[[:space:]]*v_line\);$pattern$,
    $replacement$insert into public.sale_items(
      sale_id,product_id,product_name_snapshot,quantity,unit_price,unit_cost_snapshot,line_total,
      sold_quantity_snapshot,sold_unit_label,unit_conversion_factor_snapshot,sell_unit_price_snapshot,purchase_unit_price_snapshot
    )
    values(
      v_sale_id,v_product.id,v_product.name,v_stock_quantity,
      round(v_unit.selling_price/v_unit.conversion_factor,6),
      round(v_unit.purchase_price/v_unit.conversion_factor,6),
      v_line,v_item.quantity,v_unit.unit_name,v_unit.conversion_factor,
      v_unit.selling_price,v_unit.purchase_price
    );$replacement$,
    'gi'
  );
  if position('sold_quantity_snapshot' in v_def)=0 then raise exception 'Multi-unit checkout could not add sale unit snapshots'; end if;

  v_def := replace(v_def,
    'update public.branch_stock set quantity=quantity-v_item.quantity,updated_at=now()',
    'update public.branch_stock set quantity=quantity-v_stock_quantity,updated_at=now()'
  );
  v_def := replace(v_def,
    'update public.products set stock_quantity=stock_quantity-v_item.quantity',
    'update public.products set stock_quantity=stock_quantity-v_stock_quantity'
  );
  v_def := replace(v_def,
    'values(p_shop_id, p_branch_id, v_product.id, ''sale'', -v_item.quantity, v_sale_id, auth.uid());',
    'values(p_shop_id, p_branch_id, v_product.id, ''sale'', -v_stock_quantity, v_sale_id, auth.uid());'
  );
  v_def := replace(v_def,
    'values(p_shop_id,p_branch_id,v_product.id,v_sale_id,''sale_out'',-v_item.quantity,auth.uid());',
    'values(p_shop_id,p_branch_id,v_product.id,v_sale_id,''sale_out'',-v_stock_quantity,auth.uid());'
  );
  if position('quantity=quantity-v_stock_quantity' in v_def)=0
     or position('stock_quantity=stock_quantity-v_stock_quantity' in v_def)=0
     or position('sale_out'',-v_stock_quantity' in v_def)=0 then
    raise exception 'Multi-unit checkout stock ledger conversion anchors missing';
  end if;

  execute v_def;
end;
$multi_unit_checkout$;

-- Product-unit reads are served through a permission-aware RPC so staff who
-- can sell products do not gain access to purchase costs.
drop policy if exists product_units_member_select on public.product_units;
drop policy if exists product_units_cost_select on public.product_units;
create policy product_units_cost_select
  on public.product_units for select to authenticated
  using (
    public.has_shop_role(shop_id, array['owner']::text[])
    or public.has_shop_permission(shop_id, 'costs.view')
    or public.has_shop_permission(shop_id, 'reports.profit')
  );

create or replace function public.get_shop_product_units(p_shop_id uuid)
returns table(
  id uuid, product_id uuid, unit_name text, conversion_factor numeric,
  purchase_price numeric, selling_price numeric, is_base boolean, active boolean
)
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $get_product_units$
begin
  if auth.uid() is null or not (
    public.has_shop_role(p_shop_id, array['owner','manager','accountant','cashier','stockkeeper']::text[])
    or public.has_shop_permission(p_shop_id,'products.read')
  ) then
    raise exception 'Product catalogue access required' using errcode='42501';
  end if;
  return query
  select pu.id,pu.product_id,pu.unit_name,pu.conversion_factor,
    case when public.has_shop_role(p_shop_id,array['owner']::text[])
      or public.has_shop_permission(p_shop_id,'costs.view')
      or public.has_shop_permission(p_shop_id,'reports.profit')
      then pu.purchase_price else null::numeric end,
    pu.selling_price,pu.is_base,pu.active
  from public.product_units pu
  join public.products p on p.id=pu.product_id and p.shop_id=pu.shop_id
  where pu.shop_id=p_shop_id and p.active
  order by pu.product_id,pu.is_base desc,pu.unit_name;
end;
$get_product_units$;
revoke all on function public.get_shop_product_units(uuid) from public,anon;
grant execute on function public.get_shop_product_units(uuid) to authenticated;

-- Expose the immutable unit and price snapshots through the existing branch
-- sales reader. Cost fields remain hidden unless the reader already has cost access.
do $multi_unit_sales_reader$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.get_branch_sales(uuid,uuid,uuid)'::regprocedure);
  v_old := '''unit_cost_snapshot'',CASE WHEN v_can_view_cost THEN si.unit_cost_snapshot ELSE NULL END,';
  if position(v_old in v_def)>0 then
    v_new := v_old ||
      '''sold_quantity_snapshot'',si.sold_quantity_snapshot,' ||
      '''sold_unit_label'',si.sold_unit_label,' ||
      '''unit_conversion_factor_snapshot'',si.unit_conversion_factor_snapshot,' ||
      '''sell_unit_price_snapshot'',si.sell_unit_price_snapshot,' ||
      '''purchase_unit_price_snapshot'',CASE WHEN v_can_view_cost THEN si.purchase_unit_price_snapshot ELSE NULL END,';
    v_def := replace(v_def,v_old,v_new);
  elsif position('sale_items' in v_def)>0 then
    raise exception 'Branch sales reader has sale item output but its cost snapshot contract changed';
  end if;
  execute v_def;
end;
$multi_unit_sales_reader$;

-- Refund quantities remain in base-stock units. The higher precision unit_price
-- snapshot makes a full crate/box return refund its exact original selling price.
comment on column public.sale_items.quantity is
  'Base-stock units sold; refunds and stock restoration use this quantity.';
comment on column public.sale_items.sold_quantity_snapshot is
  'Quantity expressed in the selected sell unit at checkout.';
comment on column public.sale_items.sold_unit_label is
  'Selected sell-unit label captured at checkout.';
comment on column public.sale_items.unit_conversion_factor_snapshot is
  'Base-stock units represented by one sold unit at checkout.';
