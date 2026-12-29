import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("App.tsx", "utf8");
const bucketMigration = readFileSync(
  "supabase/migrations/20261125093425_business_onboarding_media.sql",
  "utf8"
);
const ownerPolicyMigration = readFileSync(
  "supabase/migrations/20261125093455_business_assets_owner_only.sql",
  "utf8"
);

assert.match(app, /supabase\.storage\.from\("business-assets"\)\.upload\(/, "Owner branding upload must use the configured business-assets bucket");
assert.match(app, /supabase\.storage\.from\("business-assets"\)\.getPublicUrl\(/, "Owner branding URL must come from business-assets");
assert.doesNotMatch(app, /supabase\.storage\.from\("shop-branding"\)/, "Owner branding must not target the absent shop-branding bucket");
assert.match(bucketMigration, /values \('business-assets', 'business-assets', true, 5242880/i, "business-assets bucket must exist with 5 MB image limit");
assert.match(ownerPolicyMigration, /bucket_id = 'business-assets'/i, "Storage upload policy must scope writes to business-assets");
assert.match(ownerPolicyMigration, /sm\.role = 'owner'/i, "Storage upload policy must restrict uploads to business owners");
assert.match(app, /update\(\{hero_media_type:type,hero_media_url:publicUrl\}\)/, "Uploaded logo must be saved to the shop branding columns");

assert.match(app, /import \{ File \} from "expo-file-system"/, "Android owner logo upload must use Expo native file access");
assert.match(app, /new File\(asset\.uri\)/, "Owner logo upload must read the selected native file");
assert.match(app, /localFile\.bytes\(\)/, "Owner logo upload must send raw file bytes to Storage");
assert.match(app, /upload\(uploadedPath,fileBytes/, "Owner logo Storage upload must use the native file bytes");
assert.match(app, /Platform\.OS===?"web"[\s\S]{0,220}response\.blob\(\)/, "Web owner logo upload must read the browser-selected image as a Blob");
assert.match(app, /new File\(asset\.uri\)[\s\S]{0,220}localFile\.bytes\(\)/, "Native owner logo upload must continue reading raw Expo file bytes");
assert.match(app, /upload\(uploadedPath,fileBody/, "Owner logo upload must send the platform-specific file body to Storage");

console.log("Owner branding storage contract checks passed.");
