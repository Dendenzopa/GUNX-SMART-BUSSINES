export type AccountRole = "owner" | "manager" | "cashier" | "stockkeeper";
export type AccountAccessFailureReason =
  | "session_invalid"
  | "network_error"
  | "missing_table"
  | "missing_column"
  | "missing_function"
  | "rls_denied"
  | "admin_rpc_failed"
  | "membership_query_failed"
  | "ownership_query_failed"
  | "shop_query_failed"
  | "invalid_user"
  | "invalid_memberships"
  | "invalid_ownership"
  | "multiple_memberships"
  | "multiple_owned_shops"
  | "owner_membership_missing"
  | "invalid_role"
  | "invalid_membership"
  | "shop_not_visible"
  | "owner_mismatch";

export type AccountAccessResult =
  | { kind: "platform_admin" }
  | { kind: "new_owner" }
  | {
      kind: "member";
      membership: { shop_id: string; user_id: string; role: AccountRole };
      businessMode: "general_business" | "pharmacy";
    }
  | { kind: "error"; reason: AccountAccessFailureReason; message: string };

type Result<T> = { data: T | null; error: { code?: string; status?: number; message?: string } | null };

export function verifyAccountAccess(
  expectedUserId: string,
  api: {
    getUser: () => Promise<Result<{ user: { id: string } | null }>>;
    getSession: () => Promise<Result<{ session: { user: { id: string } } | null }>>;
    isPlatformAdmin: () => Promise<Result<boolean>>;
    getMemberships: (userId: string) => Promise<Result<Array<{ shop_id: string; user_id: string; role: string }>>>;
    getOwnedShopIds: () => Promise<Result<Array<{ shop_id: string }>>>;
    getShop: (shopId: string) => Promise<Result<{ id: string; owner_id: string; business_mode?: string | null }>>;
  }
): Promise<AccountAccessResult>;

export function createShopForVerifiedNewOwner(
  expectedUserId: string,
  api: Parameters<typeof verifyAccountAccess>[1],
  createShop: () => Promise<{ data: string | null; error: { code?: string; status?: number; message?: string } | null }>
): Promise<{
  access: AccountAccessResult;
  data: string | null;
  error: { code?: string; status?: number; message?: string } | null;
}>;
