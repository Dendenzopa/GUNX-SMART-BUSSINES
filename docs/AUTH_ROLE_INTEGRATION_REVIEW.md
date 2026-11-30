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
