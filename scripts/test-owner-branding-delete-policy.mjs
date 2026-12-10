import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20261202110000_owner_branding_storage_delete.sql",
  "utf8"
);

assert.match(migration, /ON storage\.objects FOR DELETE TO authenticated/i);
assert.match(migration, /bucket_id = 'business-assets'/i);
assert.match(migration, /\(storage\.foldername\(name\)\)\[2\] = \(SELECT auth\.uid\(\)\)::text/i);
assert.match(migration, /\(storage\.foldername\(name\)\)\[3\] = 'branding'/i);
assert.match(migration, /sm\.shop_id = \(\(storage\.foldername\(name\)\)\[1\]\)::uuid/i);
assert.match(migration, /sm\.user_id = \(SELECT auth\.uid\(\)\)/i);
assert.match(migration, /sm\.role = 'owner'/i);
assert.match(migration, /BEGIN;[\s\S]*COMMIT;/i);

console.log("Owner branding delete policy contract checks passed.");
