import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const authGate = readFileSync("src/components/AuthGate.tsx", "utf8");

assert.match(
  authGate,
  /const admin = adminVerified && adminResult\.data === true;/,
  "admin access must require a successful admin RPC"
);
assert.match(
  authGate,
  /if \(!membershipVerified && !admin\)/,
  "only an unverified membership query may block a non-admin; an admin RPC failure must not block ordinary onboarding"
);
assert.match(
  authGate,
  /if \(!admin && memberships\.length > 1\)/,
  "non-admins must not be assigned arbitrarily when multiple memberships exist"
);
assert.match(
  authGate,
  /setMembershipCheckCode\(error\?\.code \?\? \(error\?\.status \? `HTTP \$\{error\.status\}` : null\)\)/,
  "membership verification failures expose only a safe database/HTTP code"
);
assert.match(
  authGate,
  /Msimbo wa hitilafu: \{membershipCheckCode\}/,
  "the diagnostic code is visible on the blocked screen"
);

console.log("Account membership verification regression checks passed.");
