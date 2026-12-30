# GUNX Supabase migration reconciliation

**Status: source statements recovered; production replay remains blocked.** The exact SQL statements were recovered from the connected project's `supabase_migrations.schema_migrations` ledger and archived under `docs/supabase-live-migration-archive/`. These are forensic records only, not executable deployment migrations. This document is not an instruction to apply, rename, delete, or replay SQL.

## Live migration history

The connected Supabase project reports these 22 applied versions:

| Live version | Live name | Recovered source status |
| --- | --- | --- |
| 20261210111832 | reset_gunx_app_keep_auth | Exact SQL archived from live ledger; destructive reset — do not execute |
| 20261229142712 | restore_verified_gunx_platform_admin | SQL archived with owner email redacted; original MD5 recorded |
| 20261229152717 | restore_owner_business_onboarding_core | Exact SQL archived from live ledger |
| 20261229190927 | restore_branch_schema_foundation | Exact SQL archived from live ledger |
| 20261229190932 | restore_branch_inventory_foundation | Exact SQL archived from live ledger |
| 20261229191000 | restore_atomic_checkout_foundation | Exact SQL archived from live ledger |
| 20261229191748 | restore_debt_ledger | Exact SQL archived from live ledger |
| 20261229191751 | restore_sale_returns_refunds | Exact SQL archived from live ledger |
| 20261229191755 | restore_add_owner_managed_manager_permissions | Exact SQL archived from live ledger |
| 20261229191800 | restore_20261130140000_branch_stock_transfers | Exact SQL archived from live ledger |
| 20261229191804 | restore_20261130150000_branch_stock_receiving | Exact SQL archived from live ledger |
| 20261229191815 | restore_general_business_multi_unit_foundation | Exact SQL archived from live ledger |
| 20261229191826 | restore_20261130190000_branch_assignment_management | Exact SQL archived from live ledger |
| 20261229191847 | restore_sales_shop_id_unique_key | Exact SQL archived from live ledger |
| 20261229192449 | restore_branch_aware_checkout_contract | Exact SQL archived from live ledger |
| 20261229192458 | restore_branch_split_payment_contract | Exact SQL archived from live ledger |
| 20261229192502 | restore_general_business_multi_unit_checkout | Exact SQL archived from live ledger |
| 20261229192507 | restore_branch_stock_dashboard_7d | Exact SQL archived from live ledger |
| 20261229192517 | restore_branch_stock_adjustments_and_alerts | Exact SQL archived from live ledger |
| 20261229192522 | restore_central_main_stock_warehouse | Exact SQL archived from live ledger |
| 20261229192550 | restore_product_images_and_storage_access | Exact SQL archived from live ledger |
| 20261229192558 | restore_multi_unit_review_fixes | Exact SQL archived from live ledger |

## Recovered source archive

All 22 live SQL statements were recovered from the migration ledger and placed in `docs/supabase-live-migration-archive/` as `.sql.txt` audit copies. The archive README lists each version, original SQL MD5, and any redaction. The platform-admin statement contains a literal owner email, which was redacted in the public archive; the original SQL MD5 is retained in the manifest. The reset statement is also archived, but it is destructive and must never be run again.

These files are deliberately outside `supabase/migrations`, so the Supabase CLI will not treat them as pending migrations. They are source evidence for reconciliation, not a ready-to-run migration baseline.

## Comparison with existing repository migrations

A byte-for-byte comparison against the current branch found 16 live SQL statements that are identical to older repository migration files. Their live ledger versions were re-recorded during the December 29 restore, so the live version and historical filename differ even though the SQL text is identical.

| Live version | Exact historical repository file |
| --- | --- |
| 20261229190927 | `supabase/migrations/20261130100000_branch_schema_foundation.sql` |
| 20261229190932 | `supabase/migrations/20261130120000_branch_inventory_foundation.sql` |
| 20261229191800 | `supabase/migrations/20261130140000_branch_stock_transfers.sql` |
| 20261229191804 | `supabase/migrations/20261130150000_branch_stock_receiving.sql` |
| 20261229191826 | `supabase/migrations/20261130190000_branch_assignment_management.sql` |
| 20261229191815 | `supabase/migrations/20261202120000_general_business_multi_unit_foundation.sql` |
| 20261229192458 | `supabase/migrations/20261202140000_branch_split_payments.sql` |
| 20261229192502 | `supabase/migrations/20261202150000_general_business_multi_unit_checkout.sql` |
| 20261229192507 | `supabase/migrations/20261206190000_branch_stock_dashboard_7d.sql` |
| 20261229192522 | `supabase/migrations/20261204100000_central_main_stock_warehouse.sql` |
| 20261229192550 | `supabase/migrations/20261128143000_product_images_and_storage_access.sql` |
| 20261229192558 | `supabase/migrations/20261203100000_multi_unit_review_fixes.sql` |
| 20261229191748 | `supabase/migrations/0006_debt_ledger.sql` |
| 20261229191751 | `supabase/migrations/0008_sale_returns_refunds.sql` |
| 20261229191755 | `supabase/migrations/20261125212933_add_owner_managed_manager_permissions.sql` |
| 20261229191000 | `supabase/migrations/0005_atomic_checkout.sql` |

Two other historical files are close but **not identical** to the live statements:
- `20261202010000_branch_stock_audit_and_alerts.sql` differs from live version `20261229192517`; the live statement adds `pharmacy_receipt_id` and includes additional movement-type changes.
- `20261130160000_branch_aware_checkout.sql` differs from live version `20261229192449`; the live statement applies a different checkout function-contract patch.

No matching historical repository file was found for the live reset, verified platform-admin bootstrap, owner/business onboarding core, or sales shop-ID unique-key statements. Their live SQL is preserved in the archive, with the platform-admin email redacted in the public copy.

**Do not overwrite the two differing historical files or rename any migration yet.** The archive is the authoritative record of the SQL stored in the live ledger; staging-baseline design is a separate task.

## Repository filename collisions

The current migration directory contains duplicate numeric prefixes:

- `0010_business_onboarding_media.sql` and `0010_staff_membership_admin.sql`
- `0011_business_assets_owner_only.sql` and `0011_shop_subscriptions.sql`

It also contains duplicate timestamp prefixes:

- `20261202120000_branch_cashier_expense_void.sql` and `20261202120000_general_business_multi_unit_foundation.sql`
- `20261202150000_branch_payment_provider_report.sql` and `20261202150000_general_business_multi_unit_checkout.sql`

These collisions make a clean, deterministic replay unsafe without a verified ordering and dependency map.

## Read-only security lint review

The connected project's Supabase linter reported:

- Leaked-password protection is disabled in Supabase Auth. This is an Auth dashboard/configuration setting, not a migration SQL change.
- 45 `SECURITY DEFINER` functions are callable by the `authenticated` role. A read-only catalogue query found no `anon` EXECUTE grants among the reviewed exposed functions; all returned functions had `auth.uid()` references and a fixed `search_path=public, pg_temp`. Several functions use inline authorization checks rather than the named helper patterns, so these flags are not a complete proof of tenant isolation. The warning is therefore not, by itself, evidence that the RPCs are unsafe.
- 16 tables have multiple permissive RLS policies for the same role/action. These are performance/maintainability warnings; merging or removing policies without checking their combined boolean logic could unintentionally widen or narrow access.
- One RLS policy on `public.shop_member_branches` re-evaluates an auth/current-setting function per row. The linter recommends wrapping the call in a scalar subquery for performance.

**No security setting, function grant, RLS policy, or production table was changed.** Do not revoke authenticated EXECUTE from checkout, stock, membership, or dashboard RPCs merely to silence the linter: the app depends on authenticated RPC workflows. Before changing any function or policy, inspect its full SQL definition and test owner, manager, cashier, stockkeeper, cross-tenant, and unauthenticated cases in staging. Enabling leaked-password protection should be a separately reviewed Auth configuration change because it can affect signup/password-change behavior.

## Safe next steps

1. Preserve the live migration history and production schema as-is.
2. Preserve the 22 archived SQL statements and their original MD5 values as audit evidence. Keep the owner email redacted in the public archive; obtain the original privately only if a future migration review genuinely requires it.
3. Compare recovered SQL with the current live schema and each other. Verify dependencies, grants, RLS policies, triggers, functions, storage policies, and data transformations.
4. Create a separate, unique, ordered migration baseline for a disposable staging database. Do not alter the production migration ledger just to make filenames match.
5. Run the full sequence against staging, then test tenant isolation, owner/staff permissions, branch stock transfers, multi-unit checkout, offline sale retries, and rollback.
6. Only after review and a separately approved release plan should any production change be considered.

## Actions taken

- Read the connected project's migration history.
- Recovered all 22 applied SQL statements from the live Supabase migration ledger into a separate, non-executable audit archive; redacted the owner email in the public copy.
- Made no SQL changes to the connected Supabase project.
- Did not rename, delete, replay, or manually mark any migration as applied.
