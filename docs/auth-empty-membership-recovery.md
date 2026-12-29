# Safe shop onboarding verification

## Problem

The shops SELECT policy is membership-scoped. A successful empty shop_members query therefore cannot, by itself, prove that an account is new. Sending every empty result to create_shop risks creating a second business for an existing owner. It can also misroute an existing employee account if its membership is unavailable.

## Proposed database contract

Migration 20261229170000_safe_shop_onboarding_check.sql adds the read-only authenticated RPC public.can_start_shop_onboarding().

- It binds every lookup to auth.uid(); the client cannot submit another user's ID.
- It checks both shops.owner_id and shop_members.user_id inside a narrowly scoped SECURITY DEFINER function.
- It returns only a boolean. It does not return shop IDs or any other user's data.
- It never inserts, updates, deletes, or repairs a shop or membership.
- Execution is revoked from PUBLIC and anon and granted only to authenticated.

AuthGate now uses this RPC only when the membership query succeeds but returns no row:
- true: no ownership or membership history exists, so normal first-time owner onboarding may proceed.
- false: the account has existing business/member history; dashboard remains locked and no duplicate shop is created.
- RPC missing, failing, or returning an unexpected value: fail closed with a clear recovery message.

## Deployment and safety status

The migration is committed as source code only. It has NOT been applied to Supabase. Until the migration is reviewed against the live schema and deliberately applied to the confirmed project qejfhjpopsgaeuqygihr, AuthGate will fail closed if the RPC is unavailable. Do not run this migration against another project or replay it if the function is already present.

No shop, membership, Auth user, sales, stock, customer, or other business record is modified by this migration. It does not disable or bypass RLS for client queries.
