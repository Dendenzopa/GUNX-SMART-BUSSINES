# GUNX SMART BUSINESS — Supabase setup

## Existing production database — migration safety

The connected GUNX Supabase project is already in use. Its live migration history currently contains 22 entries, including a reset-and-restore sequence. That history does not match the checked-in migration filenames one-to-one. The repository also contains duplicate legacy prefixes (`0010`, `0011`) and duplicate timestamps (`20261202120000`, `20261202150000`).

**Do not run the migration list below in SQL Editor, and do not run `supabase db push` against production.** Do not rename, replay, delete, or manually mark migrations as applied to hide the mismatch. The 22 applied SQL statements have now been archived from the live migration ledger under `docs/supabase-live-migration-archive/` (audit copies only; one owner email is redacted). Compare those records with the current schema and build/test a separate staging baseline before considering any migration deployment.

The live migration history was inspected read-only. No production schema or data was changed during this audit. Until reconciliation is complete, treat the migration files and legacy deployment notes elsewhere in this document as historical reference only. See [`docs/supabase-migration-reconciliation.md`](../docs/supabase-migration-reconciliation.md) for the live-version-by-version source comparison and safe recovery checklist.

For app setup, configure only `EXPO_PUBLIC_SUPABASE_URL` and the publishable/anon key in the local environment. Never put a service-role key or private admin token in the app bundle or repository. Install dependencies with `npm ci` before local testing.

## GUNX AI (Boss-only MVP)

- Deploy the authenticated Edge Function with `supabase functions deploy gunx-ai` and keep JWT verification enabled.
- Set `OPENAI_API_KEY` only in Supabase Edge Function secrets with `supabase secrets set OPENAI_API_KEY=...`; never put provider keys in the mobile app, web bundle, or repository.
- The function verifies the signed-in Boss owns the requested shop, uses the caller JWT and RLS for tenant-scoped reads, and is read-only. It does not read customer names, phone numbers, or notes.
- If the provider returns an exhausted-quota response, GUNX AI displays a clear setup message; it does not mutate sales, stock, payments, refunds, or permissions.

## Security

- The migration notes in this section describe historical schema behavior only. Do not apply these files to the connected production database until the migration-history reconciliation described above is complete. The intended security model is that financial/stock writes use audited RPC workflows and tenant/role access is enforced by RLS.

- Apply `0023_owner_dashboard_branding.sql` to add the owner-selected hero media fields and public image bucket. Upload, update and delete permissions are restricted to the authenticated shop owner and paths under that owner's shop ID.
- Only use the Supabase anon/publishable key in the app.
- Never embed or commit the Supabase `service_role` key.
- Configure email confirmation and password reset before production.
- For a new staging database, first create a verified, unique migration sequence from trusted source SQL and test tenant isolation before loading real business data. Do not use this repository's current migration folder as a ready-to-run sequence.
- Test tenant isolation, role permissions, concurrent checkouts, retries and rollback behavior in a staging project.

## Implemented database workflows

- `create_shop`: creates a shop and owner membership atomically.
- `checkout_sale`: reads product prices from the database, locks stock rows, records sale items/payments and reduces stock in one transaction. Retries with the same idempotency key return the original sale.
- `create_manual_debt` / `record_debt_payment`: create customer debt and append repayments while preventing overpayment.
- `receive_stock`: checks owner/manager/stockkeeper role, updates product stock and appends a stock movement.
- `refund_sale`: checks owner/manager role, validates quantities and the paid sale, records refund lines, restores stock and appends return stock movements in one transaction. Retries with the same idempotency key return the existing refund.
- `add_shop_member`, `update_shop_member_role`, `remove_shop_member`: owner-only membership administration; the owner cannot be removed or demoted through these functions.
- `shop_subscriptions` and `get_shop_subscription`: create a Free subscription for each shop, expose Free/Pro status to shop members, and resolve expired Pro plans to Free without deleting business data. Paid plan changes are intentionally server-controlled; the app cannot activate Pro from a client-side payment claim.
- `pro_payment_requests` and `submit_pro_payment`: let a shop owner submit a TZS 5,000 payment reference. Submission is only a pending claim and does not activate Pro.
- `admin_activate_pro` plus the `activate-pro` Edge Function: activate/extend Pro for 30 days only after a trusted operator has independently checked the incoming payment. The function requires the private `GUNX_PRO_ADMIN_TOKEN` secret and uses the service-role key server-side. This is manual verification, not a live M-Pesa/HaloPesa provider API integration.
- `0012_enforce_free_plan_limits.sql`: enforce the Free plan's 50-product, 100-monthly-sale and 10-outstanding-debtor limits in PostgreSQL. Product creation and POS checkout are checked server-side; offline sales are checked when they sync. Existing data is retained if Pro expires.
- The current repository no longer contains the obsolete `invite-staff` Edge Function. The app's current employee onboarding uses phone-bound invitation and acceptance RPCs; verify the deployed database contract and SMS/OTP configuration before enabling it.

## App integration status

When Supabase environment variables are configured and a signed-in user has a shop membership, the app is coded to:
- Load the shop's active product catalogue, sales, expenses, debt ledger and refund totals.
- Submit cash POS checkouts through `checkout_sale`.
- Save expenses, create manual debts and record cash debt repayments.
- Receive stock through `receive_stock`.
- Process full-receipt cash refunds for fully paid sales through `refund_sale`.
- Exclude fully refunded sales from sales and estimated gross-profit totals, and show refund totals separately.

## Android test build

A manual GitHub Actions workflow is available at **Actions → GUNX Android test APK → Run workflow**. It generates the Expo Android native project, builds a signed-by-debug-keystore installable debug APK, and uploads it as the artifact `gunx-smart-business-android-debug` for 14 days. This APK is for device testing only, not Google Play release.

For managed EAS builds, `eas.json` includes:
- `preview`: internal Android APK distribution.
- `production`: Android App Bundle (AAB) profile for a release build.

An EAS build still requires an Expo account/project setup and the appropriate build credentials. No release signing credentials are stored in this repository.

- Google/Gmail display name and avatar are read from the current Supabase Google OAuth identity and refreshed when the auth session changes. Google OAuth must already be enabled in the Supabase Auth provider settings.
- The owner dashboard branding fields and image bucket are added by migration `0023_owner_dashboard_branding.sql`; apply that migration before using cloud hero image uploads.

## Current limitations — not production certification

- Returns UI currently refunds the entire receipt; partial-line returns are supported by the database design but not yet exposed in the UI.
- Refund UI currently pays cash only. Database RPC supports cash, mobile money and bank refund methods.
- POS UI currently offers cash checkout only.
- Offline cash checkout now has a device-local AsyncStorage outbox, cached product catalogue, and automatic retry when connectivity returns. A prior online catalogue download is required; cached stock is checked locally before queueing. Pending sales are clearly marked and excluded from confirmed sales/profit totals until the server accepts them; after sync, the app replaces the provisional receipt with server-confirmed sale details. The app also keeps a shop-scoped last-synced snapshot of sales, expenses, debts and refund totals for read-only offline viewing. The offline sync sends the locally displayed total as an expected-total guard; the database rejects the sale if current server prices differ, leaving it pending for owner review rather than silently charging a different amount. Offline expense creation, debt creation/repayment, stock-in and refunds are deliberately blocked while connected mode is configured, rather than being shown as saved without a durable idempotent queue. This remains an initial offline workflow: no multi-device stock reservation, conflict-resolution protocol, background sync guarantee or encrypted local business-data database is implemented. Cached records may be stale and are stored in device AsyncStorage; protect access to the device.
- PDF and Excel-compatible CSV report exports are implemented. Staff management UI supports member administration. The old email-invitation setup note is obsolete; use the current phone-bound invitation flow documented in `supabase/README.md` and verify it on a real device.
- Free/Pro subscription status foundation, plan screen and server-side quota enforcement are implemented in migrations `0011` and `0012`; payment-reference submission and trusted manual activation are added in `0013`. Product creation is limited to 50 on Free; checkout is limited to 100 sales per calendar month and 10 customers with outstanding debt. Quotas apply when offline sales sync. These database changes are not active until the migrations are applied to the Supabase project. Automatic mobile-money provider callbacks are not implemented. An operator must verify each payment against the provider/bank record, then call the protected `activate-pro` Edge Function. The payment reference alone never activates Pro; never expose the service-role key or admin token to the app.
- The connected Supabase project has been inspected read-only. A disposable PostgreSQL migration integration workflow passes in GitHub Actions, but this does not replace end-to-end testing on a real device or prove that the checked-in migration directory can safely recreate production.
- Passing TypeScript CI does not prove database policies or payment flows are production-ready.
