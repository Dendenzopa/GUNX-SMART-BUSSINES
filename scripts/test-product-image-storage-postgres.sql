 \set ON_ERROR_STOP on

DO $roles$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $roles$;
DO $roles$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $roles$;

CREATE SCHEMA auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.products (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL,
  name text NOT NULL,
  sku text,
  unit text NOT NULL DEFAULT 'piece',
  cost_price numeric NOT NULL DEFAULT 0,
  selling_price numeric NOT NULL DEFAULT 0,
  stock_quantity numeric NOT NULL DEFAULT 0,
  reorder_level numeric NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.shop_members (
  shop_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  PRIMARY KEY(shop_id,user_id)
);
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=public,pg_temp
AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members sm WHERE sm.shop_id=p_shop_id AND sm.user_id=auth.uid() AND sm.role=ANY(p_roles)) $$;
CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=public,pg_temp
AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members sm WHERE sm.shop_id=p_shop_id AND sm.user_id=auth.uid() AND sm.role='manager') AND p_permission='products.manage' $$;

CREATE SCHEMA storage;
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL,
  name text NOT NULL
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION storage.foldername(p_name text)
RETURNS text[] LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN cardinality(parts)>1 THEN parts[1:cardinality(parts)-1] ELSE ARRAY[]::text[] END
  FROM (SELECT string_to_array(p_name,'/') AS parts) source
$$;

GRANT USAGE ON SCHEMA public,auth,storage TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_permission(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO authenticated;
GRANT SELECT ON public.shop_members TO authenticated;
GRANT SELECT,INSERT,UPDATE ON storage.objects TO authenticated;

\ir ../supabase/migrations/20261202103000_product_image_storage_upsert.sql

DO $assert$
DECLARE n integer;
DECLARE result_columns text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='image_url') THEN
    RAISE EXCEPTION 'image_url column was not created';
  END IF;
  SELECT pg_get_function_result('public.get_shop_products(uuid)'::regprocedure) INTO result_columns;
  IF result_columns NOT LIKE '%image_url text%' THEN RAISE EXCEPTION 'product RPC does not return image_url: %',result_columns; END IF;
  SELECT count(*) INTO n FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND policyname IN ('business_assets_product_images_select','business_assets_product_images_insert','business_assets_product_images_update');
  IF n<>3 THEN RAISE EXCEPTION 'Expected three product image policies, found %',n; END IF;
END
$assert$;

INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner'),
('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','manager'),
('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','owner');

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
INSERT INTO storage.objects(bucket_id,name) VALUES
('business-assets','00000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000001/products/owner-item.jpg');
UPDATE storage.objects SET name='00000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000001/products/owner-item.jpg'
WHERE bucket_id='business-assets' AND name='00000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000001/products/owner-item.jpg';
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
INSERT INTO storage.objects(bucket_id,name) VALUES
('business-assets','00000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000002/products/manager-item.jpg');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $tenant$
BEGIN
  BEGIN
    INSERT INTO storage.objects(bucket_id,name) VALUES
    ('business-assets','00000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000003/products/other-shop.jpg');
    RAISE EXCEPTION 'Cross-tenant product image upload unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$tenant$;
RESET ROLE;

\echo 'Product image migration and Storage RLS integration checks passed.'
