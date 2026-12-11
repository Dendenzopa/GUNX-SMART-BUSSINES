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


## 2026-11-30 follow-up: authentication matrix and feature-chain audit

### Authentication / RLS CI result

- Integration PR #58 head: `3c22d983396c084515faa6114525ae68d4bbfd8b`.
- GitHub Actions run `46391492671` completed successfully.
- TypeScript, refund regression, invitation migration checks, auth/role static contracts, account recovery, platform privacy, product-photo/premium UI checks, splash-logo preparation, and Expo web export passed.
- Disposable PostgreSQL employee-invitation lifecycle, four-migration/refund/platform-privacy/Storage RLS checks, and the two-tenant role fixture job all passed.
- The two-tenant fixture covers owner A, owner B, manager A, cashier A, stockkeeper A, and a non-member.
- Fixture limitation: the script creates/replaces selected permission helper and stock-movement policy objects inside the disposable database. Therefore this is a useful PostgreSQL role/tenant regression fixture, but not yet a complete proof of every deployed Production policy or a full end-to-end REST/RPC matrix. Retain read-only Production checks and a separate Supabase staging JWT test as release gates.
- PR #58 remains Draft and unmerged. No Production migration/deployment was performed.

### Feature branch ancestry / CI audit

- PR #11 -> #12 -> #13 form a dependency chain rooted in PR #10's `feature/platform-owner-analytics` / `feature/role-aware-dashboards` ancestry. Comparing these heads with current `main` shows a large divergent history (PR #11 head was 50 commits ahead and 26 behind; PR #12 53 ahead/26 behind; PR #13 106 ahead/26 behind at audit). Do not merge these stacked PRs directly into the current integration branch or blindly rebase them; reconstruct/review the branch, cost-privacy and branch changes on the current main-based integration ancestry, preserving only needed changes.
- PR #12 head CI run `45258363910`: success on its own stacked branch.
- PR #13 head CI run `45263119529`: success on its own stacked branch. This does not prove compatibility with PR #58/current main-based integration.
- PR #56 General Business / Pharmacy mode head CI run `46347335850`: success; branch is 20 commits ahead of main and 0 behind main. It is a cleaner integration candidate, but still overlaps `App.tsx` and `AuthGate.tsx` with other features and has not been merged or migrated to Production.
- PR #57 Pharmacy dashboard/POS UI integration currently has no workflow run returned for head `37de9f4c741ce7c0665955b23b0588604ddfe8e0`. Treat as unverified until a fresh CI run passes.
- PR #55 GUNX AI head CI run `46357985516`: success on its own main-based branch. It overlaps `App.tsx` with PR #57 and must be reconciled deliberately. Live AI provider quota/billing and tenant-scoped staging tests remain release gates.
- Vercel preview status on the integration PR has failed due to the Free plan daily deployment limit (100 deployments/day). This is an external preview quota constraint, not a GitHub Actions failure.

### Next integration sequence

1. Keep PR #58 unmerged while staging JWT/RLS verification and final review are outstanding.
2. Reconstruct the cost-privacy and branch foundation/operations changes against the current integration ancestry, rather than importing their old divergent ancestry wholesale.
3. Integrate and test PR #56's business-mode contract; rerun CI and inspect migration compatibility against the integration schema.
4. Resolve PR #57's missing CI and App.tsx overlap; keep Pharmacy checkout blocked until the batch/FEFO RPC exists.
5. Reconcile PR #55 GUNX AI with the final App.tsx and Boss dashboard; verify provider quota, rate limits, privacy and tenant isolation.
6. Only then proceed to Pharmacy batch/expiry/FEFO/alerts and final release gates.
