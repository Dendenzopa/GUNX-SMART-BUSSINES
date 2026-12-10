import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(path, "utf8");
const initial = read("supabase/migrations/0001_initial_schema.sql");
const membership = read("supabase/migrations/0002_membership_rls.sql");
const platform = read("supabase/migrations/0018_platform_owner_analytics.sql");
const authGate = read("src/components/AuthGate.tsx");
const recovery = read("docs/database-migration-recovery.md");

for (const table of ["shops", "shop_members", "products", "sales"]) {
  assert.match(initial, new RegExp(`create table if not exists public\\.${table}\\b`, "i"), `Initial schema must define public.${table}`);
}
assert.match(membership, /create or replace function public\\.is_shop_member\\s*\\(/i);
assert.match(membership, /create policy shop_members_self_or_peer_select on public\\.shop_members/i);
assert.match(membership, /grant execute on function public\\.is_shop_member\\(uuid\\) to authenticated/i);
assert.match(platform, /create table if not exists public\\.platform_admins/i);
assert.match(platform, /create or replace function public\\.is_platform_admin\\s*\\(/i);
assert.match(platform, /grant execute on function public\\.is_platform_admin\\(\\) to authenticated/i);
assert.match(authGate, /from\\("shop_members"\\)/);
assert.match(authGate, /rpc\\("is_platform_admin"\\)/);
assert.match(authGate, /dashboard imefungwa kwa usalama/i);
assert.match(recovery, /Do not replay these recovered migrations against the live project/i);
assert.match(recovery, /duplicate prefixes/i);

console.log("Auth/role schema recovery preflight passed. This is a source-contract check, not proof that the live database has been restored.");
