-- GUNX SMART BUSINESS: atomic General Business checkout in configured selling units.
-- sale_items.quantity, product stock and stock ledgers remain in base units so
-- refunds, cost snapshots and existing profit calculations remain consistent.

alter table public.sale_items
  alter column unit_price type numeric(14,6)
  using unit_price::numeric(14,6);

do $multi_unit_checkout$
declare
  v_def text;
  v_old text;
begin
  v_def:=pg_get_functiondef(
    'public.checkout_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric)'::regprocedure
  );

  v_old:='CREATE OR REPLACE FUNCTION public.checkout_sale_in_branch(';
  if position(v_old in v_def)=0 then raise exception 'Branch checkout function header drifted'; end if;
  v_def:=replace(v_def,v_old,'CREATE OR REPLACE FUNCTION public.checkout_sale_multi_unit_in_branch(');

  v_old:='v_product public.products%rowtype;';
  if position(v_old in v_def)=0 then raise exception 'Branch checkout product declaration drifted'; end if;
  v_def:=replace(v_def,v_old,v_old||E'\n  v_base_qty numeric(14,3); v_unit_factor numeric(14,3); v_unit_price numeric(14,2); v_unit_name text;');

  v_old:='x(product_id uuid, quantity numeric)';
  if position(v_old in v_def)=0 then raise exception 'Branch checkout item record shape drifted'; end if;
  v_def:=replace(v_def,v_old,'x(product_id uuid, quantity numeric, unit_option_id uuid)');
  v_old:='select x.product_id, x.quantity';
  if position(v_old in v_def)=0 then raise exception 'Branch checkout item selection drifted'; end if;
  v_def:=replace(v_def,v_old,'select x.product_id, x.quantity, x.unit_option_id');

  -- Reuse the existing product row lock, then resolve all prices/conversions
  -- from tenant-owned unit configuration. No client price or multiplier is trusted.
  v_def:=regexp_replace(v_def,
    $pattern$where p\.id = v_item\.product_id and p\.shop_id = p_shop_id and p\.active\s+for update;$pattern$,
    $replacement$where p.id = v_item.product_id and p.shop_id = p_shop_id and p.active for update;
    v_unit_factor:=1;
    v_unit_price:=v_product.selling_price;
    v_unit_name:=v_product.unit;
    if v_item.unit_option_id is not null then
      if v_item.quantity<>trunc(v_item.quantity) then
        raise exception 'Package quantities must be whole numbers';
      end if;
      select u.conversion_factor,u.selling_price,u.unit_name
        into v_unit_factor,v_unit_price,v_unit_name
      from public.product_unit_options u
      where u.id=v_item.unit_option_id and u.shop_id=p_shop_id
        and u.product_id=v_product.id and u.active
      for share;
      if not found then raise exception 'Selling unit is unavailable for %',v_product.name; end if;
    end if;
    v_base_qty:=round(v_item.quantity*v_unit_factor,3);
    if v_base_qty<=0 or v_base_qty>100000000 then
      raise exception 'Converted base quantity is out of range';
    end if;$replacement$,
    'g'
  );
  v_def:=regexp_replace(v_def,
    $pattern$where p\.id = v_item\.product_id and p\.shop_id = p_shop_id\s+for update;$pattern$,
    $replacement$where p.id = v_item.product_id and p.shop_id = p_shop_id for update;
    v_unit_factor:=1;
    v_unit_price:=v_product.selling_price;
    v_unit_name:=v_product.unit;
    if v_item.unit_option_id is not null then
      if v_item.quantity<>trunc(v_item.quantity) then
        raise exception 'Package quantities must be whole numbers';
      end if;
      select u.conversion_factor,u.selling_price,u.unit_name
        into v_unit_factor,v_unit_price,v_unit_name
      from public.product_unit_options u
      where u.id=v_item.unit_option_id and u.shop_id=p_shop_id
        and u.product_id=v_product.id and u.active
      for share;
      if not found then raise exception 'Selling unit is unavailable for %',v_product.name; end if;
    end if;
    v_base_qty:=round(v_item.quantity*v_unit_factor,3);
    if v_base_qty<=0 or v_base_qty>100000000 then
      raise exception 'Converted base quantity is out of range';
    end if;$replacement$,
    'g'
  );
  if position('v_unit_factor:=1' in v_def)=0 then
    raise exception 'Could not inject unit resolution into checkout loops';
  end if;

  v_old:='if not found or v_branch_qty < v_item.quantity then';
  if position(v_old in v_def)=0 then raise exception 'Branch stock guard drifted'; end if;
  v_def:=replace(v_def,v_old,'if not found or v_branch_qty < v_base_qty then');

  v_old:='v_line := round(v_product.selling_price * v_item.quantity, 2);';
  if position(v_old in v_def)=0 then raise exception 'Checkout line pricing expression drifted'; end if;
  v_def:=replace(v_def,v_old,'v_line := round(v_unit_price * v_item.quantity, 2);');

  v_def:=regexp_replace(v_def,
    $pattern$insert into public\.sale_items\(\s*sale_id,\s*product_id,\s*product_name_snapshot,\s*quantity,\s*unit_price,\s*unit_cost_snapshot,\s*line_total\s*\)\s*values\s*\(\s*v_sale_id,\s*v_product\.id,\s*v_product\.name,\s*v_item\.quantity,\s*v_product\.selling_price,\s*v_product\.cost_price,\s*v_line\s*\);$pattern$,
    $replacement$insert into public.sale_items(
      sale_id,product_id,product_name_snapshot,quantity,unit_price,unit_cost_snapshot,line_total,
      sale_unit_name,sale_unit_quantity,unit_conversion_factor,sale_unit_price,product_unit_option_id
    ) values(
      v_sale_id,v_product.id,v_product.name,v_base_qty,
      round(v_line/v_base_qty,6),v_product.cost_price,v_line,
      v_unit_name,v_item.quantity,v_unit_factor,v_unit_price,v_item.unit_option_id
    );$replacement$,
    'g'
  );
  if position('sale_unit_quantity' in v_def)=0 then
    raise exception 'Sale item insert contract drifted';
  end if;

  v_old:='quantity=quantity-v_item.quantity';
  if position(v_old in v_def)=0 then raise exception 'Branch stock decrement contract drifted'; end if;
  v_def:=replace(v_def,v_old,'quantity=quantity-v_base_qty');
  v_old:='stock_quantity=stock_quantity-v_item.quantity';
  if position(v_old in v_def)=0 then raise exception 'Aggregate stock decrement contract drifted'; end if;
  v_def:=replace(v_def,v_old,'stock_quantity=stock_quantity-v_base_qty');
  v_old:='-v_item.quantity';
  if position(v_old in v_def)=0 then raise exception 'Stock movement quantity contract drifted'; end if;
  v_def:=replace(v_def,'-v_item.quantity','-v_base_qty');

  if position('v_item.unit_option_id' in v_def)=0
     or position('v_base_qty' in v_def)=0
     or position('sale_unit_quantity' in v_def)=0
     or position('Insufficient branch stock for' in v_def)=0 then
    raise exception 'Multi-unit checkout transformation did not complete';
  end if;

  execute v_def;
end;
$multi_unit_checkout$;

revoke all on function public.checkout_sale_multi_unit_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) from public,anon;
grant execute on function public.checkout_sale_multi_unit_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) to authenticated;

-- Preserve the existing split-tender validation and payment ledger while routing
-- the actual sale through the server-authoritative multi-unit checkout.
do $multi_unit_split_checkout$
declare
  v_def text;
  v_old text;
begin
  v_def:=pg_get_functiondef(
    'public.checkout_sale_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric)'::regprocedure
  );
  v_old:='CREATE OR REPLACE FUNCTION public.checkout_sale_with_payment_splits(';
  if position(v_old in v_def)=0 then raise exception 'Split payment checkout function header drifted'; end if;
  v_def:=replace(v_def,v_old,'CREATE OR REPLACE FUNCTION public.checkout_sale_multi_unit_with_payment_splits(');
  v_old:='public.checkout_sale_in_branch(';
  if position(v_old in v_def)=0 then raise exception 'Split payment checkout call drifted'; end if;
  v_def:=replace(v_def,v_old,'public.checkout_sale_multi_unit_in_branch(');
  if position('checkout_sale_multi_unit_in_branch' in v_def)=0 then
    raise exception 'Split tender was not redirected to multi-unit checkout';
  end if;
  execute v_def;
end;
$multi_unit_split_checkout$;

revoke all on function public.checkout_sale_multi_unit_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric) from public,anon;
grant execute on function public.checkout_sale_multi_unit_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric) to authenticated;

-- Return the original sale-unit snapshot to authorized sales/report readers.
do $multi_unit_sales_reader$
declare
  v_def text;
begin
  v_def:=pg_get_functiondef('public.get_shop_sales(uuid,uuid)'::regprocedure);
  v_def:=regexp_replace(v_def,
    $pattern(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) is
  'Branch-aware General Business checkout using server-owned unit conversion and selling price; stores sale quantity, stock and cost in base units and snapshots the selected selling unit.';
comment on function public.checkout_sale_multi_unit_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric) is
  'Split tender adapter for server-authoritative multi-unit checkout; electronic tenders remain unverified until independently confirmed.';
quantity'\s*,\s*si\.quantity\s*,\s*'unit_price'\s*,\s*si\.unit_price$pattern$,
    $replacement(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) is
  'Branch-aware General Business checkout using server-owned unit conversion and selling price; stores sale quantity, stock and cost in base units and snapshots the selected selling unit.';
comment on function public.checkout_sale_multi_unit_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric) is
  'Split tender adapter for server-authoritative multi-unit checkout; electronic tenders remain unverified until independently confirmed.';
quantity',si.quantity,'unit_price',si.unit_price,
      'sale_unit_name',si.sale_unit_name,
      'sale_unit_quantity',si.sale_unit_quantity,
      'unit_conversion_factor',si.unit_conversion_factor,
      'sale_unit_price',si.sale_unit_price$replacement$,
    'g'
  );
  if position('sale_unit_name' in v_def)=0 then
    raise exception 'Could not extend get_shop_sales with multi-unit snapshots';
  end if;
  execute v_def;
end;
$multi_unit_sales_reader$;

comment on function public.checkout_sale_multi_unit_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) is
  'Branch-aware General Business checkout using server-owned unit conversion and selling price; stores sale quantity, stock and cost in base units and snapshots the selected selling unit.';
comment on function public.checkout_sale_multi_unit_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric) is
  'Split tender adapter for server-authoritative multi-unit checkout; electronic tenders remain unverified until independently confirmed.';
