-- GUNX Enterprise Hardening: remove permissive member-wide reads and align
-- direct product/customer writes with explicit management permissions.
-- Staging-first migration. Do not apply to Production before the full regression suite.

BEGIN;

-- Client roles must never inherit TRUNCATE/DDL-adjacent privileges. RLS does
-- not apply to TRUNCATE, so remove it from existing tables and from future
-- tables created by the postgres migration role. Keep authenticated DML
-- grants where RLS and the explicit policies below are intended to govern them.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public FROM authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM anon;

-- These broad policies OR together with role/branch policies and defeat them.
DROP POLICY IF EXISTS sales_member_select ON public.sales;
DROP POLICY IF EXISTS sale_items_member_select ON public.sale_items;
DROP POLICY IF EXISTS payments_member_select ON public.payments;
DROP POLICY IF EXISTS debts_member_select ON public.debts;
DROP POLICY IF EXISTS debt_payments_member_select ON public.debt_payments;
DROP POLICY IF EXISTS expenses_member_select ON public.expenses;
DROP POLICY IF EXISTS products_member_select ON public.products;
DROP POLICY IF EXISTS stock_movements_member_select ON public.stock_movements;
DROP POLICY IF EXISTS sale_refunds_member_select ON public.sale_refunds;
DROP POLICY IF EXISTS sale_refund_items_member_select ON public.sale_refund_items;
DROP POLICY IF EXISTS customers_member_select ON public.customers;
DROP POLICY IF EXISTS shop_members_self_or_peer_select ON public.shop_members;

-- Branch directory must respect branch assignment. Owners retain access to all
-- active/inactive branches through has_branch_access().
DROP POLICY IF EXISTS branches_member_select ON public.branches;
CREATE POLICY branches_assigned_select ON public.branches
FOR SELECT TO authenticated
USING (
  public.has_shop_role(shop_id, ARRAY['owner']::text[])
  OR public.has_branch_access(shop_id, id)
);

-- Refund rows must inherit access from their parent sale's branch. Use a
-- narrowly scoped SECURITY DEFINER helper so the sales table's own RLS does
-- not accidentally hide a sale from a manager who has refunds.manage.
CREATE OR REPLACE FUNCTION public.can_view_sale_refund(
  p_shop_id uuid,
  p_sale_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.sales s
    WHERE s.shop_id = p_shop_id
      AND s.id = p_sale_id
      AND (
        public.has_shop_role(p_shop_id, ARRAY['owner']::text[])
        OR (
          s.branch_id IS NOT NULL
          AND public.has_branch_access(p_shop_id, s.branch_id)
          AND public.has_shop_permission(p_shop_id, 'refunds.manage')
        )
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_view_sale_refund(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_sale_refund(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS sale_refunds_role_select ON public.sale_refunds;
CREATE POLICY sale_refunds_role_select ON public.sale_refunds
FOR SELECT TO authenticated
USING (public.can_view_sale_refund(shop_id, sale_id));

DROP POLICY IF EXISTS sale_refund_items_role_select ON public.sale_refund_items;
CREATE POLICY sale_refund_items_role_select ON public.sale_refund_items
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.sale_refunds r
    WHERE r.id = sale_refund_items.refund_id
      AND public.can_view_sale_refund(r.shop_id, r.sale_id)
  )
);

-- Product catalogue is shop-wide, but mutation is reserved for Owner or a
-- manager explicitly granted products.manage.
DROP POLICY IF EXISTS products_role_insert ON public.products;
DROP POLICY IF EXISTS products_role_update ON public.products;
DROP POLICY IF EXISTS products_role_delete ON public.products;

-- Customer read and customer mutation are separate capabilities.
DROP POLICY IF EXISTS customers_role_select ON public.customers;
CREATE POLICY customers_role_select ON public.customers
FOR SELECT TO authenticated
USING (
  public.has_shop_role(shop_id, ARRAY['owner','cashier']::text[])
  OR public.has_shop_permission(shop_id, 'customers.read')
  OR public.has_shop_permission(shop_id, 'customers.manage')
);

DROP POLICY IF EXISTS customers_role_update ON public.customers;
CREATE POLICY customers_role_update ON public.customers
FOR UPDATE TO authenticated
USING (
  public.has_shop_role(shop_id, ARRAY['owner','cashier']::text[])
  OR public.has_shop_permission(shop_id, 'customers.manage')
)
WITH CHECK (
  public.has_shop_role(shop_id, ARRAY['owner','cashier']::text[])
  OR public.has_shop_permission(shop_id, 'customers.manage')
);

-- Keep customer creation available to Owner/Cashier and explicitly authorized
-- managers; reading customers is not sufficient to create/update them.
DROP POLICY IF EXISTS customers_role_insert ON public.customers;
CREATE POLICY customers_role_insert ON public.customers
FOR INSERT TO authenticated
WITH CHECK (
  public.has_shop_role(shop_id, ARRAY['owner','cashier']::text[])
  OR public.has_shop_permission(shop_id, 'customers.manage')
);

-- Extend the Owner-only manager permission allow-list. Preserve all existing
-- validation and transactional replacement semantics.
CREATE OR REPLACE FUNCTION public.set_manager_permissions(
  p_shop_id uuid,
  p_user_id uuid,
  p_permissions text[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_permission text;
  v_allowed constant text[] := ARRAY[
    'products.read','products.manage','pos.use','sales.view','payments.view',
    'customers.read','customers.manage','debts.manage','stock.manage',
    'expenses.manage','refunds.manage','reports.view','reports.profit',
    'costs.view','sync.manage'
  ];
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_shop_role(p_shop_id, ARRAY['owner']::text[]) THEN
    RAISE EXCEPTION 'Only the business owner can assign manager permissions'
      USING errcode = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.shop_members
    WHERE shop_id = p_shop_id AND user_id = p_user_id AND role = 'manager'
  ) THEN
    RAISE EXCEPTION 'Selected user is not a manager in this business';
  END IF;

  IF p_permissions IS NULL OR cardinality(p_permissions) > cardinality(v_allowed) THEN
    RAISE EXCEPTION 'Invalid permissions list';
  END IF;

  FOREACH v_permission IN ARRAY p_permissions LOOP
    IF NOT (v_permission = ANY(v_allowed)) THEN
      RAISE EXCEPTION 'Unsupported permission: %', v_permission;
    END IF;
  END LOOP;

  DELETE FROM public.shop_member_permissions
  WHERE shop_id = p_shop_id AND user_id = p_user_id;

  INSERT INTO public.shop_member_permissions(shop_id, user_id, permission, granted_by)
  SELECT p_shop_id, p_user_id, permission, auth.uid()
  FROM (
    SELECT DISTINCT unnest(coalesce(p_permissions, ARRAY[]::text[])) AS permission
  ) q;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_manager_permissions(uuid, uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_manager_permissions(uuid, uuid, text[]) TO authenticated;

COMMIT;
