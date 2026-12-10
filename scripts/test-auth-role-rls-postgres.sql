-- Real PostgreSQL RLS matrix, executed after test-refund-migration-postgres.sql.
-- All fixtures live only in the disposable GitHub Actions PostgreSQL service.
\set ON_ERROR_STOP on

-- Add a second tenant and distinct role identities.
INSERT INTO auth.users(id,email,phone,phone_confirmed_at) VALUES
('10000000-0000-0000-0000-000000000004','stockkeeper-a@example.test','+255700000004',now()),
('10000000-0000-0000-0000-000000000005','owner-b@example.test','+255700000005',now()),
('10000000-0000-0000-0000-000000000006','outsider@example.test','+255700000006',now());
INSERT INTO public.shops(id,name,owner_id) VALUES
('00000000-0000-0000-0000-000000000002','Tenant B','10000000-0000-0000-0000-000000000005');
INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','stockkeeper'),
('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000005','owner');

INSERT INTO public.sales(id,shop_id,receipt_number,status,subtotal,discount,total,amount_paid,created_by)
VALUES
('30000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000002','TENANT-B-001','completed',20,0,20,20,'10000000-0000-0000-0000-000000000005');
INSERT INTO public.sale_items(id,sale_id,product_name_snapshot,quantity,unit_price,unit_cost_snapshot,line_total)
VALUES ('40000000-0000-0000-0000-000000000099','30000000-0000-0000-0000-000000000099','Tenant B item',1,20,8,20);
INSERT INTO public.payments(id,shop_id,sale_id,method)
VALUES
('80000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','cash'),
('80000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000099','mobile_money');
INSERT INTO public.stock_movements(shop_id,product_id,movement_type,quantity_change,created_by)
VALUES
('00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','receive',5,'10000000-0000-0000-0000-000000000004'),
('00000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','receive',5,'10000000-0000-0000-0000-000000000005');

-- Install the actual manager-grant data model/helper contract in this isolated fixture.
CREATE TABLE public.shop_member_permissions(
  shop_id uuid NOT NULL,
  user_id uuid NOT NULL,
  permission text NOT NULL,
  granted_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,user_id,permission),
  FOREIGN KEY(shop_id,user_id) REFERENCES public.shop_members(shop_id,user_id) ON DELETE CASCADE
);
ALTER TABLE public.shop_member_permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_member_permissions FROM anon,authenticated;

CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=public,pg_temp
AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.shop_member_permissions p
    WHERE p.shop_id=p_shop_id AND p.user_id=auth.uid() AND p.permission=p_permission
  ) AND public.has_shop_role(p_shop_id,ARRAY['manager']::text[]);
$$;
REVOKE ALL ON FUNCTION public.has_shop_permission(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.has_shop_permission(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_manager_permissions(p_shop_id uuid,p_user_id uuid,p_permissions text[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp
AS $$
DECLARE v_permission text;
DECLARE v_allowed constant text[]:=ARRAY[
 'products.read','products.manage','pos.use','sales.view','payments.view',
 'customers.read','debts.manage','stock.manage','expenses.manage',
 'refunds.manage','reports.view','reports.profit','sync.manage'
];
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_shop_role(p_shop_id,ARRAY['owner']::text[]) THEN
   RAISE EXCEPTION 'Only the business owner can assign manager permissions';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=p_user_id AND role='manager') THEN
   RAISE EXCEPTION 'Selected user is not a manager in this business';
 END IF;
 IF p_permissions IS NULL OR cardinality(p_permissions)>cardinality(v_allowed) THEN
   RAISE EXCEPTION 'Invalid permissions list';
 END IF;
 FOREACH v_permission IN ARRAY p_permissions LOOP
   IF NOT(v_permission=ANY(v_allowed)) THEN RAISE EXCEPTION 'Unsupported permission: %',v_permission; END IF;
 END LOOP;
 DELETE FROM public.shop_member_permissions WHERE shop_id=p_shop_id AND user_id=p_user_id;
 INSERT INTO public.shop_member_permissions(shop_id,user_id,permission,granted_by)
 SELECT p_shop_id,p_user_id,permission,auth.uid()
 FROM (SELECT DISTINCT unnest(coalesce(p_permissions,ARRAY[]::text[])) permission) q;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.set_manager_permissions(uuid,uuid,text[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_manager_permissions(uuid,uuid,text[]) TO authenticated;

-- Ensure the exact row policies under test are active in the disposable schema.
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

-- The branch-independent role policy used by the current role model.
DROP POLICY IF EXISTS stock_movements_role_select ON public.stock_movements;
CREATE POLICY stock_movements_role_select ON public.stock_movements
FOR SELECT TO authenticated
USING(
 public.has_shop_role(shop_id,ARRAY['owner','stockkeeper']::text[])
 OR public.has_shop_permission(shop_id,'stock.manage')
);

GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT SELECT ON public.sales,public.sale_items,public.payments,public.stock_movements TO authenticated;

-- Owner A: all own tenant sales, no Tenant B rows.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM public.sales WHERE shop_id='00000000-0000-0000-0000-000000000001';
 IF n<>4 THEN RAISE EXCEPTION 'Owner A expected 4 own sales, got %',n; END IF;
 SELECT count(*) INTO n FROM public.sales WHERE shop_id='00000000-0000-0000-0000-000000000002';
 IF n<>0 THEN RAISE EXCEPTION 'Owner A read Tenant B sales'; END IF;
END $$;
RESET ROLE;

-- Cashier A: only the sale created by that cashier; sale items/payments follow parent scope.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM public.sales;
 IF n<>1 THEN RAISE EXCEPTION 'Cashier should see exactly own sale, got %',n; END IF;
 SELECT count(*) INTO n FROM public.sale_items;
 IF n<>1 THEN RAISE EXCEPTION 'Cashier sale-item scope mismatch, got %',n; END IF;
 SELECT count(*) INTO n FROM public.payments;
 IF n<>1 THEN RAISE EXCEPTION 'Cashier payment scope mismatch, got %',n; END IF;
END $$;
RESET ROLE;

-- Manager A has no implicit access. Owner A grants only sales.view and payments.view.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $$
DECLARE n integer; denied boolean:=false;
BEGIN
 SELECT count(*) INTO n FROM public.sales;
 IF n<>0 THEN RAISE EXCEPTION 'Manager without grants saw sales'; END IF;
 BEGIN
   PERFORM * FROM public.get_shop_sales('00000000-0000-0000-0000-000000000001');
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM='Not authorized for this business' THEN denied:=true; ELSE RAISE; END IF;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'Manager without sales permission accessed sales RPC'; END IF;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
SELECT public.set_manager_permissions(
 '00000000-0000-0000-0000-000000000001',
 '10000000-0000-0000-0000-000000000003',
 ARRAY['sales.view','payments.view']
);
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $$
DECLARE n integer; v jsonb;
BEGIN
 SELECT count(*) INTO n FROM public.sales;
 IF n<>4 THEN RAISE EXCEPTION 'Manager with sales.view expected 4 own-tenant sales, got %',n; END IF;
 SELECT count(*) INTO n FROM public.payments;
 IF n<>1 THEN RAISE EXCEPTION 'Manager with payments.view expected one own-tenant payment, got %',n; END IF;
 SELECT value INTO v FROM public.get_shop_sales('00000000-0000-0000-0000-000000000001') q(value);
 IF v IS NULL THEN RAISE EXCEPTION 'Manager sales RPC returned no rows'; END IF;
 IF v #>> '{sale_items,0,unit_cost_snapshot}' IS NOT NULL THEN
   RAISE EXCEPTION 'Manager without reports.profit received cost snapshot';
 END IF;
 SELECT count(*) INTO n FROM public.sales WHERE shop_id='00000000-0000-0000-0000-000000000002';
 IF n<>0 THEN RAISE EXCEPTION 'Manager A crossed into Tenant B'; END IF;
END $$;
RESET ROLE;

-- Stockkeeper A: stock movement visibility only for their own tenant, not sales.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SET ROLE authenticated;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM public.stock_movements WHERE shop_id='00000000-0000-0000-0000-000000000001';
 IF n<1 THEN RAISE EXCEPTION 'Stockkeeper A cannot read own stock movements'; END IF;
 SELECT count(*) INTO n FROM public.stock_movements WHERE shop_id='00000000-0000-0000-0000-000000000002';
 IF n<>0 THEN RAISE EXCEPTION 'Stockkeeper A crossed into Tenant B stock'; END IF;
 SELECT count(*) INTO n FROM public.sales;
 IF n<>0 THEN RAISE EXCEPTION 'Stockkeeper unexpectedly read sales'; END IF;
END $$;
RESET ROLE;

-- Owner B and a non-member must not see Tenant A records.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
SET ROLE authenticated;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM public.sales;
 IF n<>1 THEN RAISE EXCEPTION 'Owner B should see exactly Tenant B sale, got %',n; END IF;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',false);
SET ROLE authenticated;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM public.sales;
 IF n<>0 THEN RAISE EXCEPTION 'Non-member unexpectedly saw sales'; END IF;
 SELECT count(*) INTO n FROM public.stock_movements;
 IF n<>0 THEN RAISE EXCEPTION 'Non-member unexpectedly saw stock movements'; END IF;
END $$;
RESET ROLE;

SELECT 'Two-tenant owner/manager/cashier/stockkeeper/non-member PostgreSQL RLS matrix passed.' AS result;
