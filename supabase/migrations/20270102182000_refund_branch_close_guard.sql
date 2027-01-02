-- Prevent branch refunds after the Tanzania business day is closed.
-- The existing refund RPC remains authoritative for discounted allocation,
-- quantity limits, idempotency replay and stock restoration.

BEGIN;

DO $refund_branch_close_guard$
DECLARE
  v_def text;
  v_old text := $anchor$
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found';
  END IF;
  IF v_sale.status NOT IN ('completed','refunded') OR v_sale.amount_paid < v_sale.total THEN
$anchor$;
  v_new text := $guard$
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found';
  END IF;
  IF v_sale.branch_id IS NULL THEN
    RAISE EXCEPTION 'Sale has no branch; refund requires branch attribution';
  END IF;
  IF NOT public.has_branch_access(p_shop_id,v_sale.branch_id) THEN
    RAISE EXCEPTION 'Not assigned to the sale branch' USING errcode='42501';
  END IF;
  PERFORM public.lock_open_branch_day(p_shop_id,v_sale.branch_id);
  IF v_sale.status NOT IN ('completed','refunded') OR v_sale.amount_paid < v_sale.total THEN
$guard$;
BEGIN
  IF to_regprocedure('public.lock_open_branch_day(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Branch daily-close concurrency migration must run before refund guard';
  END IF;

  v_def := pg_get_functiondef(
    'public.refund_sale(uuid,uuid,uuid,jsonb,text,text)'::regprocedure
  );

  IF position('public.lock_open_branch_day(p_shop_id,v_sale.branch_id)' in v_def) > 0 THEN
    RETURN;
  END IF;

  IF position(v_old in v_def) = 0 THEN
    RAISE EXCEPTION 'refund_sale source contract changed; manual review required';
  END IF;

  v_def := replace(v_def,v_old,v_new);

  IF position('Not assigned to the sale branch' in v_def) = 0
     OR position('lock_open_branch_day(p_shop_id,v_sale.branch_id)' in v_def) = 0 THEN
    RAISE EXCEPTION 'Refund branch/day guard injection failed';
  END IF;

  EXECUTE v_def;
END;
$refund_branch_close_guard$;

COMMIT;
