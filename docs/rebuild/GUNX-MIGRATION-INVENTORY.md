# GUNX database rebuild — migration inventory

This inventory was prepared from the SQL files on the recovery branch. It is a dependency map, not an execution order. Do not replay the source directory as-is.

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

## Next engineering task
Create a new canonical baseline in a fresh migration directory with a unique ordered version series. It must be derived from reviewed SQL and tested from an empty disposable database. Preserve the original history untouched. Keep all Auth identities outside the rebuild scope.
