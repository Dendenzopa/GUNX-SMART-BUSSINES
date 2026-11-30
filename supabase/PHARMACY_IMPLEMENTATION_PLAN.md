# GUNX Pharmacy Mode — implementation contract

Status: design contract only. This document does not create pharmacy tables, activate FEFO, or change Production.

## 1. Dependency order

Pharmacy stock must be branch-scoped. The pharmacy implementation is therefore stacked on the branch foundation and branch-aware POS work (PRs #12–#15), not implemented as a second location/stock system.

Required prerequisites before applying pharmacy migrations:
- `branches`, `shop_member_branches`, and `has_branch_access(shop_id, branch_id)`
- `branch_stock` and the branch-aware receiving/checkout transaction path
- Branch attribution on sales and stock movements
- A validated `shops.business_mode` column and owner-only mode selection

The current PR #57 only passes the persisted mode to the POS and catalogue presentation. It is not the pharmacy data implementation.

## 2. Product catalogue metadata

Keep the existing `products` row as the commercial catalogue record (SKU, selling price, cost, active flag). Add a one-to-one pharmacy detail record keyed by both tenant and product:
- `shop_id`, `product_id`
- `generic_name`, `brand_name`
- `strength` (for example, 500 mg)
- `dosage_form` (tablet, capsule, syrup, cream, injection, etc.)
- `pack_size`, `pack_unit`, `dispense_unit`
- `units_per_pack` for validated pack-to-unit conversion

Use composite tenant-safe foreign keys to `products(shop_id, id)`. Validate positive conversion quantities and non-empty medicine identity fields. Only permit this record for tenants whose `business_mode = 'pharmacy'`.

## 3. Batch stock — source of truth

Create a branch-specific `pharmacy_batches` table with:
- tenant/product/branch identity
- `batch_number`
- optional `manufactured_on`
- required `expiry_date`
- `quantity_received` and `quantity_remaining`
- received timestamp, receiving user, supplier/reference and note where available

Use a composite FK to `branches(shop_id, id)` and to `products(shop_id, id)`; index eligible stock by tenant, branch, product, expiry date, and batch ID. Prevent negative quantities and prevent a batch's product or branch from being reassigned after receipt.

Record every receipt, adjustment, sale allocation, return and write-off in an append-only `pharmacy_batch_movements` ledger. Do not permit client-side writes to batch balances or ledger rows. All stock mutations must go through authenticated, audited database functions.

Existing stock without a traceable expiry batch must not be silently converted into an eligible batch. Reconcile it with the owner first; until then it is quarantined/unbatched and cannot be dispensed in Pharmacy Mode.

## 4. FEFO checkout contract

Implement a dedicated `checkout_pharmacy_sale_in_branch` RPC; do not route pharmacy sales through the generic branch stock allocator.

Within one PostgreSQL transaction the RPC must:
1. Require an authenticated member, Pharmacy Mode tenant, active assigned branch, open branch cash session, and a valid idempotency key.
2. Validate product, requested quantity/unit conversion, price, payment and customer inputs server-side.
3. Lock eligible batch rows for each product in deterministic order: earliest `expiry_date`, then received timestamp, then batch ID.
4. Allocate only batches with `expiry_date >= current_date` and positive remaining quantity (FEFO).
5. Fail the entire checkout if eligible batches cannot cover the requested quantity. Never fall back to expired, unbatched, or another branch's stock.
6. Create the sale, payment, sale items and batch allocation records; decrement batch balances and the branch aggregate stock; update the legacy compatibility stock only in the same transaction.
7. Record batch movements and branch attribution, and return the receipt.

Retries with the same idempotency key must return the original sale without allocating stock a second time. Reusing a key with a different branch or payload must fail. Any error must roll back sale, payment, batch allocation and every stock balance together.

The generic `checkout_sale_in_branch` must reject Pharmacy Mode tenants after the dedicated pharmacy RPC is deployed, so an old client cannot bypass FEFO.


## 5. Offline and synchronization boundary

General Business Mode may continue to use the existing offline queue. Pharmacy Mode must not treat a locally queued sale as a completed or accepted dispensing transaction: a device without a live server connection cannot prove that a batch is still unexpired, available, assigned to that branch, or not already consumed by another device.

Until a separately designed server-side reservation protocol exists, Pharmacy POS checkout must require a live authenticated RPC response from `checkout_pharmacy_sale_in_branch`. When offline, disable the final dispense/checkout action and clearly explain that the sale was not recorded. Do not enqueue pharmacy sales into the generic `offlineSales` queue, and do not sync them later through `checkout_sale_in_branch`; that would bypass batch-level FEFO and expiry validation.

The client may display cached medicine catalogue and read-only stock/expiry information with a visible stale-data timestamp, but cached data must never authorize dispensing. A failed or timed-out RPC must retain the cart as a draft, not display a completed receipt, and retry only with the same idempotency key for the unchanged checkout payload.

## 6. Expiry alerts

Expose a branch-authorized read function for:
- expired batches with remaining quantity
- near-expiry batches within a configurable tenant threshold (default proposed: 90 days)
- quantities and expiry dates grouped by product and branch

Expired stock is never sellable even if an alert has not been viewed. Alert visibility follows branch assignment. The UI should show product, batch, expiry date, branch and remaining quantity; alert acknowledgement must not change stock.

## 7. Pharmacy permissions

Retain existing tenant roles (owner, manager, cashier, stockkeeper), then add explicit owner-managed pharmacy capabilities rather than assuming every manager or cashier can perform every medicine action.

Permission codes:
- `pharmacy.catalogue.manage` — edit medicine identity, strength, form and unit conversion
- `pharmacy.batch.receive` — receive new batches and expiry details
- `pharmacy.stock.adjust` — adjustment, quarantine and write-off with reason
- `pharmacy.expiry.view` — view expiry and near-expiry reports
- `pharmacy.dispense` — dispense through FEFO checkout

Owner has all permissions. Other roles require explicit grants scoped to the tenant and assigned branch. The database RPC must enforce each permission; hiding a button in the app is not authorization. Permission grants and revocations must record who changed them and when.

## 8. RLS and tenant isolation

Every pharmacy table must have RLS enabled. Reads require both tenant membership and `has_branch_access` for the row's branch. Do not grant direct INSERT/UPDATE/DELETE to authenticated clients for batch balances, allocations or movement ledgers. Use narrowly scoped RPCs with `auth.uid()` checks, fixed `search_path`, explicit role/permission checks, and revoked PUBLIC/anon execute privileges.

Super Admin must not gain routine access to individual tenant medicine stock, sales or customer records. Platform reporting remains aggregate-only unless a separately authorized and audited support/investigation process is used.

## 9. Required automated tests before merge/deploy

- General Business tenant cannot create or call pharmacy records/RPCs.
- Tenant A cannot read or mutate Tenant B's products, batches, alerts or allocations.
- Staff without branch assignment cannot view or dispense branch stock.
- Staff without the relevant pharmacy permission cannot receive, edit, adjust, view expiry or dispense.
- FEFO consumes the earliest valid expiry batch first, splitting across batches when required.
- Expired and unbatched quantities are never sold.
- Insufficient eligible batch stock rejects checkout with no sale/payment/stock changes.
- Concurrent checkouts cannot oversell the same batch.
- Idempotent retry creates one sale and one set of allocations.
- Failure during payment or ledger write rolls back all stock and sale changes.
- Branch aggregate stock equals the sum of eligible and quarantined batch balances under the agreed reconciliation rules.
- Legacy/general checkout cannot bypass pharmacy FEFO.

No pharmacy migration should be applied to Production until these tests pass against a disposable PostgreSQL database and the complete migration chain is verified.


## 10. Pharmacy checkout RPC interface (proposed contract)

The exact PostgreSQL argument types must be aligned with the deployed sales/payment schema before implementation. Keep the public contract narrow and versionable:

Request fields:
- `p_shop_id`, `p_branch_id`: UUID tenant and branch identifiers; both are checked against the authenticated user, never trusted from the client.
- `p_idempotency_key`: client-generated UUID, required for every attempt.
- `p_items`: JSON array of product ID, requested quantity, and requested dispense unit. Reject empty arrays, duplicate product lines unless normalized server-side, non-positive quantities, unknown units and unreasonable precision.
- `p_payment_method` and payment details: allow only methods supported by the existing payment model; validate amounts and references server-side.
- Optional customer/reference fields must be tenant-owned and must not allow arbitrary cross-tenant IDs.

Successful response:
- `sale_id`, `receipt_number`, `shop_id`, `branch_id`, `total`, `currency`, `created_at`
- `allocations[]`: sale item ID, product ID, batch ID, batch number, expiry date, dispense quantity and normalized stock quantity
- `replayed`: true when the idempotency key returned an already committed sale

Stable failure codes (no partial success):
- `AUTH_REQUIRED`, `PHARMACY_MODE_REQUIRED`, `BRANCH_ACCESS_DENIED`, `PHARMACY_PERMISSION_REQUIRED`
- `INVALID_IDEMPOTENCY_KEY`, `IDEMPOTENCY_PAYLOAD_MISMATCH`
- `INVALID_ITEM`, `INVALID_UNIT_CONVERSION`, `PRICE_CHANGED`
- `NO_ELIGIBLE_BATCH`, `INSUFFICIENT_ELIGIBLE_BATCH_STOCK`
- `CASH_SESSION_REQUIRED`, `PAYMENT_INVALID`, `CHECKOUT_CONFLICT`

Do not return internal SQL errors, privileged identifiers or other tenants' data to the client. The client must preserve the same key for a retry of the same immutable payload; if cart, branch, payment or quantities change, generate a new key.

### Transaction and locking rules

- Normalize and validate all lines before writing; acquire product/batch locks in deterministic product-ID order to reduce deadlocks.
- For each product, select eligible rows for the exact tenant and branch ordered by expiry date, received timestamp, then batch ID, and lock them with `FOR UPDATE`. Do not use `SKIP LOCKED` as the default FEFO strategy: it can skip an earlier-expiry batch held by a concurrent checkout and incorrectly report insufficient stock or allocate a later batch first.
- Re-check expiry and `quantity_remaining` after acquiring locks, using the database's current date/time. Compute the complete allocation plan before persisting any sale rows.
- Insert the idempotency record under a unique constraint in the same transaction as sale and stock writes. Handle a concurrent duplicate-key race by reading and returning the committed original result only after verifying the stored request fingerprint matches.
- Apply all batch decrements with guarded updates (`quantity_remaining >= allocated_quantity`) and verify affected row counts. Update branch aggregate stock and append movement/allocation rows in that same transaction.
- A transaction failure at any stage must roll back all writes. Never catch an exception and return a success-shaped response after partial work.

## 11. Acceptance scenarios and concurrency tests

| Scenario | Setup / action | Required result |
|---|---|---|
| FEFO split | Earlier batch has 3 units, next valid batch has 5; request 6 | Allocate 3 then 3; balances become 0 and 2 |
| Expired-first | Expired batch has stock; later valid batch has stock | Expired batch allocation is zero |
| Branch isolation | Same medicine exists in two branches; checkout at branch A | Only branch A batches and branch A aggregate stock change |
| Insufficient stock | Request exceeds all eligible batches | Stable insufficient-stock error; no sale, payment, movement or balance changes |
| Two simultaneous sales | Two transactions request more combined units than one batch contains | At most available quantity is sold; no negative balance or oversell |
| Concurrent FEFO | Earlier batch is locked by transaction A while transaction B checks out | B waits/re-evaluates after lock; it must not silently skip to a later batch |
| Idempotent replay | Same key and identical payload submitted twice | One sale and one allocation set; second response marks replay |
| Key misuse | Same key reused with different item, branch or payment payload | Reject with idempotency mismatch |
| Mid-transaction failure | Force payment or ledger insert failure | Full rollback including batch and branch stock |
| Legacy bypass | Pharmacy tenant calls generic branch checkout RPC | Explicit rejection; no stock/sale mutation |
| Offline client | Pharmacy POS has no live authenticated connection | Cart remains draft; no receipt and no queued generic sale |

Run these tests with two independent database sessions for concurrency cases. A single-session unit test is not sufficient to prove race safety.

## 12. Verified integration findings (2026-11-30)

The current connected Production database was inspected read-only. Its live schema includes `shops`, `shop_members`, `shop_member_permissions`, `products`, `sales`, `sale_items`, `payments`, `stock_movements`, and `checkout_requests`. The live `products` table uses `stock_quantity numeric`, `reorder_level numeric`, `unit text`, `cost_price numeric`, `selling_price numeric`, and `active boolean`. `sales` currently has `shop_id`, `receipt_number`, `customer_id`, `status`, `subtotal`, `discount`, `total`, `amount_paid`, `created_by`, and `created_at`. `sale_items` has `sale_id`, `product_id`, `product_name_snapshot`, `quantity`, `unit_price`, `unit_cost_snapshot`, and `line_total`. `payments.method` currently accepts cash, mobile_money, bank, and credit.

The live migration ledger currently ends at `20261128212005_staff_sales_row_scope`. The live schema does not yet contain `shops.business_mode`, `branches`, `branch_stock`, `sales.branch_id`, or Pharmacy batch tables. Therefore the Pharmacy schema/RPC must not be deployed against this Production state.

The branch implementation is still a separate draft PR (#13), not a live database capability. Its proposed rollout requires migrations 0024–0030 in order. In particular, 0026 introduces `checkout_sale_in_branch`, and 0027 revokes direct authenticated execution of the legacy shop-wide checkout and receiving/refund functions.

### 12.1 Mandatory checkout integration decision

Do not implement Pharmacy FEFO by calling `checkout_sale` or `checkout_sale_in_branch` as-is. The current `checkout_sale` locks and decrements `products.stock_quantity` and creates the sale/payment/stock ledger using shop-wide stock. The draft branch wrapper then additionally decrements `branch_stock`. A Pharmacy batch-aware sale must instead decrement eligible non-expired batch quantities and the selected branch's aggregate stock exactly once, while preserving the existing sale/payment/receipt/quota/idempotency invariants.

Before writing the executable Pharmacy RPC, reconcile the final merged branch RPC contracts and choose one of these safe designs:
1. Refactor checkout into a shared internal transaction core that accepts a stock-allocation strategy; General Business uses branch stock, Pharmacy uses FEFO batch allocation. Keep client-callable wrappers separately authorized and mode-gated.
2. Implement a dedicated Pharmacy transaction that deliberately reproduces the verified checkout invariants (membership/permission, customer tenant ownership, plan quota, price verification, payment validation, idempotency, sale/payment/ledger creation) and performs batch + branch stock allocation atomically.

Whichever design is selected, the generic branch checkout must explicitly reject `business_mode='pharmacy'` after the mode migration is integrated, so no legacy path can dispense without FEFO. The Pharmacy RPC must require an authenticated authorized branch and pharmacy dispense permission; it must lock batch rows in deterministic FEFO order, update branch stock and compatibility totals consistently, write batch allocations and stock movement audit rows, and commit sale, payment and all inventory changes in one transaction.

### 12.2 Integration order and release gate

The branch PR (#13) and business-mode PR (#56) are both draft and neither is represented in the current Production migration ledger. The Pharmacy feature branch currently builds on the business-mode branch, not the branch-operations branch. Do not create a live migration or deploy until the branch + business-mode migration order and final function signatures are reconciled on one integration branch, then validate the full chain on a disposable/staging database. Production remains unchanged by this inspection.

### 12.3 Git integration dependency audit

A GitHub commit comparison was performed between `feature/complete-branch-operations` (PR #13 head) and `feature/business-modes-pharmacy` (PR #56 head). Git reports the branches have diverged, with the business-mode branch 46 commits ahead and 106 commits behind the branch-operations branch relative to their merge base. The comparison includes broad changes to `App.tsx`, `AuthGate.tsx`, staff management, CI, package files, and numerous migrations—not just the two feature migrations.

Consequently, do not simply change PR #57's base to the branch-operations branch, merge the two feature heads blindly, or cherry-pick only the business-mode migration. That could omit prerequisite tenant/security migrations or overwrite newer app and migration work. The safe integration sequence is:
1. Identify and verify the complete prerequisite PR chain that leads into PR #12's base branch (`feature/protect-product-cost-data`).
2. Choose the current canonical integration base and reconcile PR #12 → PR #13 with PR #56 using a reviewed merge/rebase strategy that preserves all prerequisite commits and migration ordering.
3. Run the full CI suite and apply the complete ordered migration chain to a disposable/staging Supabase database; inspect schema, RLS, grants and function signatures after each stage.
4. Rebase/retarget the Pharmacy dashboard branch onto that verified integration head, then implement the FEFO RPC against the final merged branch checkout contract.
5. Keep Production migrations and deployments untouched until staging acceptance tests—including multi-session FEFO concurrency and offline rejection—pass.

This is a release-blocking integration dependency, not a reason to bypass the branch-aware stock design.

The prerequisite base `feature/protect-product-cost-data` (PR #12's target) was also compared with `main`: it is diverged, 50 commits ahead and 26 behind from the common ancestor. This confirms that the integration work starts earlier than PR #12; the full prerequisite chain must be audited rather than treating PR #12 as an isolated branch feature.

### 12.4 Confirmed PR dependency chain and CI snapshot (2026-11-30)

GitHub PR metadata confirms the existing branch chain:
- PR #12: `feature/branch-schema-foundation` → `feature/protect-product-cost-data`.
- PR #13: `feature/complete-branch-operations` → `feature/branch-schema-foundation`.
- PR #56: `feature/business-modes-pharmacy` → `main`.
- PR #57: `feature/pharmacy-mode-dashboard-integration` → `feature/business-modes-pharmacy`.

The latest inspected PR states are all OPEN and Draft. CI snapshot for the inspected head commits: PR #12 passed, PR #13 passed, PR #56 passed; PR #57 had no workflow run returned for head `4dead01860537d9d4cc6f78d77671d3da989fe73`. These are per-head snapshots, not proof of an integrated build.

The branch chain confirms that the current pharmacy PR is not yet stacked on the branch-aware POS implementation. The safe next integration target is a new, explicitly reviewed integration branch containing the verified prerequisite history, rather than retargeting PR #57 directly. Do not mark PR #57 ready, merge any of these draft PRs, or deploy on the strength of the individual CI results alone.


### 12.5 Extended prerequisite and mergeability audit (2026-11-30)

The dependency audit was extended upstream beyond PR #12. Current GitHub PR metadata confirms:
- PR #7: email confirmation and password recovery; head `feature/email-auth-recovery`, open and draft.
- PR #9: phone login; based on `feature/email-auth-recovery`, open and draft.
- PR #10: role-aware dashboards; based on `feature/platform-owner-analytics`, open and draft.
- PR #11: product-cost privacy; based on `feature/role-aware-dashboards`, open and draft.
- PR #12: branch schema; based on the exact PR #11 head `4047b6cbb91da7ae1d39c770cef9bbd8def05119`, open and draft.
- PR #13: branch-aware operations; based on the PR #12 head, open and draft.
- PR #56: business modes; based directly on `main`, open and draft.
- PR #57: Pharmacy dashboard/POS integration; based on the PR #56 head, open and draft.

PR #9 explicitly requires the email-auth recovery base. PR #10 requires the platform-owner analytics base. PR #11 requires role-aware dashboards. PR #12 explicitly depends on PR #11. PR #13 stacks on PR #12. This means the branch feature chain is not an isolated pair of PRs; it inherits authentication, platform-owner analytics, role authorization and product-cost privacy changes.

Fresh compare snapshots show `feature/email-auth-recovery`, `feature/platform-owner-analytics`, `feature/role-aware-dashboards`, and `feature/protect-product-cost-data` are each diverged from `main` by 26 commits behind their common ancestor. PRs #7, #8, #9 and #10 currently report `mergeable=false`; PRs #11, #12 and #13 report `mergeable=true` at the time inspected. PR #56 is 20 commits ahead of `main` with no behind commits; PR #57 is 12 commits ahead of PR #56 with no behind commits. PR #13's head CI run and PR #56's head CI run completed successfully; PR #57's inspected head returned no PR-triggered workflow run. Individual CI success does not validate a combined integration.

**Merge gate:** Do not merge PR #12/#13 ahead of their prerequisite history, and do not merge PR #56/#57 as if they already include branch-aware stock operations. First reconcile the conflicting/diverged authentication and role/dashboard prerequisite history, then integrate the branch chain with business modes in a dedicated reviewed integration branch. Re-run CI on the exact resulting head, test the ordered migration chain on disposable/staging Supabase, and run RLS/checkout/FEFO acceptance tests. Only then merge the approved PR sequence. No merge, Production migration, or Production deployment was performed during this audit.



### 12.6 GUNX AI integration and release gates (2026-11-30)

GUNX AI is a required first-party capability of GUNX SMART BUSINESS and must remain in the final integrated application. The existing MVP is tracked separately in PR #55 (feature/gunx-ai-assistant-mvp → main), currently OPEN/Draft and mergeable at the inspected snapshot. Its head bf4307923ed053f75f44b8175503887a4d9dd242 is 13 commits ahead of main, 0 behind; the inspected GitHub Actions run completed successfully. This does not establish a live provider-backed end-to-end test. The earlier live test was blocked by OpenAI 429 insufficient_quota / credit_balance_exhausted; verify provider billing/quota and a real Boss session before calling the feature operational.

The MVP adds src/components/GunxAIChat.tsx, a Boss dashboard floating entry point, and supabase/functions/gunx-ai/index.ts. The Edge Function requires a valid JWT, verifies shops.owner_id server-side, uses the authenticated user's JWT/RLS for tenant-scoped reads, excludes customer names/phones/free-text notes, and is advisory/read-only. It sends a compact business summary to GPT-4o-mini. Keep these boundaries intact during integration: no cross-tenant context; no default Super Admin access to private tenant data; no AI-triggered payments, refunds, price changes, stock deletion, transaction mutations or permission changes. Any later employee access must be server-authorized and branch-scoped. Super Admin AI, if introduced, is limited to platform aggregates and subscription metrics.

Integration conflict: PR #55 modifies App.tsx, which is also modified by PR #57's Pharmacy/business-mode integration. Do not merge either App.tsx version by overwrite. Integrate both features deliberately: preserve role-aware GUNX AI launcher visibility for Boss only in the MVP, preserve Pharmacy-mode checkout/offline guards, and ensure the platform admin never receives the Boss tenant assistant. Resolve the shared App.tsx and dashboard component changes in the dedicated integration branch, then run web build and mobile/Expo checks.

AI follow-up checks before release:
1. Confirm the deployed gunx-ai Edge Function version and JWT verification settings, and confirm OPENAI_API_KEY is configured with usable quota; do not expose the key to the client.
2. Run authenticated Boss tests for correct shop ownership, tenant isolation, expired/invalid JWT, missing provider key/quota, and provider timeout.
3. Review summary calculations and data completeness (pagination/record caps, refund accounting, missing cost snapshots) before presenting financial advice as estimates.
4. Pharmacy mode requires a separate branch/batch-aware stock summary. The current MVP's products.stock_quantity and reorder_level summary is not proof of batch-level FEFO/expiry awareness; do not let GUNX AI recommend dispensing expired stock. Add expiry/near-expiry and batch availability insights only after the pharmacy schema and trusted RPC/read policies are implemented.
5. Add abuse controls (per-user/per-tenant rate limits and request-size/time budgets), usage/cost observability, and explicit privacy/retention review before general release.
6. Keep the user experience bilingual (Kiswahili/English). Voice questions and spoken replies are a planned later phase, not a completed capability.

GUNX AI is part of the overall merge scope alongside General Business, Pharmacy and branch operations. PR #55 must be included in the final reviewed integration plan; it must not be silently dropped or merged separately in a way that loses the combined App.tsx protections. No PR #55 merge, provider billing change, Production migration or Production deployment was performed as part of this documentation update.
