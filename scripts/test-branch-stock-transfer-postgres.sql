\set ON_ERROR_STOP on
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
CREATE TABLE public.shops(id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES auth.users(id), name text NOT NULL);
CREATE TABLE public.shop_members(shop_id uuid NOT NULL REFERENCES public.shops(id), user_id uuid NOT NULL REFERENCES auth.users(id), role text NOT NULL, PRIMARY KEY(shop_id,user_id));
CREATE TABLE public.shop_member_permissions(shop_id uuid NOT NULL,user_id uuid NOT NULL,permission text NOT NULL,PRIMARY KEY(shop_id,user_id,permission));
CREATE TABLE public.products(id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL,active boolean NOT NULL DEFAULT true,stock_quantity numeric(14,3) NOT NULL DEFAULT 0,reorder_level numeric(14,3) NOT NULL DEFAULT 0,UNIQUE(shop_id,id));
CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid() AND role=ANY(p_roles));
$$;
CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.shop_member_permissions WHERE shop_id=p_shop_id AND user_id=auth.uid() AND permission=p_permission)
 AND public.has_shop_role(p_shop_id,ARRAY['manager']::text[]);
$$;
INSERT INTO auth.users(id) VALUES
 ('10000000-0000-0000-0000-000000000001'),
 ('10000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000003');
INSERT INTO public.shops(id,owner_id,name) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Tenant A'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','Tenant B');
INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','manager'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','owner');
-- Seed an owner-approved manager permission as the disposable database fixture.
INSERT INTO public.shop_member_permissions(shop_id,user_id,permission)
VALUES('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','stock.manage');
INSERT INTO public.products(id,shop_id,name,active,stock_quantity,reorder_level) VALUES
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Product A',true,25,5),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','Product B',true,9,2);
GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_shop_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_permission(uuid,text) TO authenticated;
GRANT SELECT ON public.shops,public.shop_members,public.products,auth.users TO authenticated;
\ir ../supabase/migrations/20261130100000_branch_schema_foundation.sql
\ir ../supabase/migrations/20261130120000_branch_inventory_foundation.sql
\ir ../supabase/migrations/20261130140000_branch_stock_transfers.sql

-- Owner creates a transfer. All balances and two audit movements commit together.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $$
DECLARE b1 uuid;b2 uuid;tid uuid;qty1 numeric;qty2 numeric;movements integer;items integer;replay uuid;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 INSERT INTO public.branches(shop_id,name,code,is_primary) VALUES
 ('00000000-0000-0000-0000-000000000001','Branch Two','BR2',false) RETURNING id INTO b2;
 INSERT INTO public.shop_member_branches(shop_id,branch_id,user_id,assigned_by)
 VALUES ('00000000-0000-0000-0000-000000000001',b2,auth.uid(),auth.uid()),
        ('00000000-0000-0000-0000-000000000001',b1,'10000000-0000-0000-0000-000000000002',auth.uid()),
        ('00000000-0000-0000-0000-000000000001',b2,'10000000-0000-0000-0000-000000000002',auth.uid());
 tid:=public.transfer_branch_stock('00000000-0000-0000-0000-000000000001',b1,b2,
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":7}]'::jsonb,
 'test-transfer-0001','initial test');
 replay:=public.transfer_branch_stock('00000000-0000-0000-0000-000000000001',b1,b2,
 '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":7}]'::jsonb,
 'test-transfer-0001','initial test');
 IF replay<>tid THEN RAISE EXCEPTION 'Idempotent replay returned a different transfer'; END IF;
 SELECT quantity INTO qty1 FROM public.branch_stock WHERE branch_id=b1 AND product_id='20000000-0000-0000-0000-000000000001';
 SELECT quantity INTO qty2 FROM public.branch_stock WHERE branch_id=b2 AND product_id='20000000-0000-0000-0000-000000000001';
 SELECT count(*) INTO movements FROM public.branch_stock_movements WHERE transfer_id=tid;
 SELECT count(*) INTO items FROM public.branch_stock_transfer_items WHERE transfer_id=tid;
 IF qty1<>18 OR qty2<>7 OR movements<>2 OR items<>1 THEN
   RAISE EXCEPTION 'Transfer balances or ledger incorrect: source %, dest %, movements %, items %',qty1,qty2,movements,items;
 END IF;
 BEGIN
  PERFORM public.transfer_branch_stock('00000000-0000-0000-0000-000000000001',b1,b2,
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":999}]'::jsonb,
   'test-transfer-0002','insufficient');
  RAISE EXCEPTION 'Insufficient stock transfer unexpectedly succeeded';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 SELECT quantity INTO qty1 FROM public.branch_stock WHERE branch_id=b1 AND product_id='20000000-0000-0000-0000-000000000001';
 IF qty1<>18 THEN RAISE EXCEPTION 'Failed transfer changed source stock'; END IF;
END $$;
RESET ROLE;

-- A manager with stock.manage must still be assigned to both branches.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE b1 uuid;b2 uuid;
BEGIN
 SELECT id INTO b1 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT id INTO b2 FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND code='BR2';
 PERFORM public.transfer_branch_stock('00000000-0000-0000-0000-000000000001',b2,b1,
  '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":2}]'::jsonb,
  'manager-transfer-0001','manager authorized');
END $$;
RESET ROLE;

-- Tenant B cannot initiate transfers against Tenant A. Resolve branch IDs
-- before switching to Tenant B so the denial tests the RPC, not RLS-hidden lookups.
SELECT set_config('test.branch_a', (SELECT id::text FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary), false);
SELECT set_config('test.branch_b', (SELECT id::text FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND code='BR2'), false);
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $cross_tenant$
BEGIN
 BEGIN
  PERFORM public.transfer_branch_stock('00000000-0000-0000-0000-000000000001',
   current_setting('test.branch_a')::uuid,
   current_setting('test.branch_b')::uuid,
   '[{"product_id":"20000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
   'cross-tenant-0001','forbidden');
  RAISE EXCEPTION 'Cross-tenant transfer unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $cross_tenant$;
RESET ROLE;
SELECT 'Atomic branch transfer, idempotency, audit ledger, manager permission and tenant isolation passed.' AS result;
