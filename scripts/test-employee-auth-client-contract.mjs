import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const authGate = readFileSync("src/components/AuthGate.tsx", "utf8");
const invitationSql = readFileSync(
  "supabase/migrations/20261127120000_fix_employee_invitation_reissue.sql",
  "utf8"
);
const invitationIntegration = readFileSync(
  "scripts/test-employee-invitation-postgres.sql",
  "utf8"
);

function requirePattern(source, pattern, description) {
  assert.match(source, pattern, `Missing employee authentication safeguard: ${description}`);
}

// Employee registration is tied to an invitation and a Tanzanian E.164 phone number.
requirePattern(authGate, /function normalizeEmployeePhone\(value: string\)/, "employee phone normalization");
requirePattern(authGate, /if \(mode === "signup" && !inviteToken\)/, "employee signup requires an invitation");
requirePattern(authGate, /supabase\.auth\.signUp\(\{[\s\S]{0,180}phone: normalizedPhone[\s\S]{0,180}account_type: "employee"/, "employee signup uses phone identity");
requirePattern(authGate, /supabase\.auth\.verifyOtp\(\{ phone: normalizedPhone, token: phoneOtp\.trim\(\), type: "sms" \}\)/, "SMS OTP verification");
requirePattern(authGate, /setPhoneOtpPending\(true\)/, "OTP entry state is enabled after signup or OTP request");
requirePattern(authGate, /supabase\.auth\.signInWithOtp\(/, "employee OTP login flow exists");
requirePattern(authGate, /shouldCreateUser:\s*false/, "OTP login cannot silently create a new user");

// The invitation is accepted only after a signed-in session exists; the database
// independently checks verified phone equality, expiry, revocation and tenant membership.
requirePattern(authGate, /if \(!session \|\| !inviteToken \|\| !supabase\) return;/, "invitation acceptance waits for an authenticated session");
requirePattern(authGate, /supabase\.rpc\("accept_shop_invitation", \{ p_token: inviteToken \}\)/, "client calls the protected invitation acceptance RPC");
requirePattern(readFileSync("src/components/StaffManagement.tsx", "utf8"), /https:\/\/gunx-smart-bussines\.vercel\.app/, "native invitation links use the canonical app domain");
requirePattern(readFileSync("src/components/StaffManagement.tsx", "utf8"), /window\.location\.origin/, "web invitation links retain their current app origin");
requirePattern(authGate, /setInviteToken\(null\);[\s\S]*setMembershipCheckAttempt/, "membership is reloaded after invitation acceptance");
requirePattern(invitationSql, /phone_confirmed_at IS NULL/i, "database rejects unverified phone identities");
requirePattern(invitationSql, /v_inv\.phone_e164 <> v_phone/i, "database binds acceptance to the invited phone");
requirePattern(invitationSql, /v_inv\.revoked_at IS NOT NULL/i, "database rejects revoked invitations");
requirePattern(invitationSql, /v_inv\.expires_at <= now\(\)/i, "database rejects expired invitations");
requirePattern(invitationIntegration, /Phone mismatch accepted/, "integration test covers phone mismatch rejection");
requirePattern(invitationIntegration, /Cross-business membership was accepted/, "integration test covers cross-business rejection");

console.log("Employee auth client contract checks passed. No live SMS or Production Auth calls were made.");
