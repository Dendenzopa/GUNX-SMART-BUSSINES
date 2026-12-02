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
CREATE TABLE public.shops(id uuid PRIMARY KEY,owner_id uuid NOT NULL REFERENCES auth.users(id),name text NOT NULL);
CREATE TABLE public.shop_members(shop_id uuid NOT NULL REFERENCES public.shops(id),user_id uuid NOT NULL REFERENCES auth.users(id),role text NOT NULL,PRIMARY KEY(shop_id,user_id));
CREATE TABLE public.shop_member_permissions(shop_id uuid NOT NULL,user_id uuid NOT NULL,permission text NOT NULL,PRIMARY KEY(shop_id,user_id,permission));
CREATE TABLE public.products(id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL,active boolean NOT NULL DEFAULT true,stock_quantity numeric(14,3) NOT NULL DEFAULT 0,reorder_level numeric(14,3) NOT NULL DEFAULT 0,UNIQUE(shop_id,id));
CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid() AND role=ANY(p_roles)); $$;
CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_member_permissions WHERE shop_id=p_shop_id AND user_id=auth.uid() AND permission=p_permission) AND public.has_shop_role(p_shop_id,ARRAY['manager']::text[]); $$;
INSERT INTO auth.users(id) VALUES
 ('10000000-0000-0000-0000-000000000001'),
 ('10000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000003');
INSERT INTO public.shops(id,owner_id,name) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Tenant A'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','Tenant B');
INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','stockkeeper'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','owner');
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

-- The controls migration is timestamped after receiving, branch checkout and Pharmacy.
-- Model the three nullable ledger reference columns those separately-tested migrations add.
ALTER TABLE public.branch_stock_movements
 ALTER COLUMN transfer_id DROP NOT NULL,
 ADD COLUMN receipt_id uuid,
 ADD COLUMN sale_id uuid,
 ADD COLUMN pharmacy_receipt_id uuid;

\ir ../supabase/migrations/20261202010000_branch_stock_audit_and_alerts.sql

-- Owner assigns a stockkeeper to the primary branch.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $assign$
DECLARE b uuid;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 INSERT INTO public.shop_member_branches(shop_id,branch_id,user_id,assigned_by)
 VALUES('00000000-0000-0000-0000-000000000001',b,'10000000-0000-0000-0000-000000000002',auth.uid());
END $assign$;
RESET ROLE;

-- Stockkeeper can count and damage stock only in the assigned branch.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $adjust$
DECLARE b uuid; result record; replay record; qty numeric; aggregate numeric; movement_count int; alert_count int;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT * INTO result FROM public.adjust_branch_stock(
  '00000000-0000-0000-0000-000000000001',b,'20000000-0000-0000-0000-000000000001',
  'damage',2,'Damaged during count','30000000-0000-0000-0000-000000000001');
 SELECT * INTO replay FROM public.adjust_branch_stock(
  '00000000-0000-0000-0000-000000000001',b,'20000000-0000-0000-0000-000000000001',
  'damage',2,'Damaged during count','30000000-0000-0000-0000-000000000001');
 SELECT quantity INTO qty FROM public.branch_stock WHERE shop_id='00000000-0000-0000-0000-000000000001' AND branch_id=b AND product_id='20000000-0000-0000-0000-000000000001';
 SELECT stock_quantity INTO aggregate FROM public.products WHERE id='20000000-0000-0000-0000-000000000001';
 SELECT count(*) INTO movement_count FROM public.branch_stock_movements WHERE adjustment_id=result.adjustment_id;
 IF result.adjustment_id<>replay.adjustment_id OR qty<>23 OR aggregate<>23 OR movement_count<>1 THEN
  RAISE EXCEPTION 'Adjustment/idempotency/ledger failed: %, %, %, %',result.adjustment_id,replay.adjustment_id,qty,movement_count;
 END IF;
 -- An exact physical count is audited even when no balance change is required.
 PERFORM public.adjust_branch_stock('00000000-0000-0000-0000-000000000001',b,
  '20000000-0000-0000-0000-000000000001','count',23,'Verified physical count',
  '30000000-0000-0000-0000-000000000002');
 SELECT count(*) INTO movement_count FROM public.branch_stock_movements WHERE product_id='20000000-0000-0000-0000-000000000001';
 IF movement_count<>1 THEN RAISE EXCEPTION 'Zero-delta count should not create an invalid movement row'; END IF;
 -- Move stock below threshold; both the Boss and assigned stockkeeper receive an alert.
 PERFORM public.adjust_branch_stock('00000000-0000-0000-0000-000000000001',b,
  '20000000-0000-0000-0000-000000000001','damage',19,'Stock damaged and removed',
  '30000000-0000-0000-0000-000000000003');
 SELECT count(*) INTO alert_count FROM public.get_my_branch_stock_alerts('00000000-0000-0000-0000-000000000001',b);
 IF alert_count<>1 THEN RAISE EXCEPTION 'Assigned stockkeeper should receive one low-stock alert, got %',alert_count; END IF;
END $adjust$;
RESET ROLE;

-- Boss receives the same event and can change the branch threshold.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $owner$
DECLARE b uuid; n int; resolved_count int;
BEGIN
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 SELECT count(*) INTO n FROM public.get_my_branch_stock_alerts('00000000-0000-0000-0000-000000000001',b);
 IF n<>1 THEN RAISE EXCEPTION 'Owner should receive low-stock alert, got %',n; END IF;
 PERFORM public.mark_branch_stock_alert_read((SELECT alert_id FROM public.get_my_branch_stock_alerts('00000000-0000-0000-0000-000000000001',b) LIMIT 1));
 PERFORM public.set_branch_stock_reorder_level('00000000-0000-0000-0000-000000000001',b,
  '20000000-0000-0000-0000-000000000001',0);
 SELECT count(*) INTO resolved_count FROM public.get_my_branch_stock_alerts('00000000-0000-0000-0000-000000000001',b) WHERE status='resolved';
 IF resolved_count<>1 THEN RAISE EXCEPTION 'Disabling threshold should resolve the active alert'; END IF;
END $owner$;
RESET ROLE;

-- A different tenant cannot read or change Tenant A stock.
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $isolation$
DECLARE b uuid; v_sqlstate text;
BEGIN
 -- RLS intentionally hides Tenant A's branch from Tenant B, so b is NULL.
 -- The RPC must reject the attempt without revealing or modifying Tenant A data.
 SELECT id INTO b FROM public.branches WHERE shop_id='00000000-0000-0000-0000-000000000001' AND is_primary;
 BEGIN
  PERFORM public.adjust_branch_stock('00000000-0000-0000-0000-000000000001',b,
   '20000000-0000-0000-0000-000000000001','correction',1,'Cross tenant attempt',
   '30000000-0000-0000-0000-000000000004');
  RAISE EXCEPTION 'Cross-tenant adjustment unexpectedly succeeded';
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
  IF v_sqlstate NOT IN ('42501','22023') THEN RAISE; END IF;
 END;
END $isolation$;
RESET ROLE;
SELECT 'Branch stock audit, idempotency, movement ledger, low-stock alert routing, resolution and tenant isolation passed.' AS result;
