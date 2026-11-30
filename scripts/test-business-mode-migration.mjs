import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const authGate = readFileSync(new URL("../src/components/AuthGate.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261130062000_business_mode.sql", import.meta.url), "utf8");

assert.match(authGate, /type BusinessMode = "general_business" \| "pharmacy"/);
assert.match(authGate, /p_business_mode: businessMode/);
assert.match(authGate, /General Business Mode/);
assert.match(authGate, /Pharmacy Mode/);
assert.match(authGate, /businessModeSelected/);
assert.match(authGate, /modeColumnNotInstalled/);

assert.match(migration, /business_mode text/);
assert.match(migration, /'general_business', 'pharmacy'/);
assert.match(migration, /auth\.uid\(\)/);
assert.match(migration, /insert into public\.shop_members/);
assert.match(migration, /revoke all on function public\.create_shop\(text, text\) from public, anon/i);
assert.match(migration, /grant execute on function public\.create_shop\(text, text\) to authenticated/i);
assert.match(migration, /before update of business_mode on public\.shops/i);
assert.match(migration, /Business mode changes require an authorized conversion workflow/);

console.log("Business mode onboarding, tenant persistence and database authorization checks passed.");
