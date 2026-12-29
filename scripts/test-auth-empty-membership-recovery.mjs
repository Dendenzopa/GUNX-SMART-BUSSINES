import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const authGate = readFileSync("src/components/AuthGate.tsx", "utf8");
const emptyMembershipGuard = authGate.indexOf("if (!admin && !membership) {");
const onboardingAssignment = authGate.indexOf("setNeedsShop(false);", emptyMembershipGuard);
const unsafeOnboardingAssignment = authGate.indexOf("setNeedsShop(!hasMembership && !admin)");

assert.ok(emptyMembershipGuard >= 0, "AuthGate must explicitly handle an empty membership result");
assert.ok(onboardingAssignment > emptyMembershipGuard, "Empty membership must clear onboarding state before returning");
assert.ok(authGate.includes("haijaonekana kwenye orodha ya wanachama"), "User must receive a clear membership recovery message");
assert.ok(authGate.includes("usifungue biashara mpya"), "Existing owners must be warned not to create a duplicate shop");
assert.ok(authGate.includes("return;"), "Empty membership guard must stop dashboard/onboarding resolution");
assert.equal(unsafeOnboardingAssignment, -1, "An empty membership result must not automatically enter new-shop onboarding");

console.log("Empty-membership recovery guard passed. This test does not verify live Supabase ownership or restore onboarding for new users.");
