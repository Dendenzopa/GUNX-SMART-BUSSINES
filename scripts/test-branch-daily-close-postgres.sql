\set ON_ERROR_STOP on
\set SKIP_MULTI_UNIT_CHECKOUT true
\ir test-branch-aware-checkout-postgres.sql

ALTER TABLE public.debts ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE public.debts ADD PRIMARY KEY(id);
ALTER TABLE public.debts ADD COLUMN description text;
ALTER TABLE public.debts ADD COLUMN original_amount numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE public.debts ADD COLUMN created_by uuid;
ALTER TABLE public.debts ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE public.debt_payments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,debt_id uuid NOT NULL REFERENCES public.debts(id),
 amount numeric(14,2) NOT NULL,method text NOT NULL,note text,received_by uuid,received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debt_payments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.debts,public.debt_payments TO authenticated;

CREATE OR REPLACE FUNCTION public.create_manual_debt(
 p_shop_id uuid,p_customer_name text,p_amount numeric,p_description text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE cid uuid;did uuid;
BEGIN
 INSERT INTO public.customers(id,shop_id,name) VALUES(gen_random_uuid(),p_shop_id,p_customer_name) RETURNING id INTO cid;
 INSERT INTO public.debts(id,shop_id,customer_id,description,original_amount,balance,created_by)
 VALUES('33333333-3333-4333-8333-333333333333',p_shop_id,cid,p_description,p_amount,p_amount,auth.uid()) RETURNING id INTO did;
 RETURN did;
END $$;
CREATE OR REPLACE FUNCTION public.record_debt_payment(
 p_debt_id uuid,p_amount numeric,p_method text DEFAULT 'cash',p_note text DEFAULT NULL
) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE d public.debts%rowtype;new_balance numeric;
BEGIN
 SELECT * INTO d FROM public.debts WHERE id=p_debt_id FOR UPDATE;
 new_balance:=d.balance-p_amount;
 INSERT INTO public.debt_payments(shop_id,debt_id,amount,method,note,received_by)
 VALUES(d.shop_id,d.id,p_amount,p_method,p_note,auth.uid());
 UPDATE public.debts SET balance=new_balance WHERE id=d.id;
 RETURN new_balance;
END $$;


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
\ir ../supabase/migrations/20261202120000_branch_cashier_expense_void.sql
\ir ../supabase/migrations/20261202140000_branch_split_payments.sql
\ir ../supabase/migrations/20261202150000_branch_payment_provider_report.sql
\ir ../supabase/migrations/20261202160000_record_sale_balance_payment.sql
\ir ../supabase/migrations/20261202170000_debt_payment_provider_metadata.sql
\ir ../supabase/migrations/20270102180000_multi_unit_checkout_daily_close_guard.sql

-- Cashiers may record and cancel only their own expense before the branch closes.
INSERT INTO public.shop_member_branches(shop_id,branch_id,user_id)
SELECT '00000000-0000-0000-0000-000000000001',b.id,'10000000-0000-0000-0000-000000000004'
FROM public.branches b
WHERE b.shop_id='00000000-0000-0000-0000-000000000001' AND b.is_primary
ON CONFLICT DO NOTHING;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SET ROLE authenticated;
DO $cashier_expenses$
DECLARE b1 uuid;expense_id uuid;visible_count integer;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 expense_id:=public.create_branch_expense('00000000-0000-0000-0000-000000000001',b1,'Wrong electricity entry','Operations',350,'cash','duplicate correction',null);
 SELECT count(*) INTO visible_count FROM public.expenses WHERE id=expense_id;
 IF visible_count<>1 THEN RAISE EXCEPTION 'Cashier could not read own branch expense'; END IF;
 PERFORM public.void_branch_expense('00000000-0000-0000-0000-000000000001',expense_id,'Entered twice by mistake');
 IF NOT EXISTS(SELECT 1 FROM public.expenses WHERE id=expense_id AND voided_at IS NOT NULL AND voided_by=auth.uid() AND void_reason='Entered twice by mistake') THEN
  RAISE EXCEPTION 'Cashier expense cancellation audit metadata missing';
 END IF;
END $cashier_expenses$;
RESET ROLE;

-- A sale can be paid by several tender types. Electronic entries are explicitly unverified.
INSERT INTO public.customers(id,shop_id,name)
VALUES('40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Split Tender Customer');

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $split_tender$
DECLARE b1 uuid;full_sale uuid;partial_sale uuid;replay uuid;receipt text;total numeric;stock_before numeric;stock_after numeric;payment_count integer;paid numeric;provider_total numeric;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT quantity INTO stock_before FROM public.branch_stock
 WHERE shop_id='00000000-0000-0000-0000-000000000001' AND branch_id=b1
 AND product_id='20000000-0000-0000-0000-000000000001';

 SELECT sale_id,receipt_number,sale_total INTO full_sale,receipt,total
 FROM public.checkout_sale_with_payment_splits(
  '00000000-0000-0000-0000-000000000001',b1,'77777777-7777-4777-8777-777777777777',
  '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  '[{"method":"cash","amount":300},{"method":"mobile_money","provider":"mpesa","amount":400,"reference":"MPESA-TEST-1"},{"method":"bank","provider":"crdb","amount":300,"reference":"CRDB-TEST-1"}]'::jsonb,
  null,1000
 );
 IF total<>1000 OR NOT EXISTS(SELECT 1 FROM public.sales WHERE id=full_sale AND amount_paid=1000 AND status='completed') THEN
  RAISE EXCEPTION 'Split tender full payment sale total/status mismatch';
 END IF;
 SELECT count(*),coalesce(sum(amount),0) INTO payment_count,paid FROM public.payments WHERE sale_id=full_sale;
 IF payment_count<>3 OR paid<>1000 THEN RAISE EXCEPTION 'Split tender ledger rows/sum mismatch: %, %',payment_count,paid; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.payments WHERE sale_id=full_sale AND method='mobile_money' AND payment_provider='mpesa' AND provider_reference='MPESA-TEST-1' AND verification_status='unverified')
 OR NOT EXISTS(SELECT 1 FROM public.payments WHERE sale_id=full_sale AND method='bank' AND payment_provider='crdb' AND provider_reference='CRDB-TEST-1' AND verification_status='unverified')
 OR NOT EXISTS(SELECT 1 FROM public.payments WHERE sale_id=full_sale AND method='cash' AND verification_status='cash_received') THEN
  RAISE EXCEPTION 'Split tender provider metadata or verification status missing';
 END IF;

 SELECT sale_id INTO replay FROM public.checkout_sale_with_payment_splits(
  '00000000-0000-0000-0000-000000000001',b1,'77777777-7777-4777-8777-777777777777',
  '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  '[{"method":"cash","amount":300},{"method":"mobile_money","provider":"mpesa","amount":400,"reference":"MPESA-TEST-1"},{"method":"bank","provider":"crdb","amount":300,"reference":"CRDB-TEST-1"}]'::jsonb,
  null,1000
 );
 IF replay<>full_sale THEN RAISE EXCEPTION 'Split checkout idempotent replay changed sale'; END IF;
 SELECT count(*) INTO payment_count FROM public.payments WHERE sale_id=full_sale;
 IF payment_count<>3 THEN RAISE EXCEPTION 'Split checkout replay duplicated tender rows'; END IF;

 SELECT sale_id INTO partial_sale FROM public.checkout_sale_with_payment_splits(
  '00000000-0000-0000-0000-000000000001',b1,'88888888-8888-4888-8888-888888888888',
  '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
  '[{"method":"cash","amount":250},{"method":"mobile_money","provider":"mixx_by_yas","amount":250,"reference":"MIX-TEST-1"}]'::jsonb,
  '40000000-0000-0000-0000-000000000001',1000
 );
 IF NOT EXISTS(SELECT 1 FROM public.sales WHERE id=partial_sale AND amount_paid=500 AND status='partially_paid' AND customer_id='40000000-0000-0000-0000-000000000001') THEN
  RAISE EXCEPTION 'Part-paid checkout did not retain customer and outstanding balance';
 END IF;
 SELECT count(*),coalesce(sum(amount),0) INTO payment_count,paid FROM public.payments WHERE sale_id=partial_sale;
 IF payment_count<>2 OR paid<>500 THEN RAISE EXCEPTION 'Part-paid tender ledger mismatch'; END IF;
 IF public.record_sale_balance_payment(
  '00000000-0000-0000-0000-000000000001',partial_sale,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  200,'cash',null,null
 )<>300 THEN RAISE EXCEPTION 'Sale balance repayment remaining amount mismatch'; END IF;
 IF public.record_sale_balance_payment(
  '00000000-0000-0000-0000-000000000001',partial_sale,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  200,'cash',null,null
 )<>300 THEN RAISE EXCEPTION 'Sale balance repayment idempotent replay mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sales WHERE id=partial_sale AND amount_paid=700 AND status='partially_paid') THEN
  RAISE EXCEPTION 'Sale balance repayment did not update sale paid amount/status';
 END IF;
 SELECT count(*),coalesce(sum(amount),0) INTO payment_count,paid FROM public.payments WHERE sale_id=partial_sale;
 IF payment_count<>3 OR paid<>700 THEN RAISE EXCEPTION 'Sale balance repayment ledger/idempotency mismatch'; END IF;
 SELECT total_amount INTO provider_total FROM public.get_branch_payment_provider_breakdown(
  '00000000-0000-0000-0000-000000000001',b1,null)
 WHERE method='mobile_money' AND provider='mpesa' AND verification_status='unverified';
 IF provider_total<>400 THEN RAISE EXCEPTION 'M-Pesa provider breakdown mismatch: %',provider_total; END IF;
 SELECT total_amount INTO provider_total FROM public.get_branch_payment_provider_breakdown(
  '00000000-0000-0000-0000-000000000001',b1,null)
 WHERE method='mobile_money' AND provider='mixx_by_yas' AND verification_status='unverified';
 IF provider_total<>250 THEN RAISE EXCEPTION 'Mixx provider breakdown mismatch: %',provider_total; END IF;
 SELECT total_amount INTO provider_total FROM public.get_branch_payment_provider_breakdown(
  '00000000-0000-0000-0000-000000000001',b1,null)
 WHERE method='bank' AND provider='crdb' AND verification_status='unverified';
 IF provider_total<>300 THEN RAISE EXCEPTION 'CRDB provider breakdown mismatch: %',provider_total; END IF;
 SELECT total_amount INTO provider_total FROM public.get_branch_payment_provider_breakdown(
  '00000000-0000-0000-0000-000000000001',b1,null)
 WHERE method='cash' AND provider='';
 IF provider_total<>3750 THEN RAISE EXCEPTION 'Cash tender breakdown mismatch: %',provider_total; END IF;

 SELECT quantity INTO stock_after FROM public.branch_stock
 WHERE shop_id='00000000-0000-0000-0000-000000000001' AND branch_id=b1
 AND product_id='20000000-0000-0000-0000-000000000001';
 IF stock_after<>stock_before-2 THEN RAISE EXCEPTION 'Split checkout must decrement stock exactly once per sale'; END IF;

 BEGIN
  PERFORM public.checkout_sale_with_payment_splits(
   '00000000-0000-0000-0000-000000000001',b1,'99999999-9999-4999-8999-999999999999',
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
   '[{"method":"mobile_money","provider":"unknown_wallet","amount":1000}]'::jsonb,
   null,1000
  );
  RAISE EXCEPTION 'Unknown mobile provider unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Unknown mobile provider unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.checkout_sale_with_payment_splits(
   '00000000-0000-0000-0000-000000000001',b1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
   '[{"method":"cash","amount":500}]'::jsonb,
   null,1000
  );
  RAISE EXCEPTION 'Anonymous unpaid balance unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Anonymous unpaid balance unexpectedly succeeded' THEN RAISE; END IF;
 END;
END $split_tender$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $daily_close$
DECLARE b1 uuid;close_id uuid;again uuid;summary jsonb;gross numeric;cash numeric;expenses numeric;expected numeric;difference numeric;debt_id uuid;debt_balance numeric;credit numeric;expense_id uuid;provider_total numeric;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 debt_id:=public.create_branch_manual_debt('00000000-0000-0000-0000-000000000001',b1,'Branch Customer',1000,'Manual credit');
 IF NOT EXISTS(SELECT 1 FROM public.debts WHERE id=debt_id AND branch_id=b1) THEN
  RAISE EXCEPTION 'Manual debt was not attributed to selected branch';
 END IF;
 debt_balance:=public.record_branch_debt_payment(debt_id,200,'cash','partial repayment');
 IF debt_balance<>800 THEN RAISE EXCEPTION 'Branch debt repayment balance mismatch'; END IF;
 SELECT total_amount INTO provider_total FROM public.get_branch_payment_provider_breakdown(
  '00000000-0000-0000-0000-000000000001',b1,null)
 WHERE method='cash' AND provider='' AND verification_status='cash_received';
 IF provider_total<>3950 THEN RAISE EXCEPTION 'Daily cash provider breakdown must include manual debt repayment: %',provider_total; END IF;
 summary:=public.get_branch_daily_summary('00000000-0000-0000-0000-000000000001',b1,null);
 IF (summary->>'cash_expenses')::numeric<>0 OR (summary->>'expense_total')::numeric<>0 THEN
  RAISE EXCEPTION 'Cancelled cashier expense still included in daily totals';
 END IF;
 expense_id:=public.create_branch_expense('00000000-0000-0000-0000-000000000001',b1,
  'Packaging materials','Operations',200,'cash','daily expense',null);
 summary:=public.get_branch_daily_summary('00000000-0000-0000-0000-000000000001',b1,null);
 gross:=(summary->>'gross_sales')::numeric;
 cash:=(summary->>'cash_received')::numeric;
 expenses:=(summary->>'cash_expenses')::numeric;
 credit:=(summary->>'credit_outstanding')::numeric;
 IF gross<>5000 OR cash<>3950 OR expenses<>200 OR credit<>1100
  OR (summary->>'mobile_money_received')::numeric<>650
  OR (summary->>'bank_received')::numeric<>300 THEN
  RAISE EXCEPTION 'Branch daily summary totals mismatch: gross %, cash %, expenses %, credit %',gross,cash,expenses,credit;
 END IF;
 close_id:=public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,500,4250,
  '55555555-5555-4555-8555-555555555555');
 again:=public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,500,4250,
  '55555555-5555-4555-8555-555555555555');
 IF close_id<>again THEN RAISE EXCEPTION 'Daily close idempotent replay mismatch'; END IF;
 summary:=public.get_branch_daily_summary('00000000-0000-0000-0000-000000000001',b1,null);
 IF summary->>'is_closed'<>'true' THEN RAISE EXCEPTION 'Daily close snapshot not visible'; END IF;
 expected:=(summary->>'expected_cash')::numeric;
 difference:=(summary->>'cash_difference')::numeric;
 IF expected<>4250 OR difference<>0 THEN RAISE EXCEPTION 'Expected cash/difference mismatch: %, %',expected,difference; END IF;
 BEGIN
  PERFORM public.record_branch_debt_payment(debt_id,50,'cash','after close');
  RAISE EXCEPTION 'Debt repayment after close unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Debt repayment after close unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.create_branch_expense('00000000-0000-0000-0000-000000000001',b1,
   'Late expense','Operations',10,'cash','after close',null);
  RAISE EXCEPTION 'Expense after daily close unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Expense after daily close unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.void_branch_expense('00000000-0000-0000-0000-000000000001',expense_id,'late correction');
  RAISE EXCEPTION 'Expense cancellation after close unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Expense cancellation after close unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.checkout_sale_in_branch('00000000-0000-0000-0000-000000000001',b1,
   '66666666-6666-4666-8666-666666666666','[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'cash',1000,NULL,1000);
  RAISE EXCEPTION 'Checkout after daily close unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Checkout after daily close unexpectedly succeeded' THEN RAISE; END IF;
 END;
 -- The App's standard POS path uses multi-unit checkout, not the legacy
 -- single-unit function. Both multi-unit contracts must be blocked after close.
 BEGIN
  PERFORM public.checkout_sale_multi_unit_in_branch(
   '00000000-0000-0000-0000-000000000001',b1,
   '12121212-1212-4121-8121-121212121212',
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1,"unit_option_id":null}]'::jsonb,
   'cash',1000,NULL,1000
  );
  RAISE EXCEPTION 'Multi-unit checkout after daily close unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Multi-unit checkout after daily close unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.checkout_sale_multi_unit_with_payment_splits(
   '00000000-0000-0000-0000-000000000001',b1,
   '13131313-1313-4131-8131-131313131313',
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1,"unit_option_id":null}]'::jsonb,
   '[{"method":"cash","amount":1000}]'::jsonb,NULL,1000
  );
  RAISE EXCEPTION 'Multi-unit split checkout after daily close unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Multi-unit split checkout after daily close unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,501,4250,
   '55555555-5555-4555-8555-555555555555');
  RAISE EXCEPTION 'Idempotency key with changed cash unexpectedly succeeded';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM='Idempotency key with changed cash unexpectedly succeeded' THEN RAISE; END IF;
  IF SQLERRM<>'Idempotency key was reused with different cash counts' THEN RAISE; END IF;
 END;
END $daily_close$;
RESET ROLE;

-- Manager is assigned only to branch two; the branch one close must not be visible.
INSERT INTO public.shop_member_permissions(shop_id,user_id,permission)
VALUES('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','debts.manage')
ON CONFLICT DO NOTHING;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $branch_privacy$
DECLARE visible_count integer; b1 uuid;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT count(*) INTO visible_count FROM public.debts
 WHERE shop_id='00000000-0000-0000-0000-000000000001' AND branch_id=b1;
 IF visible_count<>0 THEN RAISE EXCEPTION 'Manager saw debt records for an unassigned branch'; END IF;
 BEGIN
  PERFORM public.record_branch_debt_payment('33333333-3333-4333-8333-333333333333',50,'cash',NULL);
  RAISE EXCEPTION 'Manager repaid debt from an unassigned branch';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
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
