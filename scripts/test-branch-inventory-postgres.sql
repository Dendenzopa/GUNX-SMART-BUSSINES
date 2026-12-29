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
CREATE TABLE public.products(id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL,stock_quantity numeric(14,3) NOT NULL DEFAULT 0,reorder_level numeric(14,3) NOT NULL DEFAULT 0,UNIQUE(shop_id,id));
CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid() AND role=ANY(p_roles));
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
INSERT INTO public.products(id,shop_id,name,stock_quantity,reorder_level) VALUES
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Tenant A Product',25,5),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','Tenant B Product',9,2);

GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_shop_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT SELECT ON public.shops,public.shop_members,public.products,auth.users TO authenticated;

\ir ../supabase/migrations/20261130100000_branch_schema_foundation.sql
\ir ../supabase/migrations/20261130120000_branch_inventory_foundation.sql

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $$
DECLARE v_branch uuid; v_qty numeric; v_count integer;
BEGIN
 SELECT id INTO v_branch FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT count(*) INTO v_count FROM public.branch_stock WHERE shop_id='00000000-0000-0000-0000-000000000001';
 IF v_count<>1 THEN RAISE EXCEPTION 'Expected one backfilled branch stock row, got %',v_count; END IF;
 SELECT quantity INTO v_qty FROM public.get_branch_stock('00000000-0000-0000-0000-000000000001',v_branch)
 WHERE product_id='20000000-0000-0000-0000-000000000001';
 IF v_qty<>25 THEN RAISE EXCEPTION 'Legacy stock balance was not preserved, got %',v_qty; END IF;
 IF EXISTS(SELECT 1 FROM public.branch_stock WHERE shop_id='00000000-0000-0000-0000-000000000002') THEN
   RAISE EXCEPTION 'Tenant A can see Tenant B stock';
 END IF;
 BEGIN
   INSERT INTO public.branch_stock(shop_id,branch_id,product_id,quantity)
   VALUES('00000000-0000-0000-0000-000000000001',v_branch,'20000000-0000-0000-0000-000000000001',999);
   RAISE EXCEPTION 'Authenticated user unexpectedly wrote stock directly';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE v_branch uuid;
BEGIN
 SELECT id INTO v_branch FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 BEGIN
   PERFORM * FROM public.get_branch_stock('00000000-0000-0000-0000-000000000001',v_branch);
   RAISE EXCEPTION 'Unassigned manager unexpectedly accessed primary branch stock';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'Not permitted to view stock for this branch' THEN RAISE; END IF;
 END;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $$
DECLARE v_branch uuid; v_count integer;
BEGIN
 SELECT id INTO v_branch FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002' AND is_primary;
 SELECT count(*) INTO v_count FROM public.get_branch_stock('00000000-0000-0000-0000-000000000002',v_branch);
 IF v_count<>1 THEN RAISE EXCEPTION 'Tenant B cannot read own stock'; END IF;
 BEGIN
   PERFORM * FROM public.get_branch_stock('00000000-0000-0000-0000-000000000001',
     (SELECT id FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary));
   RAISE EXCEPTION 'Tenant B accessed Tenant A stock';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'Not permitted to view stock for this branch' THEN RAISE; END IF;
 END;
END $$;
RESET ROLE;

SELECT 'Branch stock backfill, tenant isolation, branch authorization and direct-write denial passed.' AS result;
