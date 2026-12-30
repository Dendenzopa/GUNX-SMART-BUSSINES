# Live Supabase migration archive

This folder contains audit copies of the 22 migration statements stored in the connected project's `supabase_migrations.schema_migrations` ledger when it was inspected on 2026-12-30.

**ARCHIVE ONLY — DO NOT EXECUTE THESE FILES.** They are stored as `.sql.txt` under `docs/`, outside the Supabase CLI migration directory. They are not a new baseline and must not be copied into `supabase/migrations` or replayed against production. In particular, `20261210111832_reset_gunx_app_keep_auth` is a destructive reset migration that drops application objects and clears migration history before the reset itself is recorded.

The SQL MD5 values below are hashes of the original database-ledger statements. The platform-admin migration contains a literal owner email in its SQL; that email was replaced with `[REDACTED_OWNER_EMAIL]` in the public archive to avoid publishing personal contact information. Its hash therefore does not match the redacted archive file.

| Version | Live name | Archive file | Original SQL MD5 | Archive |
| --- | --- | --- | --- | --- |
| `20261210111832` | `reset_gunx_app_keep_auth` | `20261210111832_reset_gunx_app_keep_auth.sql.txt` | `9a2257fdab8779114387a051dab2696c` | exact |
| `20261229142712` | `restore_verified_gunx_platform_admin` | `20261229142712_restore_verified_gunx_platform_admin.sql.txt` | `c84f7155583364772e949bad37845df2` | owner email redacted |
| `20261229152717` | `restore_owner_business_onboarding_core` | `20261229152717_restore_owner_business_onboarding_core.sql.txt` | `fc42b8b678b94b308de226680cd782a3` | exact |
| `20261229190927` | `restore_branch_schema_foundation` | `20261229190927_restore_branch_schema_foundation.sql.txt` | `be84b5520e31158b3212ca0c21f4c3f2` | exact |
| `20261229190932` | `restore_branch_inventory_foundation` | `20261229190932_restore_branch_inventory_foundation.sql.txt` | `7c2b24abed7785411f037e0dae36e726` | exact |
| `20261229191000` | `restore_atomic_checkout_foundation` | `20261229191000_restore_atomic_checkout_foundation.sql.txt` | `835485e8dc801ada2dd9673a55c1bc4f` | exact |
| `20261229191748` | `restore_debt_ledger` | `20261229191748_restore_debt_ledger.sql.txt` | `7319a87988644c3a30abc7e985c7279c` | exact |
| `20261229191751` | `restore_sale_returns_refunds` | `20261229191751_restore_sale_returns_refunds.sql.txt` | `8d0408e8b1c68b37bb517e1660435d12` | exact |
| `20261229191755` | `restore_add_owner_managed_manager_permissions` | `20261229191755_restore_add_owner_managed_manager_permissions.sql.txt` | `121779a2ecbe1896f22d7db41a2b70f9` | exact |
| `20261229191800` | `restore_20261130140000_branch_stock_transfers` | `20261229191800_restore_20261130140000_branch_stock_transfers.sql.txt` | `d74fc5cf958c9f5b84bce1947fa7a9ff` | exact |
| `20261229191804` | `restore_20261130150000_branch_stock_receiving` | `20261229191804_restore_20261130150000_branch_stock_receiving.sql.txt` | `75afeee755596086f2a73c4bfd84768d` | exact |
| `20261229191815` | `restore_general_business_multi_unit_foundation` | `20261229191815_restore_general_business_multi_unit_foundation.sql.txt` | `5c98f3c5a31f6d969422525b35d98a00` | exact |
| `20261229191826` | `restore_20261130190000_branch_assignment_management` | `20261229191826_restore_20261130190000_branch_assignment_management.sql.txt` | `0a4e44da365916b7564c121f30b8a99d` | exact |
| `20261229191847` | `restore_sales_shop_id_unique_key` | `20261229191847_restore_sales_shop_id_unique_key.sql.txt` | `768948af0440bb6fba7538207fe700cc` | exact |
| `20261229192449` | `restore_branch_aware_checkout_contract` | `20261229192449_restore_branch_aware_checkout_contract.sql.txt` | `36606a3bb5f3e3f14d7055b3f0f5e097` | exact |
| `20261229192458` | `restore_branch_split_payment_contract` | `20261229192458_restore_branch_split_payment_contract.sql.txt` | `061105e5afe5d5c1ae8fa88707503f42` | exact |
| `20261229192502` | `restore_general_business_multi_unit_checkout` | `20261229192502_restore_general_business_multi_unit_checkout.sql.txt` | `9e7fc851c997be937aece4546c6ee76e` | exact |
| `20261229192507` | `restore_branch_stock_dashboard_7d` | `20261229192507_restore_branch_stock_dashboard_7d.sql.txt` | `00b8c8d2183563c1900802c5c4be4c3a` | exact |
| `20261229192517` | `restore_branch_stock_adjustments_and_alerts` | `20261229192517_restore_branch_stock_adjustments_and_alerts.sql.txt` | `d06334456fc6b303fb6cb6be0683b944` | exact |
| `20261229192522` | `restore_central_main_stock_warehouse` | `20261229192522_restore_central_main_stock_warehouse.sql.txt` | `a789983b4b9ee0f07bc39bb2b0432dc7` | exact |
| `20261229192550` | `restore_product_images_and_storage_access` | `20261229192550_restore_product_images_and_storage_access.sql.txt` | `dd7c086e92d4f340434c3684275a27fe` | exact |
| `20261229192558` | `restore_multi_unit_review_fixes` | `20261229192558_restore_multi_unit_review_fixes.sql.txt` | `a61e1a52c7b82ba15ac97c54fddca1d6` | exact |

## Safe use

- Treat these files as forensic source records for reviewing what was applied, not as deployment scripts.
- Compare them with the current schema and historical GitHub migration files before creating a clean staging baseline.
- Keep the redacted owner email private; do not replace the placeholder in this public repository.
- No SQL was executed or changed in the connected Supabase project during this recovery.
