\set ON_ERROR_STOP on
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

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $daily_close$
DECLARE b1 uuid;close_id uuid;again uuid;summary jsonb;gross numeric;cash numeric;expenses numeric;expected numeric;difference numeric;debt_id uuid;debt_balance numeric;credit numeric;expense_id uuid;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 debt_id:=public.create_branch_manual_debt('00000000-0000-0000-0000-000000000001',b1,'Branch Customer',1000,'Manual credit');
 IF NOT EXISTS(SELECT 1 FROM public.debts WHERE id=debt_id AND branch_id=b1) THEN
  RAISE EXCEPTION 'Manual debt was not attributed to selected branch';
 END IF;
 debt_balance:=public.record_branch_debt_payment(debt_id,200,'cash','partial repayment');
 IF debt_balance<>800 THEN RAISE EXCEPTION 'Branch debt repayment balance mismatch'; END IF;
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
 IF gross<>3000 OR cash<>3200 OR expenses<>200 OR credit<>800 THEN
  RAISE EXCEPTION 'Branch daily summary totals mismatch: gross %, cash %, expenses %, credit %',gross,cash,expenses,credit;
 END IF;
 close_id:=public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,500,3500,
  '55555555-5555-4555-8555-555555555555');
 again:=public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,500,3500,
  '55555555-5555-4555-8555-555555555555');
 IF close_id<>again THEN RAISE EXCEPTION 'Daily close idempotent replay mismatch'; END IF;
 summary:=public.get_branch_daily_summary('00000000-0000-0000-0000-000000000001',b1,null);
 IF summary->>'is_closed'<>'true' THEN RAISE EXCEPTION 'Daily close snapshot not visible'; END IF;
 expected:=(summary->>'expected_cash')::numeric;
 difference:=(summary->>'cash_difference')::numeric;
 IF expected<>3500 OR difference<>0 THEN RAISE EXCEPTION 'Expected cash/difference mismatch: %, %',expected,difference; END IF;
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
 BEGIN
  PERFORM public.close_branch_day('00000000-0000-0000-0000-000000000001',b1,501,3500,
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
