BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.branch_daily_closings') IS NULL
     OR to_regclass('public.branches') IS NULL
     OR to_regclass('public.sales') IS NULL
     OR to_regclass('public.debts') IS NULL
     OR to_regclass('public.expenses') IS NULL THEN
    RAISE EXCEPTION 'Branch daily-close schema must be installed before this hardening migration';
  END IF;
END;
$preflight$;

-- One lock protocol shared with close_branch_day: writers lock the branch row
-- first, then verify that today's Tanzania business day is still open.
CREATE OR REPLACE FUNCTION public.lock_open_branch_day(
  p_shop_id uuid,p_branch_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
DECLARE
  v_business_date date := (now() AT TIME ZONE 'Africa/Dar_es_Salaam')::date;
BEGIN
  IF p_shop_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Shop and branch are required';
  END IF;

  PERFORM 1
  FROM public.branches b
  WHERE b.shop_id=p_shop_id AND b.id=p_branch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.branch_daily_closings c
    WHERE c.shop_id=p_shop_id
      AND c.branch_id=p_branch_id
      AND c.business_date=v_business_date
  ) THEN
    RAISE EXCEPTION 'BRANCH_DAY_CLOSED: this branch business day is already closed'
      USING errcode='55000';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.lock_open_branch_day(uuid,uuid) FROM PUBLIC,anon,authenticated;

-- Sales inserts are a final database-level barrier. This covers every checkout
-- implementation, including multi-unit and split-payment RPCs.
CREATE OR REPLACE FUNCTION public.guard_sales_branch_day_open()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
BEGIN
  IF NEW.branch_id IS NULL THEN
    RAISE EXCEPTION 'A branch is required for every new sale';
  END IF;
  PERFORM public.lock_open_branch_day(NEW.shop_id,NEW.branch_id);
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_sales_branch_day_open() FROM PUBLIC,anon,authenticated;

DROP TRIGGER IF EXISTS sales_open_branch_day_guard ON public.sales;
CREATE TRIGGER sales_open_branch_day_guard
BEFORE INSERT ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.guard_sales_branch_day_open();

-- Private request ledgers make retry-safe writes possible without exposing
-- idempotency metadata to client roles.
CREATE TABLE IF NOT EXISTS public.branch_manual_debt_requests(
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  payload_hash text NOT NULL,
  debt_id uuid NOT NULL REFERENCES public.debts(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,idempotency_key)
);
ALTER TABLE public.branch_manual_debt_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.branch_manual_debt_requests FROM PUBLIC,anon,authenticated;

CREATE TABLE IF NOT EXISTS public.branch_debt_payment_requests(
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  payload_hash text NOT NULL,
  debt_id uuid NOT NULL REFERENCES public.debts(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,idempotency_key)
);
ALTER TABLE public.branch_debt_payment_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.branch_debt_payment_requests FROM PUBLIC,anon,authenticated;

CREATE TABLE IF NOT EXISTS public.branch_expense_requests(
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  payload_hash text NOT NULL,
  expense_id uuid NOT NULL REFERENCES public.expenses(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,idempotency_key)
);
ALTER TABLE public.branch_expense_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.branch_expense_requests FROM PUBLIC,anon,authenticated;

-- Keep the sale-balance repayment's payload hash, but verify branch access
-- before replay and acquire the same branch lock before any new write.
CREATE TABLE IF NOT EXISTS public.sale_balance_payment_requests(
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE RESTRICT,
  payload_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,idempotency_key)
);
ALTER TABLE public.sale_balance_payment_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sale_balance_payment_requests FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.record_sale_balance_payment(
  p_shop_id uuid,
  p_sale_id uuid,
  p_idempotency_key uuid,
  p_amount numeric,
  p_method text DEFAULT 'cash',
  p_provider text DEFAULT NULL,
  p_reference text DEFAULT NULL
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
DECLARE
  v_sale public.sales%rowtype;
  v_branch_id uuid;
  v_hash text;
  v_existing_hash text;
  v_existing_sale uuid;
  v_balance numeric(14,2);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
  IF p_shop_id IS NULL OR p_sale_id IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Shop, sale and idempotency key are required';
  END IF;
  IF p_amount IS NULL OR p_amount<=0 OR p_amount>1000000000 OR round(p_amount,2)<>p_amount THEN
    RAISE EXCEPTION 'Invalid repayment amount';
  END IF;
  IF p_method NOT IN ('cash','mobile_money','bank') THEN RAISE EXCEPTION 'Unsupported repayment method'; END IF;
  IF p_method='cash' AND nullif(trim(coalesce(p_provider,'')),'') IS NOT NULL THEN
    RAISE EXCEPTION 'Cash does not use a provider';
  END IF;
  IF p_method='mobile_money' AND (
    coalesce(p_provider,'') NOT IN ('mpesa','halopesa','mixx_by_yas','airtel_money')
    OR nullif(trim(coalesce(p_reference,'')),'') IS NULL
  ) THEN RAISE EXCEPTION 'Valid mobile provider and transaction reference are required'; END IF;
  IF p_method='bank' AND (
    coalesce(p_provider,'') NOT IN ('nmb','crdb','nbc')
    OR nullif(trim(coalesce(p_reference,'')),'') IS NULL
  ) THEN RAISE EXCEPTION 'Valid bank and transaction reference are required'; END IF;
  IF length(trim(coalesce(p_reference,'')))>120 THEN RAISE EXCEPTION 'Payment reference is too long'; END IF;

  SELECT s.branch_id INTO v_branch_id
  FROM public.sales s
  WHERE s.shop_id=p_shop_id AND s.id=p_sale_id;
  IF NOT FOUND OR v_branch_id IS NULL THEN RAISE EXCEPTION 'Sale not found or has no branch'; END IF;
  IF NOT public.has_branch_access(p_shop_id,v_branch_id) THEN
    RAISE EXCEPTION 'Not assigned to the sale branch' USING errcode='42501';
  END IF;
  IF NOT (
    public.has_shop_role(p_shop_id,ARRAY['owner','cashier']::text[])
    OR public.has_shop_permission(p_shop_id,'debts.manage')
  ) THEN
    RAISE EXCEPTION 'Debt repayment permission required' USING errcode='42501';
  END IF;

  v_hash:=md5(jsonb_build_object(
    'sale_id',p_sale_id,'amount',p_amount,'method',p_method,
    'provider',p_provider,'reference',p_reference
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_shop_id::text||p_idempotency_key::text,0));

  SELECT r.payload_hash,r.sale_id INTO v_existing_hash,v_existing_sale
  FROM public.sale_balance_payment_requests r
  WHERE r.shop_id=p_shop_id AND r.idempotency_key=p_idempotency_key;
  IF v_existing_sale IS NOT NULL THEN
    IF v_existing_hash IS DISTINCT FROM v_hash OR v_existing_sale IS DISTINCT FROM p_sale_id THEN
      RAISE EXCEPTION 'Repayment idempotency key was reused with different details';
    END IF;
    SELECT greatest(s.total-s.amount_paid,0)::numeric(14,2) INTO v_balance
    FROM public.sales s WHERE s.shop_id=p_shop_id AND s.id=v_existing_sale;
    RETURN v_balance;
  END IF;

  PERFORM public.lock_open_branch_day(p_shop_id,v_branch_id);
  SELECT * INTO v_sale FROM public.sales s
  WHERE s.shop_id=p_shop_id AND s.id=p_sale_id FOR UPDATE;
  IF NOT FOUND OR v_sale.branch_id IS DISTINCT FROM v_branch_id THEN
    RAISE EXCEPTION 'Sale branch changed or sale not found';
  END IF;
  IF NOT public.has_branch_access(p_shop_id,v_sale.branch_id) THEN
    RAISE EXCEPTION 'Not assigned to the sale branch' USING errcode='42501';
  END IF;
  IF v_sale.customer_id IS NULL THEN RAISE EXCEPTION 'Sale has no registered customer'; END IF;
  IF v_sale.status IN ('voided','refunded') THEN
    RAISE EXCEPTION 'Voided or refunded sale cannot receive a debt payment';
  END IF;

  v_balance:=round(v_sale.total-v_sale.amount_paid,2);
  IF p_amount>v_balance THEN RAISE EXCEPTION 'Repayment exceeds outstanding sale balance'; END IF;

  UPDATE public.sales
  SET amount_paid=amount_paid+round(p_amount,2),
      status=CASE WHEN amount_paid+round(p_amount,2)>=total THEN 'completed' ELSE 'partially_paid' END
  WHERE id=p_sale_id AND shop_id=p_shop_id;

  INSERT INTO public.payments(
    shop_id,sale_id,customer_id,method,amount,payment_provider,provider_reference
  ) VALUES (
    p_shop_id,p_sale_id,v_sale.customer_id,p_method,round(p_amount,2),
    CASE WHEN p_method='cash' THEN NULL ELSE p_provider END,
    nullif(trim(coalesce(p_reference,'')),'')
  );

  INSERT INTO public.sale_balance_payment_requests(shop_id,idempotency_key,sale_id,payload_hash)
  VALUES(p_shop_id,p_idempotency_key,p_sale_id,v_hash);

  RETURN round(v_balance-p_amount,2);
END;
$function$;
REVOKE ALL ON FUNCTION public.record_sale_balance_payment(uuid,uuid,uuid,numeric,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_sale_balance_payment(uuid,uuid,uuid,numeric,text,text,text) TO authenticated;

-- Manual debt creation now requires a payload-bound idempotency key.
CREATE OR REPLACE FUNCTION public.create_branch_manual_debt(
  p_shop_id uuid,p_branch_id uuid,p_customer_name text,p_amount numeric,
  p_idempotency_key uuid,p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
DECLARE
  v_hash text;
  v_existing_hash text;
  v_existing_debt uuid;
  v_debt_id uuid;
  v_customer_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
  IF p_idempotency_key IS NULL THEN RAISE EXCEPTION 'Idempotency key required'; END IF;
  IF p_amount IS NULL OR p_amount<=0 OR p_amount>1000000000 OR round(p_amount,2)<>p_amount THEN
    RAISE EXCEPTION 'Invalid debt amount';
  END IF;
  IF p_customer_name IS NULL OR length(trim(p_customer_name))<2 OR length(trim(p_customer_name))>120 THEN
    RAISE EXCEPTION 'Customer name is required';
  END IF;
  IF length(trim(coalesce(p_description,'')))>500 THEN RAISE EXCEPTION 'Debt description is too long'; END IF;
  IF NOT (
    public.has_shop_role(p_shop_id,ARRAY['owner','cashier']::text[])
    OR public.has_shop_permission(p_shop_id,'debts.manage')
  ) THEN RAISE EXCEPTION 'Not permitted to create debt' USING errcode='42501'; END IF;
  IF NOT public.has_branch_access(p_shop_id,p_branch_id) THEN
    RAISE EXCEPTION 'Not assigned to this branch' USING errcode='42501';
  END IF;

  v_hash:=md5(jsonb_build_object(
    'branch_id',p_branch_id,'customer_name',trim(p_customer_name),
    'amount',p_amount,'description',nullif(trim(coalesce(p_description,'')),'')
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_shop_id::text||p_idempotency_key::text,0));

  SELECT r.payload_hash,r.debt_id INTO v_existing_hash,v_existing_debt
  FROM public.branch_manual_debt_requests r
  WHERE r.shop_id=p_shop_id AND r.idempotency_key=p_idempotency_key;
  IF v_existing_debt IS NOT NULL THEN
    IF v_existing_hash IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'Debt idempotency key was reused with different details';
    END IF;
    RETURN v_existing_debt;
  END IF;

  PERFORM public.lock_open_branch_day(p_shop_id,p_branch_id);
  -- Insert directly with the requested branch. Calling the legacy
  -- create_manual_debt() would trigger a temporary primary-branch assignment
  -- and race that branch's daily close before moving the row to this branch.
  INSERT INTO public.customers(id,shop_id,name)
  VALUES(gen_random_uuid(),p_shop_id,trim(p_customer_name))
  RETURNING id INTO v_customer_id;

  INSERT INTO public.debts(
    id,shop_id,branch_id,customer_id,description,original_amount,balance,created_by
  )
  VALUES(
    gen_random_uuid(),p_shop_id,p_branch_id,v_customer_id,
    nullif(trim(coalesce(p_description,'')),''),round(p_amount,2),round(p_amount,2),auth.uid()
  )
  RETURNING id INTO v_debt_id;

  INSERT INTO public.branch_manual_debt_requests(shop_id,idempotency_key,payload_hash,debt_id)
  VALUES(p_shop_id,p_idempotency_key,v_hash,v_debt_id);
  RETURN v_debt_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_branch_manual_debt(uuid,uuid,text,numeric,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.create_branch_manual_debt(uuid,uuid,text,numeric,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_branch_manual_debt(uuid,uuid,text,numeric,uuid,text) TO authenticated;

-- Manual debt payments require debts.manage for Managers and are idempotent.
CREATE OR REPLACE FUNCTION public.record_branch_debt_payment(
  p_debt_id uuid,p_amount numeric,p_idempotency_key uuid,
  p_method text DEFAULT 'cash',p_note text DEFAULT NULL
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
DECLARE
  v_shop_id uuid;
  v_branch_id uuid;
  v_hash text;
  v_existing_hash text;
  v_existing_debt uuid;
  v_balance numeric(14,2);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
  IF p_debt_id IS NULL OR p_idempotency_key IS NULL THEN RAISE EXCEPTION 'Debt and idempotency key are required'; END IF;
  IF p_amount IS NULL OR p_amount<=0 OR p_amount>1000000000 OR round(p_amount,2)<>p_amount THEN
    RAISE EXCEPTION 'Invalid debt payment amount';
  END IF;
  IF p_method NOT IN ('cash','mobile_money','bank') THEN RAISE EXCEPTION 'Unsupported payment method'; END IF;
  IF length(trim(coalesce(p_note,'')))>500 THEN RAISE EXCEPTION 'Payment note is too long'; END IF;

  SELECT d.shop_id,d.branch_id INTO v_shop_id,v_branch_id
  FROM public.debts d WHERE d.id=p_debt_id;
  IF NOT FOUND OR v_branch_id IS NULL THEN RAISE EXCEPTION 'Debt not found or has no branch'; END IF;
  IF NOT public.has_branch_access(v_shop_id,v_branch_id) THEN
    RAISE EXCEPTION 'Not assigned to the debt branch' USING errcode='42501';
  END IF;
  IF NOT (
    public.has_shop_role(v_shop_id,ARRAY['owner','cashier']::text[])
    OR public.has_shop_permission(v_shop_id,'debts.manage')
  ) THEN
    RAISE EXCEPTION 'Debt repayment permission required' USING errcode='42501';
  END IF;

  v_hash:=md5(jsonb_build_object(
    'debt_id',p_debt_id,'amount',p_amount,'method',p_method,
    'note',nullif(trim(coalesce(p_note,'')),'')
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(v_shop_id::text||p_idempotency_key::text,0));

  SELECT r.payload_hash,r.debt_id INTO v_existing_hash,v_existing_debt
  FROM public.branch_debt_payment_requests r
  WHERE r.shop_id=v_shop_id AND r.idempotency_key=p_idempotency_key;
  IF v_existing_debt IS NOT NULL THEN
    IF v_existing_hash IS DISTINCT FROM v_hash OR v_existing_debt IS DISTINCT FROM p_debt_id THEN
      RAISE EXCEPTION 'Debt payment idempotency key was reused with different details';
    END IF;
    SELECT d.balance INTO v_balance FROM public.debts d WHERE d.id=p_debt_id AND d.shop_id=v_shop_id;
    RETURN v_balance;
  END IF;

  PERFORM public.lock_open_branch_day(v_shop_id,v_branch_id);
  PERFORM 1 FROM public.debts d
  WHERE d.id=p_debt_id AND d.shop_id=v_shop_id AND d.branch_id=v_branch_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Debt branch changed or debt not found'; END IF;
  IF NOT public.has_branch_access(v_shop_id,v_branch_id) THEN
    RAISE EXCEPTION 'Not assigned to the debt branch' USING errcode='42501';
  END IF;

  v_balance:=public.record_debt_payment(p_debt_id,round(p_amount,2),p_method,p_note);

  INSERT INTO public.branch_debt_payment_requests(shop_id,idempotency_key,payload_hash,debt_id)
  VALUES(v_shop_id,p_idempotency_key,v_hash,p_debt_id);
  RETURN v_balance;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_branch_debt_payment(uuid,numeric,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_branch_debt_payment(uuid,numeric,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_branch_debt_payment(uuid,numeric,uuid,text,text) TO authenticated;

-- Expense creation is idempotent; a replay after close returns the original
-- expense only after current branch access and permission are verified.
CREATE OR REPLACE FUNCTION public.create_branch_expense(
  p_shop_id uuid,p_branch_id uuid,p_description text,p_category text,p_amount numeric,
  p_idempotency_key uuid,p_payment_method text DEFAULT 'cash',
  p_note text DEFAULT NULL,p_expense_date date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
DECLARE
  v_user uuid:=auth.uid();
  v_date date:=(now() AT TIME ZONE 'Africa/Dar_es_Salaam')::date;
  v_hash text;
  v_existing_hash text;
  v_existing_expense uuid;
  v_id uuid;
  v_category text;
  v_note text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
  IF p_idempotency_key IS NULL THEN RAISE EXCEPTION 'Idempotency key required'; END IF;
  IF p_amount IS NULL OR p_amount<=0 OR p_amount>1000000000 OR round(p_amount,2)<>p_amount THEN
    RAISE EXCEPTION 'Invalid expense amount';
  END IF;
  IF p_description IS NULL OR length(trim(p_description))<2 OR length(trim(p_description))>180 THEN
    RAISE EXCEPTION 'Expense description is required';
  END IF;
  IF p_payment_method NOT IN ('cash','mobile_money','bank') THEN
    RAISE EXCEPTION 'Unsupported expense payment method';
  END IF;
  IF p_expense_date IS NOT NULL AND p_expense_date<>v_date THEN
    RAISE EXCEPTION 'Only current business-day expenses can be added; historical corrections require audited support';
  END IF;
  IF NOT (
    public.has_shop_role(p_shop_id,ARRAY['owner','cashier']::text[])
    OR public.has_shop_permission(p_shop_id,'expenses.manage')
  ) THEN RAISE EXCEPTION 'Expense permission required' USING errcode='42501'; END IF;
  IF NOT public.has_branch_access(p_shop_id,p_branch_id) THEN
    RAISE EXCEPTION 'Not assigned to this branch' USING errcode='42501';
  END IF;

  v_category:=coalesce(nullif(trim(p_category),''),'General');
  v_note:=left(nullif(trim(coalesce(p_note,'')),''),500);
  v_hash:=md5(jsonb_build_object(
    'branch_id',p_branch_id,'description',trim(p_description),
    'category',v_category,'amount',p_amount,'payment_method',p_payment_method,
    'note',v_note,'expense_date',v_date
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_shop_id::text||p_idempotency_key::text,0));

  SELECT r.payload_hash,r.expense_id INTO v_existing_hash,v_existing_expense
  FROM public.branch_expense_requests r
  WHERE r.shop_id=p_shop_id AND r.idempotency_key=p_idempotency_key;
  IF v_existing_expense IS NOT NULL THEN
    IF v_existing_hash IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'Expense idempotency key was reused with different details';
    END IF;
    RETURN v_existing_expense;
  END IF;

  PERFORM public.lock_open_branch_day(p_shop_id,p_branch_id);
  INSERT INTO public.expenses(
    shop_id,branch_id,description,category,amount,payment_method,
    expense_date,note,created_by
  ) VALUES (
    p_shop_id,p_branch_id,trim(p_description),v_category,round(p_amount,2),
    p_payment_method,v_date,v_note,v_user
  ) RETURNING id INTO v_id;

  INSERT INTO public.branch_expense_requests(shop_id,idempotency_key,payload_hash,expense_id)
  VALUES(p_shop_id,p_idempotency_key,v_hash,v_id);
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_branch_expense(uuid,uuid,text,text,numeric,text,text,date) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.create_branch_expense(uuid,uuid,text,text,numeric,uuid,text,text,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_branch_expense(uuid,uuid,text,text,numeric,uuid,text,text,date) TO authenticated;

-- Expense voids are serialized with daily close and safely replayable.
CREATE OR REPLACE FUNCTION public.void_branch_expense(
  p_shop_id uuid,p_expense_id uuid,p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
DECLARE
  v_user uuid:=auth.uid();
  v_expense public.expenses%rowtype;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
  IF p_reason IS NULL OR length(trim(p_reason))<3 OR length(trim(p_reason))>300 THEN
    RAISE EXCEPTION 'A cancellation reason of 3 to 300 characters is required';
  END IF;

  SELECT * INTO v_expense FROM public.expenses
  WHERE shop_id=p_shop_id AND id=p_expense_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Expense not found'; END IF;
  IF NOT public.has_branch_access(p_shop_id,v_expense.branch_id) THEN
    RAISE EXCEPTION 'Not assigned to this branch' USING errcode='42501';
  END IF;
  IF NOT (
    public.has_shop_role(p_shop_id,ARRAY['owner']::text[])
    OR (
      public.has_shop_role(p_shop_id,ARRAY['cashier']::text[])
      AND v_expense.created_by=v_user
    )
  ) THEN
    RAISE EXCEPTION 'Only the owner or the cashier who created this expense may cancel it'
      USING errcode='42501';
  END IF;
  IF v_expense.voided_at IS NOT NULL THEN
    IF v_expense.void_reason=trim(p_reason) THEN RETURN; END IF;
    RAISE EXCEPTION 'Expense is already cancelled with a different reason';
  END IF;

  PERFORM public.lock_open_branch_day(p_shop_id,v_expense.branch_id);
  SELECT * INTO v_expense FROM public.expenses
  WHERE shop_id=p_shop_id AND id=p_expense_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Expense not found'; END IF;
  IF v_expense.voided_at IS NOT NULL THEN
    IF v_expense.void_reason=trim(p_reason) THEN RETURN; END IF;
    RAISE EXCEPTION 'Expense is already cancelled with a different reason';
  END IF;

  UPDATE public.expenses
  SET voided_at=now(),voided_by=v_user,void_reason=trim(p_reason)
  WHERE shop_id=p_shop_id AND id=p_expense_id AND voided_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Expense is already cancelled'; END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.void_branch_expense(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.void_branch_expense(uuid,uuid,text) TO authenticated;

COMMIT;
