# Empty membership recovery guard

## Change

When an authenticated user has no visible `shop_members` row, AuthGate now stops before the new-business onboarding screen and displays a recovery message. It does not call `create_shop` or assume that the user has never owned a business.

## Why this is fail-closed

The checked-in RLS baseline makes `shops` SELECT membership-scoped through `is_shop_member(id)`. A browser/mobile client therefore cannot reliably distinguish:
- a genuinely new account with no shop; and
- an existing owner whose membership row is missing or hidden by RLS.

Treating an empty membership result as proof of a new account risks creating a duplicate shop. The client must not work around RLS by querying unrestricted data.

## Remaining work

This guard intentionally prioritizes protection of existing business data. It also means first-time users with no membership cannot currently complete owner onboarding through this path.

To restore onboarding safely, first verify the actual live schema and create/review a narrowly scoped authenticated RPC that uses `auth.uid()` internally and returns only the current user's own shop ownership status (and, if appropriate, the exact shop ID). Test it against the real RLS model in an isolated database. Only then should AuthGate distinguish a new user from an existing owner with a missing membership.

No SQL is applied by this change. No Supabase project, Auth user, shop, membership, or business record is modified.
