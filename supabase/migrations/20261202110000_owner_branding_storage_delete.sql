-- Allow business owners to remove only their own business branding assets.
-- Product images and other tenants' files remain outside this policy.
BEGIN;

DROP POLICY IF EXISTS business_assets_owner_branding_delete ON storage.objects;
CREATE POLICY business_assets_owner_branding_delete
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'business-assets'
  AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
  AND (storage.foldername(name))[3] = 'branding'
  AND EXISTS (
    SELECT 1
    FROM public.shop_members sm
    WHERE sm.shop_id = ((storage.foldername(name))[1])::uuid
      AND sm.user_id = (SELECT auth.uid())
      AND sm.role = 'owner'
  )
);

COMMIT;
