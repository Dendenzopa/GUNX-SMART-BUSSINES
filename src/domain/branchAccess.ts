export type ShopRole = "owner" | "manager" | "cashier" | "stockkeeper";
export type ManagerPermission = "pos.use" | "stock.manage" | "sales.view" | "reports.view";

export interface BranchMembership {
  userId: string;
  shopId: string;
  branchId: string | null;
  role: ShopRole;
  managerPermissions?: readonly ManagerPermission[];
}

/**
 * Owners administer the whole shop. Every non-owner must be explicitly assigned
 * to the exact branch being accessed. A missing assignment is deny-by-default.
 */
export function canAccessBranch(
  membership: BranchMembership | null | undefined,
  requestedBranchId: string,
): boolean {
  if (!membership || !requestedBranchId.trim()) return false;
  if (membership.role === "owner") return true;
  return membership.branchId !== null && membership.branchId === requestedBranchId;
}

/** A cashier or explicitly permitted manager may use POS only in their branch. */
export function canUseBranchPos(
  membership: BranchMembership | null | undefined,
  branchId: string,
): boolean {
  if (!canAccessBranch(membership, branchId) || !membership) return false;
  if (membership.role === "owner" || membership.role === "cashier") return true;
  return membership.role === "manager" && (membership.managerPermissions ?? []).includes("pos.use");
}

/** Stock operations are limited to owner, assigned stockkeeper, or permitted manager. */
export function canManageBranchStock(
  membership: BranchMembership | null | undefined,
  branchId: string,
): boolean {
  if (!canAccessBranch(membership, branchId) || !membership) return false;
  if (membership.role === "owner" || membership.role === "stockkeeper") return true;
  return membership.role === "manager" && (membership.managerPermissions ?? []).includes("stock.manage");
}

/** Cashiers see only their own branch's sales; managers need sales.view. */
export function canViewBranchSale(
  membership: BranchMembership | null | undefined,
  branchId: string,
  saleCreatedBy: string,
): boolean {
  if (!canAccessBranch(membership, branchId) || !membership) return false;
  if (membership.role === "owner") return true;
  if (membership.role === "cashier") return membership.userId === saleCreatedBy;
  return membership.role === "manager" && (membership.managerPermissions ?? []).includes("sales.view");
}
