# Authentication and owner recovery behavior

The client verifies the Supabase Auth user and active session before checking access. Platform-admin status is accepted only from a successful `is_platform_admin()` result. A verified shop membership can continue to its existing role-scoped dashboard if that separate admin check fails; an admin failure never creates Super Admin access.

Before showing new-business onboarding, the client requires a successful, authenticated `get_my_owned_shop_ids()` RPC and a successful empty membership query. The RPC must return only the `shop_id` values for rows where `shops.owner_id = auth.uid()`, using a narrowly scoped `SECURITY DEFINER` implementation with a fixed search path and execute permission limited to `authenticated`. This repository change does not add or apply that database function. Until it exists and is verified in the target schema, onboarding fails closed rather than treating an unavailable owner lookup as “no business.”

An owned shop without a matching membership is shown as an account-recovery issue. Multiple owned shops or memberships are never selected automatically. The application does not repair membership rows or modify database data.

The client checks ownership immediately before invoking the existing `create_shop` RPC. Preventing duplicates across simultaneous sessions also requires an atomic database-side owner uniqueness/creation guard; this code-only change does not add or apply that database change.
