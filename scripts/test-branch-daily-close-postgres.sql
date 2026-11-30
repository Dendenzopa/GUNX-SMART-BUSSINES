\set ON_ERROR_STOP on
\ir test-branch-aware-checkout-postgres.sql

CREATE TABLE public.expenses(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL REFERENCES public.shops(id),
 description text NOT NULL,category text NOT NULL,amount numeric NOT NULL,expense_date date NOT NULL DEFAULT CURRENT_DATE,
 note text,created_by uuid,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.sale_refunds(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,sale_id uuid NOT NULL,
 idempotency_key uuid NOT NULL,reason text NOT NULL,refund_method text NOT NULL,
 refund_total numeric NOT NULL,created_by uuid,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.sale_refund_items(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),refund_id uuid NOT NULL REFERENCES public.sale_refunds(id),
 sale_item_id uuid NOT NULL,quantity numeric NOT NULL,unit_price numeric NOT NULL,refund_amount numeric NOT NULL
);
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_refund_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT,UPDATE,DELETE ON public.expenses TO authenticated;
GRANT SELECT ON public.sale_refunds,public.sale_refund_items TO authenticated;

\ir ../supabase/migrations/20261130170000_branch_daily_closing.sql

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $daily_close$
DECLARE b1 uuid;close_id uuid;again uuid;summary jsonb;gross numeric;cash numeric;expenses numeric;expected numeric;difference numeric;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 PERFORM public.create_branch_expense('00000000-0000-0000-0000-000000000001',b1,
  'Packaging materials','Operations',200,'cash','daily expense',null);
 summary:=public.get_branch_daily_summary('00000000-0000-0000-0000-000000000001',b1,null);
 gross:=(summary->>'gross_sales')::numeric;
 cash:=(summary->>'cash_received')::numeric;
 expenses:=(summary->>'cash_expenses')::numeric;
 IF gross<>3000 OR cash<>3000 OR expenses<>200 THEN
  RAISE EXCEPTION 'Branch daily summary totals mismatch: gross %, cash %, expenses %',gross,cash,expenses;
 END IF;
 close_id:=public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,500,3300,
  '55555555-5555-4555-8555-555555555555');
 again:=public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,500,3300,
  '55555555-5555-4555-8555-555555555555');
 IF close_id<>again THEN RAISE EXCEPTION 'Daily close idempotent replay mismatch'; END IF;
 summary:=public.get_branch_daily_summary('00000000-0000-0000-0000-000000000001',b1,null);
 IF summary->>'is_closed'<>'true' THEN RAISE EXCEPTION 'Daily close snapshot not visible'; END IF;
 expected:=(summary->>'expected_cash')::numeric;
 difference:=(summary->>'cash_difference')::numeric;
 IF expected<>3300 OR difference<>0 THEN RAISE EXCEPTION 'Expected cash/difference mismatch: %, %',expected,difference; END IF;
 BEGIN
  PERFORM public.create_branch_expense('00000000-0000-0000-0000-000000000001',b1,
   'Late expense','Operations',10,'cash','after close',null);
  RAISE EXCEPTION 'Expense after daily close unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Expense after daily close unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.checkout_sale_in_branch('00000000-0000-0000-0000-000000000001',b1,
   '66666666-6666-4666-8666-666666666666','[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'cash',1000,NULL,1000);
  RAISE EXCEPTION 'Checkout after daily close unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Checkout after daily close unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,501,3300,
   '55555555-5555-4555-8555-555555555555');
  RAISE EXCEPTION 'Idempotency key with changed cash unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Idempotency key with changed cash unexpectedly succeeded' THEN RAISE; END IF;
 END;
END $daily_close$;
RESET ROLE;

-- Manager is assigned only to branch two; the branch one close must not be visible.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $branch_privacy$
DECLARE visible_count integer; b1 uuid;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT count(*) INTO visible_count FROM public.branch_daily_closings
 WHERE shop_id='00000000-0000-0000-0000-000000000001' AND branch_id=b1;
 IF visible_count<>0 THEN RAISE EXCEPTION 'Manager saw a daily close for an unassigned branch'; END IF;
 BEGIN
  PERFORM public.get_branch_daily_summary('00000000-0000-0000-0000-000000000001',b1,null);
  RAISE EXCEPTION 'Manager retrieved summary for unassigned branch';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $branch_privacy$;
RESET ROLE;
SELECT 'Branch daily totals, cash reconciliation, immutable close, post-close write blocking and branch privacy passed.' AS result;
