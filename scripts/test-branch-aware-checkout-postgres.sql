\set ON_ERROR_STOP on
\if :{?SKIP_MULTI_UNIT_CHECKOUT}
  \set RUN_MULTI_UNIT_CHECKOUT false
\else
  \set RUN_MULTI_UNIT_CHECKOUT true
\endif
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
DO $roles$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $roles$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
CREATE TABLE public.shops(id uuid PRIMARY KEY,owner_id uuid NOT NULL REFERENCES auth.users(id),name text NOT NULL,business_mode text NOT NULL DEFAULT 'general_business');
CREATE TABLE public.shop_members(shop_id uuid NOT NULL REFERENCES public.shops(id),user_id uuid NOT NULL REFERENCES auth.users(id),role text NOT NULL,PRIMARY KEY(shop_id,user_id));
CREATE TABLE public.shop_member_permissions(shop_id uuid NOT NULL,user_id uuid NOT NULL,permission text NOT NULL,PRIMARY KEY(shop_id,user_id,permission));
CREATE TABLE public.products(
 id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL,active boolean NOT NULL DEFAULT true,
 stock_quantity numeric(14,3) NOT NULL DEFAULT 0,reorder_level numeric(14,3) NOT NULL DEFAULT 0,
 unit text NOT NULL DEFAULT 'piece',selling_price numeric(14,2) NOT NULL DEFAULT 1000,cost_price numeric(14,2) NOT NULL DEFAULT 500,UNIQUE(shop_id,id)
);
CREATE TABLE public.customers(id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL);
CREATE TABLE public.sales(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL REFERENCES public.shops(id),receipt_number text NOT NULL,
 customer_id uuid,status text NOT NULL,subtotal numeric(14,2) NOT NULL,discount numeric(14,2) NOT NULL DEFAULT 0,
 total numeric(14,2) NOT NULL,amount_paid numeric(14,2) NOT NULL DEFAULT 0,created_by uuid,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(shop_id,receipt_number)
);
CREATE TABLE public.sale_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),sale_id uuid NOT NULL REFERENCES public.sales(id),
 product_id uuid,product_name_snapshot text NOT NULL,quantity numeric(14,3) NOT NULL,unit_price numeric(14,2) NOT NULL,
 unit_cost_snapshot numeric(14,2) NOT NULL,line_total numeric(14,2) NOT NULL);
CREATE TABLE public.payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,sale_id uuid,customer_id uuid,
 method text NOT NULL,amount numeric(14,2) NOT NULL,received_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.stock_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,product_id uuid NOT NULL,
 movement_type text NOT NULL,quantity_change numeric(14,3) NOT NULL,reference_id uuid,created_by uuid,created_at timestamptz DEFAULT now());
CREATE TABLE public.checkout_requests(shop_id uuid NOT NULL,idempotency_key uuid NOT NULL,sale_id uuid,created_at timestamptz DEFAULT now(),
 PRIMARY KEY(shop_id,idempotency_key));
CREATE TABLE public.shop_subscriptions(shop_id uuid,plan_code text,status text,expires_at timestamptz);
CREATE TABLE public.debts(shop_id uuid,customer_id uuid,balance numeric);
CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid() AND role=ANY(p_roles)); $$;
CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_member_permissions WHERE shop_id=p_shop_id AND user_id=auth.uid() AND permission=p_permission) AND public.has_shop_role(p_shop_id,ARRAY['manager']::text[]); $$;
INSERT INTO auth.users(id) VALUES
 ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002'),('10000000-0000-0000-0000-000000000003'),('10000000-0000-0000-0000-000000000004');
INSERT INTO public.shops(id,owner_id,name,business_mode) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','General','general_business'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','Pharmacy','pharmacy');
INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','manager'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','cashier');
INSERT INTO public.shop_member_permissions(shop_id,user_id,permission) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','stock.manage'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','pos.use'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','sales.view');
INSERT INTO public.products(id,shop_id,name,unit,active,stock_quantity,reorder_level,selling_price,cost_price) VALUES
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','General product','piece',true,20,2,1000,500),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','Medicine','tablet',true,0,1,1500,700),
 ('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','Soda','bottle',true,48,0,1000,500),
 ('20000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','PIN SOFA','piece',true,0,0,2000,1000);

GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_shop_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_permission(uuid,text) TO authenticated;
GRANT SELECT ON public.shops,public.shop_members,public.products,auth.users TO authenticated;
GRANT SELECT ON public.sales,public.sale_items,public.payments,public.checkout_requests,public.stock_movements TO authenticated;

-- The fixture deliberately matches the deployed checkout's function contract.
CREATE OR REPLACE FUNCTION public.checkout_sale(
 p_shop_id uuid,p_idempotency_key uuid,p_items jsonb,p_payment_method text DEFAULT 'cash',
 p_amount_paid numeric DEFAULT NULL,p_customer_id uuid DEFAULT NULL,p_expected_total numeric DEFAULT NULL
)
RETURNS TABLE(sale_id uuid,receipt_number text,sale_total numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
declare
 v_sale_id uuid; v_receipt text; v_total numeric(14,2):=0; v_paid numeric(14,2);
 v_item record; v_product public.products%rowtype; v_line numeric(14,2); v_status text;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not (public.has_shop_role(p_shop_id, array['owner','cashier']) or public.has_shop_permission(p_shop_id,'pos.use')) then
   raise exception 'Not permitted to make sales for this shop';
 end if;
 if p_idempotency_key is null then raise exception 'Idempotency key required'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'At least one item is required'; end if;
 if p_payment_method not in ('cash','mobile_money','bank','credit') then raise exception 'Unsupported payment method'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_shop_id::text||p_idempotency_key::text,0));
 select cr.sale_id into v_sale_id from public.checkout_requests cr
 where cr.shop_id=p_shop_id and cr.idempotency_key=p_idempotency_key;
 if v_sale_id is not null then
   return query select s.id,s.receipt_number,s.total from public.sales s where s.id=v_sale_id;
   return;
 end if;
 if p_customer_id is not null and not exists(select 1 from public.customers c where c.id=p_customer_id and c.shop_id=p_shop_id) then
   raise exception 'Customer does not belong to this shop';
 end if;
 for v_item in
   select x.product_id, x.quantity
   from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
   order by x.product_id
 loop
   if v_item.product_id is null or v_item.quantity is null or v_item.quantity<=0 then
     raise exception 'Invalid product or quantity';
   end if;
   select * into v_product
   from public.products p
   where p.id = v_item.product_id and p.shop_id = p_shop_id and p.active
   for update;
   if not found then raise exception 'Product not found or inactive'; end if;
   if v_product.stock_quantity < v_item.quantity then
     raise exception 'Insufficient stock for %',v_product.name;
   end if;
   v_line := round(v_product.selling_price * v_item.quantity, 2);
   v_total := v_total + v_line;
 end loop;
 if p_expected_total is not null and round(p_expected_total,2)<>v_total then raise exception 'PRICE_CHANGED'; end if;
 v_paid:=coalesce(p_amount_paid,case when p_payment_method='credit' then 0 else v_total end);
 if v_paid<0 or v_paid>v_total then raise exception 'Invalid amount paid'; end if;
 v_status:=case when v_paid>=v_total then 'completed' else 'partially_paid' end;
 v_receipt:='GX-TEST-'||replace(gen_random_uuid()::text,'-','');
 insert into public.sales(shop_id, receipt_number, customer_id, status, subtotal, discount, total, amount_paid, created_by)
 values(p_shop_id, v_receipt, p_customer_id, v_status, v_total, 0, v_total, v_paid, auth.uid())
 returning id into v_sale_id;
 for v_item in
   select x.product_id, x.quantity
   from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
   order by x.product_id
 loop
   select * into v_product
   from public.products p
   where p.id = v_item.product_id and p.shop_id = p_shop_id
   for update;
   v_line := round(v_product.selling_price * v_item.quantity, 2);
   insert into public.sale_items(sale_id, product_id, product_name_snapshot, quantity, unit_price, unit_cost_snapshot, line_total)
   values(v_sale_id, v_product.id, v_product.name, v_item.quantity, v_product.selling_price, v_product.cost_price, v_line);
   update public.products set stock_quantity = stock_quantity - v_item.quantity where id = v_product.id;
   insert into public.stock_movements(shop_id, product_id, movement_type, quantity_change, reference_id, created_by)
   values(p_shop_id, v_product.id, 'sale', -v_item.quantity, v_sale_id, auth.uid());
 end loop;
 if v_paid>0 then insert into public.payments(shop_id,sale_id,customer_id,method,amount) values(p_shop_id,v_sale_id,p_customer_id,p_payment_method,v_paid); end if;
 insert into public.checkout_requests(shop_id, idempotency_key, sale_id) values(p_shop_id,p_idempotency_key,v_sale_id);
 return query select v_sale_id,v_receipt,v_total;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_shop_sales(p_shop_id uuid,p_sale_id uuid DEFAULT NULL)
RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT (
   public.has_shop_role(p_shop_id,ARRAY['owner','cashier']::text[])
   OR public.has_shop_permission(p_shop_id,'sales.view')
   OR public.has_shop_permission(p_shop_id,'reports.view')
 ) THEN
   RAISE EXCEPTION 'Not authorized for this business';
 END IF;
 RETURN QUERY SELECT jsonb_build_object(
  'id',s.id,'receipt_number',s.receipt_number,
  'sale_items',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'id',si.id,'sale_id',si.sale_id,'product_id',si.product_id,
    'product_name_snapshot',si.product_name_snapshot,
    'quantity',si.quantity,'unit_price',si.unit_price,
    'unit_cost_snapshot',si.unit_cost_snapshot,'line_total',si.line_total
  ) ORDER BY si.id) FROM public.sale_items si WHERE si.sale_id=s.id),'[]'::jsonb)
 )
 FROM public.sales s WHERE s.shop_id=p_shop_id AND (p_sale_id IS NULL OR s.id=p_sale_id)
 AND (
   public.has_shop_role(p_shop_id,ARRAY['owner']::text[])
   OR (public.has_shop_role(p_shop_id,ARRAY['cashier']::text[]) AND s.created_by=auth.uid())
   OR public.has_shop_permission(p_shop_id,'sales.view')
   OR public.has_shop_permission(p_shop_id,'reports.view')
 );
END;
$$;

\ir ../supabase/migrations/20261130100000_branch_schema_foundation.sql
\ir ../supabase/migrations/20261130120000_branch_inventory_foundation.sql
\ir ../supabase/migrations/20261130140000_branch_stock_transfers.sql
\ir ../supabase/migrations/20261130150000_branch_stock_receiving.sql
\ir ../supabase/migrations/20261202120000_general_business_multi_unit_foundation.sql

-- Assign manager to the second branch, and seed branch stock there through the approved RPC.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $setup$
DECLARE b2 uuid;
BEGIN
 INSERT INTO public.branches(shop_id,name,code,is_primary) VALUES
 ('00000000-0000-0000-0000-000000000001','Branch Two','BR2',false) RETURNING id INTO b2;
 INSERT INTO public.shop_member_branches(shop_id,branch_id,user_id,assigned_by)
 VALUES('00000000-0000-0000-0000-000000000001',b2,'10000000-0000-0000-0000-000000000002',auth.uid());
END $setup$;
RESET ROLE;

\ir ../supabase/migrations/20261130160000_branch_aware_checkout.sql
\ir ../supabase/migrations/20261202140000_branch_split_payments.sql

-- Preserve a legacy high-price sale row across the first Multi-Unit precision migration.
-- This value is valid in the pre-existing numeric(14,2) column and must not overflow.
INSERT INTO public.sales(
 id,shop_id,receipt_number,status,subtotal,discount,total,amount_paid
) VALUES (
 '30000000-0000-0000-0000-000000000099',
 '00000000-0000-0000-0000-000000000001',
 'LEGACY-HIGH-PRICE','completed',999999999999.99,0,999999999999.99,999999999999.99
);
INSERT INTO public.sale_items(
 id,sale_id,product_id,product_name_snapshot,quantity,unit_price,unit_cost_snapshot,line_total
) VALUES (
 '40000000-0000-0000-0000-000000000099',
 '30000000-0000-0000-0000-000000000099',
 '20000000-0000-0000-0000-000000000001','Legacy high-price item',
 1,999999999999.99,0,999999999999.99
);

\ir ../supabase/migrations/20261202150000_general_business_multi_unit_checkout.sql
\ir ../supabase/migrations/20261203100000_multi_unit_review_fixes.sql

-- The cashier-scope migration adds a permission predicate after the base sale-id
-- filter. The branch migration must still match and extend that query safely.
DO $sales_reader_migration$
DECLARE v_def text;
BEGIN
 SELECT pg_get_functiondef('public.get_shop_sales(uuid,uuid)'::regprocedure) INTO v_def;
 IF position('s.branch_id IS NOT NULL' in v_def)=0
    OR position('s.created_by=auth.uid()' in v_def)=0
    OR position('public.has_branch_access' in v_def)=0 THEN
   RAISE EXCEPTION 'Branch-aware sales reader did not preserve cashier privacy';
 END IF;
END;
$sales_reader_migration$;

-- Review-fix contract: both sales readers return unit snapshots and receipt costs
-- are not directly readable by ordinary branch members.
DO $multi_unit_review_contract$
BEGIN
 IF position('sale_unit_name' in pg_get_functiondef('public.get_shop_sales(uuid,uuid)'::regprocedure))=0 THEN
   RAISE EXCEPTION 'Shop sales reader is missing package snapshots';
 END IF;
 IF position('sale_unit_name' in pg_get_functiondef('public.get_branch_sales(uuid,uuid,uuid)'::regprocedure))=0 THEN
   RAISE EXCEPTION 'Branch sales reader is missing package snapshots';
 END IF;
 IF has_column_privilege('authenticated','public.branch_stock_receipt_items','purchase_unit_cost','SELECT')
    OR has_column_privilege('authenticated','public.branch_stock_receipt_items','base_unit_cost_snapshot','SELECT') THEN
   RAISE EXCEPTION 'Receipt costs are directly exposed to authenticated branch members';
 END IF;
 IF NOT has_column_privilege('authenticated','public.branch_stock_receipt_items','received_quantity','SELECT') THEN
   RAISE EXCEPTION 'Safe receipt quantity snapshots are not readable';
 END IF;
 IF NOT has_function_privilege('authenticated',
   'public.get_branch_stock_receipt_costs(uuid,uuid,uuid)','EXECUTE') THEN
   RAISE EXCEPTION 'Role-gated receipt cost reader is not executable';
 END IF;
 IF NOT EXISTS(
   SELECT 1 FROM public.sale_items
   WHERE id='40000000-0000-0000-0000-000000000099'
     AND unit_price=999999999999.99
 ) THEN
   RAISE EXCEPTION 'Legacy high-price sale item was not preserved by the precision migration';
 END IF;
 IF (SELECT numeric_precision FROM information_schema.columns
     WHERE table_schema='public' AND table_name='sale_items' AND column_name='unit_price') < 20
    OR (SELECT numeric_scale FROM information_schema.columns
     WHERE table_schema='public' AND table_name='sale_items' AND column_name='unit_price') < 6 THEN
   RAISE EXCEPTION 'Sale unit price precision was narrowed';
 END IF;
END;
$multi_unit_review_contract$;

-- The migration defaults legacy employees to primary branch; remove that assignment
-- so the negative test proves an employee assigned only to BR2 cannot use MAIN.
DELETE FROM public.shop_member_branches
WHERE shop_id='00000000-0000-0000-0000-000000000001'
 AND user_id='10000000-0000-0000-0000-000000000002'
 AND branch_id=(SELECT id FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary);


-- Owner receives and checks out at the primary branch.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $owner_checkout$
DECLARE b1 uuid;b2 uuid;rid uuid;sid uuid;again uuid;qty numeric;aggregate numeric;ledger integer;wrong_branch boolean;visible integer;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT id INTO b2 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND code='BR2';
 rid:=public.receive_branch_stock('00000000-0000-0000-0000-000000000001',b1,
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":5}]'::jsonb,'recv-main-0001','seed stock');
 SELECT sale_id INTO sid FROM public.checkout_sale_in_branch(
 '00000000-0000-0000-0000-000000000001',b1,'11111111-1111-4111-8111-111111111111',
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":3}]'::jsonb,'cash',3000,NULL,3000);
 SELECT sale_id INTO again FROM public.checkout_sale_in_branch(
 '00000000-0000-0000-0000-000000000001',b1,'11111111-1111-4111-8111-111111111111',
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":3}]'::jsonb,'cash',3000,NULL,3000);
 IF sid<>again THEN RAISE EXCEPTION 'Checkout idempotent replay returned a different sale'; END IF;
 SELECT quantity INTO qty FROM public.branch_stock WHERE branch_id=b1 AND product_id='20000000-0000-0000-0000-000000000001';
 SELECT stock_quantity INTO aggregate FROM public.products WHERE id='20000000-0000-0000-0000-000000000001';
 SELECT count(*) INTO ledger FROM public.branch_stock_movements WHERE sale_id=sid AND movement_type='sale_out';
 IF qty<>22 OR aggregate<>22 OR ledger<>1 THEN RAISE EXCEPTION 'Branch checkout stock/ledger mismatch: %, %, %',qty,aggregate,ledger; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sales WHERE id=sid AND branch_id=b1) THEN RAISE EXCEPTION 'Sale branch attribution missing'; END IF;
 SELECT count(*) INTO visible FROM public.get_branch_sales('00000000-0000-0000-0000-000000000001',b1,NULL);
 IF visible<>1 THEN RAISE EXCEPTION 'Selected branch report should return exactly one sale'; END IF;
 SELECT count(*) INTO visible FROM public.get_branch_sales('00000000-0000-0000-0000-000000000001',b2,NULL);
 IF visible<>0 THEN RAISE EXCEPTION 'Secondary branch report leaked a primary-branch sale'; END IF;
 BEGIN
  PERFORM public.checkout_sale_in_branch('00000000-0000-0000-0000-000000000001',b2,
   '11111111-1111-4111-8111-111111111111','[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'cash',1000,NULL,1000);
  RAISE EXCEPTION 'Cross-branch idempotency key reuse unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Cross-branch idempotency key reuse unexpectedly succeeded' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.checkout_sale('00000000-0000-0000-0000-000000000001','11111111-1111-4111-8111-111111111112',
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'cash',1000,NULL,1000);
  RAISE EXCEPTION 'Legacy shop-wide checkout unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Legacy shop-wide checkout unexpectedly succeeded' THEN RAISE; END IF;
 END;
END $owner_checkout$;
RESET ROLE;

-- Cashier can fetch their own sale through the SECURITY DEFINER RPC, but not
-- the owner's sale in the same shop and branch.
-- Keep this privacy-only fixture outside today's daily-close accounting window.
INSERT INTO public.sales(id,shop_id,branch_id,receipt_number,status,subtotal,discount,total,amount_paid,created_by,created_at)
SELECT '30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',b.id,
 'CASHIER-OWN','completed',100,0,100,100,'10000000-0000-0000-0000-000000000004',now()-interval '2 days'
FROM public.branches b
WHERE b.shop_id='00000000-0000-0000-0000-000000000001' AND b.is_primary;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SET ROLE authenticated;
DO $cashier_sales$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM public.get_shop_sales('00000000-0000-0000-0000-000000000001');
 IF n<>1 THEN RAISE EXCEPTION 'Cashier RPC must return only their own sale, got %',n; END IF;
END;
$cashier_sales$;
RESET ROLE;

-- Manager can checkout only at assigned branch; other branch is denied.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $manager_checkout$
DECLARE b1 uuid;b2 uuid;sid uuid;qty numeric;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT id INTO b2 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND code='BR2';
 BEGIN
  PERFORM * FROM public.get_branch_sales('00000000-0000-0000-0000-000000000001',b1,NULL);
  RAISE EXCEPTION 'Manager read an unassigned branch sales report';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM public.receive_branch_stock('00000000-0000-0000-0000-000000000001',b2,
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":6}]'::jsonb,'recv-branch2-01','branch stock');
 SELECT sale_id INTO sid FROM public.checkout_sale_in_branch(
 '00000000-0000-0000-0000-000000000001',b2,'22222222-2222-4222-8222-222222222222',
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":2}]'::jsonb,'cash',2000,NULL,2000);
 BEGIN
  PERFORM public.checkout_sale_in_branch('00000000-0000-0000-0000-000000000001',b1,
   '33333333-3333-4333-8333-333333333333','[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'cash',1000,NULL,1000);
  RAISE EXCEPTION 'Unassigned manager branch checkout unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF NOT EXISTS(SELECT 1 FROM public.sales WHERE id=sid AND branch_id=b2) THEN RAISE EXCEPTION 'Manager sale not assigned to branch'; END IF;
END $manager_checkout$;
RESET ROLE;

-- Pharmacy is denied the generic checkout function.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $pharmacy_checkout$
DECLARE b uuid;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 BEGIN
  PERFORM public.checkout_sale_in_branch('00000000-0000-0000-0000-000000000002',b,
   '44444444-4444-4444-8444-444444444444','[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":1}]'::jsonb,'cash',1500,NULL,1500);
  RAISE EXCEPTION 'Pharmacy generic checkout unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Pharmacy generic checkout unexpectedly succeeded' THEN RAISE; END IF;
 END;
END $pharmacy_checkout$;
RESET ROLE;
\if :RUN_MULTI_UNIT_CHECKOUT
-- General Business package checkout: prices come from configured units; stock/cost stay in base units.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $multi_unit_checkout$
DECLARE
  b uuid;
  soda_unit uuid;
  sofa_unit uuid;
  rid uuid;
  sid uuid;
  base_sale_id uuid;
  replay uuid;
  soda_branch numeric;
  sofa_branch numeric;
  soda_aggregate numeric;
  sofa_aggregate numeric;
  soda_cost numeric;
  sofa_cost numeric;
  line_count integer;
  sale_profit numeric;
  payment_total numeric;
BEGIN
  SELECT id INTO b FROM public.branches
  WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;

  soda_unit:=public.save_product_unit_option(
    '00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000003','crate',24,20000,NULL,true
  );
  sofa_unit:=public.save_product_unit_option(
    '00000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000004','box',40,65000,NULL,true
  );
  rid:=public.receive_branch_stock_in_unit(
    '00000000-0000-0000-0000-000000000001',b,
    jsonb_build_array(
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000003','unit_option_id',soda_unit,'quantity',2,'unit_cost',12000),
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000004','unit_option_id',sofa_unit,'quantity',2,'unit_cost',40000)
    ),
    'checkout-unit-receive-0001','multi-unit checkout stock'
  );

  SELECT sale_id INTO sid FROM public.checkout_sale_multi_unit_with_payment_splits(
    '00000000-0000-0000-0000-000000000001',b,'55555555-5555-4555-8555-555555555555',
    jsonb_build_array(
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000003','quantity',1,'unit_option_id',soda_unit),
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000004','quantity',1,'unit_option_id',sofa_unit)
    ),
    '[{"method":"cash","amount":85000}]'::jsonb,NULL,85000
  );
  SELECT sale_id INTO replay FROM public.checkout_sale_multi_unit_with_payment_splits(
    '00000000-0000-0000-0000-000000000001',b,'55555555-5555-4555-8555-555555555555',
    jsonb_build_array(
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000003','quantity',1,'unit_option_id',soda_unit),
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000004','quantity',1,'unit_option_id',sofa_unit)
    ),
    '[{"method":"cash","amount":85000}]'::jsonb,NULL,85000
  );
  IF sid<>replay THEN RAISE EXCEPTION 'Multi-unit split checkout replay returned a different sale'; END IF;

  SELECT quantity INTO soda_branch FROM public.branch_stock
   WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000003';
  SELECT quantity INTO sofa_branch FROM public.branch_stock
   WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000004';
  SELECT stock_quantity,cost_price INTO soda_aggregate,soda_cost FROM public.products
   WHERE id='20000000-0000-0000-0000-000000000003';
  SELECT stock_quantity,cost_price INTO sofa_aggregate,sofa_cost FROM public.products
   WHERE id='20000000-0000-0000-0000-000000000004';
  IF soda_branch<>72 OR soda_aggregate<>72 OR sofa_branch<>40 OR sofa_aggregate<>40 THEN
    RAISE EXCEPTION 'Checkout did not deduct exact base units: soda branch/aggregate %, %; PIN SOFA %, %',
      soda_branch,soda_aggregate,sofa_branch,sofa_aggregate;
  END IF;
  IF soda_cost<>500 OR sofa_cost<>1000 THEN
    RAISE EXCEPTION 'Base unit costs changed unexpectedly after checkout';
  END IF;

  SELECT count(*) INTO line_count FROM public.sale_items WHERE sale_id=sid;
  IF line_count<>2 THEN RAISE EXCEPTION 'Expected two sale lines'; END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.sale_items
    WHERE sale_id=sid AND product_id='20000000-0000-0000-0000-000000000003'
      AND quantity=24 AND sale_unit_name='crate' AND sale_unit_quantity=1
      AND unit_conversion_factor=24 AND sale_unit_price=20000
      AND unit_cost_snapshot=500 AND line_total=20000
  ) THEN RAISE EXCEPTION 'Soda sale line snapshots or cost are incorrect'; END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.sale_items
    WHERE sale_id=sid AND product_id='20000000-0000-0000-0000-000000000004'
      AND quantity=40 AND sale_unit_name='box' AND sale_unit_quantity=1
      AND unit_conversion_factor=40 AND sale_unit_price=65000
      AND unit_cost_snapshot=1000 AND line_total=65000
  ) THEN RAISE EXCEPTION 'PIN SOFA sale line snapshots or cost are incorrect'; END IF;
  SELECT round(sum(line_total-quantity*unit_cost_snapshot),2) INTO sale_profit
    FROM public.sale_items WHERE sale_id=sid;
  IF sale_profit<>33000 THEN RAISE EXCEPTION 'Multi-unit gross profit wrong: %',sale_profit; END IF;
  IF NOT EXISTS(
    SELECT 1
    FROM public.get_shop_sales('00000000-0000-0000-0000-000000000001',sid) AS sales(row)
    CROSS JOIN LATERAL jsonb_array_elements(sales.row->'sale_items') AS item(line)
    WHERE item.line->>'sale_unit_name'='crate'
      AND (item.line->>'sale_unit_quantity')::numeric=1
      AND (item.line->>'unit_conversion_factor')::numeric=24
      AND (item.line->>'sale_unit_price')::numeric=20000
  ) THEN RAISE EXCEPTION 'Sales reader did not return the sold package snapshot'; END IF;

  SELECT sale_id INTO base_sale_id FROM public.checkout_sale_multi_unit_in_branch(
    '00000000-0000-0000-0000-000000000001',b,'77777777-7777-4777-8777-777777777777',
    jsonb_build_array(jsonb_build_object(
      'product_id','20000000-0000-0000-0000-000000000003',
      'quantity',1,'unit_option_id',NULL
    )),
    'cash',1000,NULL,1000
  );
  IF NOT EXISTS(
    SELECT 1 FROM public.sale_items
    WHERE sale_id=base_sale_id AND quantity=1 AND sale_unit_name='bottle'
      AND sale_unit_quantity=1 AND unit_conversion_factor=1
      AND sale_unit_price=1000 AND unit_cost_snapshot=500 AND line_total=1000
  ) THEN RAISE EXCEPTION 'Base-unit checkout snapshot or pricing is incorrect'; END IF;
  SELECT quantity INTO soda_branch FROM public.branch_stock
   WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000003';
  SELECT stock_quantity INTO soda_aggregate FROM public.products
   WHERE id='20000000-0000-0000-0000-000000000003';
  IF soda_branch<>71 OR soda_aggregate<>71 THEN
    RAISE EXCEPTION 'Base-unit checkout did not decrement one bottle: %, %',soda_branch,soda_aggregate;
  END IF;

  SELECT sum(amount) INTO payment_total FROM public.payments WHERE sale_id=sid;
  IF payment_total<>85000 THEN RAISE EXCEPTION 'Split payment total mismatch: %',payment_total; END IF;
  IF (SELECT count(*) FROM public.branch_stock_movements WHERE sale_id=sid AND movement_type='sale_out')<>2 THEN
    RAISE EXCEPTION 'Expected one base-unit branch movement per sold product';
  END IF;

  -- Package quantities must be whole numbers; invalid quantities fail before any stock mutation.
  BEGIN
    PERFORM public.checkout_sale_multi_unit_in_branch(
      '00000000-0000-0000-0000-000000000001',b,'66666666-6666-4666-8666-666666666666',
      jsonb_build_array(jsonb_build_object('product_id','20000000-0000-0000-0000-000000000003','quantity',1.5,'unit_option_id',soda_unit)),
      'cash',30000,NULL,30000
    );
    RAISE EXCEPTION 'Fractional package quantity unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='Fractional package quantity unexpectedly succeeded' THEN RAISE; END IF;
  END;
END
$multi_unit_checkout$;
RESET ROLE;
\endif

SELECT 'Branch-aware checkout, branch stock decrement, aggregate balance, idempotency, branch RLS and Pharmacy block passed.' AS result;
