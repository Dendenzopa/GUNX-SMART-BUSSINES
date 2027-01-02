\set ON_ERROR_STOP on

-- Build a disposable two-branch fixture with real branch checkout, debt,
-- expense and daily-close objects before applying the hardening migration.
\ir test-branch-daily-close-postgres.sql

-- Serialize branch writers with daily close and bind retry keys to payloads.
\ir ../supabase/migrations/20270102181000_branch_daily_close_concurrency_hardening.sql

-- The daily-close fixture defines the refund tables but not the refund RPC.
-- Install the canonical base RPC before applying branch and discount hardening.
\ir ../supabase/migrations/0008_sale_returns_refunds.sql
\ir ../supabase/migrations/20270102183000_discounted_branch_refund_hardening.sql

-- Run the refund guard as the business owner, after the fixture's manager branch-isolation checks.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);

DO $discounted_refund_hardening_assert$
DECLARE v_def text; v_sale uuid; v_item uuid;
BEGIN
  v_def:=pg_get_functiondef('public.refund_sale(uuid,uuid,uuid,jsonb,text,text)'::regprocedure);
  IF position('largest remainder' in v_def)=0
     OR position('branch_stock_movements' in v_def)=0
     OR position('lock_open_branch_day(p_shop_id,v_sale.branch_id)' in v_def)=0
     OR position('Not assigned to the sale branch' in v_def)=0 THEN
    RAISE EXCEPTION 'Discounted refund, branch stock restore, or branch-day guard is missing';
  END IF;

  SELECT s.id,si.id INTO v_sale,v_item
  FROM public.sales s JOIN public.sale_items si ON si.sale_id=s.id
  WHERE s.shop_id='00000000-0000-0000-0000-000000000001'
    AND s.branch_id=(SELECT b.id FROM public.branches b
      WHERE b.shop_id=s.shop_id AND b.is_primary)
  ORDER BY s.created_at DESC LIMIT 1;
  IF v_sale IS NULL OR v_item IS NULL THEN
    RAISE EXCEPTION 'Refund guard fixture sale/item missing';
  END IF;

  BEGIN
    PERFORM * FROM public.refund_sale(
      '00000000-0000-0000-0000-000000000001',v_sale,
      '14141414-1414-4141-8141-141414141414',
      jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',1)),
      'Post-close refund guard test','cash'
    );
    RAISE EXCEPTION 'Refund after branch close unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;
END;
$discounted_refund_hardening_assert$;

DO $refund_branch_guard_assert$
DECLARE v_def text;
BEGIN
  v_def:=pg_get_functiondef('public.refund_sale(uuid,uuid,uuid,jsonb,text,text)'::regprocedure);
  IF position('Not assigned to the sale branch' in v_def)=0
     OR position('lock_open_branch_day(p_shop_id,v_sale.branch_id)' in v_def)=0 THEN
    RAISE EXCEPTION 'Refund RPC is missing branch assignment or daily-close guard';
  END IF;
END;
$refund_branch_guard_assert$;

-- Exercise the App's idempotent debt and expense RPC contracts on Branch Two,
-- which remains open after the primary branch's daily close.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
DO $branch_finance_idempotency$
DECLARE
  b2 uuid;
  v_debt_id uuid;
  debt_replay uuid;
  v_balance numeric;
  expense_id uuid;
  expense_replay uuid;
BEGIN
  SELECT id INTO b2 FROM public.branches
  WHERE shop_id='00000000-0000-0000-0000-000000000001' AND code='BR2';
  IF b2 IS NULL THEN RAISE EXCEPTION 'Open Branch Two fixture missing'; END IF;

  v_debt_id:=public.create_branch_manual_debt(
    '00000000-0000-0000-0000-000000000001',b2,'Hardening Test Debt',500,
    '15151515-1515-4151-8151-151515151515','Stage 4 idempotency test'
  );
  debt_replay:=public.create_branch_manual_debt(
    '00000000-0000-0000-0000-000000000001',b2,'Hardening Test Debt',500,
    '15151515-1515-4151-8151-151515151515','Stage 4 idempotency test'
  );
  IF v_debt_id IS DISTINCT FROM debt_replay OR NOT EXISTS(
    SELECT 1 FROM public.debts d WHERE d.id=v_debt_id AND d.branch_id=b2 AND d.balance=500
  ) THEN RAISE EXCEPTION 'Manual debt retry or branch attribution failed'; END IF;

  BEGIN
    PERFORM public.create_branch_manual_debt(
      '00000000-0000-0000-0000-000000000001',b2,'Hardening Test Debt',501,
      '15151515-1515-4151-8151-151515151515','Changed payload'
    );
    RAISE EXCEPTION 'Manual debt key reuse with changed payload unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Manual debt key reuse with changed payload unexpectedly succeeded' THEN RAISE; END IF;
  END;

  v_balance:=public.record_branch_debt_payment(
    v_debt_id,100,'16161616-1616-4161-8161-161616161616','cash',NULL
  );
  IF v_balance<>400 THEN RAISE EXCEPTION 'Manual debt payment v_balance mismatch'; END IF;
  v_balance:=public.record_branch_debt_payment(
    v_debt_id,100,'16161616-1616-4161-8161-161616161616','cash',NULL
  );
  IF v_balance<>400 OR (SELECT count(*) FROM public.debt_payments dp WHERE dp.debt_id=v_debt_id)<>1 THEN
    RAISE EXCEPTION 'Manual debt payment retry was not idempotent';
  END IF;

  BEGIN
    PERFORM public.record_branch_debt_payment(
      v_debt_id,150,'16161616-1616-4161-8161-161616161616','cash',NULL
    );
    RAISE EXCEPTION 'Debt payment key reuse with changed payload unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Debt payment key reuse with changed payload unexpectedly succeeded' THEN RAISE; END IF;
  END;

  expense_id:=public.create_branch_expense(
    '00000000-0000-0000-0000-000000000001',b2,'Hardening Test Expense','General',200,
    '17171717-1717-4171-8171-171717171717','cash',NULL,NULL
  );
  expense_replay:=public.create_branch_expense(
    '00000000-0000-0000-0000-000000000001',b2,'Hardening Test Expense','General',200,
    '17171717-1717-4171-8171-171717171717','cash',NULL,NULL
  );
  IF expense_id IS DISTINCT FROM expense_replay THEN
    RAISE EXCEPTION 'Expense retry was not idempotent';
  END IF;

  BEGIN
    PERFORM public.create_branch_expense(
      '00000000-0000-0000-0000-000000000001',b2,'Hardening Test Expense','General',250,
      '17171717-1717-4171-8171-171717171717','cash',NULL,NULL
    );
    RAISE EXCEPTION 'Expense key reuse with changed payload unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Expense key reuse with changed payload unexpectedly succeeded' THEN RAISE; END IF;
  END;
END;
$branch_finance_idempotency$;

DO $closed_branch_finance_writes$
DECLARE b1 uuid;
BEGIN
  SELECT id INTO b1 FROM public.branches
  WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;

  BEGIN
    PERFORM public.create_branch_manual_debt(
      '00000000-0000-0000-0000-000000000001',b1,'Closed Branch Debt',100,
      '18181818-1818-4181-8181-181818181818','Must be blocked after close'
    );
    RAISE EXCEPTION 'Manual debt creation after close unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;

  BEGIN
    PERFORM public.create_branch_expense(
      '00000000-0000-0000-0000-000000000001',b1,'Closed Branch Expense','General',100,
      '19191919-1919-4191-8191-191919191919','cash',NULL,NULL
    );
    RAISE EXCEPTION 'Expense creation after close unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;

  BEGIN
    PERFORM public.record_branch_debt_payment(
      '33333333-3333-4333-8333-333333333333',10,
      '20202020-2020-4202-8202-202020202020','cash',NULL
    );
    RAISE EXCEPTION 'Debt repayment after close unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;
END;
$closed_branch_finance_writes$;

-- The production manager-permission table has granted_by; add it to the
-- compact checkout fixture so the migration exercises the real RPC contract.
ALTER TABLE public.shop_member_permissions
  ADD COLUMN IF NOT EXISTS granted_by uuid;

-- Simulate the deployed postgres default ACL that granted TRUNCATE to
-- client roles, then prove the migration removes both existing and future grants.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT TRUNCATE, REFERENCES, TRIGGER ON TABLES TO anon, authenticated;
CREATE TABLE public.enterprise_privilege_before(id integer);

DO $before_privileges$
BEGIN
  IF NOT has_table_privilege('anon','public.enterprise_privilege_before','TRUNCATE')
     OR NOT has_table_privilege('authenticated','public.enterprise_privilege_before','TRUNCATE') THEN
    RAISE EXCEPTION 'Privilege fixture did not reproduce the unsafe default ACL';
  END IF;
END;
$before_privileges$;

CREATE OR REPLACE FUNCTION public.set_manager_permissions(
  p_shop_id uuid,p_user_id uuid,p_permissions text[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
BEGIN
  RETURN true;
END;
$function$;

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.branches TO authenticated;

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.customers TO authenticated;
INSERT INTO public.customers(id,shop_id,name)
VALUES (
  '60000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'Customer Permission Fixture'
);

-- The compact checkout fixture omits two production catalogue columns.
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS sku text;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS image_url text;

-- Model the production product table grants and policies before hardening.
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.products TO authenticated;
DROP POLICY IF EXISTS products_role_select ON public.products;
CREATE POLICY products_role_select ON public.products
FOR SELECT TO authenticated
USING (
  public.has_shop_role(shop_id, ARRAY['owner','cashier','stockkeeper']::text[])
  OR public.has_shop_permission(shop_id,'products.read')
);
DROP POLICY IF EXISTS products_management_insert ON public.products;
CREATE POLICY products_management_insert ON public.products
FOR INSERT TO authenticated
WITH CHECK (
  public.has_shop_role(shop_id, ARRAY['owner']::text[])
  OR public.has_shop_permission(shop_id,'products.manage')
);
DROP POLICY IF EXISTS products_management_update ON public.products;
CREATE POLICY products_management_update ON public.products
FOR UPDATE TO authenticated
USING (
  public.has_shop_role(shop_id, ARRAY['owner']::text[])
  OR public.has_shop_permission(shop_id,'products.manage')
)
WITH CHECK (
  public.has_shop_role(shop_id, ARRAY['owner']::text[])
  OR public.has_shop_permission(shop_id,'products.manage')
);

ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.sale_items TO authenticated;
DROP POLICY IF EXISTS sale_items_role_select ON public.sale_items;
CREATE POLICY sale_items_role_select ON public.sale_items
FOR SELECT TO authenticated
USING (public.is_shop_member(
  (SELECT s.shop_id FROM public.sales s WHERE s.id=sale_items.sale_id)
));

CREATE TABLE IF NOT EXISTS public.main_stock(
  shop_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  reorder_level numeric NOT NULL DEFAULT 0,
  average_unit_cost numeric NOT NULL DEFAULT 0,
  PRIMARY KEY(shop_id,product_id)
);
ALTER TABLE public.main_stock ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.main_stock TO authenticated;
DROP POLICY IF EXISTS main_stock_authorized_read ON public.main_stock;
CREATE POLICY main_stock_authorized_read ON public.main_stock
FOR SELECT TO authenticated
USING (
  public.has_shop_role(shop_id,ARRAY['owner','stockkeeper']::text[])
  OR public.has_shop_permission(shop_id,'stock.manage')
);
INSERT INTO public.main_stock(shop_id,product_id,quantity,reorder_level,average_unit_cost)
VALUES(
  '00000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',20,2,500
)
ON CONFLICT(shop_id,product_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.main_stock_receipts(
  id uuid PRIMARY KEY,shop_id uuid NOT NULL,idempotency_key text NOT NULL,
  request_hash text NOT NULL,note text,created_by uuid,created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.main_stock_receipt_items(
  shop_id uuid NOT NULL,receipt_id uuid NOT NULL,product_id uuid NOT NULL,
  quantity numeric NOT NULL,received_quantity numeric NOT NULL,
  received_unit_name text,conversion_factor numeric,
  purchase_unit_cost numeric NOT NULL,base_unit_cost_snapshot numeric NOT NULL
);
ALTER TABLE public.main_stock_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.main_stock_receipt_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.main_stock_receipts,public.main_stock_receipt_items TO authenticated;
DROP POLICY IF EXISTS main_stock_receipts_authorized_read ON public.main_stock_receipts;
CREATE POLICY main_stock_receipts_authorized_read ON public.main_stock_receipts
FOR SELECT TO authenticated
USING (
  public.has_shop_role(shop_id,ARRAY['owner','stockkeeper']::text[])
  OR public.has_shop_permission(shop_id,'stock.manage')
);
DROP POLICY IF EXISTS main_stock_receipt_items_authorized_read ON public.main_stock_receipt_items;
CREATE POLICY main_stock_receipt_items_authorized_read ON public.main_stock_receipt_items
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.main_stock_receipts r
    WHERE r.shop_id=main_stock_receipt_items.shop_id
      AND r.id=main_stock_receipt_items.receipt_id
      AND (
        public.has_shop_role(r.shop_id,ARRAY['owner','stockkeeper']::text[])
        OR public.has_shop_permission(r.shop_id,'stock.manage')
      )
  )
);

ALTER TABLE public.branch_stock_receipt_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.branch_stock_receipt_items TO authenticated;

-- Simulate legacy direct expense/debt ledger grants that hardening must remove.
GRANT UPDATE, DELETE ON public.expenses TO authenticated;
CREATE TABLE IF NOT EXISTS public.debt_repayments(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,
  sale_id uuid,customer_id uuid,amount numeric,method text,received_at timestamptz DEFAULT now(),note text
);
GRANT INSERT, UPDATE, DELETE ON public.debt_repayments TO authenticated;

-- Owner must still be able to list an inactive branch for administration.
INSERT INTO public.branches(shop_id,name,code,is_primary,active)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Inactive Branch','BR3',false,false
);

\ir ../supabase/migrations/20270102170000_enterprise_rls_policy_hardening.sql

DO $atomic_write_privileges$
BEGIN
  IF has_table_privilege('authenticated','public.sales','INSERT')
     OR has_table_privilege('authenticated','public.sale_items','INSERT')
     OR has_table_privilege('authenticated','public.payments','INSERT')
     OR has_table_privilege('authenticated','public.stock_movements','INSERT') THEN
    RAISE EXCEPTION 'Direct atomic POS table INSERT remains granted to authenticated';
  END IF;
  IF has_table_privilege('authenticated','public.expenses','INSERT')
     OR has_table_privilege('authenticated','public.expenses','UPDATE')
     OR has_table_privilege('authenticated','public.expenses','DELETE')
     OR has_table_privilege('authenticated','public.debt_repayments','SELECT')
     OR has_table_privilege('authenticated','public.debt_repayments','INSERT')
     OR has_table_privilege('authenticated','public.debt_repayments','UPDATE')
     OR has_table_privilege('authenticated','public.debt_repayments','DELETE') THEN
    RAISE EXCEPTION 'Direct expense or legacy debt ledger writes remain granted';
  END IF;
END;
$atomic_write_privileges$;

CREATE TABLE public.enterprise_privilege_after(id integer);

DO $after_privileges$
BEGIN
  IF has_table_privilege('anon','public.enterprise_privilege_before','TRUNCATE')
     OR has_table_privilege('authenticated','public.enterprise_privilege_before','TRUNCATE')
     OR has_table_privilege('anon','public.enterprise_privilege_after','TRUNCATE')
     OR has_table_privilege('authenticated','public.enterprise_privilege_after','TRUNCATE') THEN
    RAISE EXCEPTION 'Client TRUNCATE privilege remains on existing or future tables';
  END IF;
END;
$after_privileges$;

-- Assign only the explicit permissions needed for this test to the manager.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
SELECT public.set_manager_permissions(
  '00000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002',
  ARRAY['refunds.manage','customers.manage','products.read','products.manage','stock.manage']::text[]
);
RESET ROLE;

-- Create a refund record for a sale on the primary branch. The manager is
-- assigned only to Branch Two, so refunds and their line details must be hidden.
WITH target AS (
  SELECT s.id AS sale_id,s.shop_id,si.id AS sale_item_id,si.unit_price
  FROM public.sales s
  JOIN public.sale_items si ON si.sale_id=s.id
  WHERE s.shop_id='00000000-0000-0000-0000-000000000001'
    AND s.branch_id=(
      SELECT id FROM public.branches
      WHERE shop_id=s.shop_id AND is_primary
    )
  ORDER BY s.created_at DESC,s.id DESC,si.id
  LIMIT 1
)
INSERT INTO public.sale_refunds(
  id,shop_id,sale_id,idempotency_key,reason,refund_method,refund_total,created_by
)
SELECT
  '50000000-0000-0000-0000-000000000099',
  t.shop_id,t.sale_id,'55555555-5555-4555-8555-555555555599',
  'Policy regression test','cash',t.unit_price,
  '10000000-0000-0000-0000-000000000001'
FROM target t;

INSERT INTO public.sale_refund_items(refund_id,sale_item_id,quantity,unit_price,refund_amount)
SELECT
  '50000000-0000-0000-0000-000000000099',
  si.id,1,si.unit_price,si.unit_price
FROM public.sale_refunds r
JOIN public.sale_items si ON si.sale_id=r.sale_id
WHERE r.id='50000000-0000-0000-0000-000000000099'
ORDER BY si.id
LIMIT 1;

DO $fixture_assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.sale_refunds
    WHERE id='50000000-0000-0000-0000-000000000099'
  ) THEN
    RAISE EXCEPTION 'Could not create refund policy fixture';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.sale_refund_items
    WHERE refund_id='50000000-0000-0000-0000-000000000099'
  ) THEN
    RAISE EXCEPTION 'Could not create refund item policy fixture';
  END IF;
END;
$fixture_assert$;

-- Manager sees only the assigned active branch and cannot read refunds from
-- the unassigned primary branch, even with refunds.manage.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $manager_scope$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.branches
  WHERE shop_id='00000000-0000-0000-0000-000000000001';
  IF n<>1 THEN
    RAISE EXCEPTION 'Manager should see exactly the assigned active branch; got %',n;
  END IF;

  SELECT count(*) INTO n FROM public.sale_refunds
  WHERE id='50000000-0000-0000-0000-000000000099';
  IF n<>0 THEN
    RAISE EXCEPTION 'Manager saw a refund for an unassigned branch';
  END IF;

  SELECT count(*) INTO n FROM public.sale_refund_items
  WHERE refund_id='50000000-0000-0000-0000-000000000099';
  IF n<>0 THEN
    RAISE EXCEPTION 'Manager saw refund line details for an unassigned branch';
  END IF;

  UPDATE public.customers SET name='Manager can manage customer'
  WHERE id='60000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n<>1 THEN
    RAISE EXCEPTION 'customers.manage did not permit customer update';
  END IF;

  SELECT count(*) INTO n FROM public.products
  WHERE id='20000000-0000-0000-0000-000000000001';
  IF n<>1 THEN RAISE EXCEPTION 'products.read did not allow safe product columns'; END IF;

  BEGIN
    PERFORM cost_price FROM public.products
    WHERE id='20000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'Direct product cost read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.products SET cost_price=999
    WHERE id='20000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'Direct product cost update unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE public.products SET name='Manager safe product edit'
  WHERE id='20000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'products.manage could not update safe product fields'; END IF;

  SELECT count(*) INTO n FROM public.main_stock
  WHERE product_id='20000000-0000-0000-0000-000000000001';
  IF n<>1 THEN RAISE EXCEPTION 'Stock manager could not read main warehouse quantities'; END IF;

  BEGIN
    PERFORM average_unit_cost FROM public.main_stock
    WHERE product_id='20000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'Direct main stock cost read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM public.branch_stock_receipt_items;
    RAISE EXCEPTION 'Direct branch receipt item read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM public.main_stock_receipt_items;
    RAISE EXCEPTION 'Direct main receipt item read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM public.set_product_cost(
      '00000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000001',
      999
    );
    RAISE EXCEPTION 'products.manage without costs.view changed product cost';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM * FROM public.get_main_stock_costs('00000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'Stock manager without costs.view read main stock costs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM * FROM public.get_branch_stock_receipt_costs(
      '00000000-0000-0000-0000-000000000001',
      (SELECT id FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary),
      gen_random_uuid()
    );
    RAISE EXCEPTION 'Stock manager without costs.view read branch receipt costs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM * FROM public.get_gunx_ai_sale_costs(
      '00000000-0000-0000-0000-000000000001',
      ARRAY[(SELECT id FROM public.sales WHERE shop_id='00000000-0000-0000-0000-000000000001' LIMIT 1)]::uuid[]
    );
    RAISE EXCEPTION 'Non-owner manager read GUNX AI sale costs';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM unit_cost_snapshot FROM public.sale_items LIMIT 1;
    RAISE EXCEPTION 'Direct sale item cost read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$manager_scope$;
RESET ROLE;

-- Owner retains visibility of every branch, including inactive branches, and
-- all refunds belonging to the business.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $owner_scope$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.branches
  WHERE shop_id='00000000-0000-0000-0000-000000000001';
  IF n<>3 THEN
    RAISE EXCEPTION 'Owner should see all three branches, including inactive; got %',n;
  END IF;

  SELECT count(*) INTO n FROM public.sale_refunds
  WHERE id='50000000-0000-0000-0000-000000000099';
  IF n<>1 THEN
    RAISE EXCEPTION 'Owner could not see business refund';
  END IF;

  SELECT count(*) INTO n FROM public.sale_refund_items
  WHERE refund_id='50000000-0000-0000-0000-000000000099';
  IF n<>1 THEN
    RAISE EXCEPTION 'Owner could not see refund line details';
  END IF;

  PERFORM public.set_product_cost(
    '00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    600
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.get_main_stock_costs('00000000-0000-0000-0000-000000000001')
    WHERE product_id='20000000-0000-0000-0000-000000000001' AND average_unit_cost=500
  ) THEN
    RAISE EXCEPTION 'Owner could not read main stock cost through gated RPC';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.get_gunx_ai_sale_costs(
      '00000000-0000-0000-0000-000000000001',
      ARRAY[(SELECT id FROM public.sales WHERE shop_id='00000000-0000-0000-0000-000000000001' LIMIT 1)]::uuid[]
    )
  ) THEN
    RAISE EXCEPTION 'Owner could not read GUNX AI sale costs through gated RPC';
  END IF;
END;
$owner_scope$;
RESET ROLE;

-- customers.read is read-only for managers; customers.manage is required for
-- changes. Cashier and Owner compatibility is preserved by the policies.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
SELECT public.set_manager_permissions(
  '00000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002',
  ARRAY['customers.read']::text[]
);
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $customer_read_only$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.customers
  WHERE id='60000000-0000-0000-0000-000000000001';
  IF n<>1 THEN
    RAISE EXCEPTION 'customers.read should allow the manager to view customers';
  END IF;

  UPDATE public.customers SET name='Unauthorized customer edit'
  WHERE id='60000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n<>0 THEN
    RAISE EXCEPTION 'customers.read unexpectedly allowed customer modification';
  END IF;
END;
$customer_read_only$;
RESET ROLE;

SELECT 'Enterprise hardening branch, refund and customer permission policies passed.' AS result;
