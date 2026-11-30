import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/0032_branch_low_stock_alerts.sql", import.meta.url), "utf8");
const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
assert.match(sql, /branch_stock_alerts_one_active_product_location/);
assert.match(sql, /old\.quantity > old\.reorder_level/);
assert.match(sql, /new\.quantity <= new\.reorder_level/);
assert.match(sql, /status = 'resolved'/);
assert.match(sql, /sm\.role = 'owner'/);
assert.match(sql, /sm\.role in \('manager','stockkeeper'\)/);
assert.match(sql, /smb\.branch_id = new\.branch_id/);
assert.match(sql, /get_my_branch_stock_alerts/);
assert.match(sql, /mark_branch_stock_alert_read/);
assert.match(sql, /has_branch_access\(shop_id, branch_id\)/);
assert.match(sql, /revoke all on public\.branch_stock_alert_recipients from public, anon, authenticated/i);
console.log("Branch low-stock alert event, deduplication, re-arm and recipient isolation checks passed.");
