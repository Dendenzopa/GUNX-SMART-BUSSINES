# GUNX database rebuild — migration inventory

This inventory was prepared from the SQL files on the recovery branch. It is a dependency map, not an execution order. Do not replay the source directory as-is.

## Current live-project checkpoint (read-only verification, 2026-12-10)

The linked Production project's migration ledger currently contains exactly one entry:
`20261210111832_reset_gunx_app_keep_auth`. This supersedes the older historical checkpoint below, which described 24 applied migrations before the reset. The public application schema is empty; the Auth identity store is intentionally outside this rebuild.

The repository currently contains 78 SQL migration files: 23 legacy numbered files and 55 timestamped files. This count is a source inventory, not proof that all 78 form a valid clean-install sequence. The 24-file recovery checkpoint documents an earlier state and must not be mistaken for the current live ledger.

## Core tenant and finance foundation
- `shops`, `shop_members`, `products`, `customers`, `sales`, `sale_items`, `payments`, `expenses`, `stock_movements`, `debt_repayments`.
- Membership helpers and onboarding: `is_shop_member`, `has_shop_role`, `create_shop`, member administration.
- Checkout: `checkout_requests`, `checkout_sale`; later revisions replace checkout signatures and extend branch/payment support.
- Debts: `debts`, `debt_payments`; refunds: `sale_refunds`, `sale_refund_items`.
- Subscriptions and platform: `shop_subscriptions`, `pro_payment_requests`, `platform_admins`, `app_installations`, `app_user_activity`, `platform_settings`, `platform_audit_logs`, `platform_notifications`, `platform_health_checks`.

## Membership, privacy, and security
- Role and manager permissions are implemented across several revisions, including `shop_member_permissions`, scoped read RPCs, and role-gated policies.
- Employee invitations use `shop_invitations` and phone-verified `create_shop_invitation`, `accept_shop_invitation`, and `revoke_shop_invitation` RPCs.
- `account_security_events` stores account security events.
- Storage policies cover business assets, owner branding, and product images.
- Platform admin access is intended to remain restricted to platform-level aggregates and support metadata; do not grant routine access to tenant sales, profit, customer PII, or ledgers.

## Branch and inventory domain
- `branches`, `shop_member_branches`, `branch_stock`, `branch_stock_transfers`, `branch_stock_transfer_items`, `branch_stock_receipts`, `branch_stock_receipt_items`, `branch_stock_movements`.
- `branch_stock_adjustments`, `branch_stock_alerts`, `branch_stock_alert_recipients`, `branch_daily_closings`.
- Branch checkout extends `sales`, `checkout_requests`, and `stock_movements`; it relies on branch foundation and branch inventory objects.
- Central warehouse adds `main_stock`, `main_stock_receipts`, `main_stock_receipt_items`, `main_stock_transfers`, `main_stock_transfer_items`, `main_stock_movements`.
- General-business multi-unit support adds `product_unit_options` and columns to sale and receiving line items.

## Pharmacy domain
- `pharmacy_staff_permissions`, `pharmacy_product_details`, `pharmacy_batch_receipts`, `pharmacy_batches`, `pharmacy_batch_movements`, `pharmacy_sale_batch_allocations`.
- Pharmacy policies and functions depend on shop membership, branch access, branch stock movements, and checkout.

## Known ordering hazards
- Numeric migration prefixes repeat: `0010` and `0011`.
- Timestamp versions repeat: `20261202120000` and `20261202150000`. A migration runner that orders only by version can reject or ambiguously order these.
- Later SQL replaces earlier function signatures and policies; a file-level alphabetical replay is not a safe baseline.
- Branch checkout depends on branches and branch inventory. Daily closing depends on branch-aware sales, expenses, debts, refunds, and payments. Pharmacy depends on branch inventory and movement types. Central warehouse extends branch movement references.
- Historical migration documentation says some timestamped source was recovered from a prior ledger; those files are evidence of historical changes, not permission to replay them into Production.
- Some early numbered migrations create permissive member policies that later revisions tighten. A baseline must include the final security intent, not merely the earliest policies.
- The app currently calls `create_shop(p_name, p_business_mode)`; the earliest legacy migration only defines `create_shop(text)`. The canonical baseline must expose the app's two-argument RPC and avoid a bypassing legacy overload.

## Canonical rebuild rule

Create a new canonical baseline under a separate, unique version series. Derive its schema from the reviewed final state of the source SQL, not by concatenating historical files. Keep the original `supabase/migrations` history untouched until a disposable PostgreSQL test harness has proven the complete baseline, final RLS/grants, app RPC contracts, and Auth-preservation boundary. Do not apply it to Production as part of this work.

## Current progress

- Rebuild plan, migration inventory, and app/database contract are committed on `rebuild/gunx-clean-database-foundation-2026-12-10`.
- The CI workflow now includes the rebuild branch for push validation.
- No canonical SQL baseline has been authored or applied. No production database write has been performed.
