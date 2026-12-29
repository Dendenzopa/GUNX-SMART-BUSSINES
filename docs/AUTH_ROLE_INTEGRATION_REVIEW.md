# Authentication and role-permission integration review

Date: 2026-11-30
Target: integration/gunx-release-2026-11-30

## Current decision

Do not merge PR #7, #9, or #10 directly into this integration branch yet. Their Git histories are divergent, and the authentication changes overlap in `src/components/AuthGate.tsx`. PR #10 also carries a large platform-analytics ancestry and modifies `App.tsx`, offline sales storage, and RLS migration `0021_role_scoped_dashboard_reads.sql`.

This review is a gate document, not a claim that the code has been integrated or that production has changed.

## Verified branch relationships

- PR #7: `feature/email-auth-recovery` -> `main`; head `90e414943e4be11389bdec6ff2474e062dbc6738`; mergeable=false at review.
- PR #9: `feature/phone-login-and-auth-polish` -> `feature/email-auth-recovery`; head was `dfdb459f4cb5de0bb97d5ce1a28b6736cde2a8f0` before the isolated fix below; mergeable=false at review.
- Comparing PR #7 base to PR #9 head showed divergence: PR #9 was 2 commits ahead and 10 behind; only `src/components/AuthGate.tsx` appeared in the compare file list. This is not safe to resolve by changing the PR base blindly.
- PR #10: `feature/role-aware-dashboards` is based on `feature/platform-owner-analytics`, not PR #7/#9. Compared with `main`, it is 47 commits ahead and 26 behind at review, with changes to `App.tsx`, `AuthGate.tsx`, offline storage, and migration 0021.

## Concrete authentication defect fixed in isolation

PR #9's E.164 phone validation regex was over-escaped in the TypeScript source:
`/^\\\\+[1-9]\\\\d{7,14}$/`
It would not correctly validate normal international phone numbers such as `+2557XXXXXXXX`.

The isolated PR #9 branch was updated on 2026-11-30:
- Commit: `4352f5a3e72b937b33fe7d8d927bf18a43146b02`
- Correct expression: `/^\\+[1-9]\\d{7,14}$/`
- This fix is on `feature/phone-login-and-auth-polish` only. It has NOT yet been brought into the release integration branch.
- No CI workflow run was returned for this commit at the time of review; do not treat it as tested.

## Required reconciliation before code integration

1. Rebase or reconstruct the email recovery and phone login work on one clean integration ancestry. Preserve email signup, resend confirmation, PKCE/code exchange, recovery flow, native deep links, and web redirects.
2. Keep phone sign-in restricted to already provisioned employee accounts. Do not silently create employee accounts from arbitrary phone numbers. Require E.164 normalization and test Tanzania +255 cases.
3. Integrate role context only after authentication session state is resolved. Clear role, tenant and platform-admin state immediately on sign-out/account switch. Treat the server/RLS as authoritative; navigation visibility is not authorization.
4. Resolve the PR #10 platform-analytics dependency separately. Preserve Super Admin privacy boundaries: platform aggregates only; no routine tenant sales, profit, customer or transaction access.
5. Review migration 0021 against the exact migrations already in the target chain. Confirm every dropped policy name exists or is safely conditional; inspect effective policies after migration, not just newly created policies.
6. Verify owner/manager/cashier/stockkeeper permissions with authenticated users in separate tenants. Test direct REST/RPC calls, not only hidden dashboard tabs.
7. Review offline caches and pending sales for account/role switching. Cached data must not cross user or tenant boundaries; no employee may inherit an owner's cached snapshot.
8. Verify debt collection RPC ownership, row locking, positive amounts, supported payment methods, and no overpayment under concurrency.
9. Add automated tests for login/logout/session recovery, role changes, tenant isolation, direct unauthorized reads/writes, offline cache separation, and RLS regression.

## Migration 0021 review flags

The proposed migration narrows SELECT policies for sales, sale_items, payments, debts, debt_payments, refunds and stock_movements, and removes direct inserts for key ledger tables. Before it can be accepted:
- Verify that existing policy names being dropped match the actual deployed schema and that no broader permissive policy remains (Postgres permissive policies combine with OR).
- Verify all write paths still work only through the intended authenticated, audited RPCs; inspect EXECUTE grants and SECURITY DEFINER ownership/search_path.
- Verify cashier visibility is limited to their own sales/debts/payments and that customer-related joins cannot widen access.
- Verify stockkeeper read/write scope is branch-aware once branch membership is integrated. The current migration explicitly defers branch-level scoping.
- Verify manager access is consistent with the approved permission matrix and does not expose subscription/platform administration.
- Test RLS with real JWT claims and at least two tenants; do not rely on SQL editor/service-role tests.

## Integration status

- No PR was merged.
- No production migration was applied.
- No production deployment was performed.
- The release integration branch still requires the actual code reconciliation and CI/device/RLS tests.


## 2026-11-30 follow-up: current main baseline and production evidence

The current `main` branch already contains a newer authentication implementation than the historical PR #7/#9/#10 snapshots. Do not overlay those stale AuthGate files on top of current main. The current implementation includes:
- Owner onboarding with atomic `create_shop` followed by explicit verification that the signed-in user has an `owner` membership.
- Employee invitation onboarding bound to a normalized Tanzanian phone number, invite token, SMS verification, and server-side `accept_shop_invitation`.
- Existing-account OTP login uses `shouldCreateUser: false`; arbitrary employee self-registration without an invitation is blocked.
- Role lookup rejects unknown roles and multiple shop memberships instead of choosing a tenant arbitrarily.
- Platform admins are assigned no tenant context even if a stale membership row exists.
- Manager permissions are stored in `shop_member_permissions`, with owner-only grant assignment and server-side RPC/RLS enforcement.

### New integration-branch code change

Updated `src/components/AuthGate.tsx` on the integration branch:
- Clear `shopId`, `shopRole`, `needsShop`, and platform-admin state immediately when membership resolution starts.
- If the membership/admin lookup promise rejects, clear all tenant/role context and set `membershipCheckError`; the dashboard remains blocked.
- Commit: `1706fd515d49967e1d863b33b3a4ad0499a0ad3e`

This closes a stale-context failure path: a rejected network/RPC promise must not leave the previous account's tenant ID available to the app.

### Added automated contract checks

- Added `scripts/test-auth-role-rls-contract.mjs`.
- Added `npm run test:auth-role-rls`.
- CI now runs the auth/role contract test and the existing account-recovery security test on the integration branch.
- CI push trigger now includes `integration/gunx-release-2026-11-30`.
- Commits:
  - `0482cb32abd55006b6e8da47f1e5c4544ed4201a` — static auth/RLS contract test.
  - `4bd818f4f79ea23b5dd7828770f489e439109fac` — package script.
  - `7421090685c7cbe7bfeb3a5f8d11125eab42f6fe` — CI integration.

### Read-only Production database snapshot

The current Production migration ledger was refreshed on 2026-11-30. It contains migrations through `20261128212005_staff_sales_row_scope`. Production has one existing `owner` membership and no manager, cashier, or stockkeeper memberships. Therefore:
- We can inspect effective RLS policies and run a limited owner/non-member visibility probe.
- We cannot honestly claim a live multi-role or cross-tenant integration test: there are no separate employee or second-tenant fixtures in Production.
- Do not create synthetic employee accounts or business rows in Production merely to make a test pass. Use a disposable PostgreSQL/Supabase staging project with two tenants and separate owner/manager/cashier/stockkeeper users for the full matrix.

### Effective Production RLS observations

The read-only `pg_policies` inspection confirms current role-aware policies are active for the inspected business tables. Sales are limited to owners, a cashier's own `created_by` rows, or explicit manager `sales.view` / `reports.view` grants. Sale items inherit the parent sale scope. Payments require owner, cashier-own-sale, or explicit `payments.view`. Expense visibility is owner or explicit `expenses.manage`. Refund history is owner or explicit `refunds.manage`. Stock movement reads are owner, stockkeeper, or explicit `stock.manage`. Product cost is exposed through a role-aware RPC rather than the direct client SELECT grant.

The Security Advisor also reports:
- Six RLS-enabled tables with no direct policies (`app_installations`, `app_user_activity`, `checkout_requests`, `platform_admins`, `shop_invitations`, `shop_member_permissions`). These appear intentionally closed to direct client access; verify their trusted RPC/Edge Function access paths rather than adding broad policies.
- Two mutable search-path warnings for `gunx.lock_report_stock` and `gunx.lock_submitted_report`; these are follow-up hardening items.
- A warning for authenticated-executable SECURITY DEFINER RPCs. These are intentional public RPC entry points only if each function body performs strict authorization and EXECUTE grants are restricted; review each function rather than blanket-revoking required app RPCs.
- Leaked-password protection is disabled in Supabase Auth and should be enabled before production release.

### Test and release status

The new static contract tests are not a substitute for executing the app with separate JWTs against two tenants. The integration branch must pass GitHub Actions, then a disposable two-tenant RLS test matrix, before branch operations, Pharmacy, or GUNX AI are layered on. No Production migration or deployment was performed by this review.
