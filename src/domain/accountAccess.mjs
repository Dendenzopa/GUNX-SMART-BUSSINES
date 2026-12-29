const VALID_ROLES = new Set(["owner", "manager", "cashier", "stockkeeper"]);

function classifyError(error, operation) {
  const code = String(error?.code ?? "").toUpperCase();
  const status = Number(error?.status ?? 0);
  const message = String(error?.message ?? "").toLowerCase();

  if (/network|fetch failed|failed to fetch|timeout|timed out|connection|temporarily unavailable|request aborted/.test(message) || status === 429 || status >= 500) {
    return "network_error";
  }
  if (operation === "auth") return "session_invalid";
  if (code === "42P01" || code === "PGRST205" || /relation .* does not exist|table .* not found|could not find the table/.test(message)) {
    return "missing_table";
  }
  if (code === "42703" || code === "PGRST204" || /column .* does not exist|could not find the column/.test(message)) {
    return "missing_column";
  }
  if (code === "42883" || code === "PGRST202" || /could not find the function|function .* does not exist/.test(message)) {
    return "missing_function";
  }
  if (code === "42501" || code === "PGRST301" || status === 401 || status === 403 || /permission denied|row.level security|rls policy/.test(message)) {
    return "rls_denied";
  }
  if (operation === "admin") return "admin_rpc_failed";
  if (operation === "membership") return "membership_query_failed";
  if (operation === "ownership") return "ownership_query_failed";
  return "shop_query_failed";
}

function failure(reason) {
  const messages = {
    session_invalid: "Kikao cha akaunti hakijathibitishwa au kimeisha muda wake. Ingia tena kisha ujaribu.",
    network_error: "Muunganisho wa kuthibitisha akaunti haupatikani. Angalia intaneti kisha ujaribu tena.",
    missing_table: "Jedwali linalohitajika kuthibitisha akaunti halipatikani. Dashboard na onboarding vimefungwa hadi usanidi wa database ukaguliwe.",
    missing_function: "Function ya kuthibitisha akaunti au umiliki haipatikani. Dashboard na onboarding vimefungwa hadi usanidi wa database ukaguliwe.",
    missing_column: "Column inayohitajika kuthibitisha akaunti haipatikani. Dashboard na onboarding vimefungwa hadi usanidi wa database ukaguliwe.",
    rls_denied: "Database imezuia uthibitishaji wa akaunti. Hakiki ruhusa za RLS; dashboard na onboarding vimefungwa kwa usalama.",
    admin_rpc_failed: "Hali ya msimamizi wa jukwaa haikuthibitishwa. Hakuna ruhusa ya Super Admin iliyotolewa.",
    membership_query_failed: "Uanachama wa biashara haukuweza kuthibitishwa. Dashboard na onboarding vimefungwa kwa usalama.",
    ownership_query_failed: "Umiliki wa biashara haukuweza kuthibitishwa. Onboarding imefungwa ili kuzuia biashara rudufu.",
    shop_query_failed: "Taarifa za biashara au role yake hazikuweza kuthibitishwa. Dashboard imefungwa kwa usalama.",
    invalid_user: "Akaunti iliyothibitishwa hailingani na kikao kilichopo. Ingia tena.",
    invalid_memberships: "Jibu la uanachama halikutambulika. Dashboard imefungwa kwa usalama.",
    invalid_ownership: "Jibu la umiliki halikutambulika. Onboarding imefungwa kwa usalama.",
    multiple_memberships: "Akaunti hii imeunganishwa na biashara zaidi ya moja. Kwa usalama, hatutachagua biashara kiholela.",
    multiple_owned_shops: "Akaunti hii inamiliki biashara zaidi ya moja. Wasiliana na msaada ili kurejesha ufikiaji bila kuchagua biashara kiholela.",
    owner_membership_missing: "Umiliki wa biashara umethibitishwa lakini uanachama wa mmiliki haupo. Usifungue biashara nyingine; wasiliana na msaada ili kurejesha uanachama.",
    invalid_role: "Jukumu la akaunti hii halitambuliki. Dashboard imefungwa hadi role sahihi ithibitishwe.",
    invalid_membership: "Uanachama wa akaunti hii haujathibitishwa kikamilifu. Dashboard imefungwa kwa usalama.",
    shop_not_visible: "Biashara ya uanachama huu haikuweza kuthibitishwa. Dashboard imefungwa kwa usalama.",
    owner_mismatch: "Jukumu la mmiliki halilingani na rekodi ya umiliki wa biashara. Wasiliana na msaada; hakuna ruhusa iliyotolewa."
  };
  return { kind: "error", reason, message: messages[reason] ?? messages.shop_query_failed };
}

export async function verifyAccountAccess(expectedUserId, api) {
  if (!expectedUserId) return failure("invalid_user");

  const authResult = await api.getUser();
  if (authResult.error) return failure(classifyError(authResult.error, "auth"));
  const authenticatedUser = authResult.data?.user;
  if (!authenticatedUser?.id || authenticatedUser.id !== expectedUserId) return failure("invalid_user");

  const sessionResult = await api.getSession();
  if (sessionResult.error) return failure(classifyError(sessionResult.error, "auth"));
  if (sessionResult.data?.session?.user?.id !== authenticatedUser.id) return failure("invalid_user");

  const adminResult = await api.isPlatformAdmin();
  if (!adminResult.error && adminResult.data === true) {
    return { kind: "platform_admin" };
  }
  const adminVerified = !adminResult.error && adminResult.data === false;

  const membershipResult = await api.getMemberships(authenticatedUser.id);
  if (membershipResult.error) return failure(classifyError(membershipResult.error, "membership"));
  if (!Array.isArray(membershipResult.data)) return failure("invalid_memberships");
  if (membershipResult.data.length > 1) return failure("multiple_memberships");

  const membership = membershipResult.data[0] ?? null;
  if (membership) {
    if (membership.user_id !== authenticatedUser.id || typeof membership.shop_id !== "string" || !membership.shop_id) {
      return failure("invalid_membership");
    }
    if (!VALID_ROLES.has(membership.role)) return failure("invalid_role");

    const shopResult = await api.getShop(membership.shop_id);
    if (shopResult.error) return failure(classifyError(shopResult.error, "shop"));
    if (!shopResult.data || shopResult.data.id !== membership.shop_id) return failure("shop_not_visible");
    if (membership.role === "owner" && shopResult.data.owner_id !== authenticatedUser.id) {
      return failure("owner_mismatch");
    }

    return {
      kind: "member",
      membership,
      businessMode: shopResult.data.business_mode === "pharmacy" ? "pharmacy" : "general_business"
    };
  }

  if (!adminVerified) return failure(classifyError(adminResult.error, "admin"));

  const ownershipResult = await api.getOwnedShopIds();
  if (ownershipResult.error) return failure(classifyError(ownershipResult.error, "ownership"));
  if (!Array.isArray(ownershipResult.data) || ownershipResult.data.some(row => typeof row?.shop_id !== "string" || !row.shop_id)) {
    return failure("invalid_ownership");
  }
  if (ownershipResult.data.length > 1) return failure("multiple_owned_shops");
  if (ownershipResult.data.length === 1) return failure("owner_membership_missing");

  return { kind: "new_owner" };
}

export async function createShopForVerifiedNewOwner(expectedUserId, api, createShop) {
  const access = await verifyAccountAccess(expectedUserId, api);
  if (access.kind !== "new_owner") return { access, data: null, error: null };
  const creation = await createShop();
  return { access, data: creation.data, error: creation.error };
}
