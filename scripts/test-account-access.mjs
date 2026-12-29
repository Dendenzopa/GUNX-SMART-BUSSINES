import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createShopForVerifiedNewOwner, verifyAccountAccess } from "../src/domain/accountAccess.mjs";

const userId = "user-1";
const shopId = "shop-1";
const authGate = readFileSync("src/components/AuthGate.tsx", "utf8");

assert.match(authGate, /createShopForVerifiedNewOwner\(/, "onboarding uses the verified-owner gate");
assert.match(authGate, /if \(!supabaseConfigured\) return <SafeAreaView/, "missing Supabase configuration does not render protected children");

function makeApi(overrides = {}) {
  const calls = [];
  const api = {
    getUser: async () => ({ data: { user: { id: userId, identities: [{ provider: "google" }] } }, error: null }),
    getSession: async () => ({ data: { session: { user: { id: userId } } }, error: null }),
    isPlatformAdmin: async () => ({ data: false, error: null }),
    getMemberships: async id => {
      calls.push(["memberships", id]);
      return { data: [], error: null };
    },
    getOwnedShopIds: async () => ({ data: [], error: null }),
    getShop: async id => ({ data: { id, owner_id: userId, business_mode: "general_business" }, error: null }),
    ...overrides
  };
  return { api, calls };
}

const ownerMembership = { shop_id: shopId, user_id: userId, role: "owner" };
const staffMembership = { shop_id: shopId, user_id: userId, role: "manager" };

{
  const { api } = makeApi({
    getMemberships: async () => ({ data: [ownerMembership], error: null })
  });
  assert.equal((await verifyAccountAccess(userId, api)).kind, "member", "existing owner with membership is routed as a member");
}

{
  const { api } = makeApi({
    getOwnedShopIds: async () => ({ data: [{ shop_id: shopId }], error: null })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.kind, "error");
  assert.equal(result.reason, "owner_membership_missing", "existing owner without membership is recovery, not onboarding");
}

{
  const { api, calls } = makeApi();
  assert.equal((await verifyAccountAccess(userId, api)).kind, "new_owner", "a verified account with no shop can onboard");
  assert.equal(calls[0][1], userId, "membership lookup is scoped to the verified Auth user");
}

{
  const { api } = makeApi({
    getOwnedShopIds: async () => ({ data: [{ shop_id: shopId }], error: null })
  });
  let createCalls = 0;
  const result = await createShopForVerifiedNewOwner(userId, api, async () => {
    createCalls += 1;
    return { data: "duplicate-shop", error: null };
  });
  assert.equal(result.access.reason, "owner_membership_missing");
  assert.equal(createCalls, 0, "create_shop is never called for an existing owner");
}

{
  const { api } = makeApi({
    getOwnedShopIds: async () => ({ data: null, error: { code: "PGRST202", message: "function not found" } })
  });
  let createCalls = 0;
  const result = await createShopForVerifiedNewOwner(userId, api, async () => {
    createCalls += 1;
    return { data: "unsafe-shop", error: null };
  });
  assert.equal(result.access.reason, "missing_function");
  assert.equal(createCalls, 0, "missing ownership verification fails closed");
}

{
  const { api } = makeApi();
  let createCalls = 0;
  const result = await createShopForVerifiedNewOwner(userId, api, async () => {
    createCalls += 1;
    return { data: shopId, error: null };
  });
  assert.equal(result.access.kind, "new_owner");
  assert.equal(result.data, shopId);
  assert.equal(createCalls, 1, "shop creation is allowed only after verified empty ownership and membership");
}

{
  const { api } = makeApi({
    getMemberships: async () => ({ data: [staffMembership], error: null })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.kind, "member");
  assert.equal(result.membership.role, "manager", "staff retains its assigned role");
}

{
  const { api } = makeApi({
    isPlatformAdmin: async () => ({ data: true, error: null }),
    getMemberships: async () => { throw new Error("admin must not inherit tenant context"); }
  });
  assert.equal((await verifyAccountAccess(userId, api)).kind, "platform_admin");
}

{
  const { api } = makeApi({
    isPlatformAdmin: async () => ({ data: null, error: { code: "XX000", message: "RPC unavailable" } }),
    getMemberships: async () => ({ data: [staffMembership], error: null })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.kind, "member", "a verified ordinary membership may remain usable after admin RPC failure");
  assert.notEqual(result.kind, "platform_admin", "admin RPC failure never grants Super Admin");
}

{
  const { api } = makeApi({
    isPlatformAdmin: async () => ({ data: null, error: { code: "XX000", message: "RPC unavailable" } })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "admin_rpc_failed", "unverified admin status cannot grant onboarding or platform access");
}

{
  const { api } = makeApi({
    getMemberships: async () => ({ data: null, error: { code: "42501", message: "permission denied by row-level security policy" } })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.kind, "error");
  assert.equal(result.reason, "rls_denied", "membership query failures are not treated as an empty result");
}

{
  const { api } = makeApi({
    getMemberships: async () => ({ data: null, error: { code: "PGRST205", message: "table not found" } })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "missing_table");
}

{
  const { api } = makeApi({
    getShop: async () => ({ data: null, error: { code: "42703", message: "column owner_id does not exist" } }),
    getMemberships: async () => ({ data: [ownerMembership], error: null })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "missing_column");
}

{
  const { api } = makeApi({
    getOwnedShopIds: async () => ({ data: [{ shop_id: "shop-1" }, { shop_id: "shop-2" }], error: null })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "multiple_owned_shops");
}

{
  const { api } = makeApi({
    getMemberships: async () => ({ data: [ownerMembership, { ...staffMembership, shop_id: "shop-2" }], error: null })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "multiple_memberships");
}

{
  const { api } = makeApi({
    getUser: async () => ({ data: { user: null }, error: { status: 401, message: "JWT expired" } })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "session_invalid", "expired sessions cannot access protected routes");
}

{
  const { api } = makeApi({
    getMemberships: async () => ({ data: [ownerMembership], error: null })
  });
  assert.equal((await verifyAccountAccess(userId, api)).kind, "member", "Google OAuth sessions are verified using their Auth user and active session");
}

{
  const { api, calls } = makeApi({
    getUser: async () => ({ data: { user: { id: "switched-user" } }, error: null })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "invalid_user");
  assert.equal(calls.length, 0, "account switching is rejected before membership lookup");
}

{
  const { api } = makeApi({
    getOwnedShopIds: async () => ({ data: null, error: { message: "fetch failed" } })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "network_error", "network interruption cannot become a no-shop result");
}

{
  const { api } = makeApi({
    getMemberships: async () => ({ data: [{ ...staffMembership, user_id: "another-user" }], error: null })
  });
  const result = await verifyAccountAccess(userId, api);
  assert.equal(result.reason, "invalid_membership", "a membership for another user cannot authorize a shop");
}

console.log("Account access verification regression tests passed.");
