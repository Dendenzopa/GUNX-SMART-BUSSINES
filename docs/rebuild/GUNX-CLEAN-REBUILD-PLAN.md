# GUNX SMART BUSINESS — Clean Rebuild Plan

## Goal
Rebuild the application database foundation from a clean, reproducible migration sequence while preserving existing Supabase Auth identities and the approved application experience.

## Non-negotiable safety rules
- Never drop, truncate, recreate, or migrate `auth.users` as part of the business-schema rebuild.
- Never apply experimental SQL to the live Production project.
- Never expose or embed a service-role key in client code, Expo builds, or repository files.
- No demo/seed business records.
- Tenant isolation and role-based access must be tested before any Production deployment.
- Keep the approved Stock, POS, and Owner dashboard designs; this work is database and integration recovery, not a UI redesign.
- Do not merge or deploy without explicit approval.

## Rebuild stages
1. Inventory every migration, RPC, table, policy, trigger, storage policy, and application query.
2. Map dependencies and resolve duplicate legacy migration prefixes and timestamp collisions.
3. Design one canonical, ordered baseline for a new empty PostgreSQL/Supabase database. Preserve the historical migrations as audit evidence; do not replay them blindly.
4. Run the complete baseline sequentially against disposable PostgreSQL in GitHub Actions.
5. Test Auth-to-shop onboarding, membership roles, two-tenant isolation, branch access, stock movement idempotency, checkout/refunds, debts, pharmacy batches/FEFO, and daily closing.
6. Verify app query/RPC compatibility and build targets.
7. Only after review and explicit approval, plan a controlled Production recovery that leaves Auth identities untouched.

## Known recovery facts
- The current Production project was inspected as healthy at the project level, but its `public` schema had no application tables.
- Existing Auth users were intended to survive the reset and must remain untouched.
- Existing repository migrations include duplicate numeric prefixes (`0010`, `0011`) and duplicate timestamp versions, so the directory is not a safe clean-room migration sequence as-is.
- The repository documentation explicitly warns against blindly replaying the recovered historical migration directory.
- Previous CI checked multiple migration subsets independently; passing those checks does not prove that the entire schema can be built sequentially from zero.

## Acceptance criteria
- A brand-new disposable database can be built from the canonical sequence with one command and no manual ordering.
- The sequence completes with strict error handling (`ON_ERROR_STOP`).
- Required tables, indexes, functions, triggers, grants, RLS enablement, and policies are verified.
- A two-tenant security matrix proves cross-tenant reads/writes are denied.
- Auth identities are not modified by any migration.
- No production write occurs during this rebuild branch.
