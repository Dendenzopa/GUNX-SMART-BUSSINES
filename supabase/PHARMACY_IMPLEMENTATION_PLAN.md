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
