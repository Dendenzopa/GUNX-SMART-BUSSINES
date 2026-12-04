\set ON_ERROR_STOP on
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
DO $roles$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $roles$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
CREATE TABLE public.shops(id uuid PRIMARY KEY,owner_id uuid NOT NULL REFERENCES auth.users(id),name text NOT NULL,business_mode text NOT NULL DEFAULT 'general_business');
CREATE TABLE public.shop_members(shop_id uuid NOT NULL REFERENCES public.shops(id),user_id uuid NOT NULL REFERENCES auth.users(id),role text NOT NULL,PRIMARY KEY(shop_id,user_id));
CREATE TABLE public.shop_member_permissions(shop_id uuid NOT NULL,user_id uuid NOT NULL,permission text NOT NULL,PRIMARY KEY(shop_id,user_id,permission));
CREATE TABLE public.products(id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL,unit text NOT NULL DEFAULT 'piece',cost_price numeric(14,2) NOT NULL DEFAULT 0,selling_price numeric(14,2) NOT NULL DEFAULT 0,active boolean NOT NULL DEFAULT true,stock_quantity numeric(14,3) NOT NULL DEFAULT 0,reorder_level numeric(14,3) NOT NULL DEFAULT 0,UNIQUE(shop_id,id));
CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid() AND role=ANY(p_roles)); $$;
CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_member_permissions WHERE shop_id=p_shop_id AND user_id=auth.uid() AND permission=p_permission) AND public.has_shop_role(p_shop_id,ARRAY['manager']::text[]); $$;
INSERT INTO auth.users(id) VALUES('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002'),('10000000-0000-0000-0000-000000000003');
INSERT INTO public.shops(id,owner_id,name,business_mode) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','General','general_business'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','Pharmacy','pharmacy');
INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','manager'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','owner');
INSERT INTO public.shop_member_permissions(shop_id,user_id,permission) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','stock.manage');
INSERT INTO public.products(id,shop_id,name,unit,cost_price,selling_price,active,stock_quantity,reorder_level) VALUES
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','General product','piece',500,800,true,10,2),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','Medicine','tablet',100,150,true,0,1),
 ('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','Soda','bottle',500,1000,true,0,0),
 ('20000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','PIN SOFA','piece',1000,2000,true,0,0);
GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_shop_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_permission(uuid,text) TO authenticated;
GRANT SELECT ON public.shops,public.shop_members,public.products,auth.users TO authenticated;
\ir ../supabase/migrations/20261130100000_branch_schema_foundation.sql
\ir ../supabase/migrations/20261130120000_branch_inventory_foundation.sql
\ir ../supabase/migrations/20261130140000_branch_stock_transfers.sql
\ir ../supabase/migrations/20261130150000_branch_stock_receiving.sql

-- Minimal sale-item relation required to verify tenant/product-scoped unit snapshots.
CREATE TABLE public.sale_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid NOT NULL REFERENCES public.products(id));
\ir ../supabase/migrations/20261202120000_general_business_multi_unit_foundation.sql

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $receive$
DECLARE b uuid;rid uuid;again uuid;qty numeric;aggregate numeric;legacy_qty numeric;movements int;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 rid:=public.receive_branch_stock('00000000-0000-0000-0000-000000000001',b,
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":4}]'::jsonb,'receive-key-0001','delivery');
 again:=public.receive_branch_stock('00000000-0000-0000-0000-000000000001',b,
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":4}]'::jsonb,'receive-key-0001','delivery');
 IF rid<>again THEN RAISE EXCEPTION 'Receiving replay did not return same receipt'; END IF;
 SELECT quantity INTO qty FROM public.branch_stock WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000001';
 SELECT stock_quantity INTO aggregate FROM public.products WHERE id='20000000-0000-0000-0000-000000000001';
 SELECT count(*) INTO movements FROM public.branch_stock_movements WHERE receipt_id=rid;
 IF qty<>14 OR aggregate<>14 OR movements<>1 THEN RAISE EXCEPTION 'Branch/aggregate/ledger incorrect: %, %, %',qty,aggregate,movements; END IF;
 BEGIN
  PERFORM public.receive_branch_stock('00000000-0000-0000-0000-000000000001',b,
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":3}]'::jsonb,'receive-key-0001','changed');
  RAISE EXCEPTION 'Changed payload reused idempotency key';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Changed payload reused idempotency key' THEN RAISE; END IF;
 END;
 legacy_qty:=public.receive_stock('00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',2,'legacy compatibility');
 SELECT quantity INTO qty FROM public.branch_stock WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000001';
 SELECT stock_quantity INTO aggregate FROM public.products WHERE id='20000000-0000-0000-0000-000000000001';
 SELECT count(*) INTO movements FROM public.branch_stock_movements WHERE product_id='20000000-0000-0000-0000-000000000001';
 IF legacy_qty<>16 OR qty<>16 OR aggregate<>16 OR movements<>2 THEN
   RAISE EXCEPTION 'Legacy adapter did not route to primary branch: %, %, %, %',legacy_qty,qty,aggregate,movements;
 END IF;
END $receive$;
RESET ROLE;

-- Pharmacy cannot use the generic receiving route.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $pharmacy$
DECLARE b uuid;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 BEGIN
  PERFORM public.receive_branch_stock('00000000-0000-0000-0000-000000000002',b,
   '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":2}]'::jsonb,'pharmacy-recv-01','no batch');
  RAISE EXCEPTION 'Pharmacy generic receiving unexpectedly accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Pharmacy generic receiving unexpectedly accepted' THEN RAISE; END IF;
 END;
END $pharmacy$;
RESET ROLE;
SELECT 'Branch receiving, aggregate compatibility, idempotency, immutable ledger, legacy endpoint block and Pharmacy guard passed.' AS result;

-- General Business multi-unit configuration and receiving: stock remains in base units.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $multi_unit_receive$
DECLARE
  b uuid;
  soda_unit uuid;
  sofa_unit uuid;
  v_receipt_id uuid;
  replay_id uuid;
  soda_qty numeric;
  sofa_qty numeric;
  branch_soda_qty numeric;
  branch_sofa_qty numeric;
  soda_cost numeric;
  sofa_cost numeric;
  movement_count integer;
BEGIN
  SELECT id INTO b FROM public.branches
  WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;

  soda_unit:=public.save_product_unit_option(
    '00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000003',
    'crate',24,20000,NULL,true
  );
  sofa_unit:=public.save_product_unit_option(
    '00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000004',
    'box',40,65000,NULL,true
  );

  v_receipt_id:=public.receive_branch_stock_in_unit(
    '00000000-0000-0000-0000-000000000001',b,
    jsonb_build_array(
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000003','unit_option_id',soda_unit,'quantity',2,'unit_cost',12000),
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000004','unit_option_id',sofa_unit,'quantity',1,'unit_cost',40000)
    ),
    'multi-unit-receive-0001','initial multi-unit stock'
  );
  replay_id:=public.receive_branch_stock_in_unit(
    '00000000-0000-0000-0000-000000000001',b,
    jsonb_build_array(
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000003','unit_option_id',soda_unit,'quantity',2,'unit_cost',12000),
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000004','unit_option_id',sofa_unit,'quantity',1,'unit_cost',40000)
    ),
    'multi-unit-receive-0001','initial multi-unit stock'
  );
  IF v_receipt_id<>replay_id THEN RAISE EXCEPTION 'Multi-unit receiving retry did not return original receipt'; END IF;

  SELECT quantity INTO branch_soda_qty FROM public.branch_stock
   WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000003';
  SELECT quantity INTO branch_sofa_qty FROM public.branch_stock
   WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000004';
  SELECT stock_quantity,cost_price INTO soda_qty,soda_cost FROM public.products
   WHERE id='20000000-0000-0000-0000-000000000003';
  SELECT stock_quantity,cost_price INTO sofa_qty,sofa_cost FROM public.products
   WHERE id='20000000-0000-0000-0000-000000000004';
  IF soda_qty<>48 OR sofa_qty<>40 OR branch_soda_qty<>48 OR branch_sofa_qty<>40 THEN
    RAISE EXCEPTION 'Base-unit conversion wrong (aggregate soda %, PIN SOFA %; branch soda %, PIN SOFA %)',
      soda_qty,sofa_qty,branch_soda_qty,branch_sofa_qty;
  END IF;
  IF soda_cost<>500 OR sofa_cost<>1000 THEN
    RAISE EXCEPTION 'Weighted base-unit cost wrong: soda %, PIN SOFA %',soda_cost,sofa_cost;
  END IF;
  SELECT count(*) INTO movement_count FROM public.branch_stock_movements m
   WHERE m.receipt_id=v_receipt_id;
  IF movement_count<>2 THEN RAISE EXCEPTION 'Expected one base-unit ledger movement per product'; END IF;

  BEGIN
    PERFORM public.receive_branch_stock_in_unit(
      '00000000-0000-0000-0000-000000000001',b,
      jsonb_build_array(jsonb_build_object('product_id','20000000-0000-0000-0000-000000000003','unit_option_id',soda_unit,'quantity',3,'unit_cost',12000)),
      'multi-unit-receive-0001','changed payload'
    );
    RAISE EXCEPTION 'Changed payload reused multi-unit receiving key';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Changed payload reused multi-unit receiving key' THEN RAISE; END IF;
  END;

  IF NOT EXISTS(SELECT 1 FROM public.product_unit_options
    WHERE id=soda_unit AND conversion_factor=24 AND selling_price=20000)
    OR NOT EXISTS(SELECT 1 FROM public.product_unit_options
    WHERE id=sofa_unit AND conversion_factor=40 AND selling_price=65000) THEN
    RAISE EXCEPTION 'Configured package conversion or selling price was not persisted';
  END IF;
END
$multi_unit_receive$;
RESET ROLE;

-- Generic multi-unit receiving must not bypass Pharmacy batch/expiry handling.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $multi_unit_pharmacy_guard$
DECLARE b uuid;
BEGIN
 SELECT id INTO b FROM public.branches
 WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 BEGIN
  PERFORM public.receive_branch_stock_in_unit(
   '00000000-0000-0000-0000-000000000002',b,
   '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":1,"unit_cost":100}]'::jsonb,
   'pharmacy-unit-guard-01','must use batch'
  );
  RAISE EXCEPTION 'Pharmacy multi-unit generic receiving unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Pharmacy multi-unit generic receiving unexpectedly succeeded' THEN RAISE; END IF;
 END;
END
$multi_unit_pharmacy_guard$;
RESET ROLE;


-- Independent Central Main Stock: receive stock without changing POS/branch availability,
-- then transfer to a branch exactly once using the same package conversion.
\ir ../supabase/migrations/20261204100000_central_main_stock_warehouse.sql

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
BEGIN
  SELECT id INTO b FROM public.branches
   WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
  SELECT id INTO soda_unit FROM public.product_unit_options
   WHERE shop_id='00000000-0000-0000-0000-000000000001'
     AND product_id='20000000-0000-0000-0000-000000000003' AND unit_name='crate';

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
END
$main_warehouse$;
RESET ROLE;

-- Pharmacy must never enter the generic Main Stock receiving path.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $main_warehouse_pharmacy_guard$
BEGIN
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
