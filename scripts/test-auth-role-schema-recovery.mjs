import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");
const initial = read("supabase/migrations/0001_initial_schema.sql").toLowerCase();
const membership = read("supabase/migrations/0002_membership_rls.sql").toLowerCase();
const platform = read("supabase/migrations/0018_platform_owner_analytics.sql").toLowerCase();
const authGate = read("src/components/AuthGate.tsx").toLowerCase();
const recovery = read("docs/database-migration-recovery.md").toLowerCase();

for (const table of ["shops", "shop_members", "products", "sales"]) {
  assert.ok(initial.includes(`create table if not exists public.${table}`), `Initial schema must define public.${table}`);
}
assert.ok(membership.includes("create or replace function public.is_shop_member("));
assert.ok(membership.includes("create policy shop_members_self_or_peer_select on public.shop_members"));
assert.ok(membership.includes("grant execute on function public.is_shop_member(uuid) to authenticated"));
assert.ok(platform.includes("create table if not exists public.platform_admins"));
assert.ok(platform.includes("create or replace function public.is_platform_admin("));
assert.ok(platform.includes("grant execute on function public.is_platform_admin() to authenticated"));
assert.ok(authGate.includes('.from("shop_members")'));
assert.ok(authGate.includes('rpc("is_platform_admin")'));
assert.ok(authGate.includes("dashboard imefungwa kwa usalama"));
assert.ok(recovery.includes("do not replay these recovered migrations against the live project"));
assert.ok(recovery.includes("duplicate prefixes"));

console.log("Auth/role schema recovery preflight passed. This is a source-contract check, not proof that the live database has been restored.");
