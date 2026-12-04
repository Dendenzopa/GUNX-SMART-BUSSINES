\set ON_ERROR_STOP on
\ir test-branch-daily-close-postgres.sql
\ir ../supabase/migrations/20261130180000_pharmacy_batch_fefo.sql
\ir ../supabase/migrations/20261130190000_branch_assignment_management.sql
\ir ../supabase/migrations/20261202010000_branch_stock_audit_and_alerts.sql

-- Give the manager explicit Pharmacy permissions and access to the Pharmacy branch.
INSERT INTO public.shop_members(shop_id,user_id,role)
VALUES('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','manager');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $grant_pharmacy$
DECLARE perms text[];
BEGIN
 PERFORM public.set_pharmacy_member_permissions(
  '00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',
  ARRAY['pharmacy.catalogue.manage','pharmacy.batch.receive','pharmacy.stock.adjust','pharmacy.dispense','pharmacy.expiry.view']::text[]);
 perms:=public.get_pharmacy_member_permissions(
  '00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002');
 IF cardinality(perms)<>5 THEN RAISE EXCEPTION 'Owner Pharmacy permission assignment did not persist'; END IF;
END $grant_pharmacy$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $branch_assign$
DECLARE b uuid;ids uuid[];
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 PERFORM public.set_member_branch_assignments('00000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000002',ARRAY[b]::uuid[]);
 ids:=public.get_member_branch_assignments('00000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000002');
 IF cardinality(ids)<>1 OR ids[1]<>b THEN RAISE EXCEPTION 'Owner branch assignment workflow failed'; END IF;
END $branch_assign$;
RESET ROLE;

-- Manager configures medicine details, then receives two valid batches.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $pharmacy_setup$
DECLARE b uuid;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 PERFORM public.upsert_pharmacy_product_details(
  '00000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002',
  'Paracetamol','Panadol','500 mg','Tablet','tablet','strip',10,false,'Pain relief');
 PERFORM public.receive_pharmacy_batch(
  '00000000-0000-0000-0000-000000000002',b,'20000000-0000-0000-0000-000000000002',
  'BATCH-A',(now() at time zone 'Africa/Dar_es_Salaam')::date+5,2,600,'Supplier One',
  '77777777-7777-4777-8777-777777777771','first expiry');
 PERFORM public.receive_pharmacy_batch(
  '00000000-0000-0000-0000-000000000002',b,'20000000-0000-0000-0000-000000000002',
  'BATCH-B',(now() at time zone 'Africa/Dar_es_Salaam')::date+20,4,800,'Supplier One',
  '77777777-7777-4777-8777-777777777772','second expiry');
END $pharmacy_setup$;
RESET ROLE;

-- Simulate legacy on-hand stock, then classify it as an expired opening batch.
UPDATE public.branch_stock SET quantity=quantity+10
WHERE shop_id='00000000-0000-0000-0000-000000000002'
 AND product_id='20000000-0000-0000-0000-000000000002';
UPDATE public.products SET stock_quantity=stock_quantity+10
WHERE shop_id='00000000-0000-0000-0000-000000000002'
 AND id='20000000-0000-0000-0000-000000000002';

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $opening$
DECLARE b uuid;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 PERFORM public.record_pharmacy_opening_batch(
  '00000000-0000-0000-0000-000000000002',b,'20000000-0000-0000-0000-000000000002',
  'EXPIRED-OLD',(now() at time zone 'Africa/Dar_es_Salaam')::date-1,10,400,
  '77777777-7777-4777-8777-777777777773','legacy expired stock');
END $opening$;
RESET ROLE;

-- FEFO checkout splits 5 units across A (2) then B (3), never touches expired stock.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $fefo$
DECLARE b uuid;sid uuid;again uuid;qty numeric;aggregate numeric;alloc_count int;batch_a numeric;batch_b numeric;expired numeric;unit_cost numeric;alerts int;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 SELECT sale_id INTO sid FROM public.checkout_pharmacy_sale_in_branch(
  '00000000-0000-0000-0000-000000000002',b,'88888888-8888-4888-8888-888888888881',
  '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":5}]'::jsonb,
  'cash',7500,NULL,7500);
 SELECT sale_id INTO again FROM public.checkout_pharmacy_sale_in_branch(
  '00000000-0000-0000-0000-000000000002',b,'88888888-8888-4888-8888-888888888881',
  '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":5}]'::jsonb,
  'cash',7500,NULL,7500);
 IF sid<>again THEN RAISE EXCEPTION 'Pharmacy idempotent replay mismatch'; END IF;
 SELECT quantity INTO qty FROM public.branch_stock WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000002';
 SELECT stock_quantity INTO aggregate FROM public.products WHERE id='20000000-0000-0000-0000-000000000002';
 SELECT count(*) INTO alloc_count FROM public.pharmacy_sale_batch_allocations WHERE sale_id=sid;
 SELECT quantity_remaining INTO batch_a FROM public.pharmacy_batches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND batch_number='BATCH-A';
 SELECT quantity_remaining INTO batch_b FROM public.pharmacy_batches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND batch_number='BATCH-B';
 SELECT quantity_remaining INTO expired FROM public.pharmacy_batches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND batch_number='EXPIRED-OLD';
 SELECT unit_cost_snapshot INTO unit_cost FROM public.sale_items WHERE sale_id=sid;
 IF qty<>11 OR aggregate<>11 OR alloc_count<>2 OR batch_a<>0 OR batch_b<>1 OR expired<>10 OR unit_cost<>720 THEN
  RAISE EXCEPTION 'FEFO result mismatch: stock %, aggregate %, allocations %, A %, B %, expired %, cost %',
   qty,aggregate,alloc_count,batch_a,batch_b,expired,unit_cost;
 END IF;
 SELECT count(*) INTO alerts FROM public.get_pharmacy_expiry_alerts(
  '00000000-0000-0000-0000-000000000002',b,30);
 IF alerts<>2 THEN RAISE EXCEPTION 'Expiry alerts expected expired and near-expiry batches, got %',alerts; END IF;
 BEGIN
  PERFORM public.checkout_pharmacy_sale_in_branch(
   '00000000-0000-0000-0000-000000000002',b,'88888888-8888-4888-8888-888888888882',
   '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":2}]'::jsonb,
   'cash',3000,NULL,3000);
  RAISE EXCEPTION 'Expired stock was incorrectly available for dispensing';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Expired stock was incorrectly available for dispensing' THEN RAISE; END IF;
 END;
 -- One pack of 10 base units must be normalized before server price/stock checks.
 PERFORM public.receive_pharmacy_batch(
  '00000000-0000-0000-0000-000000000002',b,'20000000-0000-0000-0000-000000000002',
  'BATCH-C',(now() at time zone 'Africa/Dar_es_Salaam')::date+40,20,900,'Supplier Two',
  '77777777-7777-4777-8777-777777777774','third batch');
 SELECT sale_id INTO sid FROM public.checkout_pharmacy_sale_in_branch(
  '00000000-0000-0000-0000-000000000002',b,'88888888-8888-4888-8888-888888888883',
  '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":1,"unit":"strip"}]'::jsonb,
  'cash',15000,NULL,15000);
 IF NOT EXISTS(SELECT 1 FROM public.sale_items WHERE sale_id=sid AND quantity=10 AND unit_cost_snapshot=890) THEN
  RAISE EXCEPTION 'Pack-to-base-unit conversion or weighted batch cost snapshot failed';
 END IF;
 PERFORM public.adjust_pharmacy_batch_stock(
  '00000000-0000-0000-0000-000000000002',b,
  (SELECT id FROM public.pharmacy_batches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND batch_number='BATCH-C'),
  -1,'Damaged unit removed','77777777-7777-4777-8777-777777777775');
 SELECT quantity_remaining INTO batch_b FROM public.pharmacy_batches
 WHERE shop_id='00000000-0000-0000-0000-000000000002' AND batch_number='BATCH-C';
 SELECT quantity INTO qty FROM public.branch_stock WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000002';
 SELECT stock_quantity INTO aggregate FROM public.products WHERE id='20000000-0000-0000-0000-000000000002';
 IF batch_b<>10 OR qty<>20 OR aggregate<>20 THEN
  RAISE EXCEPTION 'Audited batch adjustment failed: batch %, branch %, aggregate %',batch_b,qty,aggregate;
 END IF;
END $fefo$;
RESET ROLE;

-- The generic branch POS, receiving and transfer APIs cannot bypass Pharmacy batches.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $generic_block$
DECLARE b uuid;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 BEGIN
  PERFORM public.checkout_sale_in_branch('00000000-0000-0000-0000-000000000002',b,
   '99999999-9999-4999-8999-999999999991','[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":1}]'::jsonb,'cash',1500,NULL,1500);
  RAISE EXCEPTION 'Generic Pharmacy checkout unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Generic Pharmacy checkout unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.transfer_branch_stock('00000000-0000-0000-0000-000000000002',b,b,
   '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":1}]'::jsonb,
   'pharmacy-transfer-0001','forbidden');
  RAISE EXCEPTION 'Generic Pharmacy transfer unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Generic Pharmacy transfer unexpectedly succeeded' THEN RAISE; END IF;
 END;
END $generic_block$;
RESET ROLE;

-- A different tenant cannot read the Pharmacy batch ledger.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $tenant_isolation$
DECLARE visible_count integer;
BEGIN
 SELECT count(*) INTO visible_count FROM public.pharmacy_batches
 WHERE shop_id='00000000-0000-0000-0000-000000000002';
 IF visible_count<>0 THEN RAISE EXCEPTION 'Cross-tenant Pharmacy batch rows were visible'; END IF;
END $tenant_isolation$;
RESET ROLE;
SELECT 'Pharmacy batch receipt, opening balance, FEFO split, expiry block, cost snapshot, idempotency, alert and tenant isolation passed.' AS result;

\ir ../supabase/migrations/20261204100000_central_main_stock_warehouse.sql

-- Independent Central Main Stock: receive stock without changing POS/branch availability,
-- then transfer to a branch exactly once using the same package conversion.

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $main_warehouse$
DECLARE
  b uuid;
  soda_unit uuid;
  receipt_id uuid;
  receipt_replay uuid;
  v_transfer_id uuid;
  transfer_replay uuid;
  warehouse_qty numeric;
  branch_qty numeric;
  aggregate_qty numeric;
  warehouse_cost numeric;
  product_cost numeric;
  movement_count integer;
  b2 uuid;
  sofa_unit uuid;
  scenario_sale uuid;
  scenario_sale_replay uuid;
BEGIN
  SELECT id INTO b FROM public.branches
   WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
  soda_unit:=public.save_product_unit_option(
    '00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000003','crate',24,20000,NULL,true
  );
  PERFORM public.receive_branch_stock_in_unit(
    '00000000-0000-0000-0000-000000000001',b,
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000003',
      'unit_option_id',soda_unit,'quantity',2,'unit_cost',12000
    )),
    'main-test-branch-seed-01','seed existing branch balance before Main Stock test'
  );

  receipt_id:=public.receive_main_stock_in_unit(
    '00000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000003',
      'unit_option_id',soda_unit,'quantity',10,'unit_cost',14000
    )),
    'main-receipt-key-0001','10 crates of soda'
  );
  receipt_replay:=public.receive_main_stock_in_unit(
    '00000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000003',
      'unit_option_id',soda_unit,'quantity',10,'unit_cost',14000
    )),
    'main-receipt-key-0001','10 crates of soda'
  );
  IF receipt_id<>receipt_replay THEN RAISE EXCEPTION 'Main Stock receipt retry did not return the original receipt'; END IF;

  SELECT quantity INTO warehouse_qty
   FROM public.main_stock WHERE shop_id='00000000-0000-0000-0000-000000000001'
    AND product_id='20000000-0000-0000-0000-000000000003';
  SELECT average_unit_cost INTO warehouse_cost FROM public.get_main_stock_costs('00000000-0000-0000-0000-000000000001')
   WHERE product_id='20000000-0000-0000-0000-000000000003';
  SELECT quantity INTO branch_qty FROM public.branch_stock
   WHERE shop_id='00000000-0000-0000-0000-000000000001' AND branch_id=b
    AND product_id='20000000-0000-0000-0000-000000000003';
  SELECT stock_quantity,cost_price INTO aggregate_qty,product_cost FROM public.products
   WHERE id='20000000-0000-0000-0000-000000000003';
  IF warehouse_qty<>240 OR warehouse_cost<>583.33 THEN
    RAISE EXCEPTION 'Warehouse package conversion/cost incorrect: qty %, cost %',warehouse_qty,warehouse_cost;
  END IF;
  IF branch_qty<>48 OR aggregate_qty<>48 OR product_cost<>500 THEN
    RAISE EXCEPTION 'Main Stock receipt incorrectly changed branch/POS inventory: branch %, aggregate %, cost %',branch_qty,aggregate_qty,product_cost;
  END IF;

  v_transfer_id:=public.transfer_main_stock_to_branch(
    '00000000-0000-0000-0000-000000000001',b,
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000003',
      'unit_option_id',soda_unit,'quantity',2
    )),
    'main-transfer-key-0001','2 crates to primary branch'
  );
  transfer_replay:=public.transfer_main_stock_to_branch(
    '00000000-0000-0000-0000-000000000001',b,
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000003',
      'unit_option_id',soda_unit,'quantity',2
    )),
    'main-transfer-key-0001','2 crates to primary branch'
  );
  IF v_transfer_id<>transfer_replay THEN RAISE EXCEPTION 'Main Stock transfer retry did not return original transfer'; END IF;

  SELECT quantity INTO warehouse_qty FROM public.main_stock
   WHERE shop_id='00000000-0000-0000-0000-000000000001'
    AND product_id='20000000-0000-0000-0000-000000000003';
  SELECT quantity INTO branch_qty FROM public.branch_stock
   WHERE shop_id='00000000-0000-0000-0000-000000000001' AND branch_id=b
    AND product_id='20000000-0000-0000-0000-000000000003';
  SELECT stock_quantity,cost_price INTO aggregate_qty,product_cost FROM public.products
   WHERE id='20000000-0000-0000-0000-000000000003';
  IF warehouse_qty<>192 OR branch_qty<>96 OR aggregate_qty<>96 THEN
    RAISE EXCEPTION 'Warehouse-to-branch transfer balances incorrect: warehouse %, branch %, aggregate %',warehouse_qty,branch_qty,aggregate_qty;
  END IF;
  IF product_cost<>541.67 THEN RAISE EXCEPTION 'Branch weighted average cost incorrect: %',product_cost; END IF;
  SELECT count(*) INTO movement_count FROM public.main_stock_movements
   WHERE product_id='20000000-0000-0000-0000-000000000003';
  IF movement_count<>2 THEN RAISE EXCEPTION 'Expected one receipt and one transfer movement in warehouse ledger'; END IF;
  SELECT count(*) INTO movement_count FROM public.branch_stock_movements
   WHERE main_transfer_id=v_transfer_id AND movement_type='main_transfer_in';
  IF movement_count<>1 THEN RAISE EXCEPTION 'Expected one branch-side transfer ledger row'; END IF;

  BEGIN
    PERFORM public.transfer_main_stock_to_branch(
      '00000000-0000-0000-0000-000000000001',b,
      jsonb_build_array(jsonb_build_object(
        'product_id','20000000-0000-0000-0000-000000000003',
        'unit_option_id',soda_unit,'quantity',999
      )),
      'main-transfer-insufficient-01','insufficient'
    );
    RAISE EXCEPTION 'Insufficient Main Stock transfer unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    PERFORM public.receive_main_stock_in_unit(
      '00000000-0000-0000-0000-000000000001',
      jsonb_build_array(jsonb_build_object(
        'product_id','20000000-0000-0000-0000-000000000003',
        'unit_option_id',soda_unit,'quantity',1,'unit_cost',14000
      )),
      'main-receipt-key-0001','different payload'
    );
    RAISE EXCEPTION 'Changed Main Stock receipt payload reused an idempotency key';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Changed Main Stock receipt payload reused an idempotency key' THEN RAISE; END IF;
  END;

  -- Cost data is available only through the gated RPC, not direct table selection.
  IF NOT EXISTS(SELECT 1 FROM public.get_main_stock_costs('00000000-0000-0000-0000-000000000001')
    WHERE product_id='20000000-0000-0000-0000-000000000003' AND average_unit_cost=583.33) THEN
    RAISE EXCEPTION 'Authorized Main Stock cost RPC did not return expected cost';
  END IF;
  BEGIN
    SELECT average_unit_cost INTO warehouse_cost FROM public.main_stock
    WHERE shop_id='00000000-0000-0000-0000-000000000001'
      AND product_id='20000000-0000-0000-0000-000000000003';
    RAISE EXCEPTION 'Main Stock cost was directly readable without the gated RPC';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- Exact agreed example: 10 boxes x 24 pieces = 240 in Main Stock;
  -- transfer 4 boxes (96) to Branch Two; sell 2 pieces there; Main Stock=144, branch=94.
  SELECT id INTO b2 FROM public.branches
   WHERE shop_id='00000000-0000-0000-0000-000000000001' AND code='BR2';
  sofa_unit:=public.save_product_unit_option(
    '00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000004','box',24,48000,NULL,true
  );
  PERFORM public.receive_main_stock_in_unit(
    '00000000-0000-0000-0000-000000000001',
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000004',
      'unit_option_id',sofa_unit,'quantity',10,'unit_cost',24000
    )),
    'main-example-receipt-0001','10 boxes x 24 pieces'
  );
  PERFORM public.transfer_main_stock_to_branch(
    '00000000-0000-0000-0000-000000000001',b2,
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000004',
      'unit_option_id',sofa_unit,'quantity',4
    )),
    'main-example-transfer-01','4 boxes to Branch Two'
  );
  SELECT sale_id INTO scenario_sale FROM public.checkout_sale_multi_unit_in_branch(
    '00000000-0000-0000-0000-000000000001',b2,
    '77777777-7777-4777-8777-777777777777',
    '[{"product_id":"20000000-0000-0000-0000-000000000004","quantity":2}]'::jsonb,
    'cash',4000,NULL,4000
  );
  SELECT sale_id INTO scenario_sale_replay FROM public.checkout_sale_multi_unit_in_branch(
    '00000000-0000-0000-0000-000000000001',b2,
    '77777777-7777-4777-8777-777777777777',
    '[{"product_id":"20000000-0000-0000-0000-000000000004","quantity":2}]'::jsonb,
    'cash',4000,NULL,4000
  );
  IF scenario_sale IS DISTINCT FROM scenario_sale_replay THEN
    RAISE EXCEPTION 'Branch sale retry did not return the original sale';
  END IF;
  SELECT quantity INTO warehouse_qty FROM public.main_stock
   WHERE shop_id='00000000-0000-0000-0000-000000000001'
    AND product_id='20000000-0000-0000-0000-000000000004';
  SELECT quantity INTO branch_qty FROM public.branch_stock
   WHERE shop_id='00000000-0000-0000-0000-000000000001' AND branch_id=b2
    AND product_id='20000000-0000-0000-0000-000000000004';
  SELECT stock_quantity INTO aggregate_qty FROM public.products
   WHERE id='20000000-0000-0000-0000-000000000004';
  SELECT count(*) INTO movement_count FROM public.branch_stock_movements
   WHERE sale_id=scenario_sale AND movement_type='sale_out' AND quantity_change=-2;
  IF warehouse_qty<>144 OR branch_qty<>94 OR aggregate_qty<>94 OR movement_count<>1 THEN
    RAISE EXCEPTION 'Agreed Main Stock example failed: warehouse %, branch %, aggregate %, sale ledger rows %',
      warehouse_qty,branch_qty,aggregate_qty,movement_count;
  END IF;
  IF EXISTS(SELECT 1 FROM public.branch_stock WHERE shop_id='00000000-0000-0000-0000-000000000001'
    AND branch_id=b AND product_id='20000000-0000-0000-0000-000000000004' AND quantity<>0) THEN
    RAISE EXCEPTION 'Branch Two sale/transfer leaked stock into the primary branch';
  END IF;

END
$main_warehouse$;
RESET ROLE;

-- Pharmacy must never enter the generic Main Stock receiving path.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $main_warehouse_pharmacy_guard$
DECLARE visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM public.main_stock
   WHERE shop_id='00000000-0000-0000-0000-000000000001';
  IF visible_count<>0 THEN RAISE EXCEPTION 'Cross-tenant Main Stock rows were visible'; END IF;
  BEGIN
    PERFORM public.receive_main_stock_in_unit(
      '00000000-0000-0000-0000-000000000002',
      '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":1,"unit_cost":100}]'::jsonb,
      'pharmacy-main-stock-01','must use medicine batch'
    );
    RAISE EXCEPTION 'Pharmacy Main Stock generic receiving unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Pharmacy Main Stock generic receiving unexpectedly succeeded' THEN RAISE; END IF;
  END;
END
$main_warehouse_pharmacy_guard$;
RESET ROLE;
SELECT 'Independent Main Stock receiving, branch isolation, package conversion, idempotency, atomic transfer, weighted cost and Pharmacy guard passed.' AS result;
