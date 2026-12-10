# GUNX clean rebuild — application/database contract

This contract is an implementation checklist derived from the current app source on
`rebuild/gunx-clean-database-foundation-2026-12-10`. It is not a production migration.
It records the minimum database surface that the rebuilt schema must satisfy.

## Authentication and onboarding (AuthGate.tsx)

The app currently expects:

- `public.is_platform_admin()` — RPC used while resolving a signed-in session.
- `public.shop_members` — authenticated read of the current user's `shop_id, role`.
- `public.shops` — read of `business_mode`; update of `hero_media_type` and `hero_media_url`.
- `public.create_shop(p_name, p_business_mode)` — onboarding RPC. The current app passes both named arguments.
- `public.accept_shop_invitation(p_token)` — employee invite acceptance.
- Supabase Storage bucket `business-assets` — business logo upload and public URL lookup.

Compatibility blocker: the earliest migration defines `create_shop(text)`, while
`20261130062000_business_mode.sql` introduces `create_shop(text,text)`. The clean
baseline must expose the two-argument contract expected by the app and must not leave
an unsafe one-argument overload that bypasses business-mode validation.

The `shop_members` read path must have an explicit authenticated SELECT grant and
a narrow RLS policy. An RLS policy alone is insufficient if table privileges are
missing. Membership writes must remain server/RPC-controlled; a client must never
be able to add itself to an arbitrary shop or promote its own role.

## Owner and stock surfaces

The app and stock components expect the following objects to be available:

- `shops(name, hero_media_type, hero_media_url)`
- `sales` with branch-aware sale records for dashboard summaries.
- `main_stock(shop_id, product_id, quantity, reorder_level)`
- `public.get_branch_stock(p_shop_id, p_branch_id)`
- `public.receive_main_stock_in_unit(...)`
- `public.transfer_main_stock_to_branch(...)`

The stock UI remains unchanged. The schema must support the approved Stock dashboard
and its product catalogue, receiving, transfers, alerts, movement history and 7-day
summary without introducing demo records.

## Branch and checkout dependencies

The database dependency order must establish, before branch checkout:

1. Core shops, memberships, products, sales, sale items, payments, expenses and stock ledger.
2. Role/permission helpers and final tenant-scoped policies.
3. Debts and refunds, including refund allocation and audit constraints.
4. Branches and member-to-branch assignments.
5. Branch stock and append-only branch movement ledger.
6. Branch receiving/transfers and their idempotency constraints.
7. Branch-aware checkout and branch-aware sale/payment reads.
8. Daily closing, calculated totals and immutable submitted close records.
9. Multi-unit product conversion and sale/receiving line support.
10. Central warehouse receipts, transfers and warehouse movement ledger.
11. Pharmacy batches, FEFO allocation, expiry controls and pharmacy checkout.
12. Final RLS/grants/security hardening after every dependent table and RPC exists.

The source migration directory is historical input, not this execution order. In
particular, timestamp collisions and later function-body replacements mean that
source SQL cannot safely be concatenated or replayed alphabetically.

## Required security invariants

- Every tenant-owned row is scoped to its `shop_id`; child rows without a shop key
  must prove tenant ownership through their parent row.
- Branch-scoped reads and writes additionally prove membership/permission for the
  requested branch.
- Checkout, receiving, transfer, refund and payment mutations are atomic RPC flows
  with idempotency and ledger uniqueness; client-side stock arithmetic is not trusted.
- Submitted daily closing records are immutable; corrections are separate audited
  events, not edits to a submitted close.
- Pharmacy dispensing rejects expired batches and allocates FEFO on the server.
- Platform administration exposes only platform aggregates and support metadata by
  default. Tenant-level sales, profit, customer PII and ledgers remain inaccessible
  unless a separately approved, time-bounded and audited support workflow exists.
- No migration in this rebuild may alter, delete, truncate or recreate `auth.users`.

## CI acceptance gate

A fresh disposable PostgreSQL database must receive the canonical migration sequence
strictly in order with `ON_ERROR_STOP=1`. Then run the existing SQL behavior suites
against that same fully migrated schema (not only their current handcrafted fixtures),
plus explicit assertions for:

- app RPC names, argument names and return shapes;
- authenticated table grants and RLS policies;
- two-tenant read/write isolation;
- owner, manager, cashier and stockkeeper permission boundaries;
- branch isolation and cross-branch denial;
- checkout/receiving/transfer/refund idempotency;
- debt, payment and daily-close consistency;
- pharmacy FEFO and expiry rejection;
- platform admin privacy boundaries;
- absence of any Auth schema mutation.

Until this gate passes, do not label the baseline complete and do not apply it to
Production. Existing Auth identities must remain untouched.
