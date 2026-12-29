import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/20261229170000_safe_shop_onboarding_check.sql", "utf8");
const authGate = readFileSync("src/components/AuthGate.tsx", "utf8");

assert.match(migration, /function public\.can_start_shop_onboarding\(\)/i);
assert.match(migration, /security definer/i);
assert.match(migration, /auth\.uid\(\)/i);
assert.match(migration, /from public\.shops/i);
assert.match(migration, /s\.owner_id\s*=\s*\(select auth\.uid\(\)\)/i);
assert.match(migration, /from public\.shop_members/i);
assert.match(migration, /sm\.user_id\s*=\s*\(select auth\.uid\(\)\)/i);
assert.match(migration, /revoke all on function public\.can_start_shop_onboarding\(\) from public, anon/i);
assert.match(migration, /grant execute on function public\.can_start_shop_onboarding\(\) to authenticated/i);
assert.match(authGate, /rpc\("can_start_shop_onboarding"\)/);
assert.match(authGate, /typeof onboardingCheck\.data !== "boolean"/);
assert.match(authGate, /setNeedsShop\(true\)/);
assert.match(authGate, /Akaunti hii ina historia ya biashara au uanachama/);

console.log("Safe shop onboarding RPC contract passed. This static test does not prove the migration is applied to live Supabase.");
