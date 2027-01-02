\set ON_ERROR_STOP on

-- Build a disposable two-branch fixture with real branch checkout, debt,
-- expense and daily-close objects before applying the hardening migration.
\ir test-branch-daily-close-postgres.sql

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

-- Owner must still be able to list an inactive branch for administration.
INSERT INTO public.branches(shop_id,name,code,is_primary,active)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Inactive Branch','BR3',false,false
);

\ir ../supabase/migrations/20270102170000_enterprise_rls_policy_hardening.sql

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
  ARRAY['refunds.manage','customers.manage','costs.view']::text[]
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
