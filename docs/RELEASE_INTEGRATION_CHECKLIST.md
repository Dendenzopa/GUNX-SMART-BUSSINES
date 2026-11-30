# GUNX SMART BUSINESS — Release Integration Checklist

Integration branch: `integration/gunx-release-2026-11-30`
Base: `main`
Status: active integration workspace; not approved for production.

## Dependency order

1. Authentication and authorization
   - Reconcile email confirmation/password recovery (PR #7) with phone login (PR #9).
   - Reconcile platform owner analytics (PR #10 prerequisite) and role-aware dashboard reads.
   - Verify Boss, employee, branch, and Super Admin role boundaries server-side.
   - Verify tenant isolation and product cost/customer/transaction privacy with RLS and RPC tests.
2. Branch foundation and operations
   - Integrate branch schema/staff-branch assignment (PR #12) before branch-aware POS and stock operations (PR #13).
   - Verify branch stock backfill, branch access, atomic checkout/receiving, and movement/payment attribution.
3. Business modes
   - Integrate General Business / Pharmacy mode migration and registration contract (PR #56).
   - Integrate dashboard/POS mode guards (PR #57) only after branch-aware checkout dependencies are resolved.
4. Pharmacy and GUNX AI
   - Pharmacy must have production-grade batch/lot, expiry, branch stock, FEFO dispensing, expiry alerts, and audited atomic RPC.
   - Generic and branch checkout must reject Pharmacy mode; Pharmacy dispensing must not work offline.
   - Preserve GUNX AI Boss-only launcher, JWT verification, tenant-scoped read-only access, data minimization, and no cross-tenant context.
   - Confirm provider quota/billing, rate limits, usage budgets, and live AI tests before enabling AI.
   - Reconcile overlapping App.tsx changes from PR #55 and PR #57.
5. Final verification and release
   - Run typecheck, web build, migration tests, RLS/role tests, tenant-isolation tests, branch concurrency tests, FEFO concurrency/idempotency tests, offline guards, and AI isolation/live-provider tests.
   - Review every migration against the actual Production schema; apply only through an approved migration/release process with backup and rollback plan.
   - Deploy preview, run smoke tests, then promote to Production only when all gates pass.

## Current known blockers (2026-11-30)

- PR #7, #8, #9, and #10 report `mergeable=false`; resolve/rebase conflicts before integrating.
- PR #11 -> #12 -> #13 is a stacked dependency chain.
- PR #56 -> #57 is a stacked dependency chain.
- PR #55 (GUNX AI) is independent from main and overlaps App.tsx with PR #57.
- Pharmacy batch/expiry/FEFO implementation is not complete in PR #57; the SQL draft is review-only and must not be treated as a migration.
- The previously observed live GUNX AI test failed because the OpenAI project had exhausted its credit/quota. Verify billing and quotas before release.
- Do not assume Production has branch or Pharmacy schema. Re-inspect Production migration ledger and schema immediately before any migration.

## Release safety rules

- No direct merge to `main` or Production deployment while any required gate is failing or unknown.
- Do not grant Super Admin routine access to tenant private sales, profits, customer data, or transaction records.
- Keep all AI queries tenant-scoped and advisory/read-only.
- Pharmacy dispensing must allocate only valid, unexpired batches using FEFO and must be atomic, idempotent, branch-scoped, and audited.
- Record test evidence, migration checksums, deployed commit SHA, and rollback instructions in the release record.
