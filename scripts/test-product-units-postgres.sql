-- Isolated PostgreSQL integration test for general product units.
\set ON_ERROR_STOP on
DO $roles$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $roles$;
DO $roles$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $roles$;
CREATE SCHEMA auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
CREATE TABLE public.shops(id uuid PRIMARY KEY);
CREATE TABLE public.products(
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  name text NOT NULL,
  unit text NOT NULL DEFAULT 'piece',
  cost_price numeric(14,2) NOT NULL DEFAULT 0,
  selling_price numeric(14,2) NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.shop_members(shop_id uuid NOT NULL, user_id uuid NOT NULL, role text NOT NULL, PRIMARY KEY(shop_id,user_id));
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.shop_members sm WHERE sm.shop_id=p_shop_id AND sm.user_id=auth.uid() AND sm.role=ANY(p_roles));
$$;
CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p_permission='products.manage' AND EXISTS(SELECT 1 FROM public.shop_members sm WHERE sm.shop_id=p_shop_id AND sm.user_id=auth.uid() AND sm.role='manager');
$$;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
CREATE POLICY products_test_tenant_select ON public.products FOR SELECT TO authenticated
USING (public.has_shop_role(shop_id, ARRAY['owner','manager','cashier']::text[]));
GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_permission(uuid,text) TO authenticated;
GRANT SELECT ON public.products TO authenticated;
INSERT INTO public.shops(id) VALUES
 ('00000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000002');
INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','manager'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','cashier'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','owner');
INSERT INTO public.products(id,shop_id,name,unit,cost_price,selling_price) VALUES
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Soda','chupa',583.33,700),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','Maji','piece',300,500);

\ir ../supabase/migrations/20261203093000_general_product_units.sql
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_units TO authenticated;

DO $assert$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.product_units WHERE product_id='20000000-0000-0000-0000-000000000001' AND is_base;
  IF n<>1 THEN RAISE EXCEPTION 'Existing product must receive exactly one base-unit row, got %',n; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.product_units WHERE product_id='20000000-0000-0000-0000-000000000001' AND unit_name='chupa' AND conversion_factor=1 AND purchase_price=583.33 AND selling_price=700) THEN
    RAISE EXCEPTION 'Base unit did not preserve existing purchase and selling prices';
  END IF;
END
$assert$;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
INSERT INTO public.product_units(shop_id,product_id,unit_name,conversion_factor,purchase_price,selling_price,is_base)
VALUES('00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','kreti',24,14000,16000,false);
DO $owner$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.product_units WHERE unit_name='kreti' AND conversion_factor=24) THEN
    RAISE EXCEPTION 'Owner could not create crate unit';
  END IF;
END
$owner$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
INSERT INTO public.product_units(shop_id,product_id,unit_name,conversion_factor,purchase_price,selling_price,is_base)
VALUES('00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','dozen',12,7000,9000,false);
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SET ROLE authenticated;
DO $cashier$
BEGIN
  BEGIN
    INSERT INTO public.product_units(shop_id,product_id,unit_name,conversion_factor,purchase_price,selling_price,is_base)
    VALUES('00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','carton',24,14000,16000,false);
    RAISE EXCEPTION 'Cashier unexpectedly modified product units';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$cashier$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $tenant$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.product_units;
  IF n<>1 THEN RAISE EXCEPTION 'Tenant B should only read its own product unit, got % rows',n; END IF;
END
$tenant$;
RESET ROLE;

SELECT 'General product unit schema, backfill, price and tenant RLS checks passed.' AS result;
