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
  /if \(\(!membershipVerified && !admin\) \|\| \(!adminVerified && !admin && memberships\.length !== 1\)\)/,
  "an RPC failure may fall back only to one verified membership, and unverified membership must remain blocked"
);
assert.match(
  authGate,
  /if \(!admin && memberships\.length > 1\)/,
  "non-admins must not be assigned arbitrarily when multiple memberships exist"
);

console.log("Account membership verification regression checks passed.");
