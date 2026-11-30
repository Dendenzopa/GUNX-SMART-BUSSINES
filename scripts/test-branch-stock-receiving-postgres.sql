\set ON_ERROR_STOP on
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
CREATE TABLE public.products(id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL,active boolean NOT NULL DEFAULT true,stock_quantity numeric(14,3) NOT NULL DEFAULT 0,reorder_level numeric(14,3) NOT NULL DEFAULT 0,UNIQUE(shop_id,id));
CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid() AND role=ANY(p_roles)); $$;
CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_member_permissions WHERE shop_id=p_shop_id AND user_id=auth.uid() AND permission=p_permission) AND public.has_shop_role(p_shop_id,ARRAY['manager']::text[]); $$;
INSERT INTO auth.users(id) VALUES('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002'),('10000000-0000-0000-0000-000000000003');
INSERT INTO public.shops(id,owner_id,name,business_mode) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','General','general_business'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','Pharmacy','pharmacy');
INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','manager'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','owner');
INSERT INTO public.shop_member_permissions(shop_id,user_id,permission) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','stock.manage');
INSERT INTO public.products(id,shop_id,name,active,stock_quantity,reorder_level) VALUES
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','General product',true,10,2),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','Medicine',true,0,1);
GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_shop_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_permission(uuid,text) TO authenticated;
GRANT SELECT ON public.shops,public.shop_members,public.products,auth.users TO authenticated;
\ir ../supabase/migrations/20261130100000_branch_schema_foundation.sql
\ir ../supabase/migrations/20261130120000_branch_inventory_foundation.sql
\ir ../supabase/migrations/20261130140000_branch_stock_transfers.sql
\ir ../supabase/migrations/20261130150000_branch_stock_receiving.sql

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $receive$
DECLARE b uuid;rid uuid;again uuid;qty numeric;aggregate numeric;legacy_qty numeric;movements int;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 rid:=public.receive_branch_stock('00000000-0000-0000-0000-000000000001',b,
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":4}]'::jsonb,'receive-key-0001','delivery');
 again:=public.receive_branch_stock('00000000-0000-0000-0000-000000000001',b,
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":4}]'::jsonb,'receive-key-0001','delivery');
 IF rid<>again THEN RAISE EXCEPTION 'Receiving replay did not return same receipt'; END IF;
 SELECT quantity INTO qty FROM public.branch_stock WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000001';
 SELECT stock_quantity INTO aggregate FROM public.products WHERE id='20000000-0000-0000-0000-000000000001';
 SELECT count(*) INTO movements FROM public.branch_stock_movements WHERE receipt_id=rid;
 IF qty<>14 OR aggregate<>14 OR movements<>1 THEN RAISE EXCEPTION 'Branch/aggregate/ledger incorrect: %, %, %',qty,aggregate,movements; END IF;
 BEGIN
  PERFORM public.receive_branch_stock('00000000-0000-0000-0000-000000000001',b,
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":3}]'::jsonb,'receive-key-0001','changed');
  RAISE EXCEPTION 'Changed payload reused idempotency key';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Changed payload reused idempotency key' THEN RAISE; END IF;
 END;
 legacy_qty:=public.receive_stock('00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',2,'legacy compatibility');
 SELECT quantity INTO qty FROM public.branch_stock WHERE branch_id=b AND product_id='20000000-0000-0000-0000-000000000001';
 SELECT stock_quantity INTO aggregate FROM public.products WHERE id='20000000-0000-0000-0000-000000000001';
 SELECT count(*) INTO movements FROM public.branch_stock_movements WHERE product_id='20000000-0000-0000-0000-000000000001';
 IF legacy_qty<>16 OR qty<>16 OR aggregate<>16 OR movements<>2 THEN
   RAISE EXCEPTION 'Legacy adapter did not route to primary branch: %, %, %, %',legacy_qty,qty,aggregate,movements;
 END IF;
END $receive$;
RESET ROLE;

-- Pharmacy cannot use the generic receiving route.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $pharmacy$
DECLARE b uuid;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 BEGIN
  PERFORM public.receive_branch_stock('00000000-0000-0000-0000-000000000002',b,
   '[{"product_id":"20000000-0000-0000-0000-000000000002","quantity":2}]'::jsonb,'pharmacy-recv-01','no batch');
  RAISE EXCEPTION 'Pharmacy generic receiving unexpectedly accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='Pharmacy generic receiving unexpectedly accepted' THEN RAISE; END IF;
 END;
END $pharmacy$;
RESET ROLE;
SELECT 'Branch receiving, aggregate compatibility, idempotency, immutable ledger, legacy endpoint block and Pharmacy guard passed.' AS result;
