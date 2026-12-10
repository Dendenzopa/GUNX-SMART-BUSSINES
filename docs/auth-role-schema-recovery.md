# Auth and role schema recovery — preflight

Status: draft safety gate; **not a production database repair**.

## Confirmed failure

The web app's `AuthGate` verifies a signed-in user by calling:

- `public.is_platform_admin()`
- `public.shop_members` filtered by the current Auth user ID

The current GUNX Supabase project is healthy, but the inspected `public` schema has no application tables. Its migration ledger contains only the reset migration `20261210111832_reset_gunx_app_keep_auth`. The Auth user directory and the application schema are separate; retaining Auth users does not recreate shop memberships, business tables, or RLS policies.

## Required schema contract

A valid restore must provide, at minimum:

- `public.shops` and `public.shop_members`, including tenant and role columns.
- Authenticated SELECT permission and an RLS policy that lets a user verify only their own membership and authorized peer memberships.
- `public.is_shop_member(uuid)` with a restricted SECURITY DEFINER implementation and authenticated EXECUTE grant.
- `public.platform_admins` and `public.is_platform_admin()`, with no client self-promotion path and authenticated EXECUTE grant.
- The remaining tables, RPCs, policies, triggers, storage buckets/policies and branch/pharmacy schema required by the restored app.

The source baseline for the first membership objects is represented in `0001_initial_schema.sql`, `0002_membership_rls.sql` and `0018_platform_owner_analytics.sql`. This is not, by itself, a complete current-schema bootstrap.

## Why this PR does not replay old migrations

The migration recovery checkpoint says the 24 timestamped migrations were recovered exactly from the pre-reset live migration ledger. It also explicitly says not to replay them against the live project and warns that the older numbered migrations have duplicate prefixes (including 0010 and 0011) and are not a clean ordered replacement.

The present live ledger is different because the reset migration replaced the old migration history. Replaying the historical SQL as if it were a fresh ordered chain could fail on missing dependencies or produce a schema that differs from the last working production schema. A correct repair needs a verified pre-reset schema snapshot/backup or a fully reconstructed, isolated bootstrap that is tested end-to-end before any production operation.

## Required release sequence

1. Locate and verify a pre-reset Supabase backup/PITR restore point, if available. Restore to a separate recovery project or otherwise inspect the backup without overwriting the current project.
2. If no backup is available, reconstruct a canonical baseline from the last pre-reset source and exact historical migration SQL. Resolve ordering and dependency questions explicitly; do not infer migration order from duplicated numeric prefixes.
3. Test the complete bootstrap against a disposable PostgreSQL/Supabase environment, including all app tables, RPCs, RLS policies, Storage policies, branch inventory, daily close and Pharmacy/FEFO features.
4. Test Google owner sign-in, owner onboarding, employee invite/phone access, Super Admin role resolution, and direct REST/RPC authorization with separate user JWTs.
5. Only after review and separate explicit approval, schedule a production migration/restore. This PR authorizes no production change.

## Guard added by this PR

`npm run test:auth-role-schema-recovery` verifies that the source contains the key membership and platform-admin schema contracts and that the AuthGate fails closed. It is a repository preflight only; it does not connect to Supabase or certify live schema state.
