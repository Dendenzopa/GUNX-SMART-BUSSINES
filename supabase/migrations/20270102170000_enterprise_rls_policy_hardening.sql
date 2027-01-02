-- GUNX Enterprise Hardening: remove permissive member-wide reads and align
-- direct product/customer writes with explicit management permissions.
-- Staging-first migration. Do not apply to Production before the full regression suite.

BEGIN;

-- Client roles must never inherit TRUNCATE/DDL-adjacent privileges. RLS does
-- not apply to TRUNCATE, so remove it from existing tables and from future
-- tables created by the postgres migration role. Keep authenticated DML
-- grants where RLS and the explicit policies below are intended to govern them.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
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
DROP POLICY IF EXISTS debt_repayments_member_select ON public.debt_repayments;
DROP POLICY IF EXISTS debt_repayments_role_select ON public.debt_repayments;
DROP POLICY IF EXISTS debt_repayments_role_insert ON public.debt_repayments;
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

-- Sensitive cost fields are available only through permission-checked RPCs.
-- ProductManagement uses the safe catalogue columns directly; cost_price is
-- read through get_shop_products and written through set_product_cost.
REVOKE SELECT, INSERT, UPDATE ON public.products FROM authenticated;
GRANT SELECT (id,shop_id,name,sku,image_url,unit,selling_price,stock_quantity,reorder_level,active)
  ON public.products TO authenticated;
GRANT INSERT (shop_id,name,sku,unit,selling_price,reorder_level)
  ON public.products TO authenticated;
GRANT UPDATE (name,sku,unit,selling_price,reorder_level,image_url,active)
  ON public.products TO authenticated;

-- Main warehouse quantity is visible to stock roles; average_unit_cost is not.
REVOKE SELECT ON public.main_stock FROM authenticated;
GRANT SELECT (shop_id,product_id,quantity,reorder_level)
  ON public.main_stock TO authenticated;

-- Receipt line rows contain purchase costs. No client needs direct table
-- access; cost readers use the permission-checked receipt-cost RPC.
REVOKE SELECT ON public.branch_stock_receipt_items FROM authenticated;
DROP POLICY IF EXISTS branch_stock_receipt_items_branch_read
  ON public.branch_stock_receipt_items;

-- Main warehouse receipt item rows also contain purchase costs.
REVOKE SELECT ON public.main_stock_receipt_items FROM authenticated;
DROP POLICY IF EXISTS main_stock_receipt_items_authorized_read
  ON public.main_stock_receipt_items;

-- Sales, item lines, payments and stock movements must be written atomically
-- by their SECURITY DEFINER transaction RPCs, never by direct table INSERT.
REVOKE INSERT ON public.sales,public.sale_items,public.payments,public.stock_movements
  FROM authenticated;
-- Expense mutations and legacy debt repayment rows must go through audited RPCs.
REVOKE INSERT, UPDATE, DELETE ON public.expenses FROM authenticated;
REVOKE ALL ON public.debt_repayments FROM authenticated;
DROP POLICY IF EXISTS sale_items_role_select ON public.sale_items;
REVOKE SELECT ON public.sale_items FROM authenticated;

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

-- Cost changes are separate from ordinary product catalogue edits.
CREATE OR REPLACE FUNCTION public.set_product_cost(
  p_shop_id uuid,
  p_product_id uuid,
  p_cost_price numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING errcode='42501';
  END IF;
  IF p_cost_price IS NULL OR p_cost_price < 0 OR p_cost_price > 1000000000
     OR round(p_cost_price,2) <> p_cost_price THEN
    RAISE EXCEPTION 'Invalid product cost';
  END IF;
  IF NOT (
    public.has_shop_role(p_shop_id, ARRAY['owner']::text[])
    OR (
      public.has_shop_permission(p_shop_id, 'products.manage')
      AND (
        public.has_shop_permission(p_shop_id, 'costs.view')
        OR public.has_shop_permission(p_shop_id, 'reports.profit')
      )
    )
  ) THEN
    RAISE EXCEPTION 'Product cost management permission required' USING errcode='42501';
  END IF;
  UPDATE public.products
  SET cost_price = round(p_cost_price,2)
  WHERE shop_id = p_shop_id AND id = p_product_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found in this business';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_product_cost(uuid,uuid,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_product_cost(uuid,uuid,numeric) TO authenticated;

-- Main Stock purchase cost is private; Stockkeeper and stock.manage alone
-- are not sufficient to read unit costs.
CREATE OR REPLACE FUNCTION public.get_main_stock_costs(p_shop_id uuid)
RETURNS TABLE(product_id uuid, average_unit_cost numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.has_shop_role(p_shop_id, ARRAY['owner']::text[])
    OR public.has_shop_permission(p_shop_id, 'costs.view')
    OR public.has_shop_permission(p_shop_id, 'reports.profit')
  ) THEN
    RAISE EXCEPTION 'Main Stock cost visibility permission required' USING errcode='42501';
  END IF;
  RETURN QUERY
  SELECT m.product_id,m.average_unit_cost
  FROM public.main_stock m
  WHERE m.shop_id=p_shop_id
  ORDER BY m.product_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_main_stock_costs(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_main_stock_costs(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_branch_stock_receipt_costs(
  p_shop_id uuid,p_branch_id uuid,p_receipt_id uuid
)
RETURNS TABLE(product_id uuid,purchase_unit_cost numeric,base_unit_cost_snapshot numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_branch_access(p_shop_id,p_branch_id) THEN
    RAISE EXCEPTION 'Not authorized for this branch' USING errcode='42501';
  END IF;
  IF NOT (
    public.has_shop_role(p_shop_id, ARRAY['owner']::text[])
    OR public.has_shop_permission(p_shop_id, 'costs.view')
    OR public.has_shop_permission(p_shop_id, 'reports.profit')
  ) THEN
    RAISE EXCEPTION 'Stock cost visibility permission required' USING errcode='42501';
  END IF;
  RETURN QUERY
  SELECT i.product_id,i.purchase_unit_cost::numeric,i.base_unit_cost_snapshot::numeric
  FROM public.branch_stock_receipt_items i
  JOIN public.branch_stock_receipts r
    ON r.shop_id=i.shop_id AND r.id=i.receipt_id
  WHERE r.shop_id=p_shop_id AND r.branch_id=p_branch_id AND r.id=p_receipt_id
  ORDER BY i.product_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_branch_stock_receipt_costs(uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_branch_stock_receipt_costs(uuid,uuid,uuid) TO authenticated;

-- GUNX AI is Owner-only and receives only the sale cost fields it needs.
CREATE OR REPLACE FUNCTION public.get_gunx_ai_sale_costs(
  p_shop_id uuid,p_sale_ids uuid[]
)
RETURNS TABLE(id uuid,sale_id uuid,quantity numeric,unit_cost_snapshot numeric,line_total numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS NULL
     OR NOT public.has_shop_role(p_shop_id, ARRAY['owner']::text[]) THEN
    RAISE EXCEPTION 'GUNX AI sale cost access is Owner-only' USING errcode='42501';
  END IF;
  IF p_sale_ids IS NULL OR cardinality(p_sale_ids) > 5000 THEN
    RAISE EXCEPTION 'Invalid sale ID list';
  END IF;
  RETURN QUERY
  SELECT si.id,si.sale_id,si.quantity,si.unit_cost_snapshot,si.line_total
  FROM public.sale_items si
  JOIN public.sales s ON s.id=si.sale_id
  WHERE s.shop_id=p_shop_id AND si.sale_id=ANY(p_sale_ids)
  ORDER BY si.sale_id,si.id;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_gunx_ai_sale_costs(uuid,uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_gunx_ai_sale_costs(uuid,uuid[]) TO authenticated;

COMMIT;
