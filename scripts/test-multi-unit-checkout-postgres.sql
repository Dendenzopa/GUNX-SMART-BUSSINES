\set ON_ERROR_STOP on
-- Reuse the disposable branch fixture, including owner/manager/cashier RLS,
-- branch inventory, idempotency, and the existing general-business checkout.
\ir ../scripts/test-branch-aware-checkout-postgres.sql
\ir ../supabase/migrations/20261203093000_general_product_units.sql
\ir ../supabase/migrations/20261203120000_multi_unit_checkout.sql
\ir ../supabase/migrations/0008_sale_returns_refunds.sql
\ir ../supabase/migrations/20261203130000_branch_refund_stock.sql

GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_units TO authenticated;
GRANT SELECT ON public.sale_refunds, public.sale_refund_items TO authenticated;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $multi_unit_sale$
DECLARE
  v_branch uuid;
  v_unit uuid;
  v_base_unit uuid;
  v_bottle_sale uuid;
  v_sale uuid;
  v_replay uuid;
  v_qty numeric;
  v_total numeric;
  v_item record;
  v_movements integer;
  v_count integer;
  v_sale_item uuid;
  v_refund numeric;
  v_refund_total numeric;
BEGIN
  SELECT id INTO v_branch FROM public.branches
  WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;

  SELECT id INTO v_base_unit FROM public.product_units
  WHERE shop_id='00000000-0000-0000-0000-000000000001'
    AND product_id='20000000-0000-0000-0000-000000000001' AND is_base;
  UPDATE public.product_units
  SET purchase_price=583.333333,selling_price=700
  WHERE id=v_base_unit;

  INSERT INTO public.product_units(
    shop_id,product_id,unit_name,conversion_factor,purchase_price,selling_price,is_base,active
  ) VALUES (
    '00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    'crate',24,14000,16000,false,true
  ) RETURNING id INTO v_unit;

  -- Cashier can select a sell unit and its retail price, but cannot read costs.
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
  IF (SELECT count(*) FROM public.product_units
      WHERE shop_id='00000000-0000-0000-0000-000000000001')<>0 THEN
    RAISE EXCEPTION 'Cashier direct table read exposed product unit purchase prices';
  END IF;
  SELECT count(*) INTO v_count
  FROM public.get_shop_product_units('00000000-0000-0000-0000-000000000001')
  WHERE product_id='20000000-0000-0000-0000-000000000001'
    AND purchase_price IS NULL AND selling_price IS NOT NULL;
  IF v_count<>2 THEN
    RAISE EXCEPTION 'Cashier should see both sell units and prices, but no purchase costs; visible rows %',v_count;
  END IF;
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);

  PERFORM public.receive_branch_stock(
    '00000000-0000-0000-0000-000000000001',v_branch,
    '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":24}]'::jsonb,
    'recv-multi-crate-01','Multi-unit checkout test stock'
  );

  SELECT sale_id INTO v_sale
  FROM public.checkout_sale_in_branch(
    '00000000-0000-0000-0000-000000000001',v_branch,
    '55555555-5555-4555-8555-555555555555',
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000001',
      'unit_id',v_unit,'quantity',1
    )),
    'cash',16000,NULL,16000
  );

  SELECT sale_id INTO v_replay
  FROM public.checkout_sale_in_branch(
    '00000000-0000-0000-0000-000000000001',v_branch,
    '55555555-5555-4555-8555-555555555555',
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000001',
      'unit_id',v_unit,'quantity',1
    )),
    'cash',16000,NULL,16000
  );
  IF v_sale IS DISTINCT FROM v_replay THEN
    RAISE EXCEPTION 'Multi-unit checkout idempotent retry created a second sale';
  END IF;

  SELECT si.quantity,si.unit_price,si.unit_cost_snapshot,si.line_total,
         si.sold_quantity_snapshot,si.sold_unit_label,
         si.unit_conversion_factor_snapshot,si.sell_unit_price_snapshot,
         si.purchase_unit_price_snapshot
  INTO v_item
  FROM public.sale_items si WHERE si.sale_id=v_sale;

  IF v_item.quantity<>24 OR v_item.sold_quantity_snapshot<>1
     OR v_item.sold_unit_label<>'crate' OR v_item.unit_conversion_factor_snapshot<>24
     OR v_item.sell_unit_price_snapshot<>16000 OR v_item.purchase_unit_price_snapshot<>14000
     OR round(v_item.unit_price*24,2)<>16000 OR round(v_item.unit_cost_snapshot*24,2)<>14000
     OR v_item.line_total<>16000 THEN
    RAISE EXCEPTION 'Crate sale price/cost/quantity snapshots are incorrect';
  END IF;

  SELECT quantity INTO v_qty FROM public.branch_stock
  WHERE branch_id=v_branch AND product_id='20000000-0000-0000-0000-000000000001';
  SELECT count(*) INTO v_movements FROM public.branch_stock_movements
  WHERE sale_id=v_sale AND movement_type='sale_out' AND quantity_change=-24;
  SELECT total INTO v_total FROM public.sales WHERE id=v_sale;

  IF v_qty<>22 OR v_movements<>1 OR v_total<>16000 THEN
    RAISE EXCEPTION 'One crate must deduct 24 base units once; branch stock %, movements %, total %',
      v_qty,v_movements,v_total;
  END IF;

  SELECT id INTO v_sale_item FROM public.sale_items WHERE sale_id=v_sale;
  SELECT refund_total INTO v_refund FROM public.refund_sale(
    '00000000-0000-0000-0000-000000000001',v_sale,
    '77777777-7777-4777-8777-777777777771',
    jsonb_build_array(jsonb_build_object('sale_item_id',v_sale_item,'quantity',1)),
    'Return one bottle from a crate','cash'
  );
  IF v_refund<>666.67 THEN
    RAISE EXCEPTION 'First partial return should refund 666.67 TZS, got %',v_refund;
  END IF;
  SELECT quantity INTO v_qty FROM public.branch_stock
  WHERE branch_id=v_branch AND product_id='20000000-0000-0000-0000-000000000001';
  IF v_qty<>23 THEN RAISE EXCEPTION 'One returned bottle should restore one base unit, got %',v_qty; END IF;

  SELECT refund_total INTO v_refund FROM public.refund_sale(
    '00000000-0000-0000-0000-000000000001',v_sale,
    '77777777-7777-4777-8777-777777777772',
    jsonb_build_array(jsonb_build_object('sale_item_id',v_sale_item,'quantity',23)),
    'Return remaining bottles from the crate','cash'
  );
  IF v_refund<>15333.33 THEN
    RAISE EXCEPTION 'Remaining crate return should refund 15333.33 TZS, got %',v_refund;
  END IF;
  SELECT coalesce(sum(refund_total),0) INTO v_refund_total
  FROM public.sale_refunds WHERE sale_id=v_sale;
  SELECT quantity INTO v_qty FROM public.branch_stock
  WHERE branch_id=v_branch AND product_id='20000000-0000-0000-0000-000000000001';
  SELECT stock_quantity INTO v_total FROM public.products
  WHERE id='20000000-0000-0000-0000-000000000001';
  SELECT count(*) INTO v_movements FROM public.branch_stock_movements
  WHERE refund_id IN (SELECT id FROM public.sale_refunds WHERE sale_id=v_sale)
    AND movement_type='sale_return_in' AND quantity_change>0;
  IF v_refund_total<>16000 OR v_qty<>46 OR v_total<>50 OR v_movements<>2 THEN
    RAISE EXCEPTION 'Full crate return must restore 24 branch/aggregate units and refund exactly 16000; got refund %, branch %, aggregate %, ledger rows %',
      v_refund_total,v_qty,v_total,v_movements;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.sales WHERE id=v_sale AND status='refunded') THEN
    RAISE EXCEPTION 'Sale status did not change to refunded after full base-unit return';
  END IF;

  -- Sell one bottle/base unit at its own retail price and purchase cost.
  SELECT sale_id INTO v_bottle_sale
  FROM public.checkout_sale_in_branch(
    '00000000-0000-0000-0000-000000000001',v_branch,
    '88888888-8888-4888-8888-888888888881',
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000001',
      'unit_id',v_base_unit,'quantity',1
    )),
    'cash',700,NULL,700
  );
  SELECT si.quantity,si.unit_price,si.unit_cost_snapshot,si.line_total,
         si.sold_quantity_snapshot,si.sold_unit_label,si.purchase_unit_price_snapshot
  INTO v_item
  FROM public.sale_items si WHERE si.sale_id=v_bottle_sale;
  SELECT quantity INTO v_qty FROM public.branch_stock
  WHERE branch_id=v_branch AND product_id='20000000-0000-0000-0000-000000000001';
  SELECT stock_quantity INTO v_total FROM public.products
  WHERE id='20000000-0000-0000-0000-000000000001';
  IF v_item.quantity<>1 OR v_item.unit_price<>700 OR v_item.unit_cost_snapshot<>583.333333
     OR v_item.line_total<>700 OR v_item.sold_quantity_snapshot<>1
     OR v_item.sold_unit_label<>'piece' OR v_item.purchase_unit_price_snapshot<>583.333333 OR v_qty<>45 OR v_total<>49 THEN
    RAISE EXCEPTION 'One bottle sale must use its own price/cost and deduct exactly one base unit; line %, branch %, aggregate %',
      row_to_json(v_item),v_qty,v_total;
  END IF;

  BEGIN
    PERFORM public.checkout_sale_in_branch(
      '00000000-0000-0000-0000-000000000001',v_branch,
      '66666666-6666-4666-8666-666666666666',
      jsonb_build_array(jsonb_build_object(
        'product_id','20000000-0000-0000-0000-000000000001',
        'unit_id',v_unit,'quantity',1
      )),
      'cash',16000,NULL,14000
    );
    RAISE EXCEPTION 'Tampered client expected total unexpectedly passed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'PRICE_CHANGED' AND SQLERRM NOT LIKE 'PRICE_CHANGED:%' THEN RAISE; END IF;
  END;
END;
$multi_unit_sale$;
RESET ROLE;

SELECT 'Multi-unit checkout and returns: crate at 16,000 TZS, bottle at 700 TZS, 24-unit stock decrement/restore, purchase-cost snapshots, branch ledger and idempotency passed.' AS result;
