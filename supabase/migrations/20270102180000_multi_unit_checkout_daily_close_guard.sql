-- GUNX Stage 4: serialize every App-used General Business checkout with branch close.
-- The legacy single-unit function is guarded by 20261130170000_branch_daily_closing.sql.
-- This migration adds the same branch-row lock and closed-day check to the
-- multi-unit function used by the current POS. Split tender delegates to it,
-- so both checkout contracts share one atomic guard.
-- Staging-first: do not apply to Production until the full regression suite passes.

BEGIN;

DO $multi_unit_checkout_close_guard$
DECLARE
  v_signature constant text :=
    'public.checkout_sale_multi_unit_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric)'::regprocedure::text;
  v_def text;
  v_guard text := $guard$
    v_business_date := (now() at time zone 'Africa/Dar_es_Salaam')::date;
    perform 1 from public.branches b
      where b.shop_id=p_shop_id and b.id=p_branch_id for update;
    if not found then raise exception 'Branch not found or inactive'; end if;
    if exists (
      select 1 from public.branch_daily_closings c
      where c.shop_id=p_shop_id and c.branch_id=p_branch_id
        and c.business_date=v_business_date
    ) then
      raise exception 'BRANCH_DAY_CLOSED: checkout is disabled after daily close';
    end if;
$guard$;
BEGIN
  v_def := pg_get_functiondef(v_signature::regprocedure);
  IF position('BRANCH_DAY_CLOSED: checkout is disabled' in v_def) > 0 THEN
    RETURN;
  END IF;

  IF position('v_business_mode text;' in v_def) = 0 THEN
    RAISE EXCEPTION 'Unexpected multi-unit checkout declaration; manual review required';
  END IF;
  v_def := replace(
    v_def,
    'v_branch_qty numeric(14,3); v_existing_branch uuid; v_business_mode text;',
    'v_branch_qty numeric(14,3); v_existing_branch uuid; v_business_mode text; v_business_date date;'
  );

  IF position('v_business_date date;' in v_def) = 0 THEN
    RAISE EXCEPTION 'Could not add business-date variable to multi-unit checkout';
  END IF;

  IF position('if not public.has_branch_access(p_shop_id,p_branch_id) then' in v_def) = 0 THEN
    RAISE EXCEPTION 'Could not locate branch authorization guard in multi-unit checkout';
  END IF;

  v_def := replace(
    v_def,
    'if not public.has_branch_access(p_shop_id,p_branch_id) then',
    v_guard || '    if not public.has_branch_access(p_shop_id,p_branch_id) then'
  );

  IF position('BRANCH_DAY_CLOSED: checkout is disabled' in v_def) = 0 THEN
    RAISE EXCEPTION 'Daily-close guard was not inserted into multi-unit checkout';
  END IF;

  EXECUTE v_def;
END
$multi_unit_checkout_close_guard$;

COMMIT;
