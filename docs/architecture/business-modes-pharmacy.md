# GUNX SMART BUSINESS — Business Modes, Central Stock and Pharmacy Architecture

**Status:** Approved product requirement; implementation specification  
**Target branch:** `feature/business-modes-pharmacy`  
**Base:** POS dashboard redesign branch  
**Release boundary:** Feature work only. No Production deployment or live database migration is authorized by this document.

## 1. Product decision

GUNX SMART BUSINESS is one platform with two selectable business modes. During first-time business registration, the Boss selects exactly one mode:

- `general_business` — General Business Mode.
- `pharmacy` — Pharmacy Mode.

The selected mode belongs to the business tenant (shop), not to an individual user or device. After registration, GUNX configures navigation, product fields, inventory workflows, POS behavior, alerts, reports and role permissions for that tenant's mode.

Existing businesses must remain operational and must not be silently converted. Until an owner explicitly chooses otherwise through an approved migration flow, existing shops are treated as `general_business`.

## 2. Onboarding

The owner onboarding flow should be:

1. Register/sign in as the Boss using the existing owner authentication flow.
2. Enter the business name.
3. Select General Business Mode or Pharmacy Mode using two clear cards with short explanations.
4. Confirm the selection and create the business through an authenticated server-side RPC.
5. Add the business logo/photo (optional, existing flow).
6. Continue to the correct Boss dashboard.

The selected mode must be persisted in the database. Do not rely on AsyncStorage, client state, user metadata, or a query parameter as the source of truth. The server must validate the allowed values and set the mode only while creating the tenant. Invited employees inherit the tenant's mode; they must never select or override it during invitation acceptance.

If the database migration is not yet deployed, the app must fail safely with a clear setup message rather than pretending the mode was saved.

## 3. Mode behavior

### General Business Mode

Keep the standard business experience:
- POS and cart.
- Product catalogue, SKU/barcode, unit, cost and selling price.
- Automatic stock deduction on confirmed sale.
- Central warehouse and independent store/branch stock.
- Stock receiving, adjustments, transfers and immutable movement history.
- Per-location low-stock thresholds, alarms and notifications.
- Customers, suppliers, expenses, debts, returns/refunds and reports as permitted by role.

### Pharmacy Mode

Keep the shared POS and inventory foundation, then enable pharmacy-specific capabilities:
- Medicine catalogue fields such as generic/brand name, strength, dosage form and unit.
- Batch/lot tracking with quantity per batch and per stock location.
- Manufacture and expiry dates where supplied by the manufacturer.
- Expiry alerts at configurable lead times and a hard block against dispensing expired stock.
- FEFO (First Expiry, First Out) allocation: eligible stock with the earliest expiry is selected first.
- Pack/strip/tablet/bottle/ml unit and pack-conversion support without losing stock precision.
- Prescription capture and dispensing workflow where applicable to the medicine and local rules.
- Pharmacy-specific permissions, audit events and reports.

Do not treat every medicine as requiring a prescription. Prescription controls must be driven by configured medicine classification and applicable local regulatory requirements. Do not allow a cashier role to bypass pharmacist/authorized-dispensary controls.

## 4. Central Main Stock and multiple stores

Model stock by physical inventory location. A business may have:
- One central Main Stock / warehouse location.
- One or more store/branch locations.
- More branches as the Boss's plan permits.

The Boss can view and manage all locations belonging to their own business. Employees are assigned to one or more explicit locations and see only stock, low-stock alerts, transfers and operational records for their authorized locations. A Duka A employee must not be able to query Duka B stock by changing a client-supplied branch ID.

Main Stock transfers to a store must be auditable:
1. Boss/authorized stockkeeper creates a transfer request with source, destination, product/batch and quantity.
2. Source quantity is reserved or deducted through an atomic server-side operation.
3. Transfer is marked in-transit.
4. Destination staff confirms the actual received quantity.
5. The destination balance is increased only on receipt; shortages/damage are recorded separately.
6. Immutable movement records preserve sender, receiver, timestamps, transfer reference, source and destination.

Transfers must be idempotent and reject negative balances. Main Stock is not a POS sales location unless explicitly configured as a selling location.

## 5. Automatic stock deduction and protection

A completed, server-confirmed sale automatically deducts stock exactly once. No manual stock deduction after checkout is required.

- Online checkout validates and locks the relevant location/batch stock inside one database transaction.
- Client-submitted totals and stock balances are never authoritative.
- Replayed requests and offline sync retries use an idempotency key and cannot deduct stock twice.
- Offline sales are queued locally and marked pending; synchronization reconciles server stock before final confirmation.
- Concurrent sales cannot oversell the same available quantity.
- Returns restore stock only when the item is physically accepted back into sellable stock. Damaged, opened, recalled or expired pharmacy items must be recorded in a non-saleable/quarantine state instead of increasing sellable quantity.
- All changes create append-only stock movement/audit records.

## 6. Low-stock alarms and notifications

Each product can have a reorder threshold per inventory location. When a location's available stock crosses from above the threshold to at-or-below the threshold:

- Create one low-stock event for that product/location/threshold crossing.
- Play a short 3–5 second sound on an active authorized POS device when sound is enabled.
- Send an in-app notification and, where permissions/provider support it, a device push notification.
- Include product name, location name, remaining quantity and recommended action.
- Notify the Boss for any of their business locations.
- Notify only staff explicitly assigned to the affected location and authorized to receive stock alerts.
- Do not repeatedly alarm while the same low-stock condition remains active. Re-arm only after replenishment moves the balance above the threshold, unless the Boss configures a separate reminder interval.
- If sound or push permission is unavailable, retain the in-app visual alert and show the permission state clearly.

Pharmacy Mode adds batch-level near-expiry and expired-stock alerts. Expiry notifications must identify medicine, batch, location, expiry date and quantity. Expired stock is blocked from POS/dispensing.

## 7. Data and authorization principles

Proposed data model additions (final names and constraints must be aligned with the actual migration chain before DDL is written):
- `shops.business_mode`: constrained to `general_business` or `pharmacy`.
- Inventory locations/branches: explicit location type such as `warehouse` or `store`, tenant ownership, active status and unique primary warehouse constraints.
- Branch/location memberships: explicit active user assignments.
- Branch/location stock balances and stock movement ledger.
- Pharmacy medicine metadata and batch/lot records with expiry dates.
- Batch/location balances or a single normalized inventory ledger that can prove batch quantities at each location.
- Low-stock and expiry alert events with deduplication/re-arm state.

Security requirements:
- Tenant ownership is checked server-side on every RPC.
- Location membership is required for employee reads and mutations; Boss access is limited to their own tenant.
- Managers receive only the locations and permissions explicitly granted to them.
- Super Admin remains limited to platform-level aggregates, subscription revenue and authorized platform operations. No routine access to private tenant stock, sales, profit, customer records or transaction ledgers.
- RLS must protect direct table reads; all stock mutations use narrow SECURITY DEFINER RPCs with fixed search_path, auth.uid() checks, explicit grants and audit records.
- Do not use client-side mode checks as authorization. UI hiding is not a security boundary.

## 8. Safe migration and rollout

The repository already documents migration-history drift between checked-in SQL and the connected Supabase project. It also has an unmerged branch-aware rollout chain (branch schema, inventory, checkout, transfer, financial attribution and daily closing) in separate draft PRs.

Therefore:
1. Reconcile the connected project's actual migration history with trusted source SQL before adding or applying new DDL.
2. Review the existing branch rollout PR chain and reuse it where safe; do not create a second competing branch schema.
3. Test the complete migration chain in a disposable PostgreSQL/Supabase environment first.
4. Backfill each existing shop to its default inventory location and compare every product's pre/post stock total. Require exact parity before switching reads.
5. Preserve existing sales, payments, refunds, customers, debts, expenses, memberships and subscriptions.
6. Keep pharmacy-specific columns nullable or in separate pharmacy tables so General Business Mode is unaffected.
7. Deploy the matching client and database changes together behind a tenant-scoped feature gate.
8. Do not run Production migrations, promote a deployment, merge a draft PR or change billing without explicit owner approval.

## 9. Acceptance tests

- New Boss can select either mode; the saved tenant mode is returned by the server after registration.
- Existing shops continue as General Business Mode without data loss.
- Invited employees inherit the business mode and cannot change it.
- A pharmacy tenant sees pharmacy fields/workflows; a general tenant does not see irrelevant pharmacy controls.
- Boss sees Main Stock and all own stores; Duka A employee sees only assigned Duka A data.
- Cross-tenant and cross-branch ID substitution is denied by RLS/RPC tests.
- Transfer request, dispatch, receipt, partial receipt and retry are idempotent and fully audited.
- Confirmed sale deducts stock exactly once; concurrent checkout cannot oversell.
- Low-stock alert fires once on threshold crossing, not on every refresh or sync retry.
- Boss receives the affected store alert; employees in other stores do not.
- Pharmacy FEFO selects the earliest eligible expiry batch; expired batches cannot be sold or dispensed.
- Returns of sellable items restore the correct batch/location; damaged or expired returns are quarantined.
- Offline checkout, retry, conflict handling and notification re-arm behavior pass device tests.
- TypeScript, Expo web export, SQL integration, RLS tests and Android device tests pass before release.

## 10. User-facing language

Use concise, easy Swahili-first labels with English support:
- Aina ya Biashara / Business Type
- General Business Mode
- Pharmacy Mode
- Main Stock / Ghala Kuu
- Maduka / Branches
- Hamisha Stock / Transfer Stock
- Stock Inakaribia Kuisha / Low Stock
- Dawa Inakaribia Expiry / Near Expiry
- Dawa Imeisha Muda / Expired Medicine

The experience must remain mobile-first, thumb-friendly, fast and consistent with the approved GUNX navy, emerald and metallic-gold brand system.

## 11. Implementation progress

Initial implementation slice on `feature/business-modes-pharmacy`:
- Boss onboarding now requires an explicit General Business Mode or Pharmacy Mode selection.
- The selected mode is sent to an authenticated two-argument shop-creation RPC and stored on the tenant.
- Existing tenants resolve to General Business Mode when the additive mode column is not yet installed; unexpected lookup failures stop access rather than guessing.
- A migration and disposable PostgreSQL/static checks cover supported values, owner membership, execution grants and direct-update protection.

Still pending: full mode-specific pharmacy catalogue/dispensing screens, batch-level inventory and FEFO, Main Stock/location transfer implementation, location-specific alert delivery, and reconciliation of the existing branch-rollout PR chain. This first slice does not claim those workflows are complete.
