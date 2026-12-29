-- Disposable PostgreSQL test for the tenant-safe branch schema foundation.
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
CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_shop_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT SELECT ON public.shops,public.shop_members,auth.users TO authenticated;

\ir ../supabase/migrations/20261130100000_branch_schema_foundation.sql

-- Tenant A owner sees only Tenant A branches and has branch access.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $$
DECLARE n integer; b uuid;
BEGIN
 SELECT count(*) INTO n FROM public.branches;
 IF n<>1 THEN RAISE EXCEPTION 'Tenant A owner should see exactly one branch, got %',n; END IF;
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001';
 IF NOT public.has_branch_access('00000000-0000-0000-0000-000000000001',b) THEN RAISE EXCEPTION 'Owner should access own primary branch'; END IF;
 IF public.has_branch_access('00000000-0000-0000-0000-000000000002',(SELECT id FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000002')) THEN
   RAISE EXCEPTION 'Tenant A owner crossed into Tenant B branch';
 END IF;
 INSERT INTO public.branches(shop_id,name,code,is_primary) VALUES
 ('00000000-0000-0000-0000-000000000001','Store West','WEST',false);
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND code='WEST';
 INSERT INTO public.shop_member_branches(shop_id,branch_id,user_id,assigned_by)
 VALUES('00000000-0000-0000-0000-000000000001',b,'10000000-0000-0000-0000-000000000002',auth.uid());
END $$;
RESET ROLE;

-- Assigned manager receives access only to the explicitly assigned branch.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE n integer; b uuid;
BEGIN
 SELECT count(*) INTO n FROM public.branches;
 IF n<>2 THEN RAISE EXCEPTION 'Tenant A manager should see branch directory for own tenant'; END IF;
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND code='WEST';
 IF NOT public.has_branch_access('00000000-0000-0000-0000-000000000001',b) THEN RAISE EXCEPTION 'Assigned manager lacks branch access'; END IF;
 IF public.has_branch_access('00000000-0000-0000-0000-000000000001',(SELECT id FROM public.branches WHERE code='MAIN')) THEN
   RAISE EXCEPTION 'Manager unexpectedly received unassigned primary branch access';
 END IF;
END $$;
RESET ROLE;

-- Tenant B owner cannot see or access Tenant A branches.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM public.branches;
 IF n<>1 THEN RAISE EXCEPTION 'Tenant B owner crossed tenant boundary, saw % branches',n; END IF;
END $$;
RESET ROLE;

SELECT 'Tenant-safe branch foundation RLS and assignment tests passed.' AS result;
