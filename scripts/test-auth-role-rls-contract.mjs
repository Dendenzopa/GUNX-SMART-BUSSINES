import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const auth = read("src/components/AuthGate.tsx");
const invitations = read("supabase/migrations/20261125214657_add_phone_based_employee_invitations.sql");
const verifiedPhone = read("supabase/migrations/20261125214713_require_verified_phone_for_employee_invites.sql");
const managerPermissions = read("supabase/migrations/20261125212933_add_owner_managed_manager_permissions.sql");
const managerTransactions = read("supabase/migrations/20261125213030_enforce_manager_permissions_on_transactions.sql");
const managerRoleReset = read("supabase/migrations/20261125213131_clear_manager_grants_on_role_change.sql");
const ownerOnly = read("supabase/migrations/20261125213339_owner_only_subscription_and_cost_grants.sql");
const rowScope = read("supabase/migrations/20261128110000_scope_cashier_sales_and_manager_refunds.sql");

function requireText(source, value, description) {
  assert.ok(source.includes(value), "Missing auth/RLS safeguard: " + description);
}

// Session and tenant context must fail closed across account changes and failed lookups.
const membershipStart = auth.indexOf("// Clear every tenant-scoped privilege");
const membershipEnd = auth.indexOf("async function signOut", membershipStart);
assert.notEqual(membershipStart, -1, "Missing membership resolution effect");
assert.notEqual(membershipEnd, -1, "Missing sign-out boundary");
const membershipEffect = auth.slice(membershipStart, membershipEnd);
requireText(membershipEffect, "setShopId(null)", "clear previous tenant before membership lookup");
requireText(membershipEffect, "setShopRole(null)", "clear previous role before membership lookup");
requireText(membershipEffect, "setMembershipCheckError(", "membership lookup errors block dashboard access");
requireText(membershipEffect, "memberships.length > 1", "ambiguous multi-business membership is rejected");
requireText(membershipEffect, "setShopId(admin ? null :", "platform admins never inherit tenant context");
requireText(membershipEffect, "validRoles.includes", "unknown roles fail closed");
requireText(auth, "isRetryableVerificationError", "classify transient network failures separately from RLS/database errors");
requireText(auth, "waitForVerificationRetry", "bounded retry is available for transient verification failures");
requireText(auth, "authStateRevision === 0", "initial getSession cannot overwrite a newer auth callback session");
requireText(auth, 'event === "TOKEN_REFRESHED" && next', "same-user token refresh triggers tenant membership revalidation");
requireText(auth, "membershipRefreshRevision", "membership revalidation has an independent trigger from session preference updates");
requireText(membershipEffect, "membershipRefreshRevision", "same-user authorization refresh reruns the fail-closed membership lookup");
requireText(auth, "authData.session.user.id !== session.user.id", "membership verification uses the active authenticated user");
requireText(auth, "inviteMembershipPending", "accepted invite must become a visible membership before dashboard/onboarding");
requireText(auth, "membership haijaweza kuthibitishwa", "invite membership propagation failure remains fail-closed");


// Employee onboarding is invite-bound and uses verified phone identity, not owner email credentials.
requireText(auth, "normalizeEmployeePhone", "normalize Tanzanian employee phone numbers");
requireText(auth, "mode === \"signup\" && !inviteToken", "employee self-signup without a valid invite is blocked");
requireText(auth, 'supabase.rpc("accept_shop_invitation"', "server validates and accepts the invite");
requireText(auth, "shouldCreateUser: false", "OTP login does not create arbitrary new accounts");
requireText(invitations, "has_shop_role(p_shop_id,ARRAY['owner']::text[])", "only owner can create employee invitations");
requireText(invitations, "FOR UPDATE", "invitation acceptance locks the token row");
requireText(invitations, "v_inv.phone_e164<>v_phone", "invited phone must match authenticated phone");
requireText(verifiedPhone, "phone_confirmed_at IS NULL", "SMS phone verification is required before acceptance");

// Manager grants are stored server-side, are allowlisted, and can only be assigned by the owner.
requireText(managerPermissions, "ALTER TABLE public.shop_member_permissions ENABLE ROW LEVEL SECURITY", "manager permission table has RLS");
requireText(managerPermissions, "REVOKE ALL ON public.shop_member_permissions FROM anon, authenticated", "clients cannot directly read or mutate permission grants");
requireText(managerPermissions, "has_shop_role(p_shop_id,ARRAY['manager']::text[])", "permission helper is limited to actual managers");
requireText(managerPermissions, "Only the business owner can assign manager permissions", "only owner can assign manager grants");
requireText(managerPermissions, "'products.read','products.manage','pos.use','sales.view','payments.view'", "manager permissions are allowlisted");
requireText(managerRoleReset, "delete from public.shop_member_permissions where shop_id=p_shop_id and user_id=p_user_id", "role changes clear stale manager grants");
requireText(managerTransactions, "has_shop_permission(p_shop_id,''pos.use'')", "manager POS permission is enforced in transaction RPC");
requireText(managerTransactions, "has_shop_permission(p_shop_id,''stock.manage'')", "manager stock permission is enforced in stock RPC");
requireText(managerTransactions, "has_shop_permission(p_shop_id,''refunds.manage'')", "manager refund permission is enforced in refund RPC");

// RLS and server-side projections preserve cashier row scope, manager grants and cost privacy.
requireText(rowScope, "s.created_by = auth.uid()", "cashier can read only their own sales");
requireText(rowScope, "public.has_shop_permission(shop_id, 'payments.view')", "manager payment visibility requires explicit permission");
requireText(rowScope, "DROP POLICY IF EXISTS sale_refunds_management_select", "remove legacy broad permissive refund policy");
requireText(rowScope, "CASE WHEN v_can_view_cost THEN si.unit_cost_snapshot ELSE NULL END", "hidden cost snapshots are redacted");
requireText(ownerOnly, "Only the business owner can view subscription details", "subscription details are owner-only");
requireText(ownerOnly, "public.has_shop_permission(p_shop_id,'costs.view')", "manager cost visibility is explicit");

console.log("Authentication, invitation, tenant isolation and role/RLS contract checks passed.");
