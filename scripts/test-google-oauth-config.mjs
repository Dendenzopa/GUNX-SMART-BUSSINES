import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const authGate = read("src/components/AuthGate.tsx");
const supabaseClient = read("src/lib/supabase.ts");
const appConfig = JSON.parse(read("app.json")).expo;
const workflow = read(".github/workflows/android-apk.yml");
const environment = read(".env.example");

assert.equal(appConfig.scheme, "gunxsmartbusiness");
assert.match(authGate, /const AUTH_REDIRECT_URL = "gunxsmartbusiness:\/\/auth\/callback"/);
assert.match(authGate, /window\.location\.origin/);
assert.doesNotMatch(authGate, /gunx-smart-business-2j2qj0knd-dendenzopa/);
assert.match(authGate, /exchangeCodeForSession\(authCode\)/);
assert.match(authGate, /provider: "google"/);
assert.match(supabaseClient, /flowType: "pkce"/);
assert.match(supabaseClient, /persistSession: true/);
assert.match(environment, /EXPO_PUBLIC_SUPABASE_URL=https:\/\/qejfhjpopsgaeuqygihr\.supabase\.co/);
assert.match(workflow, /EXPO_PUBLIC_SUPABASE_URL: \$\{\{ secrets\.EXPO_PUBLIC_SUPABASE_URL \}\}/);
assert.match(workflow, /EXPO_PUBLIC_SUPABASE_ANON_KEY: \$\{\{ secrets\.EXPO_PUBLIC_SUPABASE_ANON_KEY \}\}/);
assert.match(workflow, /"\$EXPO_PUBLIC_SUPABASE_URL" != "https:\/\/qejfhjpopsgaeuqygihr\.supabase\.co"/);
assert.match(workflow, /\[ -z "\$EXPO_PUBLIC_SUPABASE_ANON_KEY" \]/);

for (const path of ["App.tsx", "src/components/StaffManagement.tsx"]) {
  assert.doesNotMatch(read(path), /gunx-smart-business-2j2qj0knd-dendenzopa/);
}

console.log("Google OAuth redirect, PKCE, and build configuration checks passed.");
