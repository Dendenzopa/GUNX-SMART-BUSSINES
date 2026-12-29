import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const authGate = readFileSync("src/components/AuthGate.tsx", "utf8");
const emptyMembershipGuard = authGate.indexOf("if (!admin && !membership) {");
const ownershipCheck = authGate.indexOf('supabase.rpc("can_start_shop_onboarding")', emptyMembershipGuard);
const failClosed = authGate.indexOf("onboardingCheck.error || typeof onboardingCheck.data !== \"boolean\"", ownershipCheck);
const safeOnboarding = authGate.indexOf("setNeedsShop(true);", ownershipCheck);

assert.ok(emptyMembershipGuard >= 0, "AuthGate must explicitly handle an empty membership result");
assert.ok(ownershipCheck > emptyMembershipGuard, "Empty membership must be checked by the auth-bound ownership RPC");
assert.ok(failClosed > ownershipCheck, "RPC errors and unexpected values must fail closed");
assert.ok(safeOnboarding > failClosed, "Only a successful positive RPC result may enter first-time onboarding");
assert.ok(authGate.includes("Akaunti hii ina historia ya biashara au uanachama"), "Existing accounts must be warned not to create a duplicate shop");
assert.equal(authGate.includes("setNeedsShop(!hasMembership && !admin)"), false, "An empty membership result must not automatically enter onboarding");

console.log("Empty-membership recovery guard passed. Live Supabase RPC deployment is not verified by this static test.");
